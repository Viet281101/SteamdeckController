use crate::http_auth::{require_bearer, HttpApiError};
use crate::ws::AppState;
use axum::extract::{Path as AxumPath, State};
use axum::http::HeaderMap;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tokio::fs;
use tokio::process::Command;

#[derive(Debug, Serialize)]
pub struct VpnProfile {
    pub name: String,
    pub active: bool,
}

#[derive(Debug, Serialize)]
pub struct VpnListResponse {
    pub profiles: Vec<VpnProfile>,
    pub active: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ImportVpnRequest {
    pub name: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
pub struct ConnectVpnRequest {
    pub name: String,
}

fn vpn_dir() -> PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
        .unwrap_or_else(|| PathBuf::from("/home/deck/.local/share"));
    base.join("deck-agent").join("vpn")
}

fn sanitize_profile_name(raw: &str) -> Result<String, HttpApiError> {
    let trimmed = raw.trim().trim_end_matches(".ovpn");
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err(HttpApiError::bad_request("invalid profile name length"));
    }
    let valid = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if !valid || trimmed.contains("..") {
        return Err(HttpApiError::bad_request(
            "profile name may only contain letters, numbers, '-', '_', '.'",
        ));
    }
    Ok(trimmed.to_string())
}

async fn run_nmcli(args: &[&str]) -> Result<String, HttpApiError> {
    let output = Command::new("nmcli")
        .args(args)
        .output()
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to execute nmcli: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(HttpApiError::internal(format!("nmcli error: {detail}")));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

async fn query_nmcli_vpns() -> Result<Vec<VpnProfile>, HttpApiError> {
    let out = run_nmcli(&["-t", "-f", "NAME,TYPE,STATE", "connection", "show"]).await?;
    let mut profiles = Vec::new();
    for line in out.lines() {
        let mut parts = line.splitn(3, ':');
        let Some(name) = parts.next() else { continue };
        let Some(conn_type) = parts.next() else { continue };
        let state = parts.next().unwrap_or("");
        if conn_type == "vpn" {
            profiles.push(VpnProfile {
                name: name.to_string(),
                active: state == "activated",
            });
        }
    }
    Ok(profiles)
}

pub async fn list_profiles(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

pub async fn import_profile(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<ImportVpnRequest>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let safe_name = sanitize_profile_name(&req.name)?;
    if req.content.trim().is_empty() {
        return Err(HttpApiError::bad_request(".ovpn content cannot be empty"));
    }

    let dir = vpn_dir();
    fs::create_dir_all(&dir)
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to create vpn dir: {e}")))?;

    let file_path = dir.join(format!("{safe_name}.ovpn"));
    fs::write(&file_path, req.content.as_bytes())
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to write .ovpn file: {e}")))?;

    let canonical = fs::canonicalize(&file_path)
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to canonicalize path: {e}")))?;
    let path_str = canonical
        .to_str()
        .ok_or_else(|| HttpApiError::internal("non-utf8 path"))?;

    // Replace existing connection with the same name if present
    let _ = run_nmcli(&["connection", "delete", "id", &safe_name]).await;
    run_nmcli(&["connection", "import", "type", "openvpn", "file", path_str]).await?;

    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

pub async fn connect_profile(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<ConnectVpnRequest>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let safe_name = sanitize_profile_name(&req.name)?;

    let current = query_nmcli_vpns().await?;
    for p in current.iter().filter(|p| p.active && p.name != safe_name) {
        let _ = run_nmcli(&["connection", "down", "id", &p.name]).await;
    }

    run_nmcli(&["connection", "up", "id", &safe_name]).await?;

    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

pub async fn disconnect_vpn(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let current = query_nmcli_vpns().await?;
    for p in current.iter().filter(|p| p.active) {
        run_nmcli(&["connection", "down", "id", &p.name]).await?;
    }

    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

pub async fn delete_profile(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(name): AxumPath<String>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let safe_name = sanitize_profile_name(&name)?;

    let _ = run_nmcli(&["connection", "delete", "id", &safe_name]).await;
    let file_path = vpn_dir().join(format!("{safe_name}.ovpn"));
    if file_path.exists() {
        let _ = fs::remove_file(&file_path).await;
    }

    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_vpn_profile_names() {
        assert_eq!(sanitize_profile_name("vpngate-jp.ovpn").unwrap(), "vpngate-jp");
        assert_eq!(sanitize_profile_name("  my_vpn.1  ").unwrap(), "my_vpn.1");
        assert!(sanitize_profile_name("").is_err());
        assert!(sanitize_profile_name("../evil").is_err());
        assert!(sanitize_profile_name("bad name").is_err());
        assert!(sanitize_profile_name("bad;cmd").is_err());
    }
}
