use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::protocol::ServerMessage;
use crate::core::ws::AppState;
use axum::extract::{Path, State};
use axum::http::HeaderMap;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path as StdPath, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;
use tracing::{info, warn};

const GE_PROTON_RELEASES_API: &str =
    "https://api.github.com/repos/GloriousEggroll/proton-ge-custom/releases?per_page=12";
const GE_PROTON_DOWNLOAD_PREFIX: &str =
    "https://github.com/GloriousEggroll/proton-ge-custom/releases/download/";

#[derive(Debug, Clone, Serialize)]
pub struct InstalledProtonTool {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_at: u64,
    pub is_ge_proton: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProtonReleaseItem {
    pub tag_name: String,
    pub published_at: String,
    pub download_url: String,
    pub size_bytes: u64,
    pub installed: bool,
}

#[derive(Debug, Serialize)]
pub struct ProtonInstalledResponse {
    pub compat_dir: String,
    pub tools: Vec<InstalledProtonTool>,
}

#[derive(Debug, Serialize)]
pub struct ProtonReleasesResponse {
    pub releases: Vec<ProtonReleaseItem>,
}

#[derive(Debug, Deserialize)]
pub struct InstallProtonRequest {
    pub tag_name: String,
    pub download_url: String,
}

#[derive(Debug, Serialize)]
pub struct ProtonTaskStartedResponse {
    pub task_id: String,
    pub tag_name: String,
}

#[derive(Debug, Serialize)]
pub struct DeleteProtonResponse {
    pub removed: bool,
    pub name: String,
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/home/deck"))
}

fn compat_tools_dir() -> PathBuf {
    let home = home_dir();
    let steam_root = home.join(".steam/root");
    if steam_root.exists() {
        steam_root.join("compatibilitytools.d")
    } else {
        home.join(".local/share/Steam/compatibilitytools.d")
    }
}

fn is_safe_tool_name(name: &str) -> bool {
    let trimmed = name.trim();
    !trimmed.is_empty()
        && trimmed.len() <= 128
        && !trimmed.contains('/')
        && !trimmed.contains('\\')
        && !trimmed.contains("..")
        && trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b' '))
}

pub fn validate_proton_install_target(tag_name: &str, download_url: &str) -> Result<(), String> {
    if !is_safe_tool_name(tag_name) {
        return Err("invalid GE-Proton release tag name".into());
    }
    let url = download_url.trim();
    if !url.starts_with(GE_PROTON_DOWNLOAD_PREFIX) || !url.ends_with(".tar.gz") {
        return Err(
            "download_url must be an official GloriousEggroll/proton-ge-custom .tar.gz release"
                .into(),
        );
    }
    Ok(())
}

fn dir_size_shallow_safe(path: &StdPath) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        let Ok(meta) = fs::symlink_metadata(&p) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            total = total.saturating_add(dir_size_shallow_safe(&p));
        } else if meta.is_file() {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

fn scan_installed_tools(compat_dir: &StdPath) -> Vec<InstalledProtonTool> {
    let Ok(entries) = fs::read_dir(compat_dir) else {
        return Vec::new();
    };
    let mut tools = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if !meta.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let modified_at = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let size_bytes = dir_size_shallow_safe(&path);
        let lower = name.to_ascii_lowercase();
        let is_ge_proton = lower.starts_with("ge-proton") || lower.contains("proton-ge");
        tools.push(InstalledProtonTool {
            name,
            path: path.display().to_string(),
            size_bytes,
            modified_at,
            is_ge_proton,
        });
    }
    tools.sort_by(|a, b| {
        b.modified_at
            .cmp(&a.modified_at)
            .then_with(|| a.name.cmp(&b.name))
    });
    tools
}

pub fn parse_github_releases_json(
    raw: &str,
    installed_names: &HashSet<String>,
) -> Vec<ProtonReleaseItem> {
    let Ok(arr) = serde_json::from_str::<Vec<serde_json::Value>>(raw) else {
        return Vec::new();
    };
    let mut releases = Vec::new();
    for item in arr {
        let Some(tag_name) = item.get("tag_name").and_then(|v| v.as_str()) else {
            continue;
        };
        let published_at = item
            .get("published_at")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let Some(assets) = item.get("assets").and_then(|v| v.as_array()) else {
            continue;
        };
        let tarball = assets.iter().find(|a| {
            a.get("name")
                .and_then(|n| n.as_str())
                .map(|n| n.ends_with(".tar.gz"))
                .unwrap_or(false)
        });
        let Some(asset) = tarball else {
            continue;
        };
        let Some(download_url) = asset.get("browser_download_url").and_then(|v| v.as_str()) else {
            continue;
        };
        let size_bytes = asset.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        let installed = installed_names.contains(tag_name);
        releases.push(ProtonReleaseItem {
            tag_name: tag_name.to_string(),
            published_at,
            download_url: download_url.to_string(),
            size_bytes,
            installed,
        });
    }
    releases
}

pub async fn list_installed_proton(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<ProtonInstalledResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let resp = tokio::task::spawn_blocking(|| {
        let dir = compat_tools_dir();
        let tools = scan_installed_tools(&dir);
        ProtonInstalledResponse {
            compat_dir: dir.display().to_string(),
            tools,
        }
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("failed to scan compatibilitytools.d: {e}")))?;

    Ok(Json(resp))
}

pub async fn list_ge_proton_releases(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<ProtonReleasesResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let releases = tokio::task::spawn_blocking(|| -> Result<Vec<ProtonReleaseItem>, String> {
        let out = Command::new("curl")
            .args([
                "-fsSL",
                "--max-time",
                "15",
                "-H",
                "Accept: application/vnd.github+json",
                "-H",
                "User-Agent: deck-agent/0.1.0",
                GE_PROTON_RELEASES_API,
            ])
            .output()
            .map_err(|e| format!("failed to run curl: {e}"))?;

        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(if stderr.is_empty() {
                "GitHub API request failed".into()
            } else {
                stderr
            });
        }

        let body = String::from_utf8_lossy(&out.stdout);
        let dir = compat_tools_dir();
        let installed: HashSet<String> = scan_installed_tools(&dir)
            .into_iter()
            .map(|t| t.name)
            .collect();
        Ok(parse_github_releases_json(&body, &installed))
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("release fetch task failed: {e}")))?
    .map_err(HttpApiError::internal)?;

    Ok(Json(ProtonReleasesResponse { releases }))
}

pub async fn install_ge_proton(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<InstallProtonRequest>,
) -> Result<Json<ProtonTaskStartedResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    validate_proton_install_target(&req.tag_name, &req.download_url)
        .map_err(HttpApiError::bad_request)?;

    let tag = req.tag_name.trim().to_string();
    let url = req.download_url.trim().to_string();
    let task_id = format!("proton-install-{tag}");
    let task_id_bg = task_id.clone();
    let tag_bg = tag.clone();
    let state_bg = state.clone();

    tokio::spawn(async move {
        let _ = state_bg.events.send(ServerMessage::TaskProgress {
            task_id: task_id_bg.clone(),
            kind: "proton".into(),
            action: "install".into(),
            target: tag_bg.clone(),
            status: "running".into(),
            message: format!("Downloading {tag_bg} from GitHub..."),
        });

        let result = tokio::task::spawn_blocking(move || -> Result<(), String> {
            let compat_dir = compat_tools_dir();
            fs::create_dir_all(&compat_dir)
                .map_err(|e| format!("failed to create {}: {e}", compat_dir.display()))?;

            let tmp_tar = std::env::temp_dir().join(format!("deck-agent-{tag_bg}.tar.gz"));
            let dl = Command::new("curl")
                .args([
                    "-fSL",
                    "--max-time",
                    "600",
                    "-o",
                    &tmp_tar.display().to_string(),
                    &url,
                ])
                .output()
                .map_err(|e| format!("failed to execute curl: {e}"))?;

            if !dl.status.success() {
                let _ = fs::remove_file(&tmp_tar);
                let stderr = String::from_utf8_lossy(&dl.stderr).trim().to_string();
                return Err(format!("download failed: {stderr}"));
            }

            let extract = Command::new("tar")
                .args(["-xzf"])
                .arg(&tmp_tar)
                .arg("-C")
                .arg(&compat_dir)
                .output()
                .map_err(|e| format!("failed to execute tar: {e}"))?;

            let _ = fs::remove_file(&tmp_tar);

            if !extract.status.success() {
                let stderr = String::from_utf8_lossy(&extract.stderr).trim().to_string();
                return Err(format!("extraction failed: {stderr}"));
            }

            Ok(())
        })
        .await;

        match result {
            Ok(Ok(())) => {
                info!("installed GE-Proton release {tag}");
                state_bg.audit_log.lock().await.record(
                    "info",
                    "maintenance",
                    "proton_ge_installed",
                    None,
                    format!("Installed {tag} into compatibilitytools.d"),
                );
                let _ = state_bg.events.send(ServerMessage::TaskProgress {
                    task_id: task_id_bg,
                    kind: "proton".into(),
                    action: "install".into(),
                    target: tag.clone(),
                    status: "done".into(),
                    message: format!(
                        "Installed {tag}. Restart Steam to select it in game Compatibility settings."
                    ),
                });
            }
            Ok(Err(err)) => {
                warn!("GE-Proton install failed for {tag}: {err}");
                let _ = state_bg.events.send(ServerMessage::TaskProgress {
                    task_id: task_id_bg,
                    kind: "proton".into(),
                    action: "install".into(),
                    target: tag.clone(),
                    status: "error".into(),
                    message: format!("Failed to install {tag}: {err}"),
                });
            }
            Err(e) => {
                warn!("GE-Proton install worker panicked: {e}");
                let _ = state_bg.events.send(ServerMessage::TaskProgress {
                    task_id: task_id_bg,
                    kind: "proton".into(),
                    action: "install".into(),
                    target: tag,
                    status: "error".into(),
                    message: format!("Install worker error: {e}"),
                });
            }
        }
    });

    Ok(Json(ProtonTaskStartedResponse {
        task_id,
        tag_name: req.tag_name,
    }))
}

pub async fn delete_proton_tool(
    headers: HeaderMap,
    Path(name): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<DeleteProtonResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_safe_tool_name(&name) {
        return Err(HttpApiError::bad_request("invalid compatibility tool name"));
    }

    let name_clone = name.clone();
    tokio::task::spawn_blocking(move || -> Result<(), HttpApiError> {
        let compat_dir = compat_tools_dir();
        let canonical_root = fs::canonicalize(&compat_dir)
            .map_err(|_| HttpApiError::not_found("compatibilitytools.d not found"))?;
        let target = compat_dir.join(&name_clone);
        let canonical_target = fs::canonicalize(&target)
            .map_err(|_| HttpApiError::not_found(format!("tool '{name_clone}' not found")))?;

        if canonical_target.parent() != Some(canonical_root.as_path()) {
            return Err(HttpApiError::forbidden("invalid compatibility tool path"));
        }
        fs::remove_dir_all(&canonical_target)
            .map_err(|e| HttpApiError::internal(format!("failed to remove tool: {e}")))?;
        Ok(())
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("delete task failed: {e}")))??;

    state.audit_log.lock().await.record(
        "warning",
        "maintenance",
        "proton_ge_removed",
        None,
        format!("Removed compatibility tool '{name}'"),
    );

    Ok(Json(DeleteProtonResponse {
        removed: true,
        name,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_official_ge_proton_urls() {
        assert!(validate_proton_install_target(
            "GE-Proton9-25",
            "https://github.com/GloriousEggroll/proton-ge-custom/releases/download/GE-Proton9-25/GE-Proton9-25.tar.gz"
        )
        .is_ok());
        assert!(validate_proton_install_target(
            "../evil",
            "https://github.com/GloriousEggroll/proton-ge-custom/releases/download/GE-Proton9-25/GE-Proton9-25.tar.gz"
        )
        .is_err());
        assert!(validate_proton_install_target(
            "GE-Proton9-25",
            "https://evil.example.com/GE-Proton9-25.tar.gz"
        )
        .is_err());
    }

    #[test]
    fn parses_github_releases_json() {
        let sample = r#"[
          {
            "tag_name": "GE-Proton9-25",
            "published_at": "2026-01-10T12:00:00Z",
            "assets": [
              {
                "name": "GE-Proton9-25.sha512sum",
                "size": 100,
                "browser_download_url": "https://github.com/GloriousEggroll/proton-ge-custom/releases/download/GE-Proton9-25/GE-Proton9-25.sha512sum"
              },
              {
                "name": "GE-Proton9-25.tar.gz",
                "size": 450000000,
                "browser_download_url": "https://github.com/GloriousEggroll/proton-ge-custom/releases/download/GE-Proton9-25/GE-Proton9-25.tar.gz"
              }
            ]
          }
        ]"#;
        let mut installed = HashSet::new();
        installed.insert("GE-Proton9-25".to_string());
        let parsed = parse_github_releases_json(sample, &installed);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].tag_name, "GE-Proton9-25");
        assert_eq!(parsed[0].size_bytes, 450_000_000);
        assert!(parsed[0].installed);
    }
}
