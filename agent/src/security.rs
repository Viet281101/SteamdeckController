use crate::config::{constant_time_eq, PublicPairedClient};
use crate::http_auth::{require_bearer_token, HttpApiError};
use crate::ws::AppState;
use axum::extract::{ConnectInfo, Path, State};
use axum::http::{header, HeaderMap, Method};
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::time::{Duration, Instant};
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::{info, warn};

const MAX_PIN_ATTEMPTS: u32 = 5;
const LOCKOUT_SCHEDULE_SECS: [u64; 3] = [60, 180, 300];
const MAX_TRACKED_IPS: usize = 256;

#[derive(Debug, Default)]
struct IpAttemptState {
    consecutive_failures: u32,
    lockout_level: usize,
    locked_until: Option<Instant>,
}

/// In-memory per-IP brute-force protection for 6-digit PIN pairing.
#[derive(Debug, Default)]
pub struct PairingGuard {
    attempts: HashMap<IpAddr, IpAttemptState>,
}

impl PairingGuard {
    pub fn check_locked(&mut self, ip: IpAddr) -> Option<u64> {
        let now = Instant::now();
        let entry = self.attempts.get_mut(&ip)?;
        if let Some(until) = entry.locked_until {
            if now < until {
                let remaining = until.saturating_duration_since(now).as_secs().max(1);
                return Some(remaining);
            }
            entry.locked_until = None;
        }
        None
    }

    pub fn record_failure(&mut self, ip: IpAddr) -> Option<u64> {
        let now = Instant::now();
        if self.attempts.len() >= MAX_TRACKED_IPS && !self.attempts.contains_key(&ip) {
            self.attempts
                .retain(|_, st| st.locked_until.map(|u| u > now).unwrap_or(false));
        }

        let entry = self.attempts.entry(ip).or_default();
        entry.consecutive_failures += 1;

        if entry.consecutive_failures >= MAX_PIN_ATTEMPTS {
            let idx = entry.lockout_level.min(LOCKOUT_SCHEDULE_SECS.len() - 1);
            let secs = LOCKOUT_SCHEDULE_SECS[idx];
            entry.locked_until = Some(now + Duration::from_secs(secs));
            entry.consecutive_failures = 0;
            entry.lockout_level = (entry.lockout_level + 1).min(LOCKOUT_SCHEDULE_SECS.len() - 1);
            return Some(secs);
        }

        None
    }

    pub fn record_success(&mut self, ip: IpAddr) {
        self.attempts.remove(&ip);
    }
}

/// Checks whether a browser `Origin` header is allowed to access `deck-agent`.
/// Permits Tauri desktop origins, local Vite dev server, and LAN HTTP origins
/// targeting the agent's own port (for embedded LAN Web UI).
pub fn is_allowed_origin(origin: &str, agent_port: u16) -> bool {
    let trimmed = origin.trim();
    if matches!(
        trimmed,
        "tauri://localhost"
            | "http://tauri.localhost"
            | "https://tauri.localhost"
            | "http://localhost:1420"
            | "http://127.0.0.1:1420"
            | "http://[::1]:1420"
    ) {
        return true;
    }

    let Some(rest) = trimmed.strip_prefix("http://") else {
        return false;
    };
    if rest.contains('/') || rest.contains('?') || rest.contains('#') || rest.contains('@') {
        return false;
    }

    let port_suffix = format!(":{agent_port}");
    let Some(host) = rest.strip_suffix(&port_suffix) else {
        return false;
    };
    if host.is_empty() {
        return false;
    }

    is_lan_host(host)
}

fn is_lan_host(host: &str) -> bool {
    let lower = host.to_ascii_lowercase();
    if lower == "localhost" || lower.ends_with(".local") {
        return !lower.starts_with('.') && !lower.contains("..");
    }

    let unbracketed = host
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(host);

    let Ok(ip) = unbracketed.parse::<IpAddr>() else {
        return false;
    };

    match ip {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            if v6.is_loopback() {
                return true;
            }
            let seg0 = v6.segments()[0];
            // Unique local (fc00::/7) or link-local (fe80::/10)
            (seg0 & 0xfe00) == 0xfc00 || (seg0 & 0xffc0) == 0xfe80
        }
    }
}

pub fn cors_layer(agent_port: u16) -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::predicate(move |origin, _| {
            origin
                .to_str()
                .map(|s| is_allowed_origin(s, agent_port))
                .unwrap_or(false)
        }))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
}

/// Validates the `Origin` header on WebSocket upgrades to mitigate CSWSH.
/// Non-browser native clients that omit `Origin` are permitted.
pub fn validate_ws_origin(headers: &HeaderMap, agent_port: u16) -> Result<(), HttpApiError> {
    let Some(raw) = headers.get(header::ORIGIN) else {
        return Ok(());
    };
    let origin = raw
        .to_str()
        .map_err(|_| HttpApiError::forbidden("invalid Origin header"))?;
    if !is_allowed_origin(origin, agent_port) {
        warn!("rejected WebSocket upgrade from disallowed Origin: {origin}");
        return Err(HttpApiError::forbidden("origin not allowed"));
    }
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct PairedClientsResponse {
    pub clients: Vec<PublicPairedClient>,
}

#[derive(Debug, Serialize)]
pub struct RevokeClientResponse {
    pub revoked: bool,
    pub client_id: String,
}

#[derive(Debug, Serialize)]
pub struct RotatePinResponse {
    pub pairing_pin: String,
}

#[derive(Debug, Deserialize)]
pub struct RotatePinRequest {
    pub current_pin: String,
}

#[derive(Debug, Deserialize)]
pub struct SetPinRequest {
    pub current_pin: String,
    pub new_pin: String,
}

async fn verify_current_pin_with_guard(
    state: &AppState,
    peer_ip: IpAddr,
    current_pin: &str,
) -> Result<(), HttpApiError> {
    if let Some(secs) = state.pairing_guard.lock().await.check_locked(peer_ip) {
        warn!("blocked rate-limited PIN change attempt from {peer_ip} ({secs}s left)");
        return Err(HttpApiError::too_many_requests(format!(
            "too many incorrect PIN attempts; retry in {secs}s"
        )));
    }

    let valid = state.config.read().await.verify_pin(current_pin.trim());
    if !valid {
        let locked = state.pairing_guard.lock().await.record_failure(peer_ip);
        if let Some(secs) = locked {
            warn!("locked out PIN attempts from {peer_ip} for {secs}s");
            return Err(HttpApiError::too_many_requests(format!(
                "too many incorrect PIN attempts; retry in {secs}s"
            )));
        }
        warn!("incorrect current PIN during PIN update from {peer_ip}");
        return Err(HttpApiError::forbidden("current PIN is incorrect"));
    }

    state.pairing_guard.lock().await.record_success(peer_ip);
    Ok(())
}

pub async fn list_clients(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<PairedClientsResponse>, HttpApiError> {
    let current_token = require_bearer_token(&headers, &state).await?;
    let cfg = state.config.read().await;
    let clients = cfg.list_clients(Some(&current_token));
    Ok(Json(PairedClientsResponse { clients }))
}

pub async fn revoke_client(
    headers: HeaderMap,
    Path(client_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<RevokeClientResponse>, HttpApiError> {
    let _caller = require_bearer_token(&headers, &state).await?;

    let revoked_token = {
        let mut cfg = state.config.write().await;
        cfg.revoke_client_by_id(&client_id, &state.config_path)
            .map_err(|e| HttpApiError::internal(format!("failed to persist revocation: {e}")))?
    };

    let Some(token) = revoked_token else {
        return Err(HttpApiError::not_found(format!(
            "paired client '{client_id}' not found"
        )));
    };

    let _ = state.revoked_tokens.send(token);
    info!("revoked paired client {client_id}");
    Ok(Json(RevokeClientResponse {
        revoked: true,
        client_id,
    }))
}

pub async fn rotate_pin(
    headers: HeaderMap,
    ConnectInfo(peer_addr): ConnectInfo<SocketAddr>,
    State(state): State<AppState>,
    Json(req): Json<RotatePinRequest>,
) -> Result<Json<RotatePinResponse>, HttpApiError> {
    let _caller = require_bearer_token(&headers, &state).await?;
    verify_current_pin_with_guard(&state, peer_addr.ip(), &req.current_pin).await?;

    let pairing_pin = {
        let mut cfg = state.config.write().await;
        cfg.rotate_pin(&state.config_path)
            .map_err(|e| HttpApiError::internal(format!("failed to rotate pairing PIN: {e}")))?
    };

    info!("rotated pairing PIN");
    Ok(Json(RotatePinResponse { pairing_pin }))
}

pub async fn set_pin(
    headers: HeaderMap,
    ConnectInfo(peer_addr): ConnectInfo<SocketAddr>,
    State(state): State<AppState>,
    Json(req): Json<SetPinRequest>,
) -> Result<Json<RotatePinResponse>, HttpApiError> {
    let _caller = require_bearer_token(&headers, &state).await?;
    verify_current_pin_with_guard(&state, peer_addr.ip(), &req.current_pin).await?;

    let trimmed = req.new_pin.trim();
    if trimmed.len() != 6 || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return Err(HttpApiError::bad_request(
            "new pairing PIN must be exactly 6 numeric digits",
        ));
    }
    if constant_time_eq(trimmed.as_bytes(), req.current_pin.trim().as_bytes()) {
        return Err(HttpApiError::bad_request(
            "new pairing PIN must be different from the current PIN",
        ));
    }

    let pairing_pin = {
        let mut cfg = state.config.write().await;
        cfg.set_pin(trimmed, &state.config_path)
            .map_err(|e| HttpApiError::internal(format!("failed to save custom PIN: {e}")))?
    };

    info!("updated custom pairing PIN");
    Ok(Json(RotatePinResponse { pairing_pin }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{Ipv4Addr, Ipv6Addr};

    #[test]
    fn pairing_guard_locks_after_five_failures() {
        let mut guard = PairingGuard::default();
        let ip = IpAddr::V4(Ipv4Addr::new(192, 168, 1, 50));
        let other = IpAddr::V4(Ipv4Addr::new(192, 168, 1, 51));

        for _ in 0..4 {
            assert!(guard.record_failure(ip).is_none());
            assert!(guard.check_locked(ip).is_none());
        }

        let locked = guard.record_failure(ip);
        assert_eq!(locked, Some(60));
        assert!(guard.check_locked(ip).is_some());
        assert!(guard.check_locked(other).is_none());

        guard.record_success(ip);
        assert!(guard.check_locked(ip).is_none());
    }

    #[test]
    fn allowed_origin_policy() {
        assert!(is_allowed_origin("tauri://localhost", 39420));
        assert!(is_allowed_origin("http://tauri.localhost", 39420));
        assert!(is_allowed_origin("https://tauri.localhost", 39420));
        assert!(is_allowed_origin("http://localhost:1420", 39420));
        assert!(is_allowed_origin("http://127.0.0.1:1420", 39420));
        assert!(is_allowed_origin("http://steamdeck.local:39420", 39420));
        assert!(is_allowed_origin("http://192.168.1.42:39420", 39420));
        assert!(is_allowed_origin("http://10.0.0.5:39420", 39420));
        assert!(is_allowed_origin("http://[::1]:39420", 39420));

        assert!(!is_allowed_origin("https://evil.com", 39420));
        assert!(!is_allowed_origin("http://evil.com:39420", 39420));
        assert!(!is_allowed_origin("http://8.8.8.8:39420", 39420));
        assert!(!is_allowed_origin("http://192.168.1.42:8080", 39420));
        assert!(!is_allowed_origin("http://192.168.1.42:39420/path", 39420));
        assert!(!is_allowed_origin("null", 39420));
    }

    #[test]
    fn ipv6_lan_check() {
        assert!(is_lan_host(&format!("[{}]", Ipv6Addr::LOCALHOST)));
        assert!(is_lan_host("[fe80::1]"));
        assert!(is_lan_host("[fd12:3456::1]"));
        assert!(!is_lan_host("[2001:4860:4860::8888]"));
    }
}
