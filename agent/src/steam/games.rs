use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use crate::steam::shortcuts::{
    backups_dir, find_steam_userdata_dirs, list_non_steam_shortcuts, steam_root_dir,
    update_shortcut_launch_options_for_all_users,
};
use crate::steam::steam_vdf::{
    get_launch_options, parse_text_vdf, update_localconfig_launch_options, TextVdfNode,
};
use axum::body::Body;
use axum::extract::{Path as AxumPath, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::Response;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
pub struct SteamLibrary {
    pub path: String,
    pub label: String,
    pub is_sd_card: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct SteamGame {
    pub app_id: String,
    pub name: String,
    pub library_path: String,
    pub install_dir: String,
    pub compatdata_dir: String,
    pub compatdata_pfx_dir: String,
    pub has_compatdata: bool,
    pub size_on_disk: u64,
    pub last_updated: u64,
    pub playtime_forever_mins: u64,
    pub playtime_2wks_mins: u64,
    pub last_played: u64,
    pub launch_options: String,
    pub is_sd_card: bool,
    pub is_tool: bool,
    pub is_non_steam: bool,
    pub exe_path: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct GamesListResponse {
    pub games: Vec<SteamGame>,
    pub libraries: Vec<SteamLibrary>,
}

#[derive(Debug, Deserialize)]
pub struct SetLaunchOptionsRequest {
    pub launch_options: String,
}

#[derive(Debug, Serialize)]
pub struct SetLaunchOptionsResponse {
    pub app_id: String,
    pub launch_options: String,
    pub users_updated: usize,
    pub backup_paths: Vec<String>,
}

fn is_sd_card_path(path: &Path) -> bool {
    path.to_string_lossy().starts_with("/run/media/")
}

fn is_steam_runtime_or_tool(app_id: &str, name: &str) -> bool {
    if app_id == "228980" {
        return true; // Steamworks Common Redistributables
    }
    let lower = name.to_ascii_lowercase();
    lower.starts_with("proton ")
        || lower == "proton"
        || lower.starts_with("steam linux runtime")
        || lower.starts_with("steamworks common redistributables")
        || lower == "steamvr"
}

/// Discovers all configured Steam library folders from `libraryfolders.vdf`,
/// always including `steam_root` as a fallback if present.
pub fn discover_libraries(steam_root: &Path) -> Vec<SteamLibrary> {
    let mut libraries = Vec::new();
    let mut seen = HashSet::new();

    let vdf_candidates = [
        steam_root.join("steamapps/libraryfolders.vdf"),
        steam_root.join("config/libraryfolders.vdf"),
    ];

    for vdf_path in &vdf_candidates {
        let Ok(raw) = fs::read_to_string(vdf_path) else {
            continue;
        };
        let Ok(parsed) = parse_text_vdf(&raw) else {
            continue;
        };
        let Some(folders) = parsed.get_ci("libraryfolders").and_then(|n| n.as_map()) else {
            continue;
        };
        for (_, node) in folders {
            if let Some(path_str) = node.get_str_ci("path") {
                let p = PathBuf::from(path_str);
                let key = p.to_string_lossy().to_string();
                if seen.insert(key.clone()) {
                    let label = node.get_str_ci("label").unwrap_or("").to_string();
                    libraries.push(SteamLibrary {
                        path: key,
                        label,
                        is_sd_card: is_sd_card_path(&p),
                    });
                }
            }
        }
        if !libraries.is_empty() {
            break;
        }
    }

    let root_str = steam_root.to_string_lossy().to_string();
    if steam_root.join("steamapps").is_dir() && seen.insert(root_str.clone()) {
        libraries.insert(
            0,
            SteamLibrary {
                path: root_str,
                label: String::new(),
                is_sd_card: is_sd_card_path(steam_root),
            },
        );
    }

    libraries
}

#[derive(Debug, Default, Clone)]
struct LocalAppMeta {
    launch_options: String,
    playtime_forever_mins: u64,
    playtime_2wks_mins: u64,
    last_played: u64,
}

fn load_all_local_app_meta(steam_root: &Path) -> HashMap<String, LocalAppMeta> {
    let mut result = HashMap::new();
    for (_, user_dir) in find_steam_userdata_dirs(steam_root) {
        let vdf_path = user_dir.join("config/localconfig.vdf");
        let Ok(raw) = fs::read_to_string(&vdf_path) else {
            continue;
        };
        let Ok(parsed) = parse_text_vdf(&raw) else {
            continue;
        };
        collect_local_app_meta_from_tree(&parsed, &mut result);
    }
    result
}

fn collect_local_app_meta_from_tree(root: &TextVdfNode, out: &mut HashMap<String, LocalAppMeta>) {
    let Some(apps) = root
        .get_ci("UserLocalConfigStore")
        .and_then(|n| n.get_ci("Software"))
        .and_then(|n| n.get_ci("Valve"))
        .and_then(|n| n.get_ci("Steam"))
        .and_then(|n| n.get_ci("apps"))
        .and_then(|n| n.as_map())
    else {
        return;
    };

    for (app_id, node) in apps {
        let entry = out.entry(app_id.clone()).or_default();

        if entry.launch_options.is_empty() {
            if let Some(opts) = get_launch_options(root, app_id) {
                if !opts.is_empty() {
                    entry.launch_options = opts;
                }
            }
        }

        if let Some(pt) = node
            .get_str_ci("Playtime")
            .and_then(|s| s.parse::<u64>().ok())
        {
            entry.playtime_forever_mins = entry.playtime_forever_mins.max(pt);
        }
        if let Some(pt2w) = node
            .get_str_ci("Playtime2wks")
            .and_then(|s| s.parse::<u64>().ok())
        {
            entry.playtime_2wks_mins = entry.playtime_2wks_mins.max(pt2w);
        }
        if let Some(lp) = node
            .get_str_ci("LastPlayed")
            .and_then(|s| s.parse::<u64>().ok())
        {
            entry.last_played = entry.last_played.max(lp);
        }
    }
}

/// Scans all Steam libraries for installed `appmanifest_*.acf` entries and enriches them
/// with compatdata paths, playtime metadata, and current `LaunchOptions`.
pub fn scan_steam_games(steam_root: &Path) -> GamesListResponse {
    let libraries = discover_libraries(steam_root);
    let local_meta_map = load_all_local_app_meta(steam_root);
    let mut games = Vec::new();
    let mut seen_app_ids = HashSet::new();

    for lib in &libraries {
        let steamapps = Path::new(&lib.path).join("steamapps");
        let Ok(entries) = fs::read_dir(&steamapps) else {
            continue;
        };

        for entry in entries.flatten() {
            let path = entry.path();
            let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !fname.starts_with("appmanifest_") || !fname.ends_with(".acf") {
                continue;
            }

            let Ok(raw) = fs::read_to_string(&path) else {
                continue;
            };
            let Ok(parsed) = parse_text_vdf(&raw) else {
                continue;
            };
            let Some(app_state) = parsed.get_ci("AppState") else {
                continue;
            };

            let Some(app_id) = app_state.get_str_ci("appid") else {
                continue;
            };
            if app_id.is_empty() || !seen_app_ids.insert(app_id.to_string()) {
                continue;
            }

            let name = app_state
                .get_str_ci("name")
                .unwrap_or("Unknown Game")
                .to_string();
            let install_rel = app_state.get_str_ci("installdir").unwrap_or("");
            let install_dir = steamapps.join("common").join(install_rel);

            // Compatdata may live in this library or the primary Steam root
            let lib_compat = steamapps.join("compatdata").join(app_id);
            let root_compat = steam_root.join("steamapps/compatdata").join(app_id);
            let compatdata_dir = if lib_compat.exists() {
                lib_compat
            } else if root_compat.exists() {
                root_compat
            } else {
                lib_compat
            };
            let compatdata_pfx_dir = compatdata_dir.join("pfx");
            let has_compatdata = compatdata_pfx_dir.is_dir();

            let size_on_disk = app_state
                .get_str_ci("SizeOnDisk")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            let last_updated = app_state
                .get_str_ci("LastUpdated")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            let manifest_last_played = app_state
                .get_str_ci("LastPlayed")
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            let local_meta = local_meta_map.get(app_id);
            let launch_options = local_meta
                .map(|m| m.launch_options.clone())
                .unwrap_or_default();
            let playtime_forever_mins = local_meta.map(|m| m.playtime_forever_mins).unwrap_or(0);
            let playtime_2wks_mins = local_meta.map(|m| m.playtime_2wks_mins).unwrap_or(0);
            let last_played = local_meta
                .map(|m| m.last_played)
                .unwrap_or(0)
                .max(manifest_last_played);
            let is_tool = is_steam_runtime_or_tool(app_id, &name);

            games.push(SteamGame {
                app_id: app_id.to_string(),
                name,
                library_path: lib.path.clone(),
                install_dir: install_dir.display().to_string(),
                compatdata_dir: compatdata_dir.display().to_string(),
                compatdata_pfx_dir: compatdata_pfx_dir.display().to_string(),
                has_compatdata,
                size_on_disk,
                last_updated,
                playtime_forever_mins,
                playtime_2wks_mins,
                last_played,
                launch_options,
                is_sd_card: lib.is_sd_card,
                is_tool,
                is_non_steam: false,
                exe_path: None,
            });
        }
    }

    // Also include Non-Steam shortcuts from `userdata/*/config/shortcuts.vdf`
    for sc in list_non_steam_shortcuts(steam_root) {
        if !seen_app_ids.insert(sc.app_id.clone()) {
            continue;
        }
        let install_path = PathBuf::from(&sc.start_dir);
        let compatdata_dir = steam_root.join("steamapps/compatdata").join(&sc.app_id);
        let compatdata_pfx_dir = compatdata_dir.join("pfx");
        let has_compatdata = compatdata_pfx_dir.is_dir();
        let is_sd_card = is_sd_card_path(&install_path) || is_sd_card_path(Path::new(&sc.exe));

        games.push(SteamGame {
            app_id: sc.app_id,
            name: sc.app_name,
            library_path: steam_root.display().to_string(),
            install_dir: sc.start_dir,
            compatdata_dir: compatdata_dir.display().to_string(),
            compatdata_pfx_dir: compatdata_pfx_dir.display().to_string(),
            has_compatdata,
            size_on_disk: 0,
            last_updated: 0,
            playtime_forever_mins: 0,
            playtime_2wks_mins: 0,
            last_played: 0,
            launch_options: sc.launch_options,
            is_sd_card,
            is_tool: false,
            is_non_steam: true,
            exe_path: Some(sc.exe),
        });
    }

    games.sort_by_key(|a| a.name.to_lowercase());
    GamesListResponse { games, libraries }
}

pub async fn list_games(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<GamesListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let resp = tokio::task::spawn_blocking(move || {
        let root = steam_root_dir();
        scan_steam_games(&root)
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("failed to scan Steam games: {e}")))?;

    Ok(Json(resp))
}

pub async fn set_launch_options(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
    Json(body): Json<SetLaunchOptionsRequest>,
) -> Result<Json<SetLaunchOptionsResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    if app_id.is_empty() || !app_id.chars().all(|c| c.is_ascii_digit()) {
        return Err(HttpApiError::bad_request(
            "app_id must be a numeric Steam AppID",
        ));
    }

    let launch_options = body.launch_options.trim().to_string();
    let app_id_clone = app_id.clone();
    let launch_clone = launch_options.clone();

    let (users_updated, backup_paths) = tokio::task::spawn_blocking(move || {
        let steam_root = steam_root_dir();
        let backup_root = backups_dir();

        // Check if this AppID belongs to a Non-Steam shortcut in shortcuts.vdf
        let is_shortcut = list_non_steam_shortcuts(&steam_root)
            .iter()
            .any(|s| s.app_id == app_id_clone);

        if is_shortcut {
            let res = update_shortcut_launch_options_for_all_users(
                &steam_root,
                &backup_root,
                &app_id_clone,
                &launch_clone,
            )?;
            return Ok::<_, anyhow::Error>((res.users_updated, res.backup_paths));
        }

        let users = find_steam_userdata_dirs(&steam_root);
        let mut updated = 0usize;
        let mut backups = Vec::new();

        for (steam_id, user_dir) in users {
            let vdf_path = user_dir.join("config/localconfig.vdf");
            if let Some(backup) = update_localconfig_launch_options(
                &vdf_path,
                &backup_root,
                &steam_id,
                &app_id_clone,
                &launch_clone,
            )? {
                backups.push(backup.display().to_string());
                updated += 1;
            }
        }
        Ok::<_, anyhow::Error>((updated, backups))
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("launch options task failed: {e}")))?
    .map_err(|e| HttpApiError::internal(format!("failed to update localconfig.vdf: {e}")))?;

    Ok(Json(SetLaunchOptionsResponse {
        app_id,
        launch_options,
        users_updated,
        backup_paths,
    }))
}

/// Locates a cached game artwork image inside `~/.local/share/Steam/appcache/librarycache/`,
/// supporting both classic flat filenames (`<appid>_header.jpg`) and modern nested/hashed layouts
/// (`<appid>/header.jpg`, `<appid>/<hash>/header.jpg`).
pub fn find_cached_artwork_path(steam_root: &Path, app_id: &str) -> Option<PathBuf> {
    // 0. Check Steam user custom grid artwork first (especially useful for Non-Steam shortcuts)
    let grid_candidates = [
        format!("{app_id}.jpg"),
        format!("{app_id}.png"),
        format!("{app_id}_hero.jpg"),
        format!("{app_id}_hero.png"),
        format!("{app_id}p.jpg"),
        format!("{app_id}p.png"),
    ];
    for (_, user_dir) in find_steam_userdata_dirs(steam_root) {
        let grid_dir = user_dir.join("config/grid");
        if grid_dir.is_dir() {
            for name in &grid_candidates {
                let p = grid_dir.join(name);
                if p.is_file() {
                    return Some(p);
                }
            }
        }
    }

    let cache_root = steam_root.join("appcache/librarycache");
    if !cache_root.is_dir() {
        return None;
    }

    // 1. Classic flat cache files (horizontal header preferred)
    let flat_candidates = [
        format!("{app_id}_header.jpg"),
        format!("{app_id}_header.png"),
        format!("{app_id}_library_hero.jpg"),
        format!("{app_id}_library_600x900.jpg"),
        format!("{app_id}_icon.jpg"),
    ];
    for name in &flat_candidates {
        let p = cache_root.join(name);
        if p.is_file() {
            return Some(p);
        }
    }

    // 2. Modern Steam per-AppID directory (`librarycache/<app_id>/...`)
    let app_dir = cache_root.join(app_id);
    if !app_dir.is_dir() {
        return None;
    }

    let preferred_names = [
        "header.jpg",
        "header.png",
        "library_hero.jpg",
        "library_capsule.jpg",
        "library_600x900.jpg",
    ];

    for name in &preferred_names {
        let p = app_dir.join(name);
        if p.is_file() {
            return Some(p);
        }
    }

    // Check one level of hashed subdirectories (`librarycache/<app_id>/<hash>/header.jpg`)
    let mut subdirs = Vec::new();
    if let Ok(entries) = fs::read_dir(&app_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                subdirs.push(path);
            }
        }
    }

    for name in &preferred_names {
        for dir in &subdirs {
            let p = dir.join(name);
            if p.is_file() {
                return Some(p);
            }
        }
    }

    // Fallback: any jpg/png directly inside `app_dir`
    if let Ok(entries) = fs::read_dir(&app_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                    if ext.eq_ignore_ascii_case("jpg")
                        || ext.eq_ignore_ascii_case("jpeg")
                        || ext.eq_ignore_ascii_case("png")
                    {
                        return Some(path);
                    }
                }
            }
        }
    }

    None
}

pub async fn get_game_artwork(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(app_id): AxumPath<String>,
) -> Result<Response, HttpApiError> {
    require_bearer(&headers, &state).await?;

    if app_id.is_empty() || !app_id.chars().all(|c| c.is_ascii_digit()) {
        return Err(HttpApiError::bad_request(
            "app_id must be a numeric Steam AppID",
        ));
    }

    let found = tokio::task::spawn_blocking(move || {
        let path = find_cached_artwork_path(&steam_root_dir(), &app_id)?;
        let bytes = fs::read(&path).ok()?;
        let is_png = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("png"))
            .unwrap_or(false);
        Some((bytes, is_png))
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("artwork lookup failed: {e}")))?;

    let Some((bytes, is_png)) = found else {
        return Response::builder()
            .status(StatusCode::NO_CONTENT)
            .header(
                header::CACHE_CONTROL,
                HeaderValue::from_static("public, max-age=300"),
            )
            .body(Body::empty())
            .map_err(|e| HttpApiError::internal(format!("failed to build artwork response: {e}")));
    };

    let content_type = if is_png { "image/png" } else { "image/jpeg" };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, HeaderValue::from_static(content_type))
        .header(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=86400"),
        )
        .body(Body::from(bytes))
        .map_err(|e| HttpApiError::internal(format!("failed to build artwork response: {e}")))
}

#[derive(Debug, Serialize)]
pub struct RestartSteamResponse {
    pub ok: bool,
    pub message: String,
}

/// Gracefully shuts down Steam (`steam -shutdown`) so SteamOS Gaming Mode
/// (`gamescope-session`) automatically relaunches it and reloads updated
/// `localconfig.vdf`, `shortcuts.vdf`, and `compatibilitytools.d`.
pub async fn restart_steam(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<RestartSteamResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let spawn_res = tokio::task::spawn_blocking(|| {
        let steam_bin = if Path::new("/usr/bin/steam").is_file() {
            "/usr/bin/steam"
        } else {
            "steam"
        };
        std::process::Command::new(steam_bin)
            .arg("-shutdown")
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .map_err(|e| format!("failed to launch `{steam_bin} -shutdown`: {e}"))
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("steam restart task failed: {e}")))?;

    if let Err(err) = spawn_res {
        return Err(HttpApiError::bad_request(err));
    }

    state.audit_log.lock().await.record(
        "info",
        "steam",
        "steam_restart",
        None,
        "Triggered graceful Steam restart (steam -shutdown)".to_string(),
    );

    Ok(Json(RestartSteamResponse {
        ok: true,
        message: "Steam restart triggered — Gaming Mode will reload Steam in a few seconds."
            .to_string(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn scans_steam_libraries_manifests_and_launch_options() {
        let base = std::env::temp_dir().join(format!(
            "deck-agent-games-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let steamapps = base.join("steamapps");
        fs::create_dir_all(steamapps.join("common/Elden Ring")).unwrap();
        fs::create_dir_all(steamapps.join("compatdata/1245620/pfx")).unwrap();
        fs::create_dir_all(base.join("userdata/99999/config")).unwrap();

        let lib_vdf = format!(
            "\"libraryfolders\"\n{{\n\t\"0\"\n\t{{\n\t\t\"path\"\t\t\"{}\"\n\t\t\"label\"\t\t\"Internal\"\n\t}}\n}}\n",
            base.display()
        );
        fs::write(steamapps.join("libraryfolders.vdf"), lib_vdf).unwrap();

        let manifest = r#"
"AppState"
{
	"appid"		"1245620"
	"name"		"ELDEN RING"
	"installdir"		"Elden Ring"
	"SizeOnDisk"		"68214312960"
	"LastUpdated"		"1700000000"
}
"#;
        fs::write(steamapps.join("appmanifest_1245620.acf"), manifest).unwrap();

        let proton_manifest = r#"
"AppState"
{
	"appid"		"1493710"
	"name"		"Proton Experimental"
	"installdir"		"Proton - Experimental"
	"SizeOnDisk"		"1200000000"
	"LastUpdated"		"1700000001"
}
"#;
        fs::write(steamapps.join("appmanifest_1493710.acf"), proton_manifest).unwrap();

        let localconfig = r#"
"UserLocalConfigStore"
{
	"Software"
	{
		"Valve"
		{
			"Steam"
			{
				"apps"
				{
					"1245620"
					{
						"LaunchOptions"		"WINEDLLOVERRIDES=\"dinput8=n,b\" %command%"
						"Playtime"		"4320"
						"Playtime2wks"		"360"
						"LastPlayed"		"1735200000"
					}
				}
			}
		}
	}
}
"#;
        fs::write(
            base.join("userdata/99999/config/localconfig.vdf"),
            localconfig,
        )
        .unwrap();

        let resp = scan_steam_games(&base);
        assert_eq!(resp.libraries.len(), 1);
        assert_eq!(resp.games.len(), 2);

        let elden = resp.games.iter().find(|g| g.app_id == "1245620").unwrap();
        assert_eq!(elden.name, "ELDEN RING");
        assert!(elden.has_compatdata);
        assert!(!elden.is_tool);
        assert_eq!(elden.size_on_disk, 68214312960);
        assert_eq!(elden.playtime_forever_mins, 4320);
        assert_eq!(elden.playtime_2wks_mins, 360);
        assert_eq!(elden.last_played, 1735200000);
        assert_eq!(
            elden.launch_options,
            r#"WINEDLLOVERRIDES="dinput8=n,b" %command%"#
        );

        let proton = resp.games.iter().find(|g| g.app_id == "1493710").unwrap();
        assert!(proton.is_tool);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn finds_flat_and_nested_librarycache_artwork() {
        let base = std::env::temp_dir().join(format!(
            "deck-agent-art-test-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let cache = base.join("appcache/librarycache");
        fs::create_dir_all(cache.join("1245620/abcdef1234")).unwrap();
        fs::write(cache.join("774361_header.jpg"), b"flat-jpg").unwrap();
        fs::write(cache.join("1245620/abcdef1234/header.jpg"), b"nested-jpg").unwrap();

        assert_eq!(
            find_cached_artwork_path(&base, "774361"),
            Some(cache.join("774361_header.jpg"))
        );
        assert_eq!(
            find_cached_artwork_path(&base, "1245620"),
            Some(cache.join("1245620/abcdef1234/header.jpg"))
        );
        assert_eq!(find_cached_artwork_path(&base, "9999999"), None);

        let _ = fs::remove_dir_all(&base);
    }
}
