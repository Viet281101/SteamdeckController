use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use anyhow::{anyhow, Context, Result};
use axum::extract::{Path as AxumPath, State};
use axum::http::HeaderMap;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum VdfValue {
    Map(Vec<(String, VdfValue)>),
    Str(String),
    Int(u32),
}

#[derive(Debug, Clone)]
pub struct ShortcutSpec {
    pub app_name: String,
    pub exe: String,
    pub start_dir: String,
    pub launch_options: String,
}

#[derive(Debug, Clone)]
pub struct ShortcutsUpdateResult {
    pub users_updated: usize,
    pub backup_paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct NonSteamShortcut {
    pub app_id: String,
    pub app_name: String,
    pub exe: String,
    pub start_dir: String,
    pub launch_options: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NonSteamShortcutItem {
    pub app_id: String,
    pub app_name: String,
    pub exe: String,
    pub start_dir: String,
    pub launch_options: String,
    pub exe_exists: bool,
}

#[derive(Debug, Serialize)]
pub struct ShortcutsListResponse {
    pub shortcuts: Vec<NonSteamShortcutItem>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateShortcutRequest {
    pub app_name: String,
    pub exe: String,
    pub start_dir: String,
    #[serde(default)]
    pub launch_options: String,
}

#[derive(Debug, Serialize)]
pub struct ShortcutMutationResponse {
    pub ok: bool,
    pub app_id: String,
    pub users_updated: usize,
    pub backup_paths: Vec<String>,
    pub shortcuts: Vec<NonSteamShortcutItem>,
}

pub fn steam_root_dir() -> PathBuf {
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/home/deck"));
    home.join(".local/share/Steam")
}

pub fn backups_dir() -> PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
        .unwrap_or_else(|| PathBuf::from("/home/deck/.local/share"));
    base.join("deck-agent").join("backups")
}

/// Discovers numeric Steam userdata directories under `~/.local/share/Steam/userdata/`.
pub fn find_steam_userdata_dirs(steam_root: &Path) -> Vec<(String, PathBuf)> {
    let userdata = steam_root.join("userdata");
    let Ok(entries) = fs::read_dir(&userdata) else {
        return Vec::new();
    };

    let mut dirs = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if name != "0" && !name.is_empty() && name.chars().all(|c| c.is_ascii_digit()) {
            dirs.push((name.to_string(), path));
        }
    }
    dirs.sort_by(|a, b| a.0.cmp(&b.0));
    dirs
}

/// Returns a set of normalized executable paths currently registered in any Steam user's `shortcuts.vdf`.
pub fn list_registered_exes(steam_root: &Path) -> Vec<String> {
    let mut exes = Vec::new();
    for (_, user_dir) in find_steam_userdata_dirs(steam_root) {
        let vdf_path = user_dir.join("config/shortcuts.vdf");
        if let Ok(bytes) = fs::read(&vdf_path) {
            if let Ok(root) = parse_binary_vdf(&bytes) {
                for entry in shortcut_entries(&root) {
                    if let Some(exe) = get_str_field_ci(entry, "Exe") {
                        exes.push(exe.trim_matches('"').to_string());
                    }
                }
            }
        }
    }
    exes
}

/// Returns all Non-Steam shortcut AppIDs (as decimal strings) registered across all Steam users' `shortcuts.vdf`.
pub fn list_registered_shortcut_appids(steam_root: &Path) -> std::collections::HashSet<String> {
    let mut ids = std::collections::HashSet::new();
    for (_, user_dir) in find_steam_userdata_dirs(steam_root) {
        let vdf_path = user_dir.join("config/shortcuts.vdf");
        if let Ok(bytes) = fs::read(&vdf_path) {
            if let Ok(root) = parse_binary_vdf(&bytes) {
                for entry in shortcut_entries(&root) {
                    for (k, v) in entry {
                        if k.eq_ignore_ascii_case("appid") {
                            if let VdfValue::Int(id) = v {
                                ids.insert(id.to_string());
                            }
                        }
                    }
                    if let (Some(exe), Some(name)) = (
                        get_str_field_ci(entry, "Exe"),
                        get_str_field_ci(entry, "AppName"),
                    ) {
                        ids.insert(compute_shortcut_appid(exe, name).to_string());
                    }
                }
            }
        }
    }
    ids
}

/// Lists all Non-Steam shortcuts registered in any Steam user's `shortcuts.vdf`.
pub fn list_non_steam_shortcuts(steam_root: &Path) -> Vec<NonSteamShortcut> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();

    for (_, user_dir) in find_steam_userdata_dirs(steam_root) {
        let vdf_path = user_dir.join("config/shortcuts.vdf");
        let Ok(bytes) = fs::read(&vdf_path) else {
            continue;
        };
        let Ok(root) = parse_binary_vdf(&bytes) else {
            continue;
        };

        for entry in shortcut_entries(&root) {
            let exe_raw = get_str_field_ci(entry, "Exe").unwrap_or("");
            let app_name = get_str_field_ci(entry, "AppName")
                .unwrap_or("")
                .trim()
                .to_string();
            if app_name.is_empty() && exe_raw.is_empty() {
                continue;
            }

            let stored_id = entry.iter().find_map(|(k, v)| {
                if k.eq_ignore_ascii_case("appid") {
                    if let VdfValue::Int(id) = v {
                        return Some(*id);
                    }
                }
                None
            });
            let app_id = stored_id
                .unwrap_or_else(|| compute_shortcut_appid(exe_raw, &app_name))
                .to_string();

            if !seen.insert(app_id.clone()) {
                continue;
            }

            let exe = exe_raw.trim().trim_matches('"').to_string();
            let raw_start = get_str_field_ci(entry, "StartDir")
                .unwrap_or("")
                .trim()
                .trim_matches('"')
                .to_string();
            let start_dir = if !raw_start.is_empty() {
                raw_start
            } else {
                Path::new(&exe)
                    .parent()
                    .map(|p| p.display().to_string())
                    .unwrap_or_default()
            };
            let launch_options = get_str_field_ci(entry, "LaunchOptions")
                .unwrap_or("")
                .to_string();

            out.push(NonSteamShortcut {
                app_id,
                app_name: if app_name.is_empty() {
                    Path::new(&exe)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("Non-Steam App")
                        .to_string()
                } else {
                    app_name
                },
                exe,
                start_dir,
                launch_options,
            });
        }
    }

    out
}

/// Updates `LaunchOptions` for a Non-Steam shortcut matching `app_id` across Steam users' `shortcuts.vdf`.
pub fn update_shortcut_launch_options_for_all_users(
    steam_root: &Path,
    backup_root: &Path,
    app_id: &str,
    launch_options: &str,
) -> Result<ShortcutsUpdateResult> {
    let target_id: u32 = app_id
        .parse()
        .map_err(|_| anyhow!("invalid Non-Steam AppID '{app_id}'"))?;
    let users = find_steam_userdata_dirs(steam_root);
    let mut backup_paths = Vec::new();
    let mut users_updated = 0usize;

    for (steam_id, user_dir) in users {
        let vdf_path = user_dir.join("config/shortcuts.vdf");
        if !vdf_path.is_file() {
            continue;
        }
        let existing = fs::read(&vdf_path)
            .with_context(|| format!("failed to read {}", vdf_path.display()))?;
        if existing.is_empty() {
            continue;
        }
        let mut root = parse_binary_vdf(&existing)
            .with_context(|| format!("failed to parse {}", vdf_path.display()))?;

        let mut modified = false;
        if let VdfValue::Map(root_entries) = &mut root {
            if let Some((_, VdfValue::Map(shortcuts))) = root_entries
                .iter_mut()
                .find(|(k, _)| k.eq_ignore_ascii_case("shortcuts"))
            {
                for (_, val) in shortcuts.iter_mut() {
                    if let VdfValue::Map(fields) = val {
                        let stored = fields.iter().find_map(|(k, v)| {
                            if k.eq_ignore_ascii_case("appid") {
                                if let VdfValue::Int(id) = v {
                                    return Some(*id);
                                }
                            }
                            None
                        });
                        let computed = match (
                            get_str_field_ci(fields, "Exe"),
                            get_str_field_ci(fields, "AppName"),
                        ) {
                            (Some(e), Some(n)) => Some(compute_shortcut_appid(e, n)),
                            _ => None,
                        };
                        if stored == Some(target_id) || computed == Some(target_id) {
                            set_field_ci(
                                fields,
                                "LaunchOptions",
                                VdfValue::Str(launch_options.trim().to_string()),
                            );
                            modified = true;
                        }
                    }
                }
            }
        }

        if modified {
            fs::create_dir_all(backup_root).with_context(|| {
                format!("failed to create backup dir {}", backup_root.display())
            })?;
            let ts = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let backup_path = backup_root.join(format!("shortcuts-{steam_id}-{ts}.vdf"));
            fs::copy(&vdf_path, &backup_path).with_context(|| {
                format!(
                    "failed to backup {} to {}",
                    vdf_path.display(),
                    backup_path.display()
                )
            })?;
            backup_paths.push(backup_path.display().to_string());

            let encoded = serialize_binary_vdf(&root);
            let tmp_path = vdf_path.with_extension("vdf.tmp");
            fs::write(&tmp_path, encoded)
                .with_context(|| format!("failed to write {}", tmp_path.display()))?;
            fs::rename(&tmp_path, &vdf_path)
                .with_context(|| format!("failed to replace {}", vdf_path.display()))?;
            users_updated += 1;
        }
    }

    Ok(ShortcutsUpdateResult {
        users_updated,
        backup_paths,
    })
}

fn expand_tilde_path(raw: &str) -> String {
    let trimmed = raw.trim().trim_matches('"');
    if let Some(rest) = trimmed.strip_prefix("~/") {
        let home = std::env::var("HOME").unwrap_or_else(|_| "/home/deck".to_string());
        format!("{}/{rest}", home.trim_end_matches('/'))
    } else if trimmed == "~" {
        std::env::var("HOME").unwrap_or_else(|_| "/home/deck".to_string())
    } else {
        trimmed.to_string()
    }
}

fn validate_vdf_shortcut_fields(
    app_name: &str,
    exe: &str,
    start_dir: &str,
    launch_options: &str,
) -> Result<()> {
    if app_name.contains('\0')
        || exe.contains('\0')
        || start_dir.contains('\0')
        || launch_options.contains('\0')
    {
        return Err(anyhow!("shortcut fields cannot contain null bytes"));
    }
    if app_name.contains('\n')
        || app_name.contains('\r')
        || exe.contains('\n')
        || exe.contains('\r')
        || start_dir.contains('\n')
        || start_dir.contains('\r')
    {
        return Err(anyhow!("shortcut name and paths cannot contain newlines"));
    }
    Ok(())
}

fn is_shared_launcher_exe(exe: &str) -> bool {
    let base = Path::new(exe.trim_matches('"'))
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    matches!(
        base.as_str(),
        "flatpak" | "env" | "sh" | "bash" | "zsh" | "python" | "python3" | "wine" | "wine64"
    )
}

fn shortcut_matches_appid(fields: &[(String, VdfValue)], target_id: u32) -> bool {
    let stored = fields.iter().find_map(|(k, v)| {
        if k.eq_ignore_ascii_case("appid") {
            if let VdfValue::Int(id) = v {
                return Some(*id);
            }
        }
        None
    });
    let computed = match (
        get_str_field_ci(fields, "Exe"),
        get_str_field_ci(fields, "AppName"),
    ) {
        (Some(e), Some(n)) => Some(compute_shortcut_appid(e, n)),
        _ => None,
    };
    stored == Some(target_id) || computed == Some(target_id)
}

fn backup_and_write_vdf(
    vdf_path: &Path,
    backup_root: &Path,
    steam_id: &str,
    root: &VdfValue,
) -> Result<String> {
    fs::create_dir_all(backup_root)
        .with_context(|| format!("failed to create backup dir {}", backup_root.display()))?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let backup_path = backup_root.join(format!("shortcuts-{steam_id}-{ts}.vdf"));
    fs::copy(vdf_path, &backup_path).with_context(|| {
        format!(
            "failed to backup {} to {}",
            vdf_path.display(),
            backup_path.display()
        )
    })?;

    let encoded = serialize_binary_vdf(root);
    let tmp_path = vdf_path.with_extension("vdf.tmp");
    fs::write(&tmp_path, encoded)
        .with_context(|| format!("failed to write {}", tmp_path.display()))?;
    fs::rename(&tmp_path, vdf_path)
        .with_context(|| format!("failed to replace {}", vdf_path.display()))?;

    Ok(backup_path.display().to_string())
}

/// Updates `AppName`, `Exe`, `StartDir`, and `LaunchOptions` for a Non-Steam shortcut matching `app_id`.
pub fn update_shortcut_for_all_users(
    steam_root: &Path,
    backup_root: &Path,
    app_id: &str,
    spec: &ShortcutSpec,
) -> Result<ShortcutsUpdateResult> {
    let target_id: u32 = app_id
        .parse()
        .map_err(|_| anyhow!("invalid Non-Steam AppID '{app_id}'"))?;
    let clean_name = spec.app_name.trim();
    let clean_exe = expand_tilde_path(&spec.exe);
    if clean_name.is_empty() {
        return Err(anyhow!("shortcut name cannot be empty"));
    }
    if clean_exe.is_empty() {
        return Err(anyhow!("shortcut executable path cannot be empty"));
    }
    let clean_start = expand_tilde_path(&spec.start_dir);
    let clean_opts = spec.launch_options.trim();
    validate_vdf_shortcut_fields(clean_name, &clean_exe, &clean_start, clean_opts)?;
    let effective_start = if clean_start.is_empty() {
        Path::new(&clean_exe)
            .parent()
            .map(|p| p.display().to_string())
            .unwrap_or_default()
    } else {
        clean_start
    };
    let quoted_exe = format!("\"{clean_exe}\"");
    let quoted_dir = format!("\"{effective_start}\"");

    let users = find_steam_userdata_dirs(steam_root);
    let mut backup_paths = Vec::new();
    let mut users_updated = 0usize;

    for (steam_id, user_dir) in users {
        let vdf_path = user_dir.join("config/shortcuts.vdf");
        if !vdf_path.is_file() {
            continue;
        }
        let existing = fs::read(&vdf_path)
            .with_context(|| format!("failed to read {}", vdf_path.display()))?;
        if existing.is_empty() {
            continue;
        }
        let mut root = parse_binary_vdf(&existing)
            .with_context(|| format!("failed to parse {}", vdf_path.display()))?;

        let mut modified = false;
        if let VdfValue::Map(root_entries) = &mut root {
            if let Some((_, VdfValue::Map(shortcuts))) = root_entries
                .iter_mut()
                .find(|(k, _)| k.eq_ignore_ascii_case("shortcuts"))
            {
                for (_, val) in shortcuts.iter_mut() {
                    if let VdfValue::Map(fields) = val {
                        if shortcut_matches_appid(fields, target_id) {
                            set_field_ci(fields, "AppName", VdfValue::Str(clean_name.to_string()));
                            set_field_ci(fields, "Exe", VdfValue::Str(quoted_exe.clone()));
                            set_field_ci(fields, "StartDir", VdfValue::Str(quoted_dir.clone()));
                            set_field_ci(
                                fields,
                                "LaunchOptions",
                                VdfValue::Str(spec.launch_options.trim().to_string()),
                            );
                            modified = true;
                        }
                    }
                }
            }
        }

        if modified {
            let backup = backup_and_write_vdf(&vdf_path, backup_root, &steam_id, &root)?;
            backup_paths.push(backup);
            users_updated += 1;
        }
    }

    Ok(ShortcutsUpdateResult {
        users_updated,
        backup_paths,
    })
}

/// Removes a Non-Steam shortcut matching `app_id` from every Steam user's `shortcuts.vdf`,
/// re-indexing remaining entries and creating a timestamped backup first.
pub fn delete_shortcut_for_all_users(
    steam_root: &Path,
    backup_root: &Path,
    app_id: &str,
) -> Result<ShortcutsUpdateResult> {
    let target_id: u32 = app_id
        .parse()
        .map_err(|_| anyhow!("invalid Non-Steam AppID '{app_id}'"))?;
    let users = find_steam_userdata_dirs(steam_root);
    let mut backup_paths = Vec::new();
    let mut users_updated = 0usize;

    for (steam_id, user_dir) in users {
        let vdf_path = user_dir.join("config/shortcuts.vdf");
        if !vdf_path.is_file() {
            continue;
        }
        let existing = fs::read(&vdf_path)
            .with_context(|| format!("failed to read {}", vdf_path.display()))?;
        if existing.is_empty() {
            continue;
        }
        let mut root = parse_binary_vdf(&existing)
            .with_context(|| format!("failed to parse {}", vdf_path.display()))?;

        let mut modified = false;
        if let VdfValue::Map(root_entries) = &mut root {
            if let Some((_, VdfValue::Map(shortcuts))) = root_entries
                .iter_mut()
                .find(|(k, _)| k.eq_ignore_ascii_case("shortcuts"))
            {
                let orig_len = shortcuts.len();
                shortcuts.retain(|(_, val)| match val {
                    VdfValue::Map(fields) => !shortcut_matches_appid(fields, target_id),
                    _ => true,
                });
                if shortcuts.len() != orig_len {
                    for (idx, (key, _)) in shortcuts.iter_mut().enumerate() {
                        *key = idx.to_string();
                    }
                    modified = true;
                }
            }
        }

        if modified {
            let backup = backup_and_write_vdf(&vdf_path, backup_root, &steam_id, &root)?;
            backup_paths.push(backup);
            users_updated += 1;
        }
    }

    Ok(ShortcutsUpdateResult {
        users_updated,
        backup_paths,
    })
}

fn collect_shortcut_items(steam_root: &Path) -> Vec<NonSteamShortcutItem> {
    let mut items: Vec<NonSteamShortcutItem> = list_non_steam_shortcuts(steam_root)
        .into_iter()
        .map(|s| {
            let exe_exists = !s.exe.is_empty() && Path::new(&s.exe).exists();
            NonSteamShortcutItem {
                app_id: s.app_id,
                app_name: s.app_name,
                exe: s.exe,
                start_dir: s.start_dir,
                launch_options: s.launch_options,
                exe_exists,
            }
        })
        .collect();
    items.sort_by_key(|s| s.app_name.to_lowercase());
    items
}

pub async fn list_shortcuts_handler(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<ShortcutsListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let shortcuts = tokio::task::spawn_blocking(|| collect_shortcut_items(&steam_root_dir()))
        .await
        .map_err(|e| HttpApiError::internal(format!("shortcuts scan task failed: {e}")))?;
    Ok(Json(ShortcutsListResponse { shortcuts }))
}

pub async fn create_shortcut_handler(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<UpdateShortcutRequest>,
) -> Result<Json<ShortcutMutationResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let clean_name = req.app_name.trim().to_string();
    let clean_exe = expand_tilde_path(&req.exe);
    if clean_name.is_empty() {
        return Err(HttpApiError::bad_request("shortcut name cannot be empty"));
    }
    if clean_exe.is_empty() {
        return Err(HttpApiError::bad_request(
            "shortcut executable path cannot be empty",
        ));
    }
    let clean_start = expand_tilde_path(&req.start_dir);
    let clean_opts = req.launch_options.trim().to_string();
    if let Err(e) = validate_vdf_shortcut_fields(&clean_name, &clean_exe, &clean_start, &clean_opts)
    {
        return Err(HttpApiError::bad_request(e.to_string()));
    }
    let effective_start = if clean_start.is_empty() {
        Path::new(&clean_exe)
            .parent()
            .map(|p| p.display().to_string())
            .unwrap_or_default()
    } else {
        clean_start
    };

    let (app_id, res, shortcuts) = tokio::task::spawn_blocking(move || -> Result<_> {
        let root = steam_root_dir();
        let spec = ShortcutSpec {
            app_name: clean_name.clone(),
            exe: clean_exe.clone(),
            start_dir: effective_start,
            launch_options: clean_opts,
        };
        let res = upsert_shortcut_for_all_users(&root, &backups_dir(), &spec)?;
        let quoted_exe = format!("\"{clean_exe}\"");
        let app_id = compute_shortcut_appid(&quoted_exe, &clean_name).to_string();
        let shortcuts = collect_shortcut_items(&root);
        Ok((app_id, res, shortcuts))
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("create shortcut task failed: {e}")))?
    .map_err(|e| HttpApiError::bad_request(e.to_string()))?;

    Ok(Json(ShortcutMutationResponse {
        ok: true,
        app_id,
        users_updated: res.users_updated,
        backup_paths: res.backup_paths,
        shortcuts,
    }))
}

pub async fn update_shortcut_handler(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
    Json(req): Json<UpdateShortcutRequest>,
) -> Result<Json<ShortcutMutationResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if app_id.parse::<u32>().is_err() {
        return Err(HttpApiError::bad_request("invalid Non-Steam AppID"));
    }

    let app_id_clone = app_id.clone();
    let (res, shortcuts) = tokio::task::spawn_blocking(move || -> Result<_> {
        let root = steam_root_dir();
        let spec = ShortcutSpec {
            app_name: req.app_name,
            exe: req.exe,
            start_dir: req.start_dir,
            launch_options: req.launch_options,
        };
        let res = update_shortcut_for_all_users(&root, &backups_dir(), &app_id_clone, &spec)?;
        if res.users_updated == 0 {
            return Err(anyhow!("shortcut AppID {app_id_clone} not found"));
        }
        let shortcuts = collect_shortcut_items(&root);
        Ok((res, shortcuts))
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("update shortcut task failed: {e}")))?
    .map_err(|e| HttpApiError::bad_request(e.to_string()))?;

    Ok(Json(ShortcutMutationResponse {
        ok: true,
        app_id,
        users_updated: res.users_updated,
        backup_paths: res.backup_paths,
        shortcuts,
    }))
}

pub async fn delete_shortcut_handler(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
) -> Result<Json<ShortcutMutationResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if app_id.parse::<u32>().is_err() {
        return Err(HttpApiError::bad_request("invalid Non-Steam AppID"));
    }

    let app_id_clone = app_id.clone();
    let (res, shortcuts) = tokio::task::spawn_blocking(move || -> Result<_> {
        let root = steam_root_dir();
        let res = delete_shortcut_for_all_users(&root, &backups_dir(), &app_id_clone)?;
        if res.users_updated == 0 {
            return Err(anyhow!("shortcut AppID {app_id_clone} not found"));
        }
        let shortcuts = collect_shortcut_items(&root);
        Ok((res, shortcuts))
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("delete shortcut task failed: {e}")))?
    .map_err(|e| HttpApiError::bad_request(e.to_string()))?;

    Ok(Json(ShortcutMutationResponse {
        ok: true,
        app_id,
        users_updated: res.users_updated,
        backup_paths: res.backup_paths,
        shortcuts,
    }))
}

/// Upserts a Non-Steam shortcut into every Steam user's `shortcuts.vdf`, creating a timestamped backup first.
pub fn upsert_shortcut_for_all_users(
    steam_root: &Path,
    backup_root: &Path,
    spec: &ShortcutSpec,
) -> Result<ShortcutsUpdateResult> {
    let users = find_steam_userdata_dirs(steam_root);
    let mut backup_paths = Vec::new();
    let mut users_updated = 0;

    for (steam_id, user_dir) in users {
        let config_dir = user_dir.join("config");
        fs::create_dir_all(&config_dir)
            .with_context(|| format!("failed to create {}", config_dir.display()))?;
        let vdf_path = config_dir.join("shortcuts.vdf");

        if let Some(backup) = upsert_shortcut_file(&vdf_path, backup_root, &steam_id, spec)? {
            backup_paths.push(backup.display().to_string());
        }
        users_updated += 1;
    }

    Ok(ShortcutsUpdateResult {
        users_updated,
        backup_paths,
    })
}

pub fn upsert_shortcut_file(
    vdf_path: &Path,
    backup_root: &Path,
    steam_id: &str,
    spec: &ShortcutSpec,
) -> Result<Option<PathBuf>> {
    let mut root = if vdf_path.exists() {
        let existing =
            fs::read(vdf_path).with_context(|| format!("failed to read {}", vdf_path.display()))?;
        if existing.is_empty() {
            empty_shortcuts_root()
        } else {
            parse_binary_vdf(&existing)
                .with_context(|| format!("failed to parse {}", vdf_path.display()))?
        }
    } else {
        empty_shortcuts_root()
    };

    let backup_path = if vdf_path.exists() {
        fs::create_dir_all(backup_root)
            .with_context(|| format!("failed to create backup dir {}", backup_root.display()))?;
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let dst = backup_root.join(format!("shortcuts-{steam_id}-{ts}.vdf"));
        fs::copy(vdf_path, &dst)
            .with_context(|| format!("failed to backup shortcuts.vdf to {}", dst.display()))?;
        Some(dst)
    } else {
        None
    };

    upsert_shortcut_in_vdf(&mut root, spec);

    let encoded = serialize_binary_vdf(&root);
    let tmp_path = vdf_path.with_extension("vdf.tmp");
    fs::write(&tmp_path, &encoded)
        .with_context(|| format!("failed to write temp shortcuts file {}", tmp_path.display()))?;
    fs::rename(&tmp_path, vdf_path)
        .with_context(|| format!("failed to atomically replace {}", vdf_path.display()))?;

    Ok(backup_path)
}

pub fn empty_shortcuts_root() -> VdfValue {
    VdfValue::Map(vec![("shortcuts".to_string(), VdfValue::Map(Vec::new()))])
}

pub fn upsert_shortcut_in_vdf(root: &mut VdfValue, spec: &ShortcutSpec) {
    let VdfValue::Map(root_entries) = root else {
        *root = empty_shortcuts_root();
        upsert_shortcut_in_vdf(root, spec);
        return;
    };

    let shortcuts_pos = root_entries
        .iter()
        .position(|(k, _)| k.eq_ignore_ascii_case("shortcuts"));

    let shortcuts_map = match shortcuts_pos {
        Some(idx) => {
            if !matches!(root_entries[idx].1, VdfValue::Map(_)) {
                root_entries[idx].1 = VdfValue::Map(Vec::new());
            }
            match &mut root_entries[idx].1 {
                VdfValue::Map(m) => m,
                _ => unreachable!(),
            }
        }
        None => {
            root_entries.push(("shortcuts".to_string(), VdfValue::Map(Vec::new())));
            let Some((_, VdfValue::Map(m))) = root_entries.last_mut() else {
                return;
            };
            m
        }
    };

    let quoted_exe = format!("\"{}\"", spec.exe.trim_matches('"'));
    let quoted_dir = format!("\"{}\"", spec.start_dir.trim_matches('"'));
    let appid = compute_shortcut_appid(&quoted_exe, &spec.app_name);

    // Update existing entry if matching Exe path (for shared launchers like /usr/bin/flatpak,
    // also require AppName to match so distinct Flatpak apps do not overwrite each other).
    let shared_launcher = is_shared_launcher_exe(&spec.exe);
    for (_, val) in shortcuts_map.iter_mut() {
        if let VdfValue::Map(fields) = val {
            let same_exe = get_str_field_ci(fields, "Exe")
                .map(|e| e.trim_matches('"') == spec.exe.trim_matches('"'))
                .unwrap_or(false);
            let same_name = get_str_field_ci(fields, "AppName")
                .map(|n| n.eq_ignore_ascii_case(&spec.app_name))
                .unwrap_or(false);
            if same_exe && (!shared_launcher || same_name) {
                set_field_ci(fields, "AppName", VdfValue::Str(spec.app_name.clone()));
                set_field_ci(fields, "Exe", VdfValue::Str(quoted_exe));
                set_field_ci(fields, "StartDir", VdfValue::Str(quoted_dir));
                set_field_ci(
                    fields,
                    "LaunchOptions",
                    VdfValue::Str(spec.launch_options.clone()),
                );
                return;
            }
        }
    }

    let next_index = shortcuts_map.len().to_string();
    let new_entry = VdfValue::Map(vec![
        ("appid".to_string(), VdfValue::Int(appid)),
        ("AppName".to_string(), VdfValue::Str(spec.app_name.clone())),
        ("Exe".to_string(), VdfValue::Str(quoted_exe)),
        ("StartDir".to_string(), VdfValue::Str(quoted_dir)),
        ("icon".to_string(), VdfValue::Str(String::new())),
        ("ShortcutPath".to_string(), VdfValue::Str(String::new())),
        (
            "LaunchOptions".to_string(),
            VdfValue::Str(spec.launch_options.clone()),
        ),
        ("IsHidden".to_string(), VdfValue::Int(0)),
        ("AllowDesktopConfig".to_string(), VdfValue::Int(1)),
        ("AllowOverlay".to_string(), VdfValue::Int(1)),
        ("OpenVR".to_string(), VdfValue::Int(0)),
        ("Devkit".to_string(), VdfValue::Int(0)),
        ("DevkitGameID".to_string(), VdfValue::Str(String::new())),
        ("DevkitOverrideAppID".to_string(), VdfValue::Int(0)),
        ("LastPlayTime".to_string(), VdfValue::Int(0)),
        ("FlatpakAppID".to_string(), VdfValue::Str(String::new())),
        ("tags".to_string(), VdfValue::Map(Vec::new())),
    ]);
    shortcuts_map.push((next_index, new_entry));
}

fn shortcut_entries(root: &VdfValue) -> Vec<&[(String, VdfValue)]> {
    let VdfValue::Map(root_entries) = root else {
        return Vec::new();
    };
    let Some((_, VdfValue::Map(shortcuts))) = root_entries
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("shortcuts"))
    else {
        return Vec::new();
    };
    shortcuts
        .iter()
        .filter_map(|(_, v)| match v {
            VdfValue::Map(fields) => Some(fields.as_slice()),
            _ => None,
        })
        .collect()
}

fn get_str_field_ci<'a>(fields: &'a [(String, VdfValue)], key: &str) -> Option<&'a str> {
    fields.iter().find_map(|(k, v)| {
        if k.eq_ignore_ascii_case(key) {
            if let VdfValue::Str(s) = v {
                return Some(s.as_str());
            }
        }
        None
    })
}

fn set_field_ci(fields: &mut Vec<(String, VdfValue)>, key: &str, value: VdfValue) {
    if let Some((_, existing)) = fields.iter_mut().find(|(k, _)| k.eq_ignore_ascii_case(key)) {
        *existing = value;
    } else {
        fields.push((key.to_string(), value));
    }
}

/// Steam's Non-Steam shortcut AppID: CRC32(exe + app_name) | 0x80000000.
pub fn compute_shortcut_appid(exe: &str, app_name: &str) -> u32 {
    let mut input = Vec::with_capacity(exe.len() + app_name.len());
    input.extend_from_slice(exe.as_bytes());
    input.extend_from_slice(app_name.as_bytes());
    crc32_ieee(&input) | 0x8000_0000
}

fn crc32_ieee(bytes: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in bytes {
        crc ^= u32::from(b);
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

pub fn parse_binary_vdf(data: &[u8]) -> Result<VdfValue> {
    let mut cursor = 0usize;
    let entries = parse_map(data, &mut cursor)?;
    Ok(VdfValue::Map(entries))
}

fn parse_map(data: &[u8], cursor: &mut usize) -> Result<Vec<(String, VdfValue)>> {
    let mut entries = Vec::new();
    while *cursor < data.len() {
        let tag = data[*cursor];
        *cursor += 1;
        match tag {
            0x08 => break,
            0x00 => {
                let key = read_cstr(data, cursor)?;
                let children = parse_map(data, cursor)?;
                entries.push((key, VdfValue::Map(children)));
            }
            0x01 => {
                let key = read_cstr(data, cursor)?;
                let val = read_cstr(data, cursor)?;
                entries.push((key, VdfValue::Str(val)));
            }
            0x02 => {
                let key = read_cstr(data, cursor)?;
                if *cursor + 4 > data.len() {
                    return Err(anyhow!("unexpected EOF reading uint32 for key '{key}'"));
                }
                let val = u32::from_le_bytes([
                    data[*cursor],
                    data[*cursor + 1],
                    data[*cursor + 2],
                    data[*cursor + 3],
                ]);
                *cursor += 4;
                entries.push((key, VdfValue::Int(val)));
            }
            other => {
                return Err(anyhow!(
                    "unsupported binary VDF type tag 0x{other:02x} at offset {}",
                    *cursor - 1
                ));
            }
        }
    }
    Ok(entries)
}

fn read_cstr(data: &[u8], cursor: &mut usize) -> Result<String> {
    let start = *cursor;
    while *cursor < data.len() && data[*cursor] != 0 {
        *cursor += 1;
    }
    if *cursor >= data.len() {
        return Err(anyhow!(
            "unterminated string in binary VDF at offset {start}"
        ));
    }
    let s = String::from_utf8_lossy(&data[start..*cursor]).into_owned();
    *cursor += 1; // skip null terminator
    Ok(s)
}

pub fn serialize_binary_vdf(root: &VdfValue) -> Vec<u8> {
    let mut out = Vec::new();
    if let VdfValue::Map(entries) = root {
        write_map(entries, &mut out);
    }
    out
}

fn write_map(entries: &[(String, VdfValue)], out: &mut Vec<u8>) {
    for (key, val) in entries {
        match val {
            VdfValue::Map(children) => {
                out.push(0x00);
                out.extend_from_slice(key.as_bytes());
                out.push(0x00);
                write_map(children, out);
            }
            VdfValue::Str(s) => {
                out.push(0x01);
                out.extend_from_slice(key.as_bytes());
                out.push(0x00);
                out.extend_from_slice(s.as_bytes());
                out.push(0x00);
            }
            VdfValue::Int(n) => {
                out.push(0x02);
                out.extend_from_slice(key.as_bytes());
                out.push(0x00);
                out.extend_from_slice(&n.to_le_bytes());
            }
        }
    }
    out.push(0x08);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_binary_vdf_and_upserts_shortcuts() {
        let mut root = empty_shortcuts_root();
        let spec = ShortcutSpec {
            app_name: "My App".to_string(),
            exe: "/home/deck/Applications/MyApp.AppImage".to_string(),
            start_dir: "/home/deck/Applications".to_string(),
            launch_options: "--ozone-platform=wayland".to_string(),
        };

        upsert_shortcut_in_vdf(&mut root, &spec);
        let bytes = serialize_binary_vdf(&root);
        let reparsed = parse_binary_vdf(&bytes).unwrap();
        assert_eq!(root, reparsed);

        let entries = shortcut_entries(&reparsed);
        assert_eq!(entries.len(), 1);
        assert_eq!(get_str_field_ci(entries[0], "AppName"), Some("My App"));
        assert_eq!(
            get_str_field_ci(entries[0], "Exe"),
            Some("\"/home/deck/Applications/MyApp.AppImage\"")
        );

        // Upserting the same Exe updates in-place rather than duplicating
        let mut updated = reparsed;
        let spec2 = ShortcutSpec {
            app_name: "My App Renamed".to_string(),
            launch_options: "--new-flag".to_string(),
            ..spec
        };
        upsert_shortcut_in_vdf(&mut updated, &spec2);
        let entries2 = shortcut_entries(&updated);
        assert_eq!(entries2.len(), 1);
        assert_eq!(
            get_str_field_ci(entries2[0], "AppName"),
            Some("My App Renamed")
        );
        assert_eq!(
            get_str_field_ci(entries2[0], "LaunchOptions"),
            Some("--new-flag")
        );
    }

    #[test]
    fn creates_backup_before_overwriting_shortcuts_file() {
        let tmp = std::env::temp_dir().join(format!("deck_agent_vdf_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let vdf_path = tmp.join("shortcuts.vdf");
        let backup_dir = tmp.join("backups");

        let spec = ShortcutSpec {
            app_name: "First".to_string(),
            exe: "/home/deck/Applications/First.AppImage".to_string(),
            start_dir: "/home/deck/Applications".to_string(),
            launch_options: String::new(),
        };

        // First write: no existing file, so no backup
        let first_backup = upsert_shortcut_file(&vdf_path, &backup_dir, "12345", &spec).unwrap();
        assert!(first_backup.is_none());
        assert!(vdf_path.exists());

        // Second write: existing file must be backed up first
        let spec2 = ShortcutSpec {
            app_name: "Second".to_string(),
            exe: "/home/deck/Applications/Second.AppImage".to_string(),
            start_dir: "/home/deck/Applications".to_string(),
            launch_options: String::new(),
        };
        let second_backup = upsert_shortcut_file(&vdf_path, &backup_dir, "12345", &spec2).unwrap();
        let backup_path = second_backup.expect("backup should be created");
        assert!(backup_path.exists());

        let parsed = parse_binary_vdf(&fs::read(&vdf_path).unwrap()).unwrap();
        assert_eq!(shortcut_entries(&parsed).len(), 2);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn updates_and_deletes_shortcuts_with_backup_and_reindexing() {
        let tmp = std::env::temp_dir().join(format!(
            "deck_agent_vdf_crud_{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let steam_root = tmp.join("Steam");
        let cfg_dir = steam_root.join("userdata/12345/config");
        let backup_dir = tmp.join("backups");
        fs::create_dir_all(&cfg_dir).unwrap();

        let vdf_path = cfg_dir.join("shortcuts.vdf");
        upsert_shortcut_file(
            &vdf_path,
            &backup_dir,
            "12345",
            &ShortcutSpec {
                app_name: "CanhCutTeamLauncher".to_string(),
                exe: "/home/deck/Downloads/CanhCutTeamLauncher.exe".to_string(),
                start_dir: "/home/deck/Downloads".to_string(),
                launch_options: String::new(),
            },
        )
        .unwrap();
        upsert_shortcut_file(
            &vdf_path,
            &backup_dir,
            "12345",
            &ShortcutSpec {
                app_name: "ELDEN RING (Offline Mod)".to_string(),
                exe: "/home/deck/ModEngine2/launchmod_eldenring.bat".to_string(),
                start_dir: "/home/deck/ModEngine2".to_string(),
                launch_options: "WINEDLLOVERRIDES=dinput8=n,b %command%".to_string(),
            },
        )
        .unwrap();

        let listed = list_non_steam_shortcuts(&steam_root);
        assert_eq!(listed.len(), 2);
        let cct = listed
            .iter()
            .find(|s| s.app_name == "CanhCutTeamLauncher")
            .unwrap();

        // Update name & launch options
        let upd = update_shortcut_for_all_users(
            &steam_root,
            &backup_dir,
            &cct.app_id,
            &ShortcutSpec {
                app_name: "CanhCut Launcher".to_string(),
                exe: "/home/deck/Tools/CanhCutTeamLauncher.exe".to_string(),
                start_dir: "/home/deck/Tools".to_string(),
                launch_options: "PROTON_LOG=1 %command%".to_string(),
            },
        )
        .unwrap();
        assert_eq!(upd.users_updated, 1);
        assert_eq!(upd.backup_paths.len(), 1);

        let after_upd = list_non_steam_shortcuts(&steam_root);
        let updated_cct = after_upd.iter().find(|s| s.app_id == cct.app_id).unwrap();
        assert_eq!(updated_cct.app_name, "CanhCut Launcher");
        assert_eq!(updated_cct.exe, "/home/deck/Tools/CanhCutTeamLauncher.exe");
        assert_eq!(updated_cct.launch_options, "PROTON_LOG=1 %command%");

        // Delete CanhCut shortcut -> ELDEN RING remains and is re-indexed to "0"
        let del = delete_shortcut_for_all_users(&steam_root, &backup_dir, &cct.app_id).unwrap();
        assert_eq!(del.users_updated, 1);
        assert_eq!(del.backup_paths.len(), 1);

        let after_del = list_non_steam_shortcuts(&steam_root);
        assert_eq!(after_del.len(), 1);
        assert_eq!(after_del[0].app_name, "ELDEN RING (Offline Mod)");

        let raw_vdf = parse_binary_vdf(&fs::read(&vdf_path).unwrap()).unwrap();
        if let VdfValue::Map(root_entries) = raw_vdf {
            let (_, VdfValue::Map(shortcuts_map)) = root_entries
                .iter()
                .find(|(k, _)| k.eq_ignore_ascii_case("shortcuts"))
                .unwrap()
            else {
                panic!("shortcuts map missing");
            };
            assert_eq!(shortcuts_map.len(), 1);
            assert_eq!(shortcuts_map[0].0, "0");
        }

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn preserves_distinct_flatpak_shortcuts_and_validates_fields() {
        let mut root = empty_shortcuts_root();
        upsert_shortcut_in_vdf(
            &mut root,
            &ShortcutSpec {
                app_name: "Vesktop".to_string(),
                exe: "/usr/bin/flatpak".to_string(),
                start_dir: "/usr/bin".to_string(),
                launch_options: "run dev.vencord.Vesktop".to_string(),
            },
        );
        upsert_shortcut_in_vdf(
            &mut root,
            &ShortcutSpec {
                app_name: "Heroic".to_string(),
                exe: "/usr/bin/flatpak".to_string(),
                start_dir: "/usr/bin".to_string(),
                launch_options: "run com.heroicgameslauncher.hgl".to_string(),
            },
        );
        assert_eq!(shortcut_entries(&root).len(), 2);

        assert!(validate_vdf_shortcut_fields("Bad\0Name", "/bin/true", "/bin", "").is_err());
        assert!(validate_vdf_shortcut_fields("Bad\nName", "/bin/true", "/bin", "").is_err());
        assert!(validate_vdf_shortcut_fields("Good", "/bin/true", "/bin", "--flag").is_ok());

        let expanded = expand_tilde_path("~/Apps/run-app.sh");
        assert!(expanded.ends_with("/Apps/run-app.sh"));
        assert!(!expanded.starts_with("~/"));
    }
}
