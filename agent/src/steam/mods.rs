use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use crate::steam::games::scan_steam_games;
use crate::steam::mod_config::{
    backup_config_file, find_primary_modengine_config, is_builtin_engine_dll,
    is_known_injector_dll, is_modengine_internal_dll_path, toggle_modengine_external_dll_in_toml,
};
use crate::steam::shortcuts::{backups_dir, steam_root_dir};
use anyhow::{anyhow, Context, Result};
use axum::extract::{Multipart, Path as AxumPath, State};
use axum::http::HeaderMap;
use axum::Json;
use rand::Rng;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::io::AsyncWriteExt;
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModBackupManifest {
    pub backup_id: String,
    pub app_id: String,
    pub game_name: String,
    pub source_filename: String,
    pub target_root: String,
    pub target_dir: String,
    pub created_at: u64,
    pub backed_up_files: Vec<String>,
    pub added_files: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct ModDeployResponse {
    pub app_id: String,
    pub backup_id: String,
    pub target_dir: String,
    pub files_deployed: usize,
    pub files_overwritten: usize,
    pub files_added: usize,
    pub backup_path: String,
    pub auto_enabled_dlls: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct ModBackupsListResponse {
    pub app_id: String,
    pub backups: Vec<ModBackupManifest>,
}

#[derive(Debug, Serialize)]
pub struct ModRestoreResponse {
    pub app_id: String,
    pub backup_id: String,
    pub files_restored: usize,
    pub files_removed: usize,
}

#[derive(Debug, Serialize)]
pub struct ModBackupDeleteResponse {
    pub app_id: String,
    pub deleted_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct DetectedModItem {
    pub name: String,
    pub kind: String,
    pub rel_path: String,
    pub children: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct DetectedModsResponse {
    pub app_id: String,
    pub scanned_dir: String,
    pub items: Vec<DetectedModItem>,
}

fn mods_backups_root(backup_root: &Path, app_id: &str) -> PathBuf {
    backup_root.join("mods").join(app_id)
}

fn staging_dir() -> PathBuf {
    backups_dir()
        .parent()
        .map(|p| p.join("tmp"))
        .unwrap_or_else(|| PathBuf::from("/tmp/deck-agent-tmp"))
}

fn is_valid_app_id(app_id: &str) -> bool {
    !app_id.is_empty() && app_id.chars().all(|c| c.is_ascii_digit())
}

fn is_valid_backup_id(backup_id: &str) -> bool {
    !backup_id.is_empty()
        && backup_id.len() <= 64
        && backup_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn generate_backup_id() -> String {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let suffix: u16 = rand::thread_rng().gen();
    format!("{ts}-{suffix:04x}")
}

fn sanitize_filename(raw: &str) -> Result<String> {
    let base = Path::new(raw)
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::trim)
        .unwrap_or("");
    if base.is_empty() || base.len() > 200 || base == "." || base == ".." {
        return Err(anyhow!("invalid filename"));
    }
    if base.contains('/') || base.contains('\\') || base.contains('\0') {
        return Err(anyhow!("filename contains invalid path characters"));
    }
    Ok(base.to_string())
}

/// Validates a relative path (subpath or archive entry) so it cannot escape its parent root.
fn sanitize_relative_path(raw: &str) -> Result<PathBuf> {
    if raw.contains('\0') {
        return Err(anyhow!("path contains null byte"));
    }
    let normalized = raw.replace('\\', "/");
    let mut clean = PathBuf::new();
    for comp in Path::new(&normalized).components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(anyhow!(
                    "unsafe path '{raw}': parent traversal or absolute path is forbidden"
                ));
            }
        }
    }
    Ok(clean)
}

fn resolve_target_dir(base_root: &Path, subpath: &str) -> Result<PathBuf> {
    let canonical_base = fs::canonicalize(base_root).with_context(|| {
        format!(
            "target base directory does not exist: {}",
            base_root.display()
        )
    })?;

    let rel = if subpath.trim().is_empty() {
        PathBuf::new()
    } else {
        sanitize_relative_path(subpath.trim())?
    };

    let target = if rel.as_os_str().is_empty() {
        canonical_base.clone()
    } else {
        canonical_base.join(&rel)
    };

    fs::create_dir_all(&target)
        .with_context(|| format!("failed to prepare target dir {}", target.display()))?;

    let canonical_target = fs::canonicalize(&target)
        .with_context(|| format!("failed to canonicalize {}", target.display()))?;
    if !canonical_target.starts_with(&canonical_base) {
        return Err(anyhow!("resolved target path escapes game root directory"));
    }

    Ok(canonical_target)
}

fn ensure_within_target(target_root: &Path, candidate: &Path) -> Result<()> {
    let parent = candidate
        .parent()
        .ok_or_else(|| anyhow!("invalid destination path"))?;
    fs::create_dir_all(parent)
        .with_context(|| format!("failed to create parent dir {}", parent.display()))?;
    let canonical_parent = fs::canonicalize(parent)
        .with_context(|| format!("failed to canonicalize {}", parent.display()))?;
    if !canonical_parent.starts_with(target_root) {
        return Err(anyhow!("destination escapes target directory"));
    }
    if candidate.exists() {
        let meta = fs::symlink_metadata(candidate)
            .with_context(|| format!("failed to inspect {}", candidate.display()))?;
        if meta.file_type().is_symlink() {
            return Err(anyhow!(
                "refusing to overwrite symlink at {}",
                candidate.display()
            ));
        }
    }
    Ok(())
}

fn backup_if_exists(
    target_root: &Path,
    dest_file: &Path,
    rel_path: &Path,
    backup_files_dir: &Path,
    backed_up_files: &mut Vec<String>,
    added_files: &mut Vec<String>,
) -> Result<()> {
    let rel_str = rel_path.to_string_lossy().replace('\\', "/");
    if dest_file.exists() {
        let backup_dest = backup_files_dir.join(rel_path);
        if let Some(parent) = backup_dest.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::copy(dest_file, &backup_dest).with_context(|| {
            format!(
                "failed to back up {} to {}",
                dest_file.display(),
                backup_dest.display()
            )
        })?;
        backed_up_files.push(rel_str);
    } else {
        // Ensure target root still owns the parent before marking as added
        ensure_within_target(target_root, dest_file)?;
        added_files.push(rel_str);
    }
    Ok(())
}

struct DeployParams {
    app_id: String,
    game_name: String,
    target_root_kind: String,
    base_dir: PathBuf,
    subpath: String,
    staged_file: PathBuf,
    source_filename: String,
    extract_zip: bool,
    strip_top_dir: bool,
    backup_root: PathBuf,
}

#[allow(clippy::too_many_arguments)]
fn auto_register_modengine_dlls(
    base_dir: &Path,
    target_dir: &Path,
    game_name: &str,
    app_id: &str,
    deployed_rel_paths: &[PathBuf],
    backup_root: &Path,
    backup_files_dir: &Path,
    backed_up_files: &mut Vec<String>,
) -> Vec<String> {
    let candidate_dlls: Vec<PathBuf> = deployed_rel_paths
        .iter()
        .filter(|rel| {
            let rel_str = rel.to_string_lossy().replace('\\', "/");
            let rel_lower = rel_str.to_ascii_lowercase();
            let Some(fname) = rel.file_name().and_then(|n| n.to_str()) else {
                return false;
            };
            let fname_lower = fname.to_ascii_lowercase();
            fname_lower.ends_with(".dll")
                && !is_builtin_engine_dll(&fname_lower)
                && !is_known_injector_dll(&fname_lower)
                && !is_modengine_internal_dll_path(&rel_lower)
        })
        .cloned()
        .collect();

    if candidate_dlls.is_empty() {
        return Vec::new();
    }

    let Some(cfg_path) = find_primary_modengine_config(base_dir, game_name) else {
        return Vec::new();
    };
    let Some(cfg_dir) = cfg_path.parent() else {
        return Vec::new();
    };
    let Ok(canonical_cfg_dir) = fs::canonicalize(cfg_dir) else {
        return Vec::new();
    };
    let Ok(orig_raw) = fs::read_to_string(&cfg_path) else {
        return Vec::new();
    };

    let mut updated_raw = orig_raw.clone();
    let mut enabled_dlls = Vec::new();

    for rel in candidate_dlls {
        let full_dll = target_dir.join(&rel);
        let Ok(canon_dll) = fs::canonicalize(&full_dll) else {
            continue;
        };
        let Ok(rel_to_cfg) = canon_dll.strip_prefix(&canonical_cfg_dir) else {
            continue;
        };
        let rel_to_cfg_str = rel_to_cfg.to_string_lossy().replace('\\', "/");
        if let Ok(next_raw) =
            toggle_modengine_external_dll_in_toml(&updated_raw, &rel_to_cfg_str, true)
        {
            if next_raw != updated_raw {
                updated_raw = next_raw;
                enabled_dlls.push(rel_to_cfg_str);
            }
        }
    }

    if updated_raw == orig_raw || enabled_dlls.is_empty() {
        return Vec::new();
    }

    // Back up config_*.toml so Restore cleanly rolls back the auto-registration as well.
    let backed_up_in_manifest = if let Ok(cfg_rel_to_target) = cfg_path.strip_prefix(target_dir) {
        let rel_str = cfg_rel_to_target.to_string_lossy().replace('\\', "/");
        if !backed_up_files.contains(&rel_str) {
            let backup_dest = backup_files_dir.join(cfg_rel_to_target);
            if let Some(parent) = backup_dest.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if fs::copy(&cfg_path, &backup_dest).is_ok() {
                backed_up_files.push(rel_str);
                true
            } else {
                false
            }
        } else {
            true
        }
    } else {
        false
    };

    if !backed_up_in_manifest && backup_config_file(&cfg_path, backup_root, app_id).is_err() {
        return Vec::new();
    }

    let tmp = cfg_path.with_extension("toml.tmp");
    if fs::write(&tmp, &updated_raw).is_ok() && fs::rename(&tmp, &cfg_path).is_ok() {
        enabled_dlls
    } else {
        let _ = fs::remove_file(&tmp);
        Vec::new()
    }
}

fn deploy_staged_mod(params: DeployParams) -> Result<ModDeployResponse> {
    let target_dir = resolve_target_dir(&params.base_dir, &params.subpath)?;
    let backup_id = generate_backup_id();
    let backup_dir = mods_backups_root(&params.backup_root, &params.app_id).join(&backup_id);
    let backup_files_dir = backup_dir.join("files");
    fs::create_dir_all(&backup_files_dir)
        .with_context(|| format!("failed to create backup dir {}", backup_files_dir.display()))?;

    let mut backed_up_files = Vec::new();
    let mut added_files = Vec::new();
    let mut deployed_rel_paths = Vec::new();

    let is_zip = params.extract_zip
        && params
            .source_filename
            .to_ascii_lowercase()
            .ends_with(".zip");

    if is_zip {
        let file = File::open(&params.staged_file).with_context(|| {
            format!("failed to open staged zip {}", params.staged_file.display())
        })?;
        let mut archive = ZipArchive::new(file).context("invalid .zip archive")?;

        // Pre-scan entries to validate paths & optionally detect a single common top-level directory
        let mut entry_paths: Vec<Option<PathBuf>> = Vec::with_capacity(archive.len());
        let mut top_dirs: HashSet<String> = HashSet::new();
        let mut has_root_file = false;

        for i in 0..archive.len() {
            let entry = archive.by_index(i).context("failed to read zip entry")?;
            if entry.is_symlink() {
                return Err(anyhow!(
                    "zip archive contains unsupported symlink '{}'",
                    entry.name()
                ));
            }
            let rel = sanitize_relative_path(entry.name())?;
            if rel.as_os_str().is_empty() || entry.is_dir() {
                entry_paths.push(None);
                continue;
            }
            let mut comps = rel.components();
            if let Some(Component::Normal(first)) = comps.next() {
                if comps.next().is_none() {
                    has_root_file = true;
                } else {
                    top_dirs.insert(first.to_string_lossy().to_string());
                }
            }
            entry_paths.push(Some(rel));
        }

        let should_strip = params.strip_top_dir && !has_root_file && top_dirs.len() == 1;

        for (i, maybe_rel) in entry_paths.into_iter().enumerate() {
            let Some(rel) = maybe_rel else {
                continue;
            };
            let final_rel = if should_strip {
                let mut comps = rel.components();
                comps.next();
                comps.as_path().to_path_buf()
            } else {
                rel
            };
            if final_rel.as_os_str().is_empty() {
                continue;
            }

            let dest = target_dir.join(&final_rel);
            ensure_within_target(&target_dir, &dest)?;
            backup_if_exists(
                &target_dir,
                &dest,
                &final_rel,
                &backup_files_dir,
                &mut backed_up_files,
                &mut added_files,
            )?;

            let mut entry = archive.by_index(i)?;
            let mut out = File::create(&dest)
                .with_context(|| format!("failed to write {}", dest.display()))?;
            io::copy(&mut entry, &mut out)
                .with_context(|| format!("failed to extract {}", dest.display()))?;
            deployed_rel_paths.push(final_rel);
        }
    } else {
        let rel = PathBuf::from(&params.source_filename);
        let dest = target_dir.join(&rel);
        ensure_within_target(&target_dir, &dest)?;
        backup_if_exists(
            &target_dir,
            &dest,
            &rel,
            &backup_files_dir,
            &mut backed_up_files,
            &mut added_files,
        )?;
        fs::copy(&params.staged_file, &dest)
            .with_context(|| format!("failed to copy mod file to {}", dest.display()))?;
        deployed_rel_paths.push(rel);
    }

    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let files_overwritten = backed_up_files.len();
    let files_added = added_files.len();
    let files_deployed = files_overwritten + files_added;

    let auto_enabled_dlls = if params.target_root_kind == "game" {
        auto_register_modengine_dlls(
            &params.base_dir,
            &target_dir,
            &params.game_name,
            &params.app_id,
            &deployed_rel_paths,
            &params.backup_root,
            &backup_files_dir,
            &mut backed_up_files,
        )
    } else {
        Vec::new()
    };

    let manifest = ModBackupManifest {
        backup_id: backup_id.clone(),
        app_id: params.app_id.clone(),
        game_name: params.game_name,
        source_filename: params.source_filename,
        target_root: params.target_root_kind,
        target_dir: target_dir.display().to_string(),
        created_at,
        backed_up_files,
        added_files,
    };

    let manifest_path = backup_dir.join("manifest.json");
    let manifest_json = serde_json::to_string_pretty(&manifest)?;
    fs::write(&manifest_path, manifest_json)
        .with_context(|| format!("failed to write {}", manifest_path.display()))?;

    Ok(ModDeployResponse {
        app_id: params.app_id,
        backup_id,
        target_dir: target_dir.display().to_string(),
        files_deployed,
        files_overwritten,
        files_added,
        backup_path: backup_dir.display().to_string(),
        auto_enabled_dlls,
    })
}

fn load_backups_for_app(backup_root: &Path, app_id: &str) -> Vec<ModBackupManifest> {
    let dir = mods_backups_root(backup_root, app_id);
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut manifests = Vec::new();
    for entry in entries.flatten() {
        let manifest_path = entry.path().join("manifest.json");
        let Ok(raw) = fs::read_to_string(&manifest_path) else {
            continue;
        };
        if let Ok(m) = serde_json::from_str::<ModBackupManifest>(&raw) {
            manifests.push(m);
        }
    }
    manifests.sort_by_key(|a| std::cmp::Reverse(a.created_at));
    manifests
}

fn restore_mod_backup(
    backup_root: &Path,
    app_id: &str,
    backup_id: &str,
) -> Result<ModRestoreResponse> {
    let backup_dir = mods_backups_root(backup_root, app_id).join(backup_id);
    let manifest_path = backup_dir.join("manifest.json");
    let raw = fs::read_to_string(&manifest_path)
        .with_context(|| format!("backup manifest not found: {}", manifest_path.display()))?;
    let manifest: ModBackupManifest = serde_json::from_str(&raw)?;

    let target_dir = fs::canonicalize(&manifest.target_dir)
        .with_context(|| format!("target directory missing: {}", manifest.target_dir))?;
    let backup_files_dir = backup_dir.join("files");

    let mut files_restored = 0usize;
    for rel_str in &manifest.backed_up_files {
        let rel = sanitize_relative_path(rel_str)?;
        let src = backup_files_dir.join(&rel);
        let dest = target_dir.join(&rel);
        if src.is_file() {
            ensure_within_target(&target_dir, &dest)?;
            fs::copy(&src, &dest)
                .with_context(|| format!("failed to restore {}", dest.display()))?;
            files_restored += 1;
        }
    }

    let mut files_removed = 0usize;
    for rel_str in &manifest.added_files {
        let rel = sanitize_relative_path(rel_str)?;
        let dest = target_dir.join(&rel);
        if dest.is_file() {
            if let Ok(canon) = fs::canonicalize(&dest) {
                if canon.starts_with(&target_dir) && fs::remove_file(&canon).is_ok() {
                    files_removed += 1;
                }
            }
        }
    }

    Ok(ModRestoreResponse {
        app_id: app_id.to_string(),
        backup_id: backup_id.to_string(),
        files_restored,
        files_removed,
    })
}

pub async fn deploy_mod(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
    mut multipart: Multipart,
) -> Result<Json<ModDeployResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request(
            "app_id must be a numeric Steam AppID",
        ));
    }

    let app_id_lookup = app_id.clone();
    let game = tokio::task::spawn_blocking(move || {
        let resp = scan_steam_games(&steam_root_dir());
        resp.games.into_iter().find(|g| g.app_id == app_id_lookup)
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("failed to scan Steam games: {e}")))?
    .ok_or_else(|| HttpApiError::bad_request(format!("Steam game AppID {app_id} not found")))?;

    let mut target_kind = "game".to_string();
    let mut subpath = String::new();
    let mut extract_zip = true;
    let mut strip_top_dir = false;
    let mut source_filename: Option<String> = None;
    let mut staged_path: Option<PathBuf> = None;

    let stage_root = staging_dir();
    tokio::fs::create_dir_all(&stage_root)
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to create staging dir: {e}")))?;

    while let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|e| HttpApiError::bad_request(format!("multipart error: {e}")))?
    {
        let field_name = field.name().unwrap_or("").to_string();
        match field_name.as_str() {
            "target" => {
                if let Ok(val) = field.text().await {
                    let v = val.trim().to_string();
                    if v == "game" || v == "compatdata_pfx" {
                        target_kind = v;
                    } else {
                        cleanup_staged(&staged_path).await;
                        return Err(HttpApiError::bad_request(
                            "target must be 'game' or 'compatdata_pfx'",
                        ));
                    }
                }
            }
            "subpath" => {
                if let Ok(val) = field.text().await {
                    subpath = val.trim().to_string();
                }
            }
            "extract_zip" => {
                if let Ok(val) = field.text().await {
                    extract_zip = val.trim().eq_ignore_ascii_case("true") || val.trim() == "1";
                }
            }
            "strip_top_dir" => {
                if let Ok(val) = field.text().await {
                    strip_top_dir = val.trim().eq_ignore_ascii_case("true") || val.trim() == "1";
                }
            }
            "file" => {
                let raw_name = field
                    .file_name()
                    .map(str::to_string)
                    .unwrap_or_else(|| "mod-upload.bin".to_string());
                let clean_name = sanitize_filename(&raw_name)
                    .map_err(|e| HttpApiError::bad_request(e.to_string()))?;

                let temp_file =
                    stage_root.join(format!("mod-{}-{}", generate_backup_id(), clean_name));
                let mut f = tokio::fs::File::create(&temp_file).await.map_err(|e| {
                    HttpApiError::internal(format!("failed to create temp file: {e}"))
                })?;

                while let Some(chunk) = field
                    .chunk()
                    .await
                    .map_err(|e| HttpApiError::bad_request(format!("upload stream error: {e}")))?
                {
                    if let Err(e) = f.write_all(&chunk).await {
                        let _ = tokio::fs::remove_file(&temp_file).await;
                        return Err(HttpApiError::internal(format!("write failed: {e}")));
                    }
                }
                if let Err(e) = f.flush().await {
                    let _ = tokio::fs::remove_file(&temp_file).await;
                    return Err(HttpApiError::internal(format!("flush failed: {e}")));
                }

                source_filename = Some(clean_name);
                staged_path = Some(temp_file);
            }
            _ => {}
        }
    }

    let (Some(staged_file), Some(source_filename)) = (staged_path.clone(), source_filename) else {
        cleanup_staged(&staged_path).await;
        return Err(HttpApiError::bad_request(
            "missing 'file' field in multipart upload",
        ));
    };

    let base_dir = if target_kind == "compatdata_pfx" {
        PathBuf::from(&game.compatdata_pfx_dir)
    } else {
        PathBuf::from(&game.install_dir)
    };

    let params = DeployParams {
        app_id,
        game_name: game.name,
        target_root_kind: target_kind,
        base_dir,
        subpath,
        staged_file,
        source_filename,
        extract_zip,
        strip_top_dir,
        backup_root: backups_dir(),
    };

    let res = tokio::task::spawn_blocking(move || deploy_staged_mod(params)).await;
    cleanup_staged(&staged_path).await;

    let deployed = res
        .map_err(|e| HttpApiError::internal(format!("deploy task panicked: {e}")))?
        .map_err(|e| HttpApiError::bad_request(format!("mod deployment failed: {e}")))?;

    Ok(Json(deployed))
}

async fn cleanup_staged(staged_path: &Option<PathBuf>) {
    if let Some(p) = staged_path {
        let _ = tokio::fs::remove_file(p).await;
    }
}

pub async fn list_mod_backups(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
) -> Result<Json<ModBackupsListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request(
            "app_id must be a numeric Steam AppID",
        ));
    }

    let app_id_clone = app_id.clone();
    let backups =
        tokio::task::spawn_blocking(move || load_backups_for_app(&backups_dir(), &app_id_clone))
            .await
            .map_err(|e| HttpApiError::internal(format!("failed to list backups: {e}")))?;

    Ok(Json(ModBackupsListResponse { app_id, backups }))
}

fn delete_mod_backup_dir(backup_root: &Path, app_id: &str, backup_id: &str) -> Result<usize> {
    let app_root = mods_backups_root(backup_root, app_id);
    let backup_dir = app_root.join(backup_id);
    if !backup_dir.exists() {
        return Err(anyhow!("backup '{backup_id}' not found"));
    }
    let canon_root = fs::canonicalize(&app_root)?;
    let canon_target = fs::canonicalize(&backup_dir)?;
    if !canon_target.starts_with(&canon_root) || canon_target == canon_root {
        return Err(anyhow!("backup path escapes app backup directory"));
    }
    fs::remove_dir_all(&canon_target)
        .with_context(|| format!("failed to delete backup {}", canon_target.display()))?;
    Ok(1)
}

fn clear_mod_backups_for_app(backup_root: &Path, app_id: &str) -> Result<usize> {
    let app_root = mods_backups_root(backup_root, app_id);
    if !app_root.is_dir() {
        return Ok(0);
    }
    let canon_root = fs::canonicalize(&app_root)?;
    let mut deleted = 0usize;
    for entry in fs::read_dir(&canon_root)?.flatten() {
        let p = entry.path();
        if let Ok(canon) = fs::canonicalize(&p) {
            if canon.starts_with(&canon_root) && canon != canon_root && canon.is_dir() {
                fs::remove_dir_all(&canon)
                    .with_context(|| format!("failed to remove {}", canon.display()))?;
                deleted += 1;
            }
        }
    }
    Ok(deleted)
}

pub async fn delete_backup(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath((app_id, backup_id)): AxumPath<(String, String)>,
) -> Result<Json<ModBackupDeleteResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request(
            "app_id must be a numeric Steam AppID",
        ));
    }
    if !is_valid_backup_id(&backup_id) {
        return Err(HttpApiError::bad_request("invalid backup_id"));
    }

    let app_id_clone = app_id.clone();
    let deleted_count = tokio::task::spawn_blocking(move || {
        delete_mod_backup_dir(&backups_dir(), &app_id_clone, &backup_id)
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("delete backup task failed: {e}")))?
    .map_err(|e| HttpApiError::bad_request(format!("delete backup failed: {e}")))?;

    Ok(Json(ModBackupDeleteResponse {
        app_id,
        deleted_count,
    }))
}

pub async fn clear_backups(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
) -> Result<Json<ModBackupDeleteResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request(
            "app_id must be a numeric Steam AppID",
        ));
    }

    let app_id_clone = app_id.clone();
    let deleted_count = tokio::task::spawn_blocking(move || {
        clear_mod_backups_for_app(&backups_dir(), &app_id_clone)
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("clear backups task failed: {e}")))?
    .map_err(|e| HttpApiError::bad_request(format!("clear backups failed: {e}")))?;

    Ok(Json(ModBackupDeleteResponse {
        app_id,
        deleted_count,
    }))
}

pub async fn restore_backup(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath((app_id, backup_id)): AxumPath<(String, String)>,
) -> Result<Json<ModRestoreResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request(
            "app_id must be a numeric Steam AppID",
        ));
    }
    if !is_valid_backup_id(&backup_id) {
        return Err(HttpApiError::bad_request("invalid backup_id"));
    }

    let result = tokio::task::spawn_blocking(move || {
        restore_mod_backup(&backups_dir(), &app_id, &backup_id)
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("restore task failed: {e}")))?
    .map_err(|e| HttpApiError::bad_request(format!("restore failed: {e}")))?;

    Ok(Json(result))
}

fn list_dir_children_preview(dir: &Path, limit: usize) -> Vec<String> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut names: Vec<String> = entries
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') {
                return None;
            }
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            Some(if is_dir { format!("{name}/") } else { name })
        })
        .collect();
    names.sort_by_key(|n| n.to_lowercase());
    names.truncate(limit);
    names
}

/// Inspects a game or Non-Steam shortcut directory (plus common subdirs like `Game/`, `bin/`, `Content/Paks/`)
/// for existing mod loaders, DLL injectors, ModEngine2 configs, and mod folders.
pub fn scan_detected_mods(base_dir: &Path) -> Vec<DetectedModItem> {
    if !base_dir.is_dir() {
        return Vec::new();
    }

    let subdirs_to_check = [
        "",
        "Game",
        "bin",
        "x64",
        "Content/Paks",
        "Binaries/Win64",
        "ModEngine2",
    ];

    let loader_files: &[(&str, &str)] = &[
        ("modengine2_launcher.exe", "ModEngine2 Launcher"),
        ("config_eldenring.toml", "ModEngine2 Config (Elden Ring)"),
        ("ersc_launcher.exe", "Seamless Co-op Launcher"),
        ("dinput8.dll", "DLL Injector (dinput8.dll)"),
        ("version.dll", "DLL Injector (version.dll)"),
        ("winhttp.dll", "DLL Injector (winhttp.dll)"),
        ("dxgi.dll", "ReShade / DXGI Hook"),
        ("xinput1_3.dll", "DLL Injector (xinput1_3.dll)"),
        ("scripthookv.dll", "ScriptHookV"),
        ("launchmod_eldenring.bat", "ModEngine2 Launch Script"),
    ];

    let mod_folders: &[(&str, &str)] = &[
        ("mod", "ModEngine2 / Mod Folder"),
        ("mods", "Mods Folder"),
        ("~mods", "Unreal ~mods Folder"),
        ("seamlesscoop", "Seamless Co-op"),
        ("bepinex", "BepInEx Framework"),
        ("melonloader", "MelonLoader Framework"),
        ("reframework", "REFramework"),
        ("modengine2", "ModEngine2 Folder"),
        ("plugins", "Plugins Folder"),
        ("localization", "Localization Folder"),
    ];

    let mut items = Vec::new();
    let mut seen_paths = HashSet::new();

    for sub in subdirs_to_check {
        let dir = if sub.is_empty() {
            base_dir.to_path_buf()
        } else {
            base_dir.join(sub)
        };
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };

        for entry in entries.flatten() {
            let path = entry.path();
            let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let lower = fname.to_ascii_lowercase();
            let rel_path = if sub.is_empty() {
                fname.to_string()
            } else {
                format!("{sub}/{fname}")
            };

            if path.is_file() {
                if let Some((_, label)) = loader_files.iter().find(|(pat, _)| *pat == lower) {
                    if seen_paths.insert(rel_path.clone()) {
                        items.push(DetectedModItem {
                            name: (*label).to_string(),
                            kind: "loader".to_string(),
                            rel_path,
                            children: Vec::new(),
                        });
                    }
                } else if lower.starts_with("config_")
                    && lower.ends_with(".toml")
                    && seen_paths.insert(rel_path.clone())
                {
                    items.push(DetectedModItem {
                        name: format!("ModEngine2 Config ({fname})"),
                        kind: "loader".to_string(),
                        rel_path,
                        children: Vec::new(),
                    });
                } else if (lower.contains("canhcut")
                    || lower.contains("viethoa")
                    || lower.contains("vietnamese")
                    || lower.contains("tiengviet")
                    || lower.contains("vn_patch"))
                    && seen_paths.insert(rel_path.clone())
                {
                    items.push(DetectedModItem {
                        name: format!("Vietnamese Patch ({fname})"),
                        kind: "localization".to_string(),
                        rel_path,
                        children: Vec::new(),
                    });
                } else if (lower.ends_with(".bak") || lower.ends_with(".orig"))
                    && seen_paths.insert(rel_path.clone())
                {
                    items.push(DetectedModItem {
                        name: format!("Patch Backup ({fname})"),
                        kind: "localization".to_string(),
                        rel_path,
                        children: Vec::new(),
                    });
                }
            } else if path.is_dir() {
                if let Some((_, label)) = mod_folders.iter().find(|(pat, _)| *pat == lower) {
                    if seen_paths.insert(rel_path.clone()) {
                        let children = list_dir_children_preview(&path, 30);
                        items.push(DetectedModItem {
                            name: (*label).to_string(),
                            kind: "mod_folder".to_string(),
                            rel_path,
                            children,
                        });
                    }
                } else if (lower.contains("canhcut")
                    || lower.contains("viethoa")
                    || lower.contains("vietnamese")
                    || lower.contains("tiengviet"))
                    && seen_paths.insert(rel_path.clone())
                {
                    let children = list_dir_children_preview(&path, 30);
                    items.push(DetectedModItem {
                        name: format!("Vietnamese Patch ({fname})"),
                        kind: "localization".to_string(),
                        rel_path,
                        children,
                    });
                } else if (lower.ends_with(".bak") || lower.ends_with(".orig"))
                    && seen_paths.insert(rel_path.clone())
                {
                    // Canh Cut Team Launcher and similar patchers store pre-patch backups in `<Code>.bak/` (e.g. `HKnight.bak`, `DD.bak`)
                    let children = list_dir_children_preview(&path, 20);
                    items.push(DetectedModItem {
                        name: format!("Vietnamese Patch / Backup ({fname})"),
                        kind: "localization".to_string(),
                        rel_path,
                        children,
                    });
                } else if lower.ends_with("_data") {
                    // Check Unity *_Data folder for patcher backups (.bak / .orig) or Vietnamese patch markers
                    if let Ok(data_entries) = fs::read_dir(&path) {
                        let mut markers = Vec::new();
                        for de in data_entries.flatten() {
                            let dname = de.file_name().to_string_lossy().to_string();
                            let dlower = dname.to_ascii_lowercase();
                            if dlower.ends_with(".bak")
                                || dlower.ends_with(".orig")
                                || dlower.contains("canhcut")
                                || dlower.contains("viethoa")
                                || dlower.contains("vietnamese")
                            {
                                markers.push(dname);
                            }
                        }
                        if !markers.is_empty() && seen_paths.insert(rel_path.clone()) {
                            markers.sort();
                            markers.truncate(20);
                            items.push(DetectedModItem {
                                name: format!("Patched Unity Data ({fname})"),
                                kind: "localization".to_string(),
                                rel_path,
                                children: markers,
                            });
                        }
                    }
                }
            }
        }
    }

    items.sort_by(|a, b| {
        a.kind
            .cmp(&b.kind)
            .then_with(|| a.rel_path.cmp(&b.rel_path))
    });
    items
}

pub async fn detect_installed_mods(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
) -> Result<Json<DetectedModsResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request(
            "app_id must be a numeric Steam AppID",
        ));
    }

    let app_id_lookup = app_id.clone();
    let (scanned_dir, items) = tokio::task::spawn_blocking(move || {
        let resp = scan_steam_games(&steam_root_dir());
        let game = resp.games.into_iter().find(|g| g.app_id == app_id_lookup)?;
        let dir = PathBuf::from(&game.install_dir);
        let detected = scan_detected_mods(&dir);
        Some((game.install_dir, detected))
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("mod detection failed: {e}")))?
    .ok_or_else(|| HttpApiError::bad_request(format!("Game AppID {app_id} not found")))?;

    Ok(Json(DetectedModsResponse {
        app_id,
        scanned_dir,
        items,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn temp_test_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "deck-agent-mods-{tag}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn deploys_single_file_with_backup_and_restores() {
        let base = temp_test_dir("single");
        let game_dir = base.join("game");
        let backup_root = base.join("backups");
        fs::create_dir_all(&game_dir).unwrap();
        fs::write(game_dir.join("dinput8.dll"), b"ORIGINAL").unwrap();

        let staged = base.join("staged-dinput8.dll");
        fs::write(&staged, b"MODDED").unwrap();

        let resp = deploy_staged_mod(DeployParams {
            app_id: "1245620".into(),
            game_name: "ELDEN RING".into(),
            target_root_kind: "game".into(),
            base_dir: game_dir.clone(),
            subpath: "".into(),
            staged_file: staged,
            source_filename: "dinput8.dll".into(),
            extract_zip: true,
            strip_top_dir: false,
            backup_root: backup_root.clone(),
        })
        .unwrap();

        assert_eq!(resp.files_deployed, 1);
        assert_eq!(resp.files_overwritten, 1);
        assert_eq!(resp.files_added, 0);
        assert_eq!(fs::read(game_dir.join("dinput8.dll")).unwrap(), b"MODDED");

        let backups = load_backups_for_app(&backup_root, "1245620");
        assert_eq!(backups.len(), 1);

        let restored = restore_mod_backup(&backup_root, "1245620", &resp.backup_id).unwrap();
        assert_eq!(restored.files_restored, 1);
        assert_eq!(restored.files_removed, 0);
        assert_eq!(fs::read(game_dir.join("dinput8.dll")).unwrap(), b"ORIGINAL");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn extracts_zip_with_strip_top_dir_and_rolls_back_added_files() {
        let base = temp_test_dir("zip");
        let game_dir = base.join("game");
        let backup_root = base.join("backups");
        fs::create_dir_all(game_dir.join("Content")).unwrap();
        fs::write(game_dir.join("Content/lang.pak"), b"ENG").unwrap();

        let zip_path = base.join("VietHoa.zip");
        {
            let f = File::create(&zip_path).unwrap();
            let mut zw = ZipWriter::new(f);
            let opts = SimpleFileOptions::default();
            zw.start_file("VietHoa_v1/Content/lang.pak", opts).unwrap();
            zw.write_all(b"VIE").unwrap();
            zw.start_file("VietHoa_v1/Content/viethoa_extra.txt", opts)
                .unwrap();
            zw.write_all(b"README").unwrap();
            zw.finish().unwrap();
        }

        let resp = deploy_staged_mod(DeployParams {
            app_id: "1245620".into(),
            game_name: "Test Game".into(),
            target_root_kind: "game".into(),
            base_dir: game_dir.clone(),
            subpath: "".into(),
            staged_file: zip_path,
            source_filename: "VietHoa.zip".into(),
            extract_zip: true,
            strip_top_dir: true,
            backup_root: backup_root.clone(),
        })
        .unwrap();

        assert_eq!(resp.files_deployed, 2);
        assert_eq!(resp.files_overwritten, 1);
        assert_eq!(resp.files_added, 1);
        assert_eq!(fs::read(game_dir.join("Content/lang.pak")).unwrap(), b"VIE");
        assert!(game_dir.join("Content/viethoa_extra.txt").exists());

        let restored = restore_mod_backup(&backup_root, "1245620", &resp.backup_id).unwrap();
        assert_eq!(restored.files_restored, 1);
        assert_eq!(restored.files_removed, 1);
        assert_eq!(fs::read(game_dir.join("Content/lang.pak")).unwrap(), b"ENG");
        assert!(!game_dir.join("Content/viethoa_extra.txt").exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rejects_zip_slip_and_parent_subpath() {
        assert!(sanitize_relative_path("../evil.dll").is_err());
        assert!(sanitize_relative_path("/etc/passwd").is_err());
        assert!(sanitize_relative_path("mods/../../outside").is_err());

        let base = temp_test_dir("zipslip");
        let game_dir = base.join("game");
        let backup_root = base.join("backups");
        fs::create_dir_all(&game_dir).unwrap();

        let zip_path = base.join("evil.zip");
        {
            let f = File::create(&zip_path).unwrap();
            let mut zw = ZipWriter::new(f);
            let opts = SimpleFileOptions::default();
            zw.start_file("../escape.txt", opts).unwrap();
            zw.write_all(b"NOPE").unwrap();
            zw.finish().unwrap();
        }

        let err = deploy_staged_mod(DeployParams {
            app_id: "1245620".into(),
            game_name: "Test Game".into(),
            target_root_kind: "game".into(),
            base_dir: game_dir,
            subpath: "".into(),
            staged_file: zip_path,
            source_filename: "evil.zip".into(),
            extract_zip: true,
            strip_top_dir: false,
            backup_root,
        })
        .unwrap_err();
        assert!(err.to_string().contains("unsafe path"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn auto_enables_modengine_dll_on_deploy_and_restores_config() {
        let base = temp_test_dir("modengine-auto-dll");
        let game_dir = base.join("eldenring_offline");
        let backup_root = base.join("backups");
        fs::create_dir_all(&game_dir).unwrap();

        let orig_toml = r#"[modengine]
debug = false
external_dlls = [ "Zibinha_DropRate.dll" ]

[extension.mod_loader]
enabled = true
mods = [
    { enabled = true, name = "default", path = "mod" }
]
"#;
        let cfg_path = game_dir.join("config_eldenring.toml");
        fs::write(&cfg_path, orig_toml).unwrap();

        let zip_path = base.join("ermerchant.zip");
        {
            let f = File::create(&zip_path).unwrap();
            let mut zw = ZipWriter::new(f);
            let opts = SimpleFileOptions::default();
            zw.start_file("ermerchant.dll", opts).unwrap();
            zw.write_all(b"MZ-DLL").unwrap();
            zw.start_file("ermerchant.ini", opts).unwrap();
            zw.write_all(b"[ermerchant]\nall_items_free = true\n")
                .unwrap();
            zw.finish().unwrap();
        }

        let resp = deploy_staged_mod(DeployParams {
            app_id: "3175367545".into(),
            game_name: "ELDEN RING (Offline Mod)".into(),
            target_root_kind: "game".into(),
            base_dir: game_dir.clone(),
            subpath: "".into(),
            staged_file: zip_path,
            source_filename: "ermerchant.zip".into(),
            extract_zip: true,
            strip_top_dir: false,
            backup_root: backup_root.clone(),
        })
        .unwrap();

        assert_eq!(resp.files_deployed, 2);
        assert_eq!(resp.files_added, 2);
        assert_eq!(resp.auto_enabled_dlls, vec!["ermerchant.dll".to_string()]);
        let updated_toml = fs::read_to_string(&cfg_path).unwrap();
        assert!(updated_toml.contains("Zibinha_DropRate.dll"));
        assert!(updated_toml.contains("ermerchant.dll"));

        let restored = restore_mod_backup(&backup_root, "3175367545", &resp.backup_id).unwrap();
        assert_eq!(restored.files_restored, 1);
        assert_eq!(restored.files_removed, 2);
        assert!(!game_dir.join("ermerchant.dll").exists());
        assert!(!game_dir.join("ermerchant.ini").exists());
        assert_eq!(fs::read_to_string(&cfg_path).unwrap(), orig_toml);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn deletes_single_and_clears_all_mod_backups() {
        let base = temp_test_dir("mod-backup-clean");
        let game_dir = base.join("game");
        let backup_root = base.join("backups");
        fs::create_dir_all(&game_dir).unwrap();

        let staged1 = base.join("a.txt");
        fs::write(&staged1, b"A").unwrap();
        let r1 = deploy_staged_mod(DeployParams {
            app_id: "1245620".into(),
            game_name: "Test".into(),
            target_root_kind: "game".into(),
            base_dir: game_dir.clone(),
            subpath: "".into(),
            staged_file: staged1,
            source_filename: "a.txt".into(),
            extract_zip: false,
            strip_top_dir: false,
            backup_root: backup_root.clone(),
        })
        .unwrap();

        let staged2 = base.join("b.txt");
        fs::write(&staged2, b"B").unwrap();
        let _r2 = deploy_staged_mod(DeployParams {
            app_id: "1245620".into(),
            game_name: "Test".into(),
            target_root_kind: "game".into(),
            base_dir: game_dir.clone(),
            subpath: "".into(),
            staged_file: staged2,
            source_filename: "b.txt".into(),
            extract_zip: false,
            strip_top_dir: false,
            backup_root: backup_root.clone(),
        })
        .unwrap();

        assert_eq!(load_backups_for_app(&backup_root, "1245620").len(), 2);

        let deleted_one = delete_mod_backup_dir(&backup_root, "1245620", &r1.backup_id).unwrap();
        assert_eq!(deleted_one, 1);
        assert_eq!(load_backups_for_app(&backup_root, "1245620").len(), 1);

        let cleared = clear_mod_backups_for_app(&backup_root, "1245620").unwrap();
        assert_eq!(cleared, 1);
        assert_eq!(load_backups_for_app(&backup_root, "1245620").len(), 0);

        let _ = fs::remove_dir_all(&base);
    }
}
