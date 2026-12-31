use crate::core::config::{constant_time_eq, PublicPairedClient};
use crate::core::http_auth::{require_bearer_token, HttpApiError};
use crate::core::ws::AppState;
use axum::extract::{ConnectInfo, Path, State};
use axum::http::{header, HeaderMap, Method};
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::net::{IpAddr, SocketAddr};
use std::path::{Path as StdPath, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::{info, warn};

const MAX_PIN_ATTEMPTS: u32 = 5;
const LOCKOUT_SCHEDULE_SECS: [u64; 3] = [60, 180, 300];
const MAX_TRACKED_IPS: usize = 256;
pub const MAX_AUDIT_ENTRIES: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditEvent {
    pub id: u64,
    pub timestamp: u64,
    pub severity: String, // "info" | "warning" | "critical"
    pub category: String, // "auth" | "security" | "terminal" | "maintenance"
    pub action: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actor_ip: Option<String>,
    pub detail: String,
}

#[derive(Debug)]
pub struct AuditLog {
    path: Option<PathBuf>,
    next_id: u64,
    entries: VecDeque<AuditEvent>,
}

impl Default for AuditLog {
    fn default() -> Self {
        Self {
            path: None,
            next_id: 1,
            entries: VecDeque::new(),
        }
    }
}

impl AuditLog {
    pub fn load_or_create(path: PathBuf) -> Self {
        if let Ok(raw) = fs::read_to_string(&path) {
            if let Ok(mut parsed) = serde_json::from_str::<VecDeque<AuditEvent>>(&raw) {
                while parsed.len() > MAX_AUDIT_ENTRIES {
                    parsed.pop_front();
                }
                let next_id = parsed.back().map(|e| e.id + 1).unwrap_or(1);
                return Self {
                    path: Some(path),
                    next_id,
                    entries: parsed,
                };
            }
        }
        Self {
            path: Some(path),
            next_id: 1,
            entries: VecDeque::new(),
        }
    }

    pub fn record(
        &mut self,
        severity: &str,
        category: &str,
        action: &str,
        actor_ip: Option<String>,
        detail: impl Into<String>,
    ) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let event = AuditEvent {
            id: self.next_id,
            timestamp: now,
            severity: severity.to_string(),
            category: category.to_string(),
            action: action.to_string(),
            actor_ip,
            detail: detail.into(),
        };
        self.next_id += 1;
        if self.entries.len() >= MAX_AUDIT_ENTRIES {
            self.entries.pop_front();
        }
        self.entries.push_back(event);
        self.persist();
    }

    /// Returns entries ordered newest-first.
    pub fn recent(&self) -> Vec<AuditEvent> {
        self.entries.iter().rev().cloned().collect()
    }

    fn persist(&self) {
        let Some(ref path) = self.path else {
            return;
        };
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string(&self.entries) {
            let tmp = path.with_extension("json.tmp");
            if fs::write(&tmp, json).is_ok() {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
                }
                let _ = fs::rename(&tmp, path);
            }
        }
    }
}

pub fn audit_log_path_for(config_path: &StdPath) -> PathBuf {
    config_path
        .parent()
        .map(|p| p.join("audit.json"))
        .unwrap_or_else(|| PathBuf::from("/home/deck/.config/deck-agent/audit.json"))
}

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
    pub pairing_locked: bool,
}

#[derive(Debug, Serialize)]
pub struct RevokeClientResponse {
    pub revoked: bool,
    pub client_id: String,
}

#[derive(Debug, Serialize)]
pub struct RevokeOthersResponse {
    pub revoked_count: usize,
}

#[derive(Debug, Deserialize)]
pub struct PairingLockRequest {
    pub locked: bool,
}

#[derive(Debug, Serialize)]
pub struct PairingLockResponse {
    pub pairing_locked: bool,
}

#[derive(Debug, Serialize)]
pub struct AuditLogResponse {
    pub entries: Vec<AuditEvent>,
    pub max_entries: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct ListeningPort {
    pub protocol: String,
    pub address: String,
    pub port: u16,
    pub process: Option<String>,
    pub lan_exposed: bool,
}

#[derive(Debug, Serialize)]
pub struct DeckExposureResponse {
    pub sshd_active: bool,
    pub sshd_status: String,
    pub steamos_readonly: String,
    pub pairing_locked: bool,
    pub paired_client_count: usize,
    pub listening_ports: Vec<ListeningPort>,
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
            state.audit_log.lock().await.record(
                "critical",
                "security",
                "pin_lockout",
                Some(peer_ip.to_string()),
                format!("IP locked out for {secs}s after repeated failed PIN change attempts"),
            );
            return Err(HttpApiError::too_many_requests(format!(
                "too many incorrect PIN attempts; retry in {secs}s"
            )));
        }
        warn!("incorrect current PIN during PIN update from {peer_ip}");
        state.audit_log.lock().await.record(
            "warning",
            "security",
            "pin_change_failed",
            Some(peer_ip.to_string()),
            "Incorrect current PIN supplied during PIN update",
        );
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
    let pairing_locked = cfg.pairing_locked;
    Ok(Json(PairedClientsResponse {
        clients,
        pairing_locked,
    }))
}

pub async fn revoke_client(
    headers: HeaderMap,
    ConnectInfo(peer_addr): ConnectInfo<SocketAddr>,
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
    state.audit_log.lock().await.record(
        "warning",
        "security",
        "client_revoked",
        Some(peer_addr.ip().to_string()),
        format!("Revoked paired device {client_id}"),
    );
    info!("revoked paired client {client_id}");
    Ok(Json(RevokeClientResponse {
        revoked: true,
        client_id,
    }))
}

pub async fn revoke_other_clients(
    headers: HeaderMap,
    ConnectInfo(peer_addr): ConnectInfo<SocketAddr>,
    State(state): State<AppState>,
) -> Result<Json<RevokeOthersResponse>, HttpApiError> {
    let current_token = require_bearer_token(&headers, &state).await?;

    let removed = {
        let mut cfg = state.config.write().await;
        cfg.revoke_other_clients(&current_token, &state.config_path)
            .map_err(|e| HttpApiError::internal(format!("failed to revoke other clients: {e}")))?
    };

    let revoked_count = removed.len();
    for (token, _) in removed {
        let _ = state.revoked_tokens.send(token);
    }

    if revoked_count > 0 {
        state.audit_log.lock().await.record(
            "warning",
            "security",
            "clients_revoked_all_others",
            Some(peer_addr.ip().to_string()),
            format!("Revoked {revoked_count} other paired device(s)"),
        );
        info!("revoked {revoked_count} other paired client(s)");
    }

    Ok(Json(RevokeOthersResponse { revoked_count }))
}

pub async fn set_pairing_lock(
    headers: HeaderMap,
    ConnectInfo(peer_addr): ConnectInfo<SocketAddr>,
    State(state): State<AppState>,
    Json(req): Json<PairingLockRequest>,
) -> Result<Json<PairingLockResponse>, HttpApiError> {
    let _caller = require_bearer_token(&headers, &state).await?;

    let pairing_locked = {
        let mut cfg = state.config.write().await;
        cfg.set_pairing_locked(req.locked, &state.config_path)
            .map_err(|e| HttpApiError::internal(format!("failed to save pairing lock: {e}")))?
    };

    state.audit_log.lock().await.record(
        "info",
        "security",
        if pairing_locked {
            "pairing_locked"
        } else {
            "pairing_unlocked"
        },
        Some(peer_addr.ip().to_string()),
        if pairing_locked {
            "Enabled Pairing Lock (new PIN pairings blocked)"
        } else {
            "Disabled Pairing Lock (new PIN pairings allowed)"
        },
    );
    info!("pairing lock set to {pairing_locked}");
    Ok(Json(PairingLockResponse { pairing_locked }))
}

pub async fn get_audit_log(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<AuditLogResponse>, HttpApiError> {
    let _caller = require_bearer_token(&headers, &state).await?;
    let entries = state.audit_log.lock().await.recent();
    Ok(Json(AuditLogResponse {
        entries,
        max_entries: MAX_AUDIT_ENTRIES,
    }))
}

pub async fn get_deck_exposure(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<DeckExposureResponse>, HttpApiError> {
    let _caller = require_bearer_token(&headers, &state).await?;
    let (pairing_locked, paired_client_count) = {
        let cfg = state.config.read().await;
        (cfg.pairing_locked, cfg.paired_clients.len())
    };

    let resp = tokio::task::spawn_blocking(move || {
        collect_deck_exposure(pairing_locked, paired_client_count)
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("exposure check failed: {e}")))?;

    Ok(Json(resp))
}

fn collect_deck_exposure(pairing_locked: bool, paired_client_count: usize) -> DeckExposureResponse {
    let (sshd_active, sshd_status) = check_sshd_status();
    let steamos_readonly = check_steamos_readonly();
    let listening_ports = collect_listening_ports();
    DeckExposureResponse {
        sshd_active,
        sshd_status,
        steamos_readonly,
        pairing_locked,
        paired_client_count,
        listening_ports,
    }
}

fn check_sshd_status() -> (bool, String) {
    for unit in ["sshd", "ssh"] {
        if let Ok(out) = Command::new("systemctl").args(["is-active", unit]).output() {
            let status = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if status == "active" {
                return (true, "active".to_string());
            }
            if !status.is_empty() && status != "unknown" {
                return (false, status);
            }
        }
    }
    (false, "inactive".to_string())
}

fn check_steamos_readonly() -> String {
    if let Ok(out) = Command::new("steamos-readonly").arg("status").output() {
        let combined = format!(
            "{} {}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        )
        .to_ascii_lowercase();
        if combined.contains("enabled") {
            return "enabled".to_string();
        }
        if combined.contains("disabled") {
            return "disabled".to_string();
        }
    }
    // Fallback: inspect `/` mount options in /proc/mounts
    if let Ok(mounts) = fs::read_to_string("/proc/mounts") {
        for line in mounts.lines() {
            let mut parts = line.split_whitespace();
            let _dev = parts.next();
            let mount = parts.next();
            let _fs = parts.next();
            let opts = parts.next();
            if mount == Some("/") {
                if let Some(opt_str) = opts {
                    if opt_str.split(',').any(|o| o == "ro") {
                        return "enabled".to_string();
                    }
                    if opt_str.split(',').any(|o| o == "rw") {
                        return "disabled".to_string();
                    }
                }
            }
        }
    }
    "unknown".to_string()
}

fn collect_listening_ports() -> Vec<ListeningPort> {
    let output = Command::new("ss")
        .args(["-tulnp"])
        .output()
        .or_else(|_| Command::new("ss").args(["-tuln"]).output());
    let Ok(out) = output else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&out.stdout);
    parse_ss_listening_ports(&text)
}

pub fn parse_ss_listening_ports(output: &str) -> Vec<ListeningPort> {
    let mut ports = Vec::new();
    for line in output.lines().skip(1) {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 5 {
            continue;
        }
        let protocol = cols[0].to_ascii_lowercase();
        if !matches!(protocol.as_str(), "tcp" | "udp") {
            continue;
        }
        let local = cols[4];
        let Some((addr, port)) = split_host_port(local) else {
            continue;
        };
        let process = cols.get(6..).and_then(|rest| {
            let joined = rest.join(" ");
            let start = joined.find("((\"")? + 3;
            let end = joined[start..].find('"')? + start;
            Some(joined[start..end].to_string())
        });
        let lan_exposed = matches!(addr, "0.0.0.0" | "*" | "::" | "[::]")
            || (!addr.starts_with("127.") && addr != "::1" && addr != "[::1]");
        ports.push(ListeningPort {
            protocol,
            address: addr.to_string(),
            port,
            process,
            lan_exposed,
        });
        if ports.len() >= 30 {
            break;
        }
    }
    ports.sort_by(|a, b| {
        b.lan_exposed
            .cmp(&a.lan_exposed)
            .then_with(|| a.port.cmp(&b.port))
    });
    ports
}

fn split_host_port(addr_port: &str) -> Option<(&str, u16)> {
    let idx = addr_port.rfind(':')?;
    let host_part = &addr_port[..idx];
    let port_part = &addr_port[idx + 1..];
    let port: u16 = port_part.parse().ok()?;
    let clean_host = host_part.split('%').next().unwrap_or(host_part);
    Some((clean_host, port))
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

    state.audit_log.lock().await.record(
        "info",
        "security",
        "pin_rotated",
        Some(peer_addr.ip().to_string()),
        "Generated a new random 6-digit pairing PIN",
    );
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

    state.audit_log.lock().await.record(
        "info",
        "security",
        "pin_updated",
        Some(peer_addr.ip().to_string()),
        "Updated custom 6-digit pairing PIN",
    );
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

    #[test]
    fn audit_log_is_bounded_and_newest_first() {
        let mut log = AuditLog::default();
        for i in 0..(MAX_AUDIT_ENTRIES + 15) {
            log.record("info", "security", "test_event", None, format!("event {i}"));
        }
        let recent = log.recent();
        assert_eq!(recent.len(), MAX_AUDIT_ENTRIES);
        assert_eq!(
            recent[0].detail,
            format!("event {}", MAX_AUDIT_ENTRIES + 14)
        );
        assert_eq!(recent[MAX_AUDIT_ENTRIES - 1].detail, "event 15");
    }

    #[test]
    fn parses_ss_listening_ports() {
        let sample = "\
Netid State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process
tcp   LISTEN 0      128          0.0.0.0:39420      0.0.0.0:*   users:((\"deck-agent\",pid=1234,fd=9))
tcp   LISTEN 0      128        127.0.0.1:57321      0.0.0.0:*   users:((\"steam\",pid=999,fd=5))
udp   UNCONN 0      0               [::]:5353          [::]:*
";
        let ports = parse_ss_listening_ports(sample);
        assert_eq!(ports.len(), 3);
        assert!(ports[0].lan_exposed);
        assert_eq!(ports[0].port, 5353);
        assert_eq!(ports[1].port, 39420);
        assert_eq!(ports[1].process.as_deref(), Some("deck-agent"));
        assert!(ports[1].lan_exposed);
        assert_eq!(ports[2].port, 57321);
        assert!(!ports[2].lan_exposed);
    }
}
