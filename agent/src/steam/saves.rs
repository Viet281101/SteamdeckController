use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::Response;
use axum::Json;
use serde::Serialize;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Component, Path as StdPath, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio_util::io::ReaderStream;
use tracing::info;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const MAX_SAVE_BACKUP_BYTES: u64 = 512 * 1024 * 1024; // 512 MB cap per save backup
const SKIP_DIR_NAMES: &[&str] = &[
    "cache",
    "caches",
    "shadercache",
    "shader_cache",
    "temp",
    "tmp",
    "crashdumps",
    "crashes",
    "logs",
    "webcache",
    "gpucache",
];

#[derive(Debug, Clone, Serialize)]
pub struct SaveLocationInfo {
    pub label: String,
    pub relative_path: String,
    pub file_count: usize,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct SaveBackupEntry {
    pub filename: String,
    pub created_at: u64,
    pub size_bytes: u64,
}

#[derive(Debug, Serialize)]
pub struct GameSavesOverviewResponse {
    pub app_id: String,
    pub prefix_found: bool,
    pub prefix_user_dir: Option<String>,
    pub locations: Vec<SaveLocationInfo>,
    pub total_save_bytes: u64,
    pub backups: Vec<SaveBackupEntry>,
}

#[derive(Debug, Serialize)]
pub struct SaveBackupCreatedResponse {
    pub backup: SaveBackupEntry,
    pub file_count: usize,
}

#[derive(Debug, Serialize)]
pub struct SaveRestoreResponse {
    pub restored_files: usize,
    pub filename: String,
}

#[derive(Debug, Serialize)]
pub struct SaveDeleteResponse {
    pub deleted: bool,
    pub filename: String,
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/home/deck"))
}

fn save_backups_root() -> PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home_dir().join(".local/share"));
    base.join("deck-agent").join("save-backups")
}

fn is_valid_app_id(app_id: &str) -> bool {
    !app_id.is_empty() && app_id.len() <= 20 && app_id.bytes().all(|b| b.is_ascii_digit())
}

fn is_safe_backup_filename(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && name.ends_with(".zip")
        && !name.contains('/')
        && !name.contains('\\')
        && !name.contains("..")
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

fn find_compatdata_user_dir(app_id: &str) -> Option<PathBuf> {
    let home = home_dir();
    let mut candidates = vec![
        home.join(".local/share/Steam/steamapps/compatdata")
            .join(app_id),
        home.join(".steam/root/steamapps/compatdata").join(app_id),
    ];

    if let Ok(entries) = fs::read_dir("/run/media") {
        for entry in entries.flatten() {
            let p = entry.path();
            candidates.push(p.join("steamapps/compatdata").join(app_id));
            if let Ok(subs) = fs::read_dir(&p) {
                for sub in subs.flatten() {
                    candidates.push(sub.path().join("steamapps/compatdata").join(app_id));
                }
            }
        }
    }

    for compat in candidates {
        let user_dir = compat.join("pfx/drive_c/users/steamuser");
        if user_dir.is_dir() {
            return Some(user_dir);
        }
    }
    None
}

const SAVE_SUBDIRS: &[(&str, &str)] = &[
    ("Documents", "Documents"),
    ("Saved Games", "Saved Games"),
    ("AppData/Roaming", "AppData/Roaming"),
    ("AppData/Local", "AppData/Local"),
    ("AppData/LocalLow", "AppData/LocalLow"),
];

fn should_skip_dir(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    SKIP_DIR_NAMES.contains(&lower.as_str())
}

fn collect_save_files(root: &StdPath, dir: &StdPath, out: &mut Vec<(PathBuf, String, u64)>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let fname = entry.file_name().to_string_lossy().to_string();
        if meta.is_dir() {
            if should_skip_dir(&fname) {
                continue;
            }
            collect_save_files(root, &path, out);
        } else if meta.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                out.push((path, rel_str, meta.len()));
            }
        }
    }
}

pub fn scan_prefix_save_locations(user_dir: &StdPath) -> (Vec<SaveLocationInfo>, u64) {
    let mut locations = Vec::new();
    let mut total_bytes = 0u64;

    for (label, rel) in SAVE_SUBDIRS {
        let sub = user_dir.join(rel);
        if !sub.is_dir() {
            continue;
        }
        let mut files = Vec::new();
        collect_save_files(user_dir, &sub, &mut files);
        if files.is_empty() {
            continue;
        }
        let bytes: u64 = files.iter().map(|(_, _, sz)| *sz).sum();
        total_bytes = total_bytes.saturating_add(bytes);
        locations.push(SaveLocationInfo {
            label: (*label).to_string(),
            relative_path: (*rel).to_string(),
            file_count: files.len(),
            size_bytes: bytes,
        });
    }

    (locations, total_bytes)
}

fn list_backups_for_app(backups_root: &StdPath, app_id: &str) -> Vec<SaveBackupEntry> {
    let dir = backups_root.join(app_id);
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let filename = entry.file_name().to_string_lossy().to_string();
        if !is_safe_backup_filename(&filename) {
            continue;
        }
        let created_at = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        list.push(SaveBackupEntry {
            filename,
            created_at,
            size_bytes: meta.len(),
        });
    }
    list.sort_by_key(|a| std::cmp::Reverse(a.created_at));
    list
}

pub fn create_save_backup_zip(
    user_dir: &StdPath,
    dest_zip: &StdPath,
) -> Result<(SaveBackupEntry, usize), String> {
    let mut files = Vec::new();
    for (_, rel) in SAVE_SUBDIRS {
        let sub = user_dir.join(rel);
        if sub.is_dir() {
            collect_save_files(user_dir, &sub, &mut files);
        }
    }
    if files.is_empty() {
        return Err("no save files found inside Proton prefix".into());
    }
    let total: u64 = files.iter().map(|(_, _, sz)| *sz).sum();
    if total > MAX_SAVE_BACKUP_BYTES {
        return Err(format!(
            "save data ({} MB) exceeds 512 MB safety cap",
            total / (1024 * 1024)
        ));
    }

    if let Some(parent) = dest_zip.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("failed to create backup dir: {e}"))?;
    }

    let tmp_zip = dest_zip.with_extension("zip.tmp");
    {
        let f = File::create(&tmp_zip).map_err(|e| format!("failed to create zip: {e}"))?;
        let mut zip = ZipWriter::new(f);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        let mut buf = [0u8; 64 * 1024];

        for (abs_path, rel_str, _) in &files {
            zip.start_file(rel_str, opts)
                .map_err(|e| format!("zip entry error: {e}"))?;
            let mut src =
                File::open(abs_path).map_err(|e| format!("failed to read {rel_str}: {e}"))?;
            loop {
                let n = src
                    .read(&mut buf)
                    .map_err(|e| format!("read error on {rel_str}: {e}"))?;
                if n == 0 {
                    break;
                }
                zip.write_all(&buf[..n])
                    .map_err(|e| format!("zip write error: {e}"))?;
            }
        }
        zip.finish().map_err(|e| format!("zip finish error: {e}"))?;
    }

    fs::rename(&tmp_zip, dest_zip).map_err(|e| format!("failed to finalize zip: {e}"))?;
    let meta = fs::metadata(dest_zip).map_err(|e| format!("stat error: {e}"))?;
    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let filename = dest_zip
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("backup.zip")
        .to_string();

    Ok((
        SaveBackupEntry {
            filename,
            created_at,
            size_bytes: meta.len(),
        },
        files.len(),
    ))
}

pub fn restore_save_backup_zip(zip_path: &StdPath, user_dir: &StdPath) -> Result<usize, String> {
    let f = File::open(zip_path).map_err(|e| format!("failed to open backup zip: {e}"))?;
    let mut archive = ZipArchive::new(f).map_err(|e| format!("invalid zip archive: {e}"))?;
    let mut restored = 0usize;

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("zip read error: {e}"))?;
        if entry.is_dir() || entry.is_symlink() {
            continue;
        }
        let Some(rel_path) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
            return Err("unsafe path inside save backup zip".into());
        };
        if rel_path
            .components()
            .any(|c| matches!(c, Component::ParentDir | Component::RootDir))
        {
            return Err("path traversal detected in save backup zip".into());
        }
        let dest = user_dir.join(&rel_path);
        if let Ok(meta) = fs::symlink_metadata(&dest) {
            if meta.file_type().is_symlink() {
                return Err("refusing to overwrite symlink inside save prefix".into());
            }
        }
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("failed to create dir: {e}"))?;
        }
        let mut out = File::create(&dest).map_err(|e| format!("failed to write save file: {e}"))?;
        io::copy(&mut entry, &mut out).map_err(|e| format!("extract error: {e}"))?;
        restored += 1;
    }

    Ok(restored)
}

pub async fn get_game_saves(
    headers: HeaderMap,
    Path(app_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<GameSavesOverviewResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request("invalid app_id"));
    }

    let resp = tokio::task::spawn_blocking(move || {
        let backups = list_backups_for_app(&save_backups_root(), &app_id);
        if let Some(user_dir) = find_compatdata_user_dir(&app_id) {
            let (locations, total_save_bytes) = scan_prefix_save_locations(&user_dir);
            GameSavesOverviewResponse {
                app_id,
                prefix_found: true,
                prefix_user_dir: Some(user_dir.display().to_string()),
                locations,
                total_save_bytes,
                backups,
            }
        } else {
            GameSavesOverviewResponse {
                app_id,
                prefix_found: false,
                prefix_user_dir: None,
                locations: Vec::new(),
                total_save_bytes: 0,
                backups,
            }
        }
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("save scan failed: {e}")))?;

    Ok(Json(resp))
}

pub async fn backup_game_saves(
    headers: HeaderMap,
    Path(app_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<SaveBackupCreatedResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request("invalid app_id"));
    }

    let app_id_bg = app_id.clone();
    let (backup, file_count) = tokio::task::spawn_blocking(move || {
        let user_dir = find_compatdata_user_dir(&app_id_bg)
            .ok_or_else(|| "Proton prefix not found for this game".to_string())?;
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let filename = format!("save-{app_id_bg}-{ts}.zip");
        let dest = save_backups_root().join(&app_id_bg).join(filename);
        create_save_backup_zip(&user_dir, &dest)
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("save backup worker failed: {e}")))?
    .map_err(HttpApiError::bad_request)?;

    info!(
        "created save backup {} for AppID {} ({} file(s))",
        backup.filename, app_id, file_count
    );
    state.audit_log.lock().await.record(
        "info",
        "maintenance",
        "save_backup_created",
        None,
        format!(
            "Backed up {} save file(s) for AppID {} ({})",
            file_count, app_id, backup.filename
        ),
    );

    Ok(Json(SaveBackupCreatedResponse { backup, file_count }))
}

pub async fn download_save_backup(
    headers: HeaderMap,
    Path((app_id, filename)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Response, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_valid_app_id(&app_id) || !is_safe_backup_filename(&filename) {
        return Err(HttpApiError::bad_request("invalid app_id or filename"));
    }

    let path = save_backups_root().join(&app_id).join(&filename);
    let file = tokio::fs::File::open(&path)
        .await
        .map_err(|_| HttpApiError::not_found("save backup not found"))?;
    let stream = ReaderStream::new(file);
    let body = Body::from_stream(stream);

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/zip")
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{filename}\""),
        )
        .body(body)
        .map_err(|e| HttpApiError::internal(format!("response build error: {e}")))
}

pub async fn restore_save_backup(
    headers: HeaderMap,
    Path((app_id, filename)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Json<SaveRestoreResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_valid_app_id(&app_id) || !is_safe_backup_filename(&filename) {
        return Err(HttpApiError::bad_request("invalid app_id or filename"));
    }

    let app_id_bg = app_id.clone();
    let filename_bg = filename.clone();
    let restored_files = tokio::task::spawn_blocking(move || {
        let user_dir = find_compatdata_user_dir(&app_id_bg)
            .ok_or_else(|| "Proton prefix not found for this game".to_string())?;
        let zip_path = save_backups_root().join(&app_id_bg).join(&filename_bg);
        if !zip_path.is_file() {
            return Err("save backup file not found".to_string());
        }
        restore_save_backup_zip(&zip_path, &user_dir)
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("restore task failed: {e}")))?
    .map_err(HttpApiError::bad_request)?;

    state.audit_log.lock().await.record(
        "warning",
        "maintenance",
        "save_backup_restored",
        None,
        format!(
            "Restored {} save file(s) for AppID {} from {}",
            restored_files, app_id, filename
        ),
    );

    Ok(Json(SaveRestoreResponse {
        restored_files,
        filename,
    }))
}

pub async fn delete_save_backup(
    headers: HeaderMap,
    Path((app_id, filename)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Json<SaveDeleteResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_valid_app_id(&app_id) || !is_safe_backup_filename(&filename) {
        return Err(HttpApiError::bad_request("invalid app_id or filename"));
    }

    let path = save_backups_root().join(&app_id).join(&filename);
    if !path.is_file() {
        return Err(HttpApiError::not_found("save backup not found"));
    }
    fs::remove_file(&path)
        .map_err(|e| HttpApiError::internal(format!("failed to delete save backup: {e}")))?;

    Ok(Json(SaveDeleteResponse {
        deleted: true,
        filename,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backs_up_and_restores_proton_prefix_saves() {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("deck-agent-saves-{ts}"));
        let user_dir = root.join("steamuser");
        fs::create_dir_all(user_dir.join("Documents/MyGame")).unwrap();
        fs::create_dir_all(user_dir.join("AppData/Roaming/MyGame/Cache")).unwrap();
        fs::write(user_dir.join("Documents/MyGame/slot1.sav"), b"save-data-v1").unwrap();
        fs::write(
            user_dir.join("AppData/Roaming/MyGame/Cache/ignore.bin"),
            b"cached",
        )
        .unwrap();

        let (locs, total) = scan_prefix_save_locations(&user_dir);
        assert_eq!(locs.len(), 1);
        assert_eq!(locs[0].label, "Documents");
        assert_eq!(total, 12);

        let zip_path = root.join("backup.zip");
        let (entry, count) = create_save_backup_zip(&user_dir, &zip_path).unwrap();
        assert_eq!(count, 1);
        assert!(entry.size_bytes > 0);

        // Overwrite save, then restore
        fs::write(user_dir.join("Documents/MyGame/slot1.sav"), b"corrupted").unwrap();
        let restored = restore_save_backup_zip(&zip_path, &user_dir).unwrap();
        assert_eq!(restored, 1);
        assert_eq!(
            fs::read(user_dir.join("Documents/MyGame/slot1.sav")).unwrap(),
            b"save-data-v1"
        );

        let _ = fs::remove_dir_all(&root);
    }
}
