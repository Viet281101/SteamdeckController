use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use crate::steam::shortcuts::{
    backups_dir, list_registered_exes, steam_root_dir, upsert_shortcut_for_all_users, ShortcutSpec,
};
use axum::body::Body;
use axum::extract::{Multipart, Path as AxumPath, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::Response;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};
use tokio::fs;
use tokio::io::AsyncWriteExt;
use tokio_util::io::ReaderStream;

#[derive(Debug, Serialize)]
pub struct FileUploadResponse {
    pub path: String,
    pub size_bytes: u64,
}

#[derive(Debug, Deserialize)]
pub struct DownloadQuery {
    pub path: String,
}

#[derive(Debug, Serialize)]
pub struct AppImageEntry {
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub executable: bool,
    pub in_steam: bool,
}

#[derive(Debug, Serialize)]
pub struct AppImageListResponse {
    pub apps: Vec<AppImageEntry>,
    pub applications_dir: String,
}

#[derive(Debug, Serialize)]
pub struct AppImageInstallResponse {
    pub app_name: String,
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
    pub steam_users_updated: usize,
    pub backup_paths: Vec<String>,
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/home/deck"))
}

fn applications_dir() -> PathBuf {
    home_dir().join("Applications")
}

fn allowed_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(h) = std::fs::canonicalize(home_dir()) {
        roots.push(h);
    } else {
        roots.push(home_dir());
    }
    let media = PathBuf::from("/run/media");
    if let Ok(m) = std::fs::canonicalize(&media) {
        roots.push(m);
    } else {
        roots.push(media);
    }
    roots
}

fn has_parent_traversal(path: &Path) -> bool {
    path.components().any(|c| matches!(c, Component::ParentDir))
}

fn is_within_roots(canonical: &Path, roots: &[PathBuf]) -> bool {
    roots.iter().any(|root| canonical.starts_with(root))
}

fn sanitize_filename(raw: &str) -> Result<String, HttpApiError> {
    let base = Path::new(raw)
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::trim)
        .unwrap_or("");

    if base.is_empty() || base.len() > 180 || base == "." || base == ".." {
        return Err(HttpApiError::bad_request("invalid filename"));
    }
    if base.contains('/') || base.contains('\\') || base.contains('\0') {
        return Err(HttpApiError::bad_request(
            "filename contains path separators",
        ));
    }
    Ok(base.to_string())
}

async fn validate_existing_path(raw: &str, roots: &[PathBuf]) -> Result<PathBuf, HttpApiError> {
    let path = PathBuf::from(raw.trim());
    if !path.is_absolute() || has_parent_traversal(&path) {
        return Err(HttpApiError::bad_request(
            "path must be absolute and cannot contain '..'",
        ));
    }
    let canonical = fs::canonicalize(&path)
        .await
        .map_err(|_| HttpApiError::bad_request("target path does not exist"))?;
    if !is_within_roots(&canonical, roots) {
        return Err(HttpApiError::bad_request(
            "path is outside allowed directories (/home/deck and /run/media)",
        ));
    }
    Ok(canonical)
}

async fn validate_or_create_dir(raw: &str, roots: &[PathBuf]) -> Result<PathBuf, HttpApiError> {
    let path = PathBuf::from(raw.trim());
    if !path.is_absolute() || has_parent_traversal(&path) {
        return Err(HttpApiError::bad_request(
            "destination directory must be absolute and cannot contain '..'",
        ));
    }

    // Ensure the nearest existing ancestor is inside allowed roots before creating subdirs.
    let mut ancestor = path.as_path();
    while !ancestor.exists() {
        ancestor = ancestor
            .parent()
            .ok_or_else(|| HttpApiError::bad_request("invalid destination directory"))?;
    }
    let canonical_ancestor = fs::canonicalize(ancestor)
        .await
        .map_err(|e| HttpApiError::bad_request(format!("invalid destination dir: {e}")))?;
    if !is_within_roots(&canonical_ancestor, roots) {
        return Err(HttpApiError::bad_request(
            "destination directory is outside allowed directories",
        ));
    }

    fs::create_dir_all(&path)
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to create directory: {e}")))?;
    let canonical = fs::canonicalize(&path)
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to canonicalize dir: {e}")))?;
    if !is_within_roots(&canonical, roots) {
        return Err(HttpApiError::bad_request(
            "destination directory resolved outside allowed directories",
        ));
    }
    Ok(canonical)
}

/// Streams a multipart file upload directly to disk inside an allowed directory.
pub async fn upload_file(
    headers: HeaderMap,
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Result<Json<FileUploadResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let roots = allowed_roots();
    let mut target_dir: Option<String> = None;
    let mut uploaded: Option<FileUploadResponse> = None;

    while let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|e| HttpApiError::bad_request(format!("invalid multipart payload: {e}")))?
    {
        let field_name = field.name().unwrap_or("").to_string();
        if field_name == "dir" {
            let text = field
                .text()
                .await
                .map_err(|e| HttpApiError::bad_request(format!("failed to read dir field: {e}")))?;
            target_dir = Some(text);
            continue;
        }

        if field_name == "file" {
            let dir_raw = target_dir
                .clone()
                .unwrap_or_else(|| home_dir().join("Downloads").display().to_string());
            let dest_dir = validate_or_create_dir(&dir_raw, &roots).await?;

            let raw_name = field
                .file_name()
                .ok_or_else(|| HttpApiError::bad_request("missing filename in multipart upload"))?;
            let safe_name = sanitize_filename(raw_name)?;
            let dest_path = dest_dir.join(&safe_name);
            let tmp_path = dest_dir.join(format!(".{safe_name}.uploading"));

            let mut file = fs::File::create(&tmp_path)
                .await
                .map_err(|e| HttpApiError::internal(format!("failed to create file: {e}")))?;

            let mut total: u64 = 0;
            loop {
                match field.chunk().await {
                    Ok(Some(chunk)) => {
                        if let Err(e) = file.write_all(&chunk).await {
                            drop(file);
                            let _ = fs::remove_file(&tmp_path).await;
                            return Err(HttpApiError::internal(format!("disk write error: {e}")));
                        }
                        total += chunk.len() as u64;
                    }
                    Ok(None) => break,
                    Err(e) => {
                        drop(file);
                        let _ = fs::remove_file(&tmp_path).await;
                        return Err(HttpApiError::bad_request(format!(
                            "upload stream error: {e}"
                        )));
                    }
                }
            }
            if let Err(e) = file.flush().await {
                drop(file);
                let _ = fs::remove_file(&tmp_path).await;
                return Err(HttpApiError::internal(format!("disk flush error: {e}")));
            }
            drop(file);

            fs::rename(&tmp_path, &dest_path)
                .await
                .map_err(|e| HttpApiError::internal(format!("failed to finalize file: {e}")))?;

            uploaded = Some(FileUploadResponse {
                path: dest_path.display().to_string(),
                size_bytes: total,
            });
        }
    }

    uploaded
        .map(Json)
        .ok_or_else(|| HttpApiError::bad_request("missing 'file' field in multipart upload"))
}

/// Streams a file from an allowed path back to the client.
pub async fn download_file(
    headers: HeaderMap,
    State(state): State<AppState>,
    Query(query): Query<DownloadQuery>,
) -> Result<Response, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let roots = allowed_roots();
    let canonical = validate_existing_path(&query.path, &roots).await?;
    let meta = fs::metadata(&canonical)
        .await
        .map_err(|e| HttpApiError::bad_request(format!("cannot stat file: {e}")))?;
    if !meta.is_file() {
        return Err(HttpApiError::bad_request("target path is not a file"));
    }

    let file = fs::File::open(&canonical)
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to open file: {e}")))?;
    let stream = ReaderStream::new(file);
    let body = Body::from_stream(stream);

    let filename = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("download.bin");
    let disposition = format!("attachment; filename=\"{}\"", filename.replace('"', "_"));

    let mut resp = Response::new(body);
    *resp.status_mut() = StatusCode::OK;
    resp.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    if let Ok(val) = HeaderValue::from_str(&disposition) {
        resp.headers_mut().insert(header::CONTENT_DISPOSITION, val);
    }
    if let Ok(val) = HeaderValue::from_str(&meta.len().to_string()) {
        resp.headers_mut().insert(header::CONTENT_LENGTH, val);
    }
    Ok(resp)
}

pub async fn list_appimages(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<AppImageListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let dir = applications_dir();
    let steam_exes: HashSet<String> = tokio::task::spawn_blocking(|| {
        list_registered_exes(&steam_root_dir())
            .into_iter()
            .collect()
    })
    .await
    .unwrap_or_default();

    let mut apps = Vec::new();
    if let Ok(mut rd) = fs::read_dir(&dir).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let path = entry.path();
            let Ok(meta) = entry.metadata().await else {
                continue;
            };
            if !meta.is_file() {
                continue;
            }
            let Some(filename) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !filename.to_ascii_lowercase().ends_with(".appimage") {
                continue;
            }
            let path_str = path.display().to_string();
            let executable = is_executable(&meta);
            let in_steam = steam_exes.contains(&path_str);
            apps.push(AppImageEntry {
                filename: filename.to_string(),
                path: path_str,
                size_bytes: meta.len(),
                executable,
                in_steam,
            });
        }
    }

    apps.sort_by_key(|a| a.filename.to_lowercase());
    Ok(Json(AppImageListResponse {
        apps,
        applications_dir: dir.display().to_string(),
    }))
}

pub async fn install_appimage(
    headers: HeaderMap,
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Result<Json<AppImageInstallResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let dir = applications_dir();
    fs::create_dir_all(&dir)
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to create Applications dir: {e}")))?;

    let mut custom_name: Option<String> = None;
    let mut launch_options = String::new();
    let mut add_to_steam = true;
    let mut saved_path: Option<PathBuf> = None;
    let mut saved_filename: Option<String> = None;
    let mut size_bytes: u64 = 0;

    while let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|e| HttpApiError::bad_request(format!("invalid multipart payload: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "app_name" => {
                let text = field.text().await.unwrap_or_default();
                if !text.trim().is_empty() {
                    custom_name = Some(text.trim().to_string());
                }
            }
            "launch_options" => {
                launch_options = field.text().await.unwrap_or_default().trim().to_string();
            }
            "add_to_steam" => {
                let text = field.text().await.unwrap_or_default();
                add_to_steam = !matches!(text.trim().to_ascii_lowercase().as_str(), "false" | "0");
            }
            "file" => {
                let raw_name = field
                    .file_name()
                    .ok_or_else(|| HttpApiError::bad_request("missing AppImage filename"))?;
                let safe_name = sanitize_filename(raw_name)?;
                if !safe_name.to_ascii_lowercase().ends_with(".appimage") {
                    return Err(HttpApiError::bad_request(
                        "file must have a .AppImage extension",
                    ));
                }

                let dest_path = dir.join(&safe_name);
                let tmp_path = dir.join(format!(".{safe_name}.uploading"));
                let mut file = fs::File::create(&tmp_path).await.map_err(|e| {
                    HttpApiError::internal(format!("failed to create AppImage file: {e}"))
                })?;

                let mut total: u64 = 0;
                loop {
                    match field.chunk().await {
                        Ok(Some(chunk)) => {
                            if let Err(e) = file.write_all(&chunk).await {
                                drop(file);
                                let _ = fs::remove_file(&tmp_path).await;
                                return Err(HttpApiError::internal(format!(
                                    "disk write error: {e}"
                                )));
                            }
                            total += chunk.len() as u64;
                        }
                        Ok(None) => break,
                        Err(e) => {
                            drop(file);
                            let _ = fs::remove_file(&tmp_path).await;
                            return Err(HttpApiError::bad_request(format!(
                                "upload stream error: {e}"
                            )));
                        }
                    }
                }
                if let Err(e) = file.flush().await {
                    drop(file);
                    let _ = fs::remove_file(&tmp_path).await;
                    return Err(HttpApiError::internal(format!("disk flush error: {e}")));
                }
                drop(file);

                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o755))
                        .await
                        .map_err(|e| {
                            HttpApiError::internal(format!("failed to chmod +x AppImage: {e}"))
                        })?;
                }

                fs::rename(&tmp_path, &dest_path).await.map_err(|e| {
                    HttpApiError::internal(format!("failed to finalize AppImage: {e}"))
                })?;

                saved_path = Some(dest_path);
                saved_filename = Some(safe_name);
                size_bytes = total;
            }
            _ => {}
        }
    }

    let dest_path = saved_path
        .ok_or_else(|| HttpApiError::bad_request("missing 'file' field in multipart upload"))?;
    let filename = saved_filename.unwrap_or_default();
    let app_name = custom_name.unwrap_or_else(|| {
        Path::new(&filename)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(&filename)
            .to_string()
    });

    let mut steam_users_updated = 0;
    let mut backup_paths = Vec::new();

    if add_to_steam {
        let spec = ShortcutSpec {
            app_name: app_name.clone(),
            exe: dest_path.display().to_string(),
            start_dir: dir.display().to_string(),
            launch_options,
        };
        let res = tokio::task::spawn_blocking(move || {
            upsert_shortcut_for_all_users(&steam_root_dir(), &backups_dir(), &spec)
        })
        .await
        .map_err(|e| HttpApiError::internal(format!("shortcut task failed: {e}")))?
        .map_err(|e| HttpApiError::internal(format!("failed to update shortcuts.vdf: {e}")))?;

        steam_users_updated = res.users_updated;
        backup_paths = res.backup_paths;
    }

    Ok(Json(AppImageInstallResponse {
        app_name,
        filename,
        path: dest_path.display().to_string(),
        size_bytes,
        steam_users_updated,
        backup_paths,
    }))
}

pub async fn delete_appimage(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(filename): AxumPath<String>,
) -> Result<Json<AppImageListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let safe_name = sanitize_filename(&filename)?;
    if !safe_name.to_ascii_lowercase().ends_with(".appimage") {
        return Err(HttpApiError::bad_request(
            "only .AppImage files may be deleted via this endpoint",
        ));
    }

    let dir = applications_dir();
    let target = dir.join(&safe_name);
    if target.exists() {
        let canonical = fs::canonicalize(&target)
            .await
            .map_err(|e| HttpApiError::bad_request(format!("invalid path: {e}")))?;
        let canonical_dir = fs::canonicalize(&dir)
            .await
            .map_err(|e| HttpApiError::internal(format!("invalid Applications dir: {e}")))?;
        if !canonical.starts_with(&canonical_dir) {
            return Err(HttpApiError::bad_request("path traversal rejected"));
        }
        fs::remove_file(&canonical)
            .await
            .map_err(|e| HttpApiError::internal(format!("failed to delete AppImage: {e}")))?;
    }

    list_appimages(headers, State(state)).await
}

fn is_executable(meta: &std::fs::Metadata) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        let _ = meta;
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_filenames_and_rejects_traversal() {
        assert_eq!(
            sanitize_filename("Heroic-2.15.AppImage").unwrap(),
            "Heroic-2.15.AppImage"
        );
        assert!(sanitize_filename("").is_err());
        assert!(sanitize_filename("..").is_err());
        assert!(has_parent_traversal(Path::new("/home/deck/../etc/passwd")));
        assert!(!has_parent_traversal(Path::new("/home/deck/Applications")));
    }

    #[test]
    fn checks_allowed_roots() {
        let roots = vec![PathBuf::from("/home/deck"), PathBuf::from("/run/media")];
        assert!(is_within_roots(
            Path::new("/home/deck/Applications/test.AppImage"),
            &roots
        ));
        assert!(is_within_roots(
            Path::new("/run/media/mmcblk0p1/Games"),
            &roots
        ));
        assert!(!is_within_roots(Path::new("/etc/passwd"), &roots));
    }
}
