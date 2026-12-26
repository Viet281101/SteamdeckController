use anyhow::{anyhow, Context, Result};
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

    // Update existing entry if matching Exe path
    for (_, val) in shortcuts_map.iter_mut() {
        if let VdfValue::Map(fields) = val {
            let same_exe = get_str_field_ci(fields, "Exe")
                .map(|e| e.trim_matches('"') == spec.exe.trim_matches('"'))
                .unwrap_or(false);
            if same_exe {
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
}
