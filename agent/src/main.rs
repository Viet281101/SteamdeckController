mod config;
mod files;
mod flatpak;
mod games;
mod http_auth;
mod logs;
mod maintenance;
mod mdns;
mod mod_config;
mod mods;
mod overview;
mod protocol;
mod security;
mod shortcuts;
mod steam_vdf;
mod telemetry;
mod terminal;
mod uinput;
mod vpn;
#[cfg(feature = "embed-web")]
mod web_ui;
mod ws;

use anyhow::Result;
use axum::{
    extract::DefaultBodyLimit,
    routing::{delete, get, post, put},
    Router,
};
use config::AgentConfig;
use mdns::MdnsAdvertiser;
use security::PairingGuard;
use std::net::SocketAddr;
use std::sync::Arc;
use tokio::sync::{broadcast, Mutex, RwLock};
use tracing::info;
use uinput::InputHandle;
use ws::{ws_handler, AppState};

#[tokio::main]
async fn main() -> Result<()> {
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
    let state = AppState {
        port,
        config: Arc::new(RwLock::new(cfg)),
        config_path,
        input,
        events,
        pairing_guard: Arc::new(Mutex::new(PairingGuard::default())),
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
        .route("/api/games", get(games::list_games))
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
        .route("/api/games/{app_id}/backups", get(mods::list_mod_backups))
        .route(
            "/api/games/{app_id}/backups/{backup_id}/restore",
            post(mods::restore_backup),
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
        .route("/api/security/clients", get(security::list_clients))
        .route(
            "/api/security/clients/{client_id}",
            delete(security::revoke_client),
        )
        .route("/api/security/pin", put(security::set_pin))
        .route("/api/security/pin/rotate", post(security::rotate_pin))
        .layer(security::cors_layer(port))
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
