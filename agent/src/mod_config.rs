use crate::games::scan_steam_games;
use crate::http_auth::{require_bearer, HttpApiError};
use crate::shortcuts::{backups_dir, steam_root_dir};
use crate::ws::AppState;
use anyhow::{anyhow, Context, Result};
use axum::extract::{Path as AxumPath, Query, State};
use axum::http::HeaderMap;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_CONFIG_FILE_BYTES: u64 = 256 * 1024;
const ALLOWED_CONFIG_EXTS: &[&str] = &["ini", "toml", "json", "cfg", "txt"];

#[derive(Debug, Clone, Serialize)]
pub struct ModEngineEntry {
    pub index: usize,
    pub name: String,
    pub path: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModEngineConfigSummary {
    pub rel_path: String,
    pub mods: Vec<ModEngineEntry>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DllModEntry {
    pub name: String,
    pub rel_path: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuickSetting {
    pub line: usize,
    pub section: String,
    pub key: String,
    pub value: String,
    pub kind: String, // "bool" | "number" | "string"
}

#[derive(Debug, Clone, Serialize)]
pub struct ModConfigFileSummary {
    pub name: String,
    pub rel_path: String,
    pub size_bytes: u64,
    pub settings_count: usize,
}

#[derive(Debug, Serialize)]
pub struct ModManageOverviewResponse {
    pub app_id: String,
    pub base_dir: String,
    pub modengine_configs: Vec<ModEngineConfigSummary>,
    pub dll_mods: Vec<DllModEntry>,
    pub config_files: Vec<ModConfigFileSummary>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ToggleModRequest {
    ModengineMod {
        config_rel_path: String,
        mod_index: usize,
        enabled: bool,
    },
    DllFile {
        rel_path: String,
        enabled: bool,
    },
}

#[derive(Debug, Serialize)]
pub struct ToggleModResponse {
    pub ok: bool,
    pub new_rel_path: Option<String>,
    pub backup_path: Option<String>,
    pub message: String,
}

#[derive(Debug, Deserialize)]
pub struct ConfigFileQuery {
    pub rel_path: String,
}

#[derive(Debug, Serialize)]
pub struct ModConfigFileDetailResponse {
    pub rel_path: String,
    pub name: String,
    pub content: String,
    pub settings: Vec<QuickSetting>,
}

#[derive(Debug, Deserialize)]
pub struct SettingUpdate {
    pub line: usize,
    pub value: String,
}

#[derive(Debug, Deserialize)]
pub struct SaveModConfigRequest {
    pub rel_path: String,
    pub content: Option<String>,
    pub updates: Option<Vec<SettingUpdate>>,
}

#[derive(Debug, Serialize)]
pub struct SaveModConfigResponse {
    pub rel_path: String,
    pub backup_path: String,
    pub content: String,
    pub settings: Vec<QuickSetting>,
}

fn is_valid_app_id(app_id: &str) -> bool {
    !app_id.is_empty() && app_id.chars().all(|c| c.is_ascii_digit())
}

fn sanitize_rel_path(raw: &str) -> Result<PathBuf> {
    if raw.contains('\0') {
        return Err(anyhow!("path contains null byte"));
    }
    let normalized = raw.replace('\\', "/");
    let mut clean = PathBuf::new();
    for comp in Path::new(&normalized).components() {
        match comp {
            Component::Normal(p) => clean.push(p),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(anyhow!("unsafe relative path '{raw}'"));
            }
        }
    }
    if clean.as_os_str().is_empty() {
        return Err(anyhow!("relative path cannot be empty"));
    }
    Ok(clean)
}

fn resolve_file_in_game_dir(base_dir: &Path, rel_path: &str) -> Result<PathBuf> {
    let canonical_base = fs::canonicalize(base_dir)
        .with_context(|| format!("game directory missing: {}", base_dir.display()))?;
    let rel = sanitize_rel_path(rel_path)?;
    let full = canonical_base.join(&rel);
    let meta = fs::symlink_metadata(&full)
        .with_context(|| format!("file not found: {}", full.display()))?;
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err(anyhow!("target is not a regular file"));
    }
    let canonical = fs::canonicalize(&full)?;
    if !canonical.starts_with(&canonical_base) {
        return Err(anyhow!("path escapes game directory"));
    }
    Ok(canonical)
}

fn has_allowed_config_ext(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| {
            let lower = e.to_ascii_lowercase();
            ALLOWED_CONFIG_EXTS.contains(&lower.as_str())
        })
        .unwrap_or(false)
}

fn backup_config_file(src: &Path, backup_root: &Path, app_id: &str) -> Result<PathBuf> {
    let dir = backup_root.join("mod-configs").join(app_id);
    fs::create_dir_all(&dir)?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let fname = src
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config.txt");
    let backup_path = dir.join(format!("{ts}-{fname}"));
    fs::copy(src, &backup_path)?;
    Ok(backup_path)
}

/// Parses ModEngine2 `mods = [ { enabled = true, name = "default", path = "mod" }, ... ]` entries.
pub fn parse_modengine_mods(raw: &str) -> Vec<ModEngineEntry> {
    let Ok(doc) = toml::from_str::<toml::Value>(raw) else {
        return Vec::new();
    };
    let Some(mods_arr) = doc
        .get("extension")
        .and_then(|e| e.get("mod_loader"))
        .and_then(|m| m.get("mods"))
        .and_then(|v| v.as_array())
    else {
        return Vec::new();
    };

    mods_arr
        .iter()
        .enumerate()
        .filter_map(|(index, item)| {
            let tbl = item.as_table()?;
            let name = tbl
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("mod")
                .to_string();
            let path = tbl
                .get("path")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let enabled = tbl.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
            Some(ModEngineEntry {
                index,
                name,
                path,
                enabled,
            })
        })
        .collect()
}

/// Locates the byte offset of `[` in a real non-comment `mods = [` assignment line.
fn find_mods_array_start(raw: &str) -> Option<usize> {
    let mut offset = 0usize;
    for line in raw.split_inclusive('\n') {
        let trimmed = line.trim_start();
        if !trimmed.starts_with('#') {
            if let Some(after_key) = trimmed.strip_prefix("mods") {
                let after_key_trim = after_key.trim_start();
                if let Some(after_eq) = after_key_trim.strip_prefix('=') {
                    let eq_offset_in_line = line.len() - after_eq.len();
                    let search_from = offset + eq_offset_in_line;
                    if let Some(rel_bracket) = raw[search_from..].find('[') {
                        return Some(search_from + rel_bracket);
                    }
                }
            }
        }
        offset += line.len();
    }
    None
}

/// Surgically toggles `enabled = true/false` for the `mod_index`-th entry inside
/// `mods = [ ... ]` in a ModEngine2 `.toml` file, preserving all comments & layout.
pub fn toggle_modengine_entry_in_toml(
    raw: &str,
    mod_index: usize,
    enabled: bool,
) -> Result<String> {
    let Some(array_start) = find_mods_array_start(raw) else {
        return Err(anyhow!(
            "could not find 'mods = [' array in ModEngine2 config"
        ));
    };

    // Walk inline tables `{ ... }` inside `mods = [ ... ]`
    let bytes = raw.as_bytes();
    let mut i = array_start + 1;
    let mut in_string = false;
    let mut in_comment = false;
    let mut current_idx = 0usize;

    while i < bytes.len() {
        let b = bytes[i];
        if in_comment {
            if b == b'\n' {
                in_comment = false;
            }
            i += 1;
            continue;
        }
        if in_string {
            if b == b'\\' {
                i += 2;
                continue;
            }
            if b == b'"' {
                in_string = false;
            }
            i += 1;
            continue;
        }
        match b {
            b'#' => {
                in_comment = true;
                i += 1;
            }
            b'"' => {
                in_string = true;
                i += 1;
            }
            b']' => break,
            b'{' => {
                let start_brace = i;
                let mut depth = 1usize;
                let mut j = i + 1;
                let mut s_str = false;
                while j < bytes.len() && depth > 0 {
                    let c = bytes[j];
                    if s_str {
                        if c == b'\\' {
                            j += 2;
                            continue;
                        }
                        if c == b'"' {
                            s_str = false;
                        }
                    } else if c == b'"' {
                        s_str = true;
                    } else if c == b'{' {
                        depth += 1;
                    } else if c == b'}' {
                        depth -= 1;
                    }
                    j += 1;
                }
                let end_brace = j;
                if current_idx == mod_index {
                    let block = &raw[start_brace..end_brace];
                    let replacement = replace_enabled_in_inline_table(block, enabled);
                    let mut out = String::with_capacity(raw.len() + 8);
                    out.push_str(&raw[..start_brace]);
                    out.push_str(&replacement);
                    out.push_str(&raw[end_brace..]);
                    return Ok(out);
                }
                current_idx += 1;
                i = end_brace;
            }
            _ => i += 1,
        }
    }

    Err(anyhow!(
        "mod index {mod_index} not found in ModEngine2 config"
    ))
}

fn replace_enabled_in_inline_table(block: &str, enabled: bool) -> String {
    let val_str = if enabled { "true" } else { "false" };
    if let Some(pos) = block.find("enabled") {
        let rest = &block[pos + "enabled".len()..];
        if let Some(eq_rel) = rest.find('=') {
            let after_eq_idx = pos + "enabled".len() + eq_rel + 1;
            let after_eq = &block[after_eq_idx..];
            let ws_len = after_eq.len() - after_eq.trim_start().len();
            let val_start = after_eq_idx + ws_len;
            let val_slice = &block[val_start..];
            let val_len = if val_slice.starts_with("true") {
                4
            } else if val_slice.starts_with("false") {
                5
            } else {
                0
            };
            if val_len > 0 {
                let mut out = String::with_capacity(block.len() + 2);
                out.push_str(&block[..val_start]);
                out.push_str(val_str);
                out.push_str(&block[val_start + val_len..]);
                return out;
            }
        }
    }
    // Insert `enabled = true/false, ` right after `{`
    if let Some(inner) = block.strip_prefix('{') {
        return format!("{{ enabled = {val_str}, {inner}");
    }
    block.to_string()
}

/// Extracts simple `key = value` settings from `.ini` / `.toml` / `.cfg` text for gamer-friendly editing.
pub fn parse_quick_settings(raw: &str) -> Vec<QuickSetting> {
    let mut settings = Vec::new();
    let mut current_section = String::new();

    for (idx, line) in raw.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with('#')
            || trimmed.starts_with(';')
            || trimmed.starts_with("//")
        {
            continue;
        }
        if trimmed.starts_with('[') && trimmed.ends_with(']') && !trimmed.contains('=') {
            current_section = trimmed
                .trim_start_matches('[')
                .trim_end_matches(']')
                .trim()
                .to_string();
            continue;
        }
        let Some((lhs, rhs)) = trimmed.split_once('=') else {
            continue;
        };
        let key = lhs.trim();
        if key.is_empty()
            || key.contains(' ')
            || key.contains('{')
            || key.contains('[')
            || key.len() > 64
        {
            continue;
        }

        // Strip trailing inline comment `# ...` or `; ...` when outside quotes
        let raw_val = strip_inline_comment(rhs.trim()).trim();
        if raw_val.is_empty()
            || raw_val.starts_with('[')
            || raw_val.starts_with('{')
            || raw_val.len() > 160
        {
            continue;
        }

        let lower = raw_val.to_ascii_lowercase();
        let (kind, clean_val) = if lower == "true" || lower == "false" {
            ("bool".to_string(), lower)
        } else if raw_val.parse::<f64>().is_ok() {
            ("number".to_string(), raw_val.to_string())
        } else {
            ("string".to_string(), raw_val.trim_matches('"').to_string())
        };

        settings.push(QuickSetting {
            line: idx,
            section: current_section.clone(),
            key: key.to_string(),
            value: clean_val,
            kind,
        });
    }

    settings
}

fn strip_inline_comment(s: &str) -> &str {
    let mut in_quotes = false;
    for (idx, ch) in s.char_indices() {
        if ch == '"' {
            in_quotes = !in_quotes;
        } else if !in_quotes && (ch == '#' || ch == ';') {
            return &s[..idx];
        }
    }
    s
}

/// Applies line-targeted setting updates while preserving comments, quotes, and formatting.
pub fn apply_quick_setting_updates(raw: &str, updates: &[SettingUpdate]) -> String {
    let mut lines: Vec<String> = raw.lines().map(str::to_string).collect();
    let trailing_newline = raw.ends_with('\n');

    for upd in updates {
        if upd.line >= lines.len() {
            continue;
        }
        let line = &lines[upd.line];
        let Some((lhs, rhs)) = line.split_once('=') else {
            continue;
        };

        // Preserve any trailing inline comment
        let rhs_trimmed = rhs.trim_start();
        let leading_ws = &rhs[..rhs.len() - rhs_trimmed.len()];
        let val_part = strip_inline_comment(rhs_trimmed);
        let comment_part = &rhs_trimmed[val_part.len()..];
        let orig_val = val_part.trim();
        let was_quoted =
            orig_val.starts_with('"') && orig_val.ends_with('"') && orig_val.len() >= 2;
        let trailing_ws_before_comment = &val_part[val_part.trim_end().len()..];

        let new_val_formatted = if was_quoted {
            format!("\"{}\"", upd.value.replace('"', "\\\""))
        } else {
            upd.value.clone()
        };

        lines[upd.line] = format!(
            "{lhs}={leading_ws}{new_val_formatted}{trailing_ws_before_comment}{comment_part}"
        );
    }

    let mut result = lines.join("\n");
    if trailing_newline {
        result.push('\n');
    }
    result
}

fn scan_mod_manage_overview(base_dir: &Path, app_id: &str) -> ModManageOverviewResponse {
    let mut modengine_configs = Vec::new();
    let mut dll_mods = Vec::new();
    let mut config_files = Vec::new();
    let mut seen_configs = HashSet::new();
    let mut seen_dlls = HashSet::new();

    if !base_dir.is_dir() {
        return ModManageOverviewResponse {
            app_id: app_id.to_string(),
            base_dir: base_dir.display().to_string(),
            modengine_configs,
            dll_mods,
            config_files,
        };
    }

    let canonical_base = fs::canonicalize(base_dir).unwrap_or_else(|_| base_dir.to_path_buf());

    // Bounded BFS up to depth 3 to discover ModEngine2 configs, DLL mods, and mod config files
    let mut queue: Vec<(PathBuf, usize)> = vec![(canonical_base.clone(), 0)];
    let ignored_dirs: HashSet<&str> = [
        "shader",
        "shaders",
        "movies",
        "movie",
        "sound",
        "sfx",
        "asset",
        "assets",
        "chr",
        "map",
        "parts",
        "msg",
        "menu",
        "script",
        "event",
        "param",
        "__pycache__",
        ".git",
    ]
    .into_iter()
    .collect();

    while let Some((dir, depth)) = queue.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                continue;
            }
            let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let lower = fname.to_ascii_lowercase();

            if meta.file_type().is_dir() {
                let is_engine_dir = lower.ends_with("_data")
                    || lower == "monobleedingedge"
                    || lower == "engine"
                    || lower == "_commonredist"
                    || lower == "redist";
                if depth < 3
                    && !lower.starts_with('.')
                    && !ignored_dirs.contains(lower.as_str())
                    && !is_engine_dir
                {
                    queue.push((path, depth + 1));
                }
                continue;
            }

            if !meta.file_type().is_file() {
                continue;
            }

            let rel = path
                .strip_prefix(&canonical_base)
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_else(|_| fname.to_string());
            let rel_lower = rel.to_ascii_lowercase();

            // 1. ModEngine2 config_*.toml
            if lower.starts_with("config_")
                && lower.ends_with(".toml")
                && meta.len() <= MAX_CONFIG_FILE_BYTES
            {
                if let Ok(raw) = fs::read_to_string(&path) {
                    let mods = parse_modengine_mods(&raw);
                    if !mods.is_empty() {
                        modengine_configs.push(ModEngineConfigSummary {
                            rel_path: rel.clone(),
                            mods,
                        });
                    }
                }
            }

            // 2. Toggleable DLL mods inside mod-related folders (or known DLL injectors at root/Game)
            let is_builtin_engine_dll = matches!(
                lower.as_str(),
                "steam_api64.dll"
                    | "steam_api.dll"
                    | "unityplayer.dll"
                    | "xinputinterface64.dll"
                    | "incontrolnative.dll"
            );
            let in_mod_folder = rel_lower.contains("mods/")
                || rel_lower.contains("mod/")
                || rel_lower.contains("bepinex/plugins/")
                || rel_lower.starts_with("plugins/")
                || rel_lower.contains("seamlesscoop/");
            let is_known_injector = matches!(
                lower.as_str(),
                "dinput8.dll"
                    | "dinput8.dll.disabled"
                    | "version.dll"
                    | "version.dll.disabled"
                    | "winhttp.dll"
                    | "winhttp.dll.disabled"
                    | "dxgi.dll"
                    | "dxgi.dll.disabled"
            );

            if !is_builtin_engine_dll
                && (in_mod_folder || is_known_injector)
                && (lower.ends_with(".dll") || lower.ends_with(".dll.disabled"))
                && seen_dlls.insert(rel.clone())
            {
                let enabled = lower.ends_with(".dll");
                let display_name = fname.strip_suffix(".disabled").unwrap_or(fname).to_string();
                dll_mods.push(DllModEntry {
                    name: display_name,
                    rel_path: rel.clone(),
                    enabled,
                });
            }

            // 3. Editable mod config files (.ini, .toml, .cfg, .json)
            let is_mod_cfg = matches!(
                path.extension()
                    .and_then(|e| e.to_str())
                    .map(str::to_ascii_lowercase)
                    .as_deref(),
                Some("ini" | "toml" | "cfg" | "json")
            );
            let skip_noise = lower == "steam_appid.txt"
                || lower == "manifest.json"
                || lower == "runtimeinitializeonloads.json"
                || lower == "scriptingassemblies.json"
                || lower == "buildmetadata.json"
                || lower.starts_with("cargo.");
            if is_mod_cfg
                && !skip_noise
                && meta.len() > 0
                && meta.len() <= MAX_CONFIG_FILE_BYTES
                && seen_configs.insert(rel.clone())
            {
                let settings_count = fs::read_to_string(&path)
                    .map(|raw| parse_quick_settings(&raw).len())
                    .unwrap_or(0);
                config_files.push(ModConfigFileSummary {
                    name: fname.to_string(),
                    rel_path: rel,
                    size_bytes: meta.len(),
                    settings_count,
                });
            }
        }
    }

    modengine_configs.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    dll_mods.sort_by_key(|d| d.name.to_lowercase());
    config_files.sort_by_key(|c| c.rel_path.to_lowercase());

    ModManageOverviewResponse {
        app_id: app_id.to_string(),
        base_dir: canonical_base.display().to_string(),
        modengine_configs,
        dll_mods,
        config_files,
    }
}

fn find_game_base_dir(app_id: &str) -> Option<PathBuf> {
    let resp = scan_steam_games(&steam_root_dir());
    resp.games
        .into_iter()
        .find(|g| g.app_id == app_id)
        .map(|g| PathBuf::from(g.install_dir))
}

pub async fn get_mod_manage_overview(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
) -> Result<Json<ModManageOverviewResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request("invalid app_id"));
    }

    let app_id_clone = app_id.clone();
    let overview = tokio::task::spawn_blocking(move || {
        let base_dir = find_game_base_dir(&app_id_clone)?;
        Some(scan_mod_manage_overview(&base_dir, &app_id_clone))
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("mod overview task failed: {e}")))?
    .ok_or_else(|| HttpApiError::bad_request(format!("Game AppID {app_id} not found")))?;

    Ok(Json(overview))
}

pub async fn toggle_mod(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
    Json(req): Json<ToggleModRequest>,
) -> Result<Json<ToggleModResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request("invalid app_id"));
    }

    let resp = tokio::task::spawn_blocking(move || -> Result<ToggleModResponse> {
        let base_dir =
            find_game_base_dir(&app_id).ok_or_else(|| anyhow!("Game AppID {app_id} not found"))?;
        let backup_root = backups_dir();

        match req {
            ToggleModRequest::ModengineMod {
                config_rel_path,
                mod_index,
                enabled,
            } => {
                let target = resolve_file_in_game_dir(&base_dir, &config_rel_path)?;
                let raw = fs::read_to_string(&target)?;
                let updated = toggle_modengine_entry_in_toml(&raw, mod_index, enabled)?;
                let backup = backup_config_file(&target, &backup_root, &app_id)?;
                let tmp = target.with_extension("toml.tmp");
                fs::write(&tmp, updated)?;
                fs::rename(&tmp, &target)?;
                Ok(ToggleModResponse {
                    ok: true,
                    new_rel_path: Some(config_rel_path),
                    backup_path: Some(backup.display().to_string()),
                    message: format!(
                        "ModEngine2 mod #{} {}",
                        mod_index + 1,
                        if enabled { "enabled" } else { "disabled" }
                    ),
                })
            }
            ToggleModRequest::DllFile { rel_path, enabled } => {
                let target = resolve_file_in_game_dir(&base_dir, &rel_path)?;
                let fname = target
                    .file_name()
                    .and_then(|n| n.to_str())
                    .ok_or_else(|| anyhow!("invalid DLL filename"))?;
                let lower = fname.to_ascii_lowercase();
                if !lower.ends_with(".dll") && !lower.ends_with(".dll.disabled") {
                    return Err(anyhow!("target is not a .dll mod file"));
                }

                let new_fname = if enabled {
                    fname.strip_suffix(".disabled").unwrap_or(fname).to_string()
                } else if lower.ends_with(".disabled") {
                    fname.to_string()
                } else {
                    format!("{fname}.disabled")
                };

                let new_path = target.with_file_name(&new_fname);
                if new_path != target {
                    fs::rename(&target, &new_path)?;
                }
                let canonical_base = fs::canonicalize(&base_dir)?;
                let new_rel = new_path
                    .strip_prefix(&canonical_base)
                    .map(|p| p.to_string_lossy().replace('\\', "/"))
                    .unwrap_or(new_fname);

                Ok(ToggleModResponse {
                    ok: true,
                    new_rel_path: Some(new_rel),
                    backup_path: None,
                    message: format!(
                        "{} {}",
                        fname.strip_suffix(".disabled").unwrap_or(fname),
                        if enabled { "enabled" } else { "disabled" }
                    ),
                })
            }
        }
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("toggle task failed: {e}")))?
    .map_err(|e| HttpApiError::bad_request(e.to_string()))?;

    Ok(Json(resp))
}

pub async fn read_mod_config(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
    Query(query): Query<ConfigFileQuery>,
) -> Result<Json<ModConfigFileDetailResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request("invalid app_id"));
    }

    let detail = tokio::task::spawn_blocking(move || -> Result<ModConfigFileDetailResponse> {
        let base_dir =
            find_game_base_dir(&app_id).ok_or_else(|| anyhow!("Game AppID {app_id} not found"))?;
        let target = resolve_file_in_game_dir(&base_dir, &query.rel_path)?;
        if !has_allowed_config_ext(&target) {
            return Err(anyhow!("unsupported config file extension"));
        }
        let meta = fs::metadata(&target)?;
        if meta.len() > MAX_CONFIG_FILE_BYTES {
            return Err(anyhow!("config file exceeds 256 KB limit"));
        }
        let content = fs::read_to_string(&target)?;
        let settings = parse_quick_settings(&content);
        let name = target
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("config")
            .to_string();
        Ok(ModConfigFileDetailResponse {
            rel_path: query.rel_path,
            name,
            content,
            settings,
        })
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("read config task failed: {e}")))?
    .map_err(|e| HttpApiError::bad_request(e.to_string()))?;

    Ok(Json(detail))
}

pub async fn save_mod_config(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
    Json(req): Json<SaveModConfigRequest>,
) -> Result<Json<SaveModConfigResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_valid_app_id(&app_id) {
        return Err(HttpApiError::bad_request("invalid app_id"));
    }

    let resp = tokio::task::spawn_blocking(move || -> Result<SaveModConfigResponse> {
        let base_dir =
            find_game_base_dir(&app_id).ok_or_else(|| anyhow!("Game AppID {app_id} not found"))?;
        let target = resolve_file_in_game_dir(&base_dir, &req.rel_path)?;
        if !has_allowed_config_ext(&target) {
            return Err(anyhow!("unsupported config file extension"));
        }

        let new_content = if let Some(raw_text) = req.content {
            if raw_text.len() as u64 > MAX_CONFIG_FILE_BYTES {
                return Err(anyhow!("config content exceeds 256 KB limit"));
            }
            raw_text
        } else if let Some(updates) = req.updates {
            let existing = fs::read_to_string(&target)?;
            apply_quick_setting_updates(&existing, &updates)
        } else {
            return Err(anyhow!("must provide either 'content' or 'updates'"));
        };

        let backup = backup_config_file(&target, &backups_dir(), &app_id)?;
        let tmp = target.with_extension("cfg.tmp");
        fs::write(&tmp, &new_content)?;
        fs::rename(&tmp, &target)?;

        let settings = parse_quick_settings(&new_content);
        Ok(SaveModConfigResponse {
            rel_path: req.rel_path,
            backup_path: backup.display().to_string(),
            content: new_content,
            settings,
        })
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("save config task failed: {e}")))?
    .map_err(|e| HttpApiError::bad_request(e.to_string()))?;

    Ok(Json(resp))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_toggles_modengine2_toml_preserving_comments() {
        let sample = r#"# ModEngine2 config: specify a list of mods to load below
# Example: mods = [ { enabled = true, name = "example", path = "example" } ]
[modengine]
debug = false

[extension.mod_loader]
enabled = true
mods = [
    { enabled = true, name = "default", path = "mod" },
    { enabled = false, name = "viethoa", path = "viethoa" }
]
"#;
        let mods = parse_modengine_mods(sample);
        assert_eq!(mods.len(), 2);
        assert_eq!(mods[0].name, "default");
        assert!(mods[0].enabled);
        assert!(!mods[1].enabled);

        let toggled = toggle_modengine_entry_in_toml(sample, 0, false).unwrap();
        assert!(toggled.contains("# ModEngine2 config"));
        let mods_after = parse_modengine_mods(&toggled);
        assert!(!mods_after[0].enabled);
        assert!(!mods_after[1].enabled);

        let toggled_back = toggle_modengine_entry_in_toml(&toggled, 1, true).unwrap();
        let mods_final = parse_modengine_mods(&toggled_back);
        assert!(!mods_final[0].enabled);
        assert!(mods_final[1].enabled);
    }

    #[test]
    fn parses_and_updates_ini_quick_settings_preserving_comments() {
        let ini = "\
[Settings]
RuneMultiplier = 10 # default 10x
EnableBossScaling = true
PlayerName = \"Tarnished\"
";
        let settings = parse_quick_settings(ini);
        assert_eq!(settings.len(), 3);
        assert_eq!(settings[0].key, "RuneMultiplier");
        assert_eq!(settings[0].kind, "number");
        assert_eq!(settings[0].value, "10");
        assert_eq!(settings[1].kind, "bool");
        assert_eq!(settings[2].kind, "string");

        let updated = apply_quick_setting_updates(
            ini,
            &[
                SettingUpdate {
                    line: settings[0].line,
                    value: "20".into(),
                },
                SettingUpdate {
                    line: settings[1].line,
                    value: "false".into(),
                },
            ],
        );
        assert!(updated.contains("RuneMultiplier = 20 # default 10x"));
        assert!(updated.contains("EnableBossScaling = false"));
        assert!(updated.contains("PlayerName = \"Tarnished\""));
    }
}
