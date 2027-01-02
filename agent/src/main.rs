mod apps;
mod core;
mod input;
mod security;
mod steam;
mod system;

use anyhow::Result;
use apps::{files, flatpak, vpn};
use axum::{
    extract::DefaultBodyLimit,
    routing::{delete, get, post, put},
    Router,
};
use core::config::AgentConfig;
use core::mdns::MdnsAdvertiser;
#[cfg(feature = "embed-web")]
use core::web_ui;
use core::ws::{ws_handler, AppState};
use input::{terminal, uinput::InputHandle};
use security::access::{self as sec_access, audit_log_path_for, AuditLog, PairingGuard};
use security::scanner;
use std::net::SocketAddr;
use std::sync::Arc;
use steam::{games, mod_config, mods, proton, recordings, saves, shortcuts};
use system::{logs, maintenance, overview, telemetry};
use tokio::sync::{broadcast, Mutex, RwLock};
use tracing::info;

#[tokio::main]
async fn main() -> Result<()> {
    if handle_cli_command()? {
        return Ok(());
    }

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "deck_agent=info".into()),
        )
        .init();

    let config_path = AgentConfig::config_path();
    let cfg = AgentConfig::load_or_create(&config_path)?;
    let port = cfg.port;
    let device_name = cfg.device_name.clone();
    info!(
        "loaded config from {} (pairing PIN: {})",
        config_path.display(),
        cfg.pairing_pin
    );

    let input = InputHandle::spawn()?;
    let _mdns = MdnsAdvertiser::start(&device_name, port)?;

    let (events, _) = broadcast::channel(128);
    let (revoked_tokens, _) = broadcast::channel(32);
    let audit_log = AuditLog::load_or_create(audit_log_path_for(&config_path));
    let state = AppState {
        port,
        config: Arc::new(RwLock::new(cfg)),
        config_path,
        input,
        events,
        pairing_guard: Arc::new(Mutex::new(PairingGuard::default())),
        audit_log: Arc::new(Mutex::new(audit_log)),
        revoked_tokens,
    };

    let app = Router::new()
        .route("/ws", get(ws_handler))
        .route("/ws/terminal", get(terminal::terminal_ws_handler))
        .route("/health", get(|| async { "ok" }))
        .route("/api/telemetry", get(telemetry::get_telemetry))
        .route("/api/overview", get(overview::get_overview))
        .route("/api/logs/notable", get(logs::get_notable_logs))
        .route("/api/vpn/status", get(vpn::vpn_status))
        .route("/api/vpn/vpngate", get(vpn::list_vpngate_servers))
        .route("/api/vpn/vpngate/connect", post(vpn::connect_vpngate))
        .route(
            "/api/vpn/profiles",
            get(vpn::list_profiles).post(vpn::import_profile),
        )
        .route("/api/vpn/connect", post(vpn::connect_profile))
        .route("/api/vpn/disconnect", post(vpn::disconnect_vpn))
        .route("/api/vpn/profiles/{name}", delete(vpn::delete_profile))
        .route("/api/flatpak/installed", get(flatpak::list_installed))
        .route("/api/flatpak/search", get(flatpak::search_flathub))
        .route("/api/flatpak/install", post(flatpak::install_app))
        .route("/api/flatpak/update", post(flatpak::update_app))
        .route("/api/flatpak/uninstall", post(flatpak::uninstall_app))
        .route(
            "/api/files/upload",
            post(files::upload_file).layer(DefaultBodyLimit::disable()),
        )
        .route("/api/files/download", get(files::download_file))
        .route("/api/appimage/list", get(files::list_appimages))
        .route(
            "/api/appimage/install",
            post(files::install_appimage).layer(DefaultBodyLimit::disable()),
        )
        .route("/api/appimage/{filename}", delete(files::delete_appimage))
        .route(
            "/api/shortcuts",
            get(shortcuts::list_shortcuts_handler).post(shortcuts::create_shortcut_handler),
        )
        .route(
            "/api/shortcuts/{app_id}",
            put(shortcuts::update_shortcut_handler).delete(shortcuts::delete_shortcut_handler),
        )
        .route("/api/proton/installed", get(proton::list_installed_proton))
        .route("/api/proton/releases", get(proton::list_ge_proton_releases))
        .route("/api/proton/install", post(proton::install_ge_proton))
        .route("/api/proton/{name}", delete(proton::delete_proton_tool))
        .route("/api/recordings", get(recordings::list_recordings))
        .route(
            "/api/recordings/trigger",
            post(recordings::trigger_recording_hotkey),
        )
        .route(
            "/api/recordings/{id}/thumbnail",
            get(recordings::get_recording_thumbnail),
        )
        .route(
            "/api/recordings/{id}/export",
            post(recordings::export_recording_mp4),
        )
        .route(
            "/api/recordings/exports/{filename}",
            get(recordings::stream_exported_mp4).delete(recordings::delete_exported_mp4),
        )
        .route("/api/games", get(games::list_games))
        .route("/api/steam/restart", post(games::restart_steam))
        .route("/api/games/{app_id}/artwork", get(games::get_game_artwork))
        .route(
            "/api/games/{app_id}/launch-options",
            put(games::set_launch_options),
        )
        .route(
            "/api/games/{app_id}/mods/deploy",
            post(mods::deploy_mod).layer(DefaultBodyLimit::disable()),
        )
        .route(
            "/api/games/{app_id}/mods/detected",
            get(mods::detect_installed_mods),
        )
        .route(
            "/api/games/{app_id}/mods/manage",
            get(mod_config::get_mod_manage_overview),
        )
        .route(
            "/api/games/{app_id}/mods/toggle",
            post(mod_config::toggle_mod),
        )
        .route(
            "/api/games/{app_id}/mods/config",
            get(mod_config::read_mod_config).put(mod_config::save_mod_config),
        )
        .route(
            "/api/games/{app_id}/backups",
            get(mods::list_mod_backups).delete(mods::clear_backups),
        )
        .route(
            "/api/games/{app_id}/backups/{backup_id}",
            delete(mods::delete_backup),
        )
        .route(
            "/api/games/{app_id}/backups/{backup_id}/restore",
            post(mods::restore_backup),
        )
        .route("/api/games/{app_id}/saves", get(saves::get_game_saves))
        .route(
            "/api/games/{app_id}/saves/backup",
            post(saves::backup_game_saves),
        )
        .route(
            "/api/games/{app_id}/saves/backups/{filename}/download",
            get(saves::download_save_backup),
        )
        .route(
            "/api/games/{app_id}/saves/backups/{filename}/restore",
            post(saves::restore_save_backup),
        )
        .route(
            "/api/games/{app_id}/saves/backups/{filename}",
            delete(saves::delete_save_backup),
        )
        .route(
            "/api/maintenance/storage",
            get(maintenance::storage_overview),
        )
        .route("/api/maintenance/orphans", get(maintenance::scan_orphans))
        .route(
            "/api/maintenance/orphans/clean",
            post(maintenance::clean_orphans),
        )
        .route("/api/security/clients", get(sec_access::list_clients))
        .route(
            "/api/security/clients/revoke-others",
            post(sec_access::revoke_other_clients),
        )
        .route(
            "/api/security/clients/{client_id}",
            delete(sec_access::revoke_client),
        )
        .route("/api/security/pin", put(sec_access::set_pin))
        .route("/api/security/pin/rotate", post(sec_access::rotate_pin))
        .route(
            "/api/security/pairing-lock",
            put(sec_access::set_pairing_lock),
        )
        .route("/api/security/audit", get(sec_access::get_audit_log))
        .route("/api/security/exposure", get(sec_access::get_deck_exposure))
        .route(
            "/api/security/scanner/config",
            get(scanner::get_scanner_config),
        )
        .route(
            "/api/security/scanner/virustotal",
            put(scanner::set_virustotal_key),
        )
        .route(
            "/api/security/scan/upload",
            post(scanner::scan_uploaded_file).layer(DefaultBodyLimit::disable()),
        )
        .route("/api/security/scan/path", post(scanner::scan_path))
        .route("/api/security/scan/hash", post(scanner::lookup_hash))
        .layer(sec_access::cors_layer(port))
        .with_state(state);

    #[cfg(feature = "embed-web")]
    let app = app.fallback(web_ui::static_handler);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    info!("deck-agent listening on ws://{addr}/ws");
    #[cfg(feature = "embed-web")]
    info!("embedded LAN Web UI enabled at http://{addr}/");
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}

fn detect_lan_ip() -> Option<String> {
    let sock = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.connect("8.8.8.8:80").ok()?;
    let ip = sock.local_addr().ok()?.ip();
    if ip.is_loopback() || ip.is_unspecified() {
        None
    } else {
        Some(ip.to_string())
    }
}

fn handle_cli_command() -> Result<bool> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(cmd) = args.first().map(String::as_str) else {
        return Ok(false);
    };

    match cmd {
        "info" | "pin" => {
            let config_path = AgentConfig::config_path();
            let cfg = AgentConfig::load_or_create(&config_path)?;
            let lan_ip = detect_lan_ip();
            println!("SteamDeck Controller — Connection Info");
            println!("======================================");
            println!("  Pairing PIN : {}", cfg.pairing_pin);
            println!(
                "  Web UI (LAN): http://{}.local:{}/",
                cfg.device_name, cfg.port
            );
            if let Some(ip) = lan_ip {
                println!("  Direct IP   : http://{ip}:{}/", cfg.port);
            }
            println!("  Paired      : {} device(s)", cfg.paired_clients.len());
            Ok(true)
        }
        "set-pin" => {
            let Some(pin) = args.get(1) else {
                anyhow::bail!("usage: deck-agent set-pin <6-digit-pin>");
            };
            let config_path = AgentConfig::config_path();
            let mut cfg = AgentConfig::load_or_create(&config_path)?;
            let saved = cfg.set_pin(pin, &config_path)?;
            let _ = std::process::Command::new("systemctl")
                .args(["--user", "try-restart", "deck-agent.service"])
                .status();
            println!("Pairing PIN updated to {saved}");
            Ok(true)
        }
        "register-info-shortcut" => {
            let home = std::env::var_os("HOME")
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|| std::path::PathBuf::from("/home/deck"));
            let script_path = args
                .get(1)
                .map(std::path::PathBuf::from)
                .unwrap_or_else(|| home.join(".local/bin/deck-agent-info-ui"));
            let start_dir = script_path
                .parent()
                .map(|p| p.display().to_string())
                .unwrap_or_else(|| home.display().to_string());
            let spec = shortcuts::ShortcutSpec {
                app_name: "DeckController Info".to_string(),
                exe: script_path.display().to_string(),
                start_dir,
                launch_options: String::new(),
            };
            let res = shortcuts::upsert_shortcut_for_all_users(
                &shortcuts::steam_root_dir(),
                &shortcuts::backups_dir(),
                &spec,
            )?;
            println!(
                "Registered 'DeckController Info' shortcut for {} Steam user(s).",
                res.users_updated
            );
            Ok(true)
        }
        "-h" | "--help" | "help" => {
            println!("deck-agent — SteamDeck Controller background agent");
            println!();
            println!("USAGE:");
            println!("  deck-agent                          Start the background agent daemon");
            println!("  deck-agent info | pin               Show Pairing PIN and LAN Web UI URLs");
            println!("  deck-agent set-pin <6-digits>       Set a custom 6-digit Pairing PIN");
            println!("  deck-agent register-info-shortcut   Add 'DeckController Info' to Steam");
            Ok(true)
        }
        other => {
            anyhow::bail!("unknown subcommand '{other}'. Run 'deck-agent --help' for usage.");
        }
    }
}
