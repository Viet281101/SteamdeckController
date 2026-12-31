use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::protocol::ServerMessage;
use crate::core::ws::AppState;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::process::Stdio;
use std::sync::atomic::{AtomicU64, Ordering};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::broadcast;
use tracing::warn;

static TASK_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FlatpakApp {
    pub app_id: String,
    pub name: String,
    pub version: String,
    pub branch: String,
    pub installation: String,
    pub has_update: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct FlatpakSearchResult {
    pub app_id: String,
    pub name: String,
    pub description: String,
    pub version: String,
    pub branch: String,
}

#[derive(Debug, Serialize)]
pub struct FlatpakInstalledResponse {
    pub apps: Vec<FlatpakApp>,
}

#[derive(Debug, Serialize)]
pub struct FlatpakSearchResponse {
    pub results: Vec<FlatpakSearchResult>,
}

#[derive(Debug, Deserialize)]
pub struct SearchQuery {
    pub q: String,
}

#[derive(Debug, Deserialize)]
pub struct FlatpakAppRequest {
    pub app_id: String,
}

#[derive(Debug, Deserialize)]
pub struct FlatpakUpdateRequest {
    pub app_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct FlatpakTaskStarted {
    pub task_id: String,
    pub action: String,
    pub target: String,
    pub status: String,
}

fn next_task_id() -> String {
    let n = TASK_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("flatpak-{n}")
}

fn validate_app_id(raw: &str) -> Result<String, HttpApiError> {
    let trimmed = raw.trim();
    if trimmed.len() < 3 || trimmed.len() > 128 {
        return Err(HttpApiError::bad_request("invalid Flatpak app_id length"));
    }
    if trimmed.starts_with('-') || trimmed.starts_with('.') || trimmed.contains("..") {
        return Err(HttpApiError::bad_request("invalid Flatpak app_id format"));
    }
    if !trimmed.contains('.') {
        return Err(HttpApiError::bad_request(
            "Flatpak app_id must use reverse-DNS format (e.g. dev.vencord.Vesktop)",
        ));
    }
    let valid = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_');
    if !valid {
        return Err(HttpApiError::bad_request(
            "Flatpak app_id contains disallowed characters",
        ));
    }
    Ok(trimmed.to_string())
}

fn validate_search_query(raw: &str) -> Result<String, HttpApiError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 80 {
        return Err(HttpApiError::bad_request(
            "search query must be between 1 and 80 characters",
        ));
    }
    if trimmed.starts_with('-') {
        return Err(HttpApiError::bad_request(
            "search query cannot start with '-'",
        ));
    }
    Ok(trimmed.to_string())
}

fn parse_updates_output(stdout: &str) -> HashSet<String> {
    stdout
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && line.contains('.'))
        .map(ToString::to_string)
        .collect()
}

fn parse_installed_output(stdout: &str, updates: &HashSet<String>) -> Vec<FlatpakApp> {
    let mut apps = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 2 {
            continue;
        }
        let app_id = cols[0].trim().to_string();
        if app_id.is_empty() {
            continue;
        }
        let name = cols[1].trim().to_string();
        let version = cols.get(2).copied().unwrap_or("").trim().to_string();
        let branch = cols.get(3).copied().unwrap_or("").trim().to_string();
        let installation = cols.get(4).copied().unwrap_or("user").trim().to_string();
        let has_update = updates.contains(&app_id);
        apps.push(FlatpakApp {
            app_id,
            name: if name.is_empty() {
                cols[0].trim().to_string()
            } else {
                name
            },
            version,
            branch,
            installation,
            has_update,
        });
    }
    apps.sort_by(|a, b| {
        b.has_update
            .cmp(&a.has_update)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    apps
}

fn parse_search_output(stdout: &str) -> Vec<FlatpakSearchResult> {
    let mut results = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("no matches found") {
            continue;
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 2 {
            continue;
        }
        let app_id = cols[0].trim().to_string();
        if app_id.is_empty() || !app_id.contains('.') {
            continue;
        }
        results.push(FlatpakSearchResult {
            app_id,
            name: cols[1].trim().to_string(),
            description: cols.get(2).copied().unwrap_or("").trim().to_string(),
            version: cols.get(3).copied().unwrap_or("").trim().to_string(),
            branch: cols.get(4).copied().unwrap_or("").trim().to_string(),
        });
        if results.len() >= 25 {
            break;
        }
    }
    results
}

fn emit_progress(
    events: &broadcast::Sender<ServerMessage>,
    task_id: &str,
    action: &str,
    target: &str,
    status: &str,
    message: impl Into<String>,
) {
    let _ = events.send(ServerMessage::TaskProgress {
        task_id: task_id.to_string(),
        kind: "flatpak".to_string(),
        action: action.to_string(),
        target: target.to_string(),
        status: status.to_string(),
        message: message.into(),
    });
}

fn spawn_flatpak_task(
    events: broadcast::Sender<ServerMessage>,
    task_id: String,
    action: String,
    target: String,
    args: Vec<String>,
) {
    tokio::spawn(async move {
        emit_progress(
            &events,
            &task_id,
            &action,
            &target,
            "running",
            format!("Starting flatpak {action} for {target}..."),
        );

        let child_res = Command::new("flatpak")
            .args(&args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn();

        let mut child = match child_res {
            Ok(c) => c,
            Err(err) => {
                emit_progress(
                    &events,
                    &task_id,
                    &action,
                    &target,
                    "error",
                    format!("Failed to execute flatpak: {err}"),
                );
                return;
            }
        };

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let events_out = events.clone();
        let task_out = task_id.clone();
        let action_out = action.clone();
        let target_out = target.clone();
        let out_handle = tokio::spawn(async move {
            let mut last_line = String::new();
            if let Some(out) = stdout {
                let mut lines = BufReader::new(out).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let clean = line.trim();
                    if !clean.is_empty() {
                        last_line = clean.to_string();
                        emit_progress(
                            &events_out,
                            &task_out,
                            &action_out,
                            &target_out,
                            "running",
                            clean,
                        );
                    }
                }
            }
            last_line
        });

        let events_err = events.clone();
        let task_err = task_id.clone();
        let action_err = action.clone();
        let target_err = target.clone();
        let err_handle = tokio::spawn(async move {
            let mut last_err = String::new();
            if let Some(err) = stderr {
                let mut lines = BufReader::new(err).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let clean = line.trim();
                    if !clean.is_empty() {
                        last_err = clean.to_string();
                        emit_progress(
                            &events_err,
                            &task_err,
                            &action_err,
                            &target_err,
                            "running",
                            clean,
                        );
                    }
                }
            }
            last_err
        });

        let status = child.wait().await;
        let last_out = out_handle.await.unwrap_or_default();
        let last_err = err_handle.await.unwrap_or_default();

        match status {
            Ok(exit) if exit.success() => {
                emit_progress(
                    &events,
                    &task_id,
                    &action,
                    &target,
                    "done",
                    format!("Completed flatpak {action} for {target}"),
                );
            }
            Ok(exit) => {
                let detail = if !last_err.is_empty() {
                    last_err
                } else if !last_out.is_empty() {
                    last_out
                } else {
                    format!("flatpak exited with status {exit}")
                };
                warn!("flatpak {action} {target} failed: {detail}");
                emit_progress(&events, &task_id, &action, &target, "error", detail);
            }
            Err(err) => {
                emit_progress(
                    &events,
                    &task_id,
                    &action,
                    &target,
                    "error",
                    format!("flatpak process wait failed: {err}"),
                );
            }
        }
    });
}

pub async fn list_installed(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<FlatpakInstalledResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let list_fut = Command::new("flatpak")
        .args([
            "list",
            "--app",
            "--columns=application,name,version,branch,installation",
        ])
        .output();

    let updates_fut = Command::new("flatpak")
        .args(["remote-ls", "--updates", "--app", "--columns=application"])
        .output();

    let (list_res, updates_res) = tokio::join!(list_fut, updates_fut);

    let output =
        list_res.map_err(|e| HttpApiError::internal(format!("failed to execute flatpak: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(HttpApiError::internal(format!(
            "flatpak list error: {stderr}"
        )));
    }

    let updates = match updates_res {
        Ok(up_out) if up_out.status.success() => {
            parse_updates_output(&String::from_utf8_lossy(&up_out.stdout))
        }
        _ => HashSet::new(),
    };

    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(Json(FlatpakInstalledResponse {
        apps: parse_installed_output(&stdout, &updates),
    }))
}

pub async fn search_flathub(
    headers: HeaderMap,
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> Result<Json<FlatpakSearchResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let safe_query = validate_search_query(&query.q)?;

    let output = Command::new("flatpak")
        .args([
            "search",
            "--columns=application,name,description,version,branch",
            &safe_query,
        ])
        .output()
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to execute flatpak search: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(HttpApiError::internal(format!(
            "flatpak search error: {stderr}"
        )));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(Json(FlatpakSearchResponse {
        results: parse_search_output(&stdout),
    }))
}

pub async fn install_app(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<FlatpakAppRequest>,
) -> Result<(StatusCode, Json<FlatpakTaskStarted>), HttpApiError> {
    require_bearer(&headers, &state).await?;
    let app_id = validate_app_id(&req.app_id)?;
    let task_id = next_task_id();

    let args = vec![
        "install".to_string(),
        "--user".to_string(),
        "--noninteractive".to_string(),
        "-y".to_string(),
        "flathub".to_string(),
        app_id.clone(),
    ];

    spawn_flatpak_task(
        state.events.clone(),
        task_id.clone(),
        "install".to_string(),
        app_id.clone(),
        args,
    );

    Ok((
        StatusCode::ACCEPTED,
        Json(FlatpakTaskStarted {
            task_id,
            action: "install".to_string(),
            target: app_id,
            status: "started".to_string(),
        }),
    ))
}

pub async fn update_app(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<FlatpakUpdateRequest>,
) -> Result<(StatusCode, Json<FlatpakTaskStarted>), HttpApiError> {
    require_bearer(&headers, &state).await?;
    let mut args = vec![
        "update".to_string(),
        "--noninteractive".to_string(),
        "-y".to_string(),
    ];
    let target = match req.app_id {
        Some(raw) if !raw.trim().is_empty() => {
            let id = validate_app_id(&raw)?;
            args.push(id.clone());
            id
        }
        _ => "all".to_string(),
    };
    let task_id = next_task_id();

    spawn_flatpak_task(
        state.events.clone(),
        task_id.clone(),
        "update".to_string(),
        target.clone(),
        args,
    );

    Ok((
        StatusCode::ACCEPTED,
        Json(FlatpakTaskStarted {
            task_id,
            action: "update".to_string(),
            target,
            status: "started".to_string(),
        }),
    ))
}

pub async fn uninstall_app(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<FlatpakAppRequest>,
) -> Result<(StatusCode, Json<FlatpakTaskStarted>), HttpApiError> {
    require_bearer(&headers, &state).await?;
    let app_id = validate_app_id(&req.app_id)?;
    let task_id = next_task_id();

    let args = vec![
        "uninstall".to_string(),
        "--noninteractive".to_string(),
        "-y".to_string(),
        app_id.clone(),
    ];

    spawn_flatpak_task(
        state.events.clone(),
        task_id.clone(),
        "uninstall".to_string(),
        app_id.clone(),
        args,
    );

    Ok((
        StatusCode::ACCEPTED,
        Json(FlatpakTaskStarted {
            task_id,
            action: "uninstall".to_string(),
            target: app_id,
            status: "started".to_string(),
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_flatpak_app_ids() {
        assert_eq!(
            validate_app_id("dev.vencord.Vesktop").unwrap(),
            "dev.vencord.Vesktop"
        );
        assert_eq!(
            validate_app_id("net.davidotek.pupgui2").unwrap(),
            "net.davidotek.pupgui2"
        );
        assert!(validate_app_id("vesktop").is_err());
        assert!(validate_app_id("-rf").is_err());
        assert!(validate_app_id("bad..id").is_err());
        assert!(validate_app_id("bad;cmd.App").is_err());
    }

    #[test]
    fn parses_flatpak_list_and_search() {
        let updates = parse_updates_output("dev.vencord.Vesktop\n\n");
        let installed = parse_installed_output(
            "dev.vencord.Vesktop\tVesktop\t1.5.5\tstable\tuser\n\
             com.github.tchx84.Flatseal\tFlatseal\t2.3.0\tstable\tsystem\n",
            &updates,
        );
        assert_eq!(installed.len(), 2);
        // Updatable apps sort first
        assert_eq!(installed[0].app_id, "dev.vencord.Vesktop");
        assert!(installed[0].has_update);
        assert_eq!(installed[1].name, "Flatseal");
        assert!(!installed[1].has_update);

        let searched = parse_search_output(
            "No matches found\n\
             dev.vencord.Vesktop\tVesktop\tCustom Discord client\t1.5.5\tstable\n",
        );
        assert_eq!(searched.len(), 1);
        assert_eq!(searched[0].app_id, "dev.vencord.Vesktop");
        assert_eq!(searched[0].description, "Custom Discord client");
    }
}
