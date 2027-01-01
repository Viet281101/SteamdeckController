use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use crate::steam::games::{scan_steam_games, SteamGame};
use crate::steam::shortcuts::{backups_dir, steam_root_dir};
use crate::steam::steam_vdf::parse_text_vdf;
use anyhow::{anyhow, Context, Result};
use axum::extract::{Path as AxumPath, Query, State};
use axum::http::HeaderMap;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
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
    pub display_name: String,
    pub rel_path: String,
    pub enabled: bool,
    pub config_rel_path: Option<String>,
    pub modengine_config_rel_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuickSetting {
    pub line: usize,
    pub section: String,
    pub key: String,
    pub value: String,
    pub kind: String, // "bool" | "number" | "string"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ModConfigFileSummary {
    pub name: String,
    pub rel_path: String,
    pub size_bytes: u64,
    pub settings_count: usize,
    pub config_kind: String, // "mod" | "loader" | "template"
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkshopModEntry {
    pub workshop_id: String,
    pub name: String,
    pub author: Option<String>,
    pub version: Option<String>,
    pub size_bytes: u64,
    pub updated_at: u64,
    pub path: String,
}

#[derive(Debug, Serialize)]
pub struct ModManageOverviewResponse {
    pub app_id: String,
    pub base_dir: String,
    pub modengine_configs: Vec<ModEngineConfigSummary>,
    pub dll_mods: Vec<DllModEntry>,
    pub config_files: Vec<ModConfigFileSummary>,
    pub workshop_mods: Vec<WorkshopModEntry>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ToggleModRequest {
    ModengineMod {
        config_rel_path: String,
        mod_index: usize,
        enabled: bool,
    },
    ModengineExternalDll {
        config_rel_path: String,
        dll_rel_path: String,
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

pub(crate) fn backup_config_file(src: &Path, backup_root: &Path, app_id: &str) -> Result<PathBuf> {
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
    let mut pending_comments: Vec<String> = Vec::new();

    for (idx, line) in raw.lines().enumerate() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            pending_comments.clear();
            continue;
        }
        if let Some(comment_body) = trimmed
            .strip_prefix("//")
            .or_else(|| trimmed.strip_prefix('#'))
            .or_else(|| trimmed.strip_prefix(';'))
        {
            let text = comment_body.trim();
            if !text.is_empty() {
                pending_comments.push(text.to_string());
            }
            continue;
        }
        if trimmed.starts_with('[') && trimmed.ends_with(']') && !trimmed.contains('=') {
            current_section = trimmed
                .trim_start_matches('[')
                .trim_end_matches(']')
                .trim()
                .to_string();
            pending_comments.clear();
            continue;
        }
        let Some((lhs, rhs)) = trimmed.split_once('=') else {
            pending_comments.clear();
            continue;
        };
        let key = lhs.trim();
        if key.is_empty()
            || key.contains(' ')
            || key.contains('{')
            || key.contains('[')
            || key.len() > 64
        {
            pending_comments.clear();
            continue;
        }

        // Strip trailing inline comment `# ...` or `; ...` when outside quotes
        let raw_val = strip_inline_comment(rhs.trim()).trim();
        if raw_val.is_empty()
            || raw_val.starts_with('[')
            || raw_val.starts_with('{')
            || raw_val.len() > 160
        {
            pending_comments.clear();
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

        let description = if pending_comments.is_empty() {
            None
        } else {
            let joined = pending_comments.join(" ");
            pending_comments.clear();
            if joined.len() > 260 {
                let mut end = 260;
                while !joined.is_char_boundary(end) {
                    end -= 1;
                }
                Some(format!("{}...", &joined[..end]))
            } else {
                Some(joined)
            }
        };

        settings.push(QuickSetting {
            line: idx,
            section: current_section.clone(),
            key: key.to_string(),
            value: clean_val,
            kind,
            description,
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

/// Converts a mod filename like `AutoPickup.dll` or `Zibinha_DropRate.dll` into `Auto Pickup` / `Zibinha Drop Rate`.
pub fn humanize_mod_name(filename: &str) -> String {
    let base = filename.strip_suffix(".disabled").unwrap_or(filename);
    let stem = Path::new(base)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(base);

    let mut out = String::with_capacity(stem.len() + 6);
    let mut prev_is_lower_or_digit = false;
    for ch in stem.chars() {
        if ch == '_' || ch == '-' {
            if !out.ends_with(' ') && !out.is_empty() {
                out.push(' ');
            }
            prev_is_lower_or_digit = false;
        } else if ch.is_ascii_uppercase() && prev_is_lower_or_digit {
            out.push(' ');
            out.push(ch);
            prev_is_lower_or_digit = false;
        } else {
            out.push(ch);
            prev_is_lower_or_digit = ch.is_ascii_lowercase() || ch.is_ascii_digit();
        }
    }
    let trimmed = out.trim().to_string();
    if trimmed.is_empty() {
        base.to_string()
    } else {
        trimmed
    }
}

/// Checks if a ModEngine2 `config_<game>.toml` belongs to a *different* FromSoftware game
/// than the currently selected game (e.g. `config_armoredcore6.toml` when inspecting Elden Ring).
pub fn is_modengine_template_for_other_game(cfg_fname_lower: &str, game_name_lower: &str) -> bool {
    if !cfg_fname_lower.starts_with("config_") || !cfg_fname_lower.ends_with(".toml") {
        return false;
    }
    if game_name_lower.is_empty() {
        return false;
    }

    let known_games: &[(&str, &[&str])] = &[
        ("eldenring", &["elden ring", "eldenring"]),
        ("armoredcore6", &["armored core", "armoredcore", "ac6"]),
        ("darksouls3", &["dark souls iii", "dark souls 3", "ds3"]),
        ("darksouls2", &["dark souls ii", "dark souls 2", "ds2"]),
        ("darksouls", &["dark souls", "ds1", "dsr"]),
        ("sekiro", &["sekiro"]),
    ];

    let slug = cfg_fname_lower
        .trim_start_matches("config_")
        .trim_end_matches(".toml");

    // Find which FromSoftware game this config file belongs to
    let Some((_, cfg_aliases)) = known_games.iter().find(|(s, _)| slug.contains(s)) else {
        return false;
    };

    // If the selected game matches this config's game, it's NOT for another game
    if cfg_aliases
        .iter()
        .any(|alias| game_name_lower.contains(alias))
    {
        return false;
    }

    // Only hide it as another-game template if the selected game itself is a recognized game
    // (or has a different name from the template's aliases)
    true
}

/// Parses `modengine.external_dlls = [ ... ]` paths from a ModEngine2 `.toml` config.
pub fn parse_modengine_external_dlls(raw: &str) -> Vec<String> {
    let Ok(doc) = toml::from_str::<toml::Value>(raw) else {
        return Vec::new();
    };
    let Some(arr) = doc
        .get("modengine")
        .and_then(|m| m.get("external_dlls"))
        .and_then(|v| v.as_array())
    else {
        return Vec::new();
    };
    arr.iter()
        .filter_map(|v| v.as_str().map(str::trim))
        .filter(|s| !s.is_empty())
        .map(|s| s.replace('\\', "/"))
        .collect()
}

fn normalize_dll_key(path: &str) -> String {
    let clean = path.trim().replace('\\', "/");
    let stripped = clean.strip_prefix("./").unwrap_or(&clean);
    let lower = stripped.to_ascii_lowercase();
    lower
        .strip_suffix(".disabled")
        .unwrap_or(&lower)
        .to_string()
}

/// Locates `(start_bracket_byte, end_bracket_inclusive_byte)` of a real non-comment
/// `external_dlls = [ ... ]` assignment in a ModEngine2 `.toml` file.
fn find_external_dlls_array_span(raw: &str) -> Option<(usize, usize)> {
    let mut offset = 0usize;
    let mut array_start = None;
    for line in raw.split_inclusive('\n') {
        let trimmed = line.trim_start();
        if !trimmed.starts_with('#') {
            if let Some(after_key) = trimmed.strip_prefix("external_dlls") {
                let after_key_trim = after_key.trim_start();
                if let Some(after_eq) = after_key_trim.strip_prefix('=') {
                    let eq_offset_in_line = line.len() - after_eq.len();
                    let search_from = offset + eq_offset_in_line;
                    if let Some(rel_bracket) = raw[search_from..].find('[') {
                        array_start = Some(search_from + rel_bracket);
                        break;
                    }
                }
            }
        }
        offset += line.len();
    }

    let start = array_start?;
    let bytes = raw.as_bytes();
    let mut i = start + 1;
    let mut in_string = false;
    let mut in_comment = false;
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
            b'#' => in_comment = true,
            b'"' => in_string = true,
            b']' => return Some((start, i)),
            _ => {}
        }
        i += 1;
    }
    None
}

/// Surgically adds or removes `dll_rel_path` in ModEngine2's `external_dlls = [ ... ]`,
/// preserving all comments and surrounding config layout.
pub fn toggle_modengine_external_dll_in_toml(
    raw: &str,
    dll_rel_path: &str,
    enabled: bool,
) -> Result<String> {
    let (start, end) = find_external_dlls_array_span(raw)
        .ok_or_else(|| anyhow!("could not find 'external_dlls = [' array in ModEngine2 config"))?;

    let target_key = normalize_dll_key(dll_rel_path);
    let mut current = parse_modengine_external_dlls(raw);

    if enabled {
        let already_present = current
            .iter()
            .any(|existing| normalize_dll_key(existing) == target_key);
        if !already_present {
            let clean_val = dll_rel_path
                .trim()
                .strip_suffix(".disabled")
                .unwrap_or(dll_rel_path.trim())
                .replace('/', "\\");
            current.push(clean_val);
        }
    } else {
        current.retain(|existing| normalize_dll_key(existing) != target_key);
    }

    let formatted = if current.is_empty() {
        "[]".to_string()
    } else {
        let items: Vec<String> = current
            .iter()
            .map(|p| {
                let win_path = p.replace('/', "\\").replace('\\', "\\\\");
                format!("\"{win_path}\"")
            })
            .collect();
        format!("[ {} ]", items.join(", "))
    };

    let mut out = String::with_capacity(raw.len() + formatted.len());
    out.push_str(&raw[..start]);
    out.push_str(&formatted);
    out.push_str(&raw[end + 1..]);
    Ok(out)
}

pub(crate) fn is_builtin_engine_dll(fname_lower: &str) -> bool {
    let base = fname_lower.strip_suffix(".disabled").unwrap_or(fname_lower);
    matches!(
        base,
        "steam_api64.dll"
            | "steam_api.dll"
            | "unityplayer.dll"
            | "xinputinterface64.dll"
            | "incontrolnative.dll"
            | "modengine2.dll"
            | "bink2w64.dll"
            | "amd_ags_x64.dll"
            | "oo2core_6_win64.dll"
            | "eossdk-win64-shipping.dll"
            | "scylla_hide.dll"
            | "hooklibraryx64.dll"
            | "tomlplusplus.dll"
    ) || base.starts_with("vcruntime")
        || base.starts_with("msvcp")
        || base.starts_with("d3dcompiler")
}

pub(crate) fn is_known_injector_dll(fname_lower: &str) -> bool {
    matches!(
        fname_lower,
        "dinput8.dll"
            | "dinput8.dll.disabled"
            | "version.dll"
            | "version.dll.disabled"
            | "winhttp.dll"
            | "winhttp.dll.disabled"
            | "dxgi.dll"
            | "dxgi.dll.disabled"
    )
}

pub(crate) fn is_modengine_internal_dll_path(rel_lower: &str) -> bool {
    rel_lower.contains("modengine2/bin/")
}

/// Locates the primary ModEngine2 `config_*.toml` for `game_name` inside `base_dir`
/// (checking `base_dir` first, then 1-level subdirectories such as `ModEngine2/`).
pub(crate) fn find_primary_modengine_config(base_dir: &Path, game_name: &str) -> Option<PathBuf> {
    let canonical_base = fs::canonicalize(base_dir).ok()?;
    let game_name_lower = game_name.to_ascii_lowercase();
    let mut candidates: Vec<(usize, PathBuf)> = Vec::new();

    let mut dirs_to_check = vec![(canonical_base.clone(), 0usize)];
    if let Ok(entries) = fs::read_dir(&canonical_base) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                let lower = entry.file_name().to_string_lossy().to_ascii_lowercase();
                if !lower.starts_with('.') {
                    dirs_to_check.push((p, 1));
                }
            }
        }
    }

    for (dir, depth) in dirs_to_check {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if meta.file_type().is_symlink()
                || !meta.file_type().is_file()
                || meta.len() > MAX_CONFIG_FILE_BYTES
            {
                continue;
            }
            let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let lower = fname.to_ascii_lowercase();
            if lower.starts_with("config_")
                && lower.ends_with(".toml")
                && !is_modengine_template_for_other_game(&lower, &game_name_lower)
            {
                if let Ok(raw) = fs::read_to_string(&path) {
                    if find_external_dlls_array_span(&raw).is_some() {
                        candidates.push((depth, path));
                    }
                }
            }
        }
    }

    candidates.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    candidates.into_iter().next().map(|(_, p)| p)
}

fn classify_config_kind(
    fname_lower: &str,
    rel_lower: &str,
    is_other_game_template: bool,
) -> &'static str {
    if is_other_game_template {
        return "template";
    }
    if fname_lower.starts_with("config_") && fname_lower.ends_with(".toml")
        || fname_lower.starts_with("modengine")
        || fname_lower == "scylla_hide.ini"
        || fname_lower == "dinput8.ini"
        || fname_lower == "mod_loader_config.ini"
        || fname_lower.starts_with("elden_mod_loader")
        || rel_lower.contains("modengine2/bin/")
    {
        return "loader";
    }
    "mod"
}

/// Extracts `name`, `author`, `version` from a Don't Starve Together `modinfo.lua` file.
pub fn parse_modinfo_lua(raw: &str) -> (Option<String>, Option<String>, Option<String>) {
    let mut name = None;
    let mut author = None;
    let mut version = None;

    for line in raw.lines().take(80) {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("--") {
            continue;
        }
        let Some((lhs, rhs)) = trimmed.split_once('=') else {
            continue;
        };
        let key = lhs.trim();
        let val_part = rhs.trim();
        let extracted = if let Some(rest) = val_part.strip_prefix('"') {
            rest.split('"').next().map(str::trim)
        } else if let Some(rest) = val_part.strip_prefix('\'') {
            rest.split('\'').next().map(str::trim)
        } else {
            None
        };
        let Some(val) = extracted.filter(|s| !s.is_empty()) else {
            continue;
        };
        match key {
            "name" if name.is_none() => name = Some(val.to_string()),
            "author" if author.is_none() => author = Some(val.to_string()),
            "version" if version.is_none() => version = Some(val.to_string()),
            _ => {}
        }
    }

    (name, author, version)
}

fn read_workshop_mod_metadata(mod_dir: &Path) -> (Option<String>, Option<String>, Option<String>) {
    // 1. Don't Starve Together: modinfo.lua
    if let Ok(raw) = fs::read_to_string(mod_dir.join("modinfo.lua")) {
        let meta = parse_modinfo_lua(&raw);
        if meta.0.is_some() {
            return meta;
        }
    }

    // 2. Paradox games: descriptor.mod (`name="..."`)
    if let Ok(raw) = fs::read_to_string(mod_dir.join("descriptor.mod")) {
        let meta = parse_modinfo_lua(&raw);
        if meta.0.is_some() {
            return meta;
        }
    }

    // 3. JSON manifests (manifest.json, mod.json, info.json)
    for fname in ["manifest.json", "mod.json", "info.json"] {
        if let Ok(raw) = fs::read_to_string(mod_dir.join(fname)) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                let name = val
                    .get("name")
                    .or_else(|| val.get("Name"))
                    .or_else(|| val.get("title"))
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .map(ToString::to_string);
                if name.is_some() {
                    let author = val
                        .get("author")
                        .or_else(|| val.get("Author"))
                        .and_then(|v| v.as_str())
                        .map(ToString::to_string);
                    let version = val
                        .get("version")
                        .or_else(|| val.get("Version"))
                        .and_then(|v| v.as_str())
                        .map(ToString::to_string);
                    return (name, author, version);
                }
            }
        }
    }

    // 4. RimWorld / XML About/About.xml (`<name>...</name>`)
    if let Ok(raw) = fs::read_to_string(mod_dir.join("About/About.xml")) {
        if let Some(start) = raw.find("<name>") {
            let after = &raw[start + 6..];
            if let Some(end) = after.find("</name>") {
                let n = after[..end].trim();
                if !n.is_empty() {
                    return (Some(n.to_string()), None, None);
                }
            }
        }
    }

    (None, None, None)
}

/// Scans Steam Workshop mods for `app_id` across the game's library and primary Steam root.
pub fn scan_steam_workshop_mods(
    library_path: &Path,
    steam_root: &Path,
    app_id: &str,
) -> Vec<WorkshopModEntry> {
    let mut workshop_roots = vec![library_path.join("steamapps/workshop")];
    let primary = steam_root.join("steamapps/workshop");
    if primary != workshop_roots[0] {
        workshop_roots.push(primary);
    }

    let mut acf_meta: HashMap<String, (u64, u64)> = HashMap::new();
    let mut found_dirs: HashMap<String, PathBuf> = HashMap::new();

    for ws_root in &workshop_roots {
        let acf_path = ws_root.join(format!("appworkshop_{app_id}.acf"));
        if let Ok(raw) = fs::read_to_string(&acf_path) {
            if let Ok(parsed) = parse_text_vdf(&raw) {
                if let Some(items) = parsed
                    .get_ci("AppWorkshop")
                    .and_then(|n| n.get_ci("WorkshopItemsInstalled"))
                    .and_then(|n| n.as_map())
                {
                    for (ws_id, item_node) in items {
                        let size = item_node
                            .get_str_ci("size")
                            .and_then(|s| s.parse::<u64>().ok())
                            .unwrap_or(0);
                        let updated = item_node
                            .get_str_ci("timeupdated")
                            .and_then(|s| s.parse::<u64>().ok())
                            .unwrap_or(0);
                        acf_meta.entry(ws_id.clone()).or_insert((size, updated));
                        let mod_dir = ws_root.join("content").join(app_id).join(ws_id);
                        if mod_dir.is_dir() {
                            found_dirs.entry(ws_id.clone()).or_insert(mod_dir);
                        }
                    }
                }
            }
        }

        // Also scan content/<app_id>/* in case any workshop folder isn't listed in .acf
        let content_dir = ws_root.join("content").join(app_id);
        if let Ok(entries) = fs::read_dir(&content_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_dir() {
                    continue;
                }
                let ws_id = entry.file_name().to_string_lossy().to_string();
                if ws_id.chars().all(|c| c.is_ascii_digit()) {
                    found_dirs.entry(ws_id).or_insert(p);
                }
            }
        }
    }

    let mut mods: Vec<WorkshopModEntry> = found_dirs
        .into_iter()
        .map(|(ws_id, dir)| {
            let (size_bytes, updated_at) = acf_meta.get(&ws_id).copied().unwrap_or((0, 0));
            let (name_opt, author, version) = read_workshop_mod_metadata(&dir);
            let name = name_opt.unwrap_or_else(|| format!("Workshop Mod #{ws_id}"));
            WorkshopModEntry {
                workshop_id: ws_id,
                name,
                author,
                version,
                size_bytes,
                updated_at,
                path: dir.display().to_string(),
            }
        })
        .collect();

    mods.sort_by_key(|m| m.name.to_lowercase());
    mods
}

fn scan_mod_manage_overview(
    base_dir: &Path,
    app_id: &str,
    game_name: &str,
    workshop_mods: Vec<WorkshopModEntry>,
) -> ModManageOverviewResponse {
    let mut modengine_configs = Vec::new();
    let mut dll_mods = Vec::new();
    let mut config_files = Vec::new();
    let mut seen_configs = HashSet::new();
    let mut seen_dlls = HashSet::new();
    let mut external_dll_rel_paths: Vec<String> = Vec::new();
    let mut active_external_dll_keys: HashSet<String> = HashSet::new();
    let mut root_dll_candidates: Vec<String> = Vec::new();
    let game_name_lower = game_name.to_ascii_lowercase();

    if !base_dir.is_dir() {
        return ModManageOverviewResponse {
            app_id: app_id.to_string(),
            base_dir: base_dir.display().to_string(),
            modengine_configs,
            dll_mods,
            config_files,
            workshop_mods,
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

            let is_other_game_template =
                is_modengine_template_for_other_game(&lower, &game_name_lower);

            // 1. ModEngine2 config_*.toml (skip unrelated game templates like armoredcore6/darksouls3)
            if lower.starts_with("config_")
                && lower.ends_with(".toml")
                && !is_other_game_template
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
                    // Also collect any `external_dlls = [...]` referenced by this active config
                    let cfg_dir = path.parent().unwrap_or(&canonical_base);
                    for ext_dll in parse_modengine_external_dlls(&raw) {
                        active_external_dll_keys.insert(normalize_dll_key(&ext_dll));
                        for candidate in [
                            cfg_dir.join(&ext_dll),
                            cfg_dir.join(format!("{ext_dll}.disabled")),
                            canonical_base.join(&ext_dll),
                            canonical_base.join(format!("{ext_dll}.disabled")),
                        ] {
                            if candidate.is_file() {
                                if let Ok(canon) = fs::canonicalize(&candidate) {
                                    if let Ok(r) = canon.strip_prefix(&canonical_base) {
                                        let rel_str = r.to_string_lossy().replace('\\', "/");
                                        active_external_dll_keys
                                            .insert(normalize_dll_key(&rel_str));
                                        external_dll_rel_paths.push(rel_str);
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // 2. Toggleable DLL mods inside mod-related folders (or known DLL injectors at root/Game)
            let is_builtin = is_builtin_engine_dll(&lower);
            let in_mod_folder = rel_lower.contains("mods/")
                || rel_lower.contains("mod/")
                || rel_lower.contains("dll/")
                || rel_lower.contains("dlls/")
                || rel_lower.contains("bepinex/plugins/")
                || rel_lower.starts_with("plugins/")
                || rel_lower.contains("seamlesscoop/");
            let is_known_injector = is_known_injector_dll(&lower);

            if !is_builtin
                && !is_modengine_internal_dll_path(&rel_lower)
                && (lower.ends_with(".dll") || lower.ends_with(".dll.disabled"))
            {
                if (in_mod_folder || is_known_injector) && seen_dlls.insert(rel.clone()) {
                    let enabled = lower.ends_with(".dll");
                    let raw_name = fname.strip_suffix(".disabled").unwrap_or(fname).to_string();
                    let display_name = humanize_mod_name(&raw_name);
                    dll_mods.push(DllModEntry {
                        name: raw_name,
                        display_name,
                        rel_path: rel.clone(),
                        enabled,
                        config_rel_path: None,
                        modengine_config_rel_path: None,
                    });
                } else if depth <= 2 {
                    // Track root-level & subfolder DLLs (e.g. ermerchant.dll or MyMod/MyMod.dll)
                    // for ModEngine2 setups
                    root_dll_candidates.push(rel.clone());
                }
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
                let config_kind =
                    classify_config_kind(&lower, &rel_lower, is_other_game_template).to_string();
                config_files.push(ModConfigFileSummary {
                    name: fname.to_string(),
                    rel_path: rel,
                    size_bytes: meta.len(),
                    settings_count,
                    config_kind,
                });
            }
        }
    }

    // Add any external_dlls referenced by ModEngine2 that weren't already picked up by folder heuristics
    for ext_rel in external_dll_rel_paths {
        let lower = ext_rel.to_ascii_lowercase();
        if (lower.ends_with(".dll") || lower.ends_with(".dll.disabled"))
            && seen_dlls.insert(ext_rel.clone())
        {
            let fname = Path::new(&ext_rel)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or(&ext_rel);
            let enabled = lower.ends_with(".dll");
            let raw_name = fname.strip_suffix(".disabled").unwrap_or(fname).to_string();
            let display_name = humanize_mod_name(&raw_name);
            dll_mods.push(DllModEntry {
                name: raw_name,
                display_name,
                rel_path: ext_rel,
                enabled,
                config_rel_path: None,
                modengine_config_rel_path: None,
            });
        }
    }

    // If this is a ModEngine2 directory, include root-level DLL mods (e.g. AutoPickup.dll not yet
    // listed in external_dlls) and drive their enabled/disabled state from `external_dlls`.
    modengine_configs.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    if let Some(primary_me_cfg) = modengine_configs.first() {
        for root_rel in root_dll_candidates {
            let lower = root_rel.to_ascii_lowercase();
            if seen_dlls.insert(root_rel.clone()) {
                let fname = Path::new(&root_rel)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(&root_rel);
                let raw_name = fname.strip_suffix(".disabled").unwrap_or(fname).to_string();
                let display_name = humanize_mod_name(&raw_name);
                let in_ext = active_external_dll_keys.contains(&normalize_dll_key(&root_rel));
                dll_mods.push(DllModEntry {
                    name: raw_name,
                    display_name,
                    rel_path: root_rel,
                    enabled: in_ext && lower.ends_with(".dll"),
                    config_rel_path: None,
                    modengine_config_rel_path: Some(primary_me_cfg.rel_path.clone()),
                });
            }
        }

        // Any DLL already in dll_mods for a ModEngine2 setup is also toggled via `external_dlls`
        for dll in &mut dll_mods {
            if dll.modengine_config_rel_path.is_none() {
                let in_ext = active_external_dll_keys.contains(&normalize_dll_key(&dll.rel_path));
                dll.enabled = in_ext && dll.rel_path.to_ascii_lowercase().ends_with(".dll");
                dll.modengine_config_rel_path = Some(primary_me_cfg.rel_path.clone());
            }
        }
    }

    // Pair each DLL mod with its matching config file by stem (e.g. AutoPickup.dll <-> AutoPickup.toml)
    let mut cfg_by_stem: HashMap<String, String> = HashMap::new();
    for cfg in &config_files {
        if cfg.config_kind == "mod" {
            if let Some(stem) = Path::new(&cfg.name).file_stem().and_then(|s| s.to_str()) {
                cfg_by_stem
                    .entry(stem.to_ascii_lowercase())
                    .or_insert_with(|| cfg.rel_path.clone());
            }
        }
    }
    for dll in &mut dll_mods {
        if let Some(stem) = Path::new(&dll.name).file_stem().and_then(|s| s.to_str()) {
            if let Some(cfg_rel) = cfg_by_stem.get(&stem.to_ascii_lowercase()) {
                dll.config_rel_path = Some(cfg_rel.clone());
            }
        }
    }

    dll_mods.sort_by_key(|d| d.display_name.to_lowercase());
    config_files.sort_by_key(|c| c.rel_path.to_lowercase());

    ModManageOverviewResponse {
        app_id: app_id.to_string(),
        base_dir: canonical_base.display().to_string(),
        modengine_configs,
        dll_mods,
        config_files,
        workshop_mods,
    }
}

fn find_game_entry(app_id: &str) -> Option<SteamGame> {
    let resp = scan_steam_games(&steam_root_dir());
    resp.games.into_iter().find(|g| g.app_id == app_id)
}

fn find_game_base_dir(app_id: &str) -> Option<PathBuf> {
    find_game_entry(app_id).map(|g| PathBuf::from(g.install_dir))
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
        let game = find_game_entry(&app_id_clone)?;
        let base_dir = PathBuf::from(&game.install_dir);
        let workshop_mods = if game.is_non_steam {
            Vec::new()
        } else {
            scan_steam_workshop_mods(
                Path::new(&game.library_path),
                &steam_root_dir(),
                &app_id_clone,
            )
        };
        Some(scan_mod_manage_overview(
            &base_dir,
            &app_id_clone,
            &game.name,
            workshop_mods,
        ))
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
            ToggleModRequest::ModengineExternalDll {
                config_rel_path,
                dll_rel_path,
                enabled,
            } => {
                if dll_rel_path.contains('"')
                    || dll_rel_path.contains('\n')
                    || dll_rel_path.contains('\r')
                {
                    return Err(anyhow!("invalid characters in DLL path"));
                }
                let _ = sanitize_rel_path(&dll_rel_path)?;

                // If enabling a `.dll.disabled` file, restore its `.dll` filename first
                let mut effective_dll_rel = dll_rel_path.clone();
                if enabled && dll_rel_path.to_ascii_lowercase().ends_with(".dll.disabled") {
                    if let Ok(dll_path) = resolve_file_in_game_dir(&base_dir, &dll_rel_path) {
                        if let Some(fname) = dll_path.file_name().and_then(|n| n.to_str()) {
                            let restored_name = fname.strip_suffix(".disabled").unwrap_or(fname);
                            let restored_path = dll_path.with_file_name(restored_name);
                            if !restored_path.exists() {
                                fs::rename(&dll_path, &restored_path)?;
                            }
                            effective_dll_rel = dll_rel_path
                                .strip_suffix(".disabled")
                                .unwrap_or(&dll_rel_path)
                                .to_string();
                        }
                    }
                }

                let target = resolve_file_in_game_dir(&base_dir, &config_rel_path)?;
                if !target
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("toml"))
                    .unwrap_or(false)
                {
                    return Err(anyhow!("ModEngine2 config must be a .toml file"));
                }
                let cfg_parent_prefix = Path::new(&config_rel_path)
                    .parent()
                    .map(|p| p.to_string_lossy().replace('\\', "/"))
                    .filter(|s| !s.is_empty());
                let dll_entry_for_toml = if let Some(prefix) = cfg_parent_prefix {
                    let norm_eff = effective_dll_rel.replace('\\', "/");
                    norm_eff
                        .strip_prefix(&format!("{prefix}/"))
                        .unwrap_or(&effective_dll_rel)
                        .to_string()
                } else {
                    effective_dll_rel.clone()
                };

                let raw = fs::read_to_string(&target)?;
                let updated =
                    toggle_modengine_external_dll_in_toml(&raw, &dll_entry_for_toml, enabled)?;
                let backup = backup_config_file(&target, &backup_root, &app_id)?;
                let tmp = target.with_extension("toml.tmp");
                fs::write(&tmp, updated)?;
                fs::rename(&tmp, &target)?;
                Ok(ToggleModResponse {
                    ok: true,
                    new_rel_path: Some(effective_dll_rel.clone()),
                    backup_path: Some(backup.display().to_string()),
                    message: format!(
                        "{} {} in {}",
                        humanize_mod_name(&effective_dll_rel),
                        if enabled { "enabled" } else { "disabled" },
                        config_rel_path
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

    #[test]
    fn humanizes_mod_names_and_filters_other_game_templates() {
        assert_eq!(humanize_mod_name("AutoPickup.dll"), "Auto Pickup");
        assert_eq!(
            humanize_mod_name("Zibinha_DropRate.dll.disabled"),
            "Zibinha Drop Rate"
        );
        assert!(is_modengine_template_for_other_game(
            "config_armoredcore6.toml",
            "elden ring (offline mod)"
        ));
        assert!(is_modengine_template_for_other_game(
            "config_darksouls3.toml",
            "elden ring"
        ));
        assert!(!is_modengine_template_for_other_game(
            "config_eldenring.toml",
            "elden ring (offline mod)"
        ));

        let toml_cfg = r#"
# Header comment
[modengine]
external_dlls = [ "Zibinha_DropRate.dll", "RuneMultiplier.dll" ]
"#;
        assert_eq!(
            parse_modengine_external_dlls(toml_cfg),
            vec!["Zibinha_DropRate.dll", "RuneMultiplier.dll"]
        );

        let added =
            toggle_modengine_external_dll_in_toml(toml_cfg, "AutoPickup.dll", true).unwrap();
        assert!(added.contains("# Header comment"));
        assert_eq!(
            parse_modengine_external_dlls(&added),
            vec![
                "Zibinha_DropRate.dll",
                "RuneMultiplier.dll",
                "AutoPickup.dll"
            ]
        );

        let removed =
            toggle_modengine_external_dll_in_toml(&added, "RuneMultiplier.dll", false).unwrap();
        assert_eq!(
            parse_modengine_external_dlls(&removed),
            vec!["Zibinha_DropRate.dll", "AutoPickup.dll"]
        );
    }

    #[test]
    fn scans_steam_workshop_mods_with_dst_modinfo() {
        let base = std::env::temp_dir().join(format!(
            "deck-agent-ws-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let ws_root = base.join("steamapps/workshop");
        let mod_dir = ws_root.join("content/322330/378160973");
        fs::create_dir_all(&mod_dir).unwrap();

        fs::write(
            ws_root.join("appworkshop_322330.acf"),
            r#"
"AppWorkshop"
{
	"appid"		"322330"
	"WorkshopItemsInstalled"
	{
		"378160973"
		{
			"size"		"1048576"
			"timeupdated"		"1735000000"
		}
	}
}
"#,
        )
        .unwrap();

        fs::write(
            mod_dir.join("modinfo.lua"),
            r#"
name = "Global Positions"
author = "rezecib"
version = "1.7.6"
"#,
        )
        .unwrap();

        let mods = scan_steam_workshop_mods(&base, &base, "322330");
        assert_eq!(mods.len(), 1);
        assert_eq!(mods[0].workshop_id, "378160973");
        assert_eq!(mods[0].name, "Global Positions");
        assert_eq!(mods[0].author.as_deref(), Some("rezecib"));
        assert_eq!(mods[0].version.as_deref(), Some("1.7.6"));
        assert_eq!(mods[0].size_bytes, 1_048_576);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn parses_crlf_ini_booleans_and_comment_descriptions() {
        let raw = "[ermerchant]\r\n\r\n; Automatically sell weapons upgraded to the highest level you've gotten on a\r\n; given character. Change to false to make all weapons sold at +0.\r\nauto_upgrade_weapons = true\r\n\r\n; Make everything in the shop cost 0 runes to buy.\r\nall_items_free = false\r\n";
        let settings = parse_quick_settings(raw);
        assert_eq!(settings.len(), 2);
        assert_eq!(settings[0].section, "ermerchant");
        assert_eq!(settings[0].key, "auto_upgrade_weapons");
        assert_eq!(settings[0].kind, "bool");
        assert_eq!(settings[0].value, "true");
        assert!(settings[0]
            .description
            .as_deref()
            .unwrap_or("")
            .contains("Automatically sell weapons"));
        assert_eq!(settings[1].key, "all_items_free");
        assert_eq!(settings[1].kind, "bool");
        assert_eq!(settings[1].value, "false");
        assert_eq!(
            settings[1].description.as_deref(),
            Some("Make everything in the shop cost 0 runes to buy.")
        );
    }
}
