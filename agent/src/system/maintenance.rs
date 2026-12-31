use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use crate::steam::games::scan_steam_games;
use crate::steam::shortcuts::{backups_dir, list_registered_shortcut_appids, steam_root_dir};
use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Steam Non-Steam shortcut AppIDs have the high bit (0x80000000) set.
const NON_STEAM_APPID_BIT: u64 = 0x8000_0000;

#[derive(Debug, Clone, Serialize)]
pub struct StorageVolume {
    pub label: String,
    pub mount_point: String,
    pub is_sd_card: bool,
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub available_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct StorageBreakdownItem {
    pub category: String,
    pub path: String,
    pub bytes: u64,
    pub is_sd_card: bool,
}

#[derive(Debug, Serialize)]
pub struct StorageOverviewResponse {
    pub volumes: Vec<StorageVolume>,
    pub breakdown: Vec<StorageBreakdownItem>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OrphanKind {
    Compatdata,
    Shadercache,
}

#[derive(Debug, Clone, Serialize)]
pub struct OrphanEntry {
    pub app_id: String,
    pub kind: OrphanKind,
    pub path: String,
    pub size_bytes: u64,
    pub is_sd_card: bool,
}

#[derive(Debug, Serialize)]
pub struct OrphansScanResponse {
    pub orphans: Vec<OrphanEntry>,
    pub total_reclaimable_bytes: u64,
    pub installed_app_count: usize,
    pub protected_non_steam_count: usize,
}

#[derive(Debug, Deserialize)]
pub struct CleanOrphansRequest {
    pub paths: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct CleanOrphansResponse {
    pub deleted_count: usize,
    pub freed_bytes: u64,
    pub errors: Vec<String>,
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/home/deck"))
}

/// Computes total file size under `root` without following symlinks
/// (critical for Proton prefixes where `dosdevices/z:` links to `/`).
pub fn dir_size_bytes(root: &Path) -> u64 {
    let mut total = 0u64;
    let mut stack = vec![root.to_path_buf()];

    while let Some(current) = stack.pop() {
        let Ok(entries) = fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            let ft = meta.file_type();
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                stack.push(path);
            } else if ft.is_file() {
                total = total.saturating_add(meta.len());
            }
        }
    }

    total
}

fn query_df_volume(path: &Path, label: String, is_sd_card: bool) -> Option<StorageVolume> {
    if !path.exists() {
        return None;
    }
    let output = Command::new("df")
        .args(["-B1", "--output=size,used,avail,target"])
        .arg(path)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let line = stdout.lines().nth(1)?.trim();
    let mut parts = line.split_whitespace();
    let total_bytes = parts.next()?.parse::<u64>().ok()?;
    let used_bytes = parts.next()?.parse::<u64>().ok()?;
    let available_bytes = parts.next()?.parse::<u64>().ok()?;
    let mount_point = parts.collect::<Vec<_>>().join(" ");
    if mount_point.is_empty() {
        return None;
    }

    Some(StorageVolume {
        label,
        mount_point,
        is_sd_card,
        total_bytes,
        used_bytes,
        available_bytes,
    })
}

/// Discovers Internal SSD and mounted microSD volumes using `df -B1` (fast, no tree walk).
pub fn collect_storage_volumes(home: &Path) -> Vec<StorageVolume> {
    let mut volumes = Vec::new();
    let mut seen_mounts = HashSet::new();

    if let Some(vol) = query_df_volume(home, "Internal SSD".to_string(), false) {
        if seen_mounts.insert(vol.mount_point.clone()) {
            volumes.push(vol);
        }
    }

    // Check mounted microSD cards under /run/media/* (including SteamOS /run/media/deck/*)
    let media_root = Path::new("/run/media");
    if let Ok(entries) = fs::read_dir(media_root) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_string();
            // SteamOS 3.5+ mounts under /run/media/deck/<label>; older uses /run/media/mmcblk0p1
            if name == "deck" {
                if let Ok(sub_entries) = fs::read_dir(&p) {
                    for sub in sub_entries.flatten() {
                        let sub_path = sub.path();
                        if sub_path.is_dir() {
                            let sub_name = sub.file_name().to_string_lossy().to_string();
                            if let Some(vol) =
                                query_df_volume(&sub_path, format!("microSD ({sub_name})"), true)
                            {
                                if seen_mounts.insert(vol.mount_point.clone()) {
                                    volumes.push(vol);
                                }
                            }
                        }
                    }
                }
            } else if let Some(vol) = query_df_volume(&p, format!("microSD ({name})"), true) {
                if seen_mounts.insert(vol.mount_point.clone()) {
                    volumes.push(vol);
                }
            }
        }
    }

    volumes
}

fn collect_storage_overview(
    steam_root: &Path,
    home: &Path,
    backup_root: &Path,
) -> StorageOverviewResponse {
    let mut volumes = collect_storage_volumes(home);
    let mut seen_mounts: HashSet<String> = volumes.iter().map(|v| v.mount_point.clone()).collect();

    let games_resp = scan_steam_games(steam_root);
    let libraries = games_resp.libraries;
    let mut games_bytes_by_lib: std::collections::HashMap<String, u64> =
        std::collections::HashMap::new();
    for g in &games_resp.games {
        if !g.is_non_steam {
            *games_bytes_by_lib
                .entry(g.library_path.clone())
                .or_insert(0) += g.size_on_disk;
        }
    }
    let mut breakdown = Vec::new();

    for lib in &libraries {
        let lib_path = Path::new(&lib.path);
        // Also ensure any Steam library on an SD card has its volume listed
        if lib.is_sd_card {
            let lbl = if lib.label.is_empty() {
                "microSD".to_string()
            } else {
                format!("microSD ({})", lib.label)
            };
            if let Some(vol) = query_df_volume(lib_path, lbl, true) {
                if seen_mounts.insert(vol.mount_point.clone()) {
                    volumes.push(vol);
                }
            }
        }

        let steamapps = lib_path.join("steamapps");
        let suffix = if lib.is_sd_card {
            " (microSD)"
        } else {
            " (SSD)"
        };

        let common = steamapps.join("common");
        if common.is_dir() {
            // Sum `SizeOnDisk` from Steam's appmanifest_*.acf (instant) instead of walking
            // hundreds of thousands of game assets on microSD.
            let games_bytes = games_bytes_by_lib.get(&lib.path).copied().unwrap_or(0);
            breakdown.push(StorageBreakdownItem {
                category: format!("Steam Games{suffix}"),
                path: common.display().to_string(),
                bytes: games_bytes,
                is_sd_card: lib.is_sd_card,
            });
        }

        let compat = steamapps.join("compatdata");
        if compat.is_dir() {
            breakdown.push(StorageBreakdownItem {
                category: format!("Proton compatdata{suffix}"),
                path: compat.display().to_string(),
                bytes: dir_size_bytes(&compat),
                is_sd_card: lib.is_sd_card,
            });
        }

        let shader = steamapps.join("shadercache");
        if shader.is_dir() {
            breakdown.push(StorageBreakdownItem {
                category: format!("Shader Cache{suffix}"),
                path: shader.display().to_string(),
                bytes: dir_size_bytes(&shader),
                is_sd_card: lib.is_sd_card,
            });
        }
    }

    let apps_dir = home.join("Applications");
    if apps_dir.is_dir() {
        breakdown.push(StorageBreakdownItem {
            category: "Applications (AppImages)".to_string(),
            path: apps_dir.display().to_string(),
            bytes: dir_size_bytes(&apps_dir),
            is_sd_card: false,
        });
    }

    if backup_root.is_dir() {
        breakdown.push(StorageBreakdownItem {
            category: "Deck Agent Backups".to_string(),
            path: backup_root.display().to_string(),
            bytes: dir_size_bytes(backup_root),
            is_sd_card: false,
        });
    }

    breakdown.sort_by_key(|item| std::cmp::Reverse(item.bytes));

    StorageOverviewResponse { volumes, breakdown }
}

fn is_protected_non_steam_id(app_id: &str, shortcut_ids: &HashSet<String>) -> bool {
    if shortcut_ids.contains(app_id) {
        return true;
    }
    if let Ok(num) = app_id.parse::<u64>() {
        if num >= NON_STEAM_APPID_BIT {
            return true;
        }
    }
    false
}

/// Scans all Steam libraries for `compatdata` and `shadercache` folders whose numeric AppID
/// does not match any installed Steam game, Steam global (`0`), or Non-Steam shortcut.
pub fn scan_orphaned_data(steam_root: &Path) -> OrphansScanResponse {
    let games_resp = scan_steam_games(steam_root);
    let installed_ids: HashSet<String> =
        games_resp.games.iter().map(|g| g.app_id.clone()).collect();
    let shortcut_ids = list_registered_shortcut_appids(steam_root);

    let mut orphans = Vec::new();
    let mut protected_non_steam_count = 0usize;

    for lib in &games_resp.libraries {
        let steamapps = Path::new(&lib.path).join("steamapps");
        for (subdir, kind) in [
            ("compatdata", OrphanKind::Compatdata),
            ("shadercache", OrphanKind::Shadercache),
        ] {
            let container = steamapps.join(subdir);
            let Ok(entries) = fs::read_dir(&container) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let Ok(meta) = fs::symlink_metadata(&path) else {
                    continue;
                };
                if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                    continue;
                }
                let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if name.is_empty() || name == "0" || !name.chars().all(|c| c.is_ascii_digit()) {
                    continue;
                }
                if installed_ids.contains(name) {
                    continue;
                }
                if is_protected_non_steam_id(name, &shortcut_ids) {
                    protected_non_steam_count += 1;
                    continue;
                }

                let size_bytes = dir_size_bytes(&path);
                orphans.push(OrphanEntry {
                    app_id: name.to_string(),
                    kind: kind.clone(),
                    path: path.display().to_string(),
                    size_bytes,
                    is_sd_card: lib.is_sd_card,
                });
            }
        }
    }

    orphans.sort_by_key(|o| std::cmp::Reverse(o.size_bytes));
    let total_reclaimable_bytes = orphans.iter().map(|o| o.size_bytes).sum();

    OrphansScanResponse {
        orphans,
        total_reclaimable_bytes,
        installed_app_count: installed_ids.len(),
        protected_non_steam_count,
    }
}

/// Safely deletes only paths that are re-verified as active orphans in the current Steam libraries.
pub fn clean_orphans_impl(steam_root: &Path, requested_paths: &[String]) -> CleanOrphansResponse {
    let scan = scan_orphaned_data(steam_root);
    let mut allowed: HashSet<PathBuf> = HashSet::new();
    for orphan in &scan.orphans {
        if let Ok(canon) = fs::canonicalize(&orphan.path) {
            allowed.insert(canon);
        }
    }

    let mut deleted_count = 0usize;
    let mut freed_bytes = 0u64;
    let mut errors = Vec::new();
    let mut already_handled = HashSet::new();

    for raw_path in requested_paths {
        let candidate = Path::new(raw_path);
        let Ok(meta) = fs::symlink_metadata(candidate) else {
            errors.push(format!("path not found: {raw_path}"));
            continue;
        };
        if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
            errors.push(format!("refused non-directory or symlink: {raw_path}"));
            continue;
        }
        let Ok(canon) = fs::canonicalize(candidate) else {
            errors.push(format!("failed to canonicalize: {raw_path}"));
            continue;
        };
        if !allowed.contains(&canon) {
            errors.push(format!(
                "refused: '{raw_path}' is not a verified orphaned compatdata/shadercache folder"
            ));
            continue;
        }
        if !already_handled.insert(canon.clone()) {
            continue;
        }

        let size = dir_size_bytes(&canon);
        match fs::remove_dir_all(&canon) {
            Ok(()) => {
                deleted_count += 1;
                freed_bytes = freed_bytes.saturating_add(size);
            }
            Err(e) => {
                errors.push(format!("failed to delete {}: {e}", canon.display()));
            }
        }
    }

    CleanOrphansResponse {
        deleted_count,
        freed_bytes,
        errors,
    }
}

pub async fn storage_overview(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<StorageOverviewResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let resp = tokio::task::spawn_blocking(move || {
        collect_storage_overview(&steam_root_dir(), &home_dir(), &backups_dir())
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("storage scan failed: {e}")))?;

    Ok(Json(resp))
}

pub async fn scan_orphans(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<OrphansScanResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let resp = tokio::task::spawn_blocking(move || scan_orphaned_data(&steam_root_dir()))
        .await
        .map_err(|e| HttpApiError::internal(format!("orphan scan failed: {e}")))?;

    Ok(Json(resp))
}

pub async fn clean_orphans(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(body): Json<CleanOrphansRequest>,
) -> Result<Json<CleanOrphansResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    if body.paths.is_empty() {
        return Err(HttpApiError::bad_request("paths list cannot be empty"));
    }

    let paths = body.paths;
    let resp = tokio::task::spawn_blocking(move || clean_orphans_impl(&steam_root_dir(), &paths))
        .await
        .map_err(|e| HttpApiError::internal(format!("orphan cleanup failed: {e}")))?;

    if resp.deleted_count > 0 {
        state.audit_log.lock().await.record(
            "warning",
            "maintenance",
            "orphans_cleaned",
            None,
            format!(
                "Deleted {} orphaned folder(s), freed {} bytes",
                resp.deleted_count, resp.freed_bytes
            ),
        );
    }

    Ok(Json(resp))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_steam_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "deck-agent-maint-{tag}-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(dir.join("steamapps/common/InstalledGame")).unwrap();
        fs::create_dir_all(dir.join("steamapps/compatdata/1245620/pfx")).unwrap();
        fs::create_dir_all(dir.join("steamapps/compatdata/0/pfx")).unwrap();
        // Uninstalled game orphan
        fs::create_dir_all(dir.join("steamapps/compatdata/292030/pfx")).unwrap();
        fs::write(
            dir.join("steamapps/compatdata/292030/pfx/user.reg"),
            vec![b'a'; 1024],
        )
        .unwrap();
        fs::create_dir_all(dir.join("steamapps/shadercache/292030")).unwrap();
        fs::write(
            dir.join("steamapps/shadercache/292030/dxvk.cache"),
            vec![b'b'; 512],
        )
        .unwrap();
        // Non-Steam shortcut (>= 0x80000000) must be protected!
        fs::create_dir_all(dir.join("steamapps/compatdata/3123456789/pfx")).unwrap();
        fs::write(
            dir.join("steamapps/compatdata/3123456789/pfx/nonsteam.reg"),
            b"keep",
        )
        .unwrap();

        let lib_vdf = format!(
            "\"libraryfolders\"\n{{\n\t\"0\"\n\t{{\n\t\t\"path\"\t\t\"{}\"\n\t}}\n}}\n",
            dir.display()
        );
        fs::write(dir.join("steamapps/libraryfolders.vdf"), lib_vdf).unwrap();

        let manifest = r#"
"AppState"
{
	"appid"		"1245620"
	"name"		"ELDEN RING"
	"installdir"		"InstalledGame"
}
"#;
        fs::write(dir.join("steamapps/appmanifest_1245620.acf"), manifest).unwrap();
        dir
    }

    #[test]
    fn scans_orphans_while_protecting_installed_zero_and_non_steam() {
        let root = temp_steam_root("scan");
        let scan = scan_orphaned_data(&root);

        assert_eq!(scan.installed_app_count, 1);
        assert_eq!(scan.protected_non_steam_count, 1);
        assert_eq!(scan.orphans.len(), 2);
        assert!(scan.orphans.iter().all(|o| o.app_id == "292030"));
        assert_eq!(scan.total_reclaimable_bytes, 1536);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn clean_orphans_deletes_verified_and_refuses_installed_or_arbitrary() {
        let root = temp_steam_root("clean");
        let valid_orphan = root
            .join("steamapps/compatdata/292030")
            .display()
            .to_string();
        let installed_compat = root
            .join("steamapps/compatdata/1245620")
            .display()
            .to_string();
        let non_steam_compat = root
            .join("steamapps/compatdata/3123456789")
            .display()
            .to_string();

        let resp = clean_orphans_impl(
            &root,
            &[
                valid_orphan,
                installed_compat.clone(),
                non_steam_compat.clone(),
            ],
        );

        assert_eq!(resp.deleted_count, 1);
        assert_eq!(resp.freed_bytes, 1024);
        assert_eq!(resp.errors.len(), 2);
        assert!(!root.join("steamapps/compatdata/292030").exists());
        assert!(Path::new(&installed_compat).exists());
        assert!(Path::new(&non_steam_compat).exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn dir_size_skips_symlinks() {
        let dir = std::env::temp_dir().join(format!(
            "deck-agent-symlink-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let target = dir.join("outside");
        let pfx = dir.join("pfx");
        fs::create_dir_all(&target).unwrap();
        fs::create_dir_all(&pfx).unwrap();
        fs::write(target.join("big.bin"), vec![0u8; 4096]).unwrap();
        fs::write(pfx.join("local.bin"), vec![0u8; 128]).unwrap();
        symlink(&target, pfx.join("z_drive")).unwrap();

        assert_eq!(dir_size_bytes(&pfx), 128);
        let _ = fs::remove_dir_all(&dir);
    }
}
