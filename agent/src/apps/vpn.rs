use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use axum::extract::{Path as AxumPath, Query, State};
use axum::http::HeaderMap;
use axum::Json;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tokio::fs;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::net::TcpStream;
use tokio::process::Command;
use tokio::sync::RwLock;
use tokio::task::JoinSet;

const VPNGATE_API_URL: &str = "https://www.vpngate.net/api/iphone/";
const MAX_PROBE_CANDIDATES: usize = 20;
const PROBE_TIMEOUT_MS: u64 = 1200;
const PROBE_CACHE_TTL_SECS: u64 = 120;

static VPNGATE_CACHE: OnceLock<RwLock<HashMap<String, CachedVpnGate>>> = OnceLock::new();
static VPNGATE_LIST_CACHE: OnceLock<RwLock<Option<CachedVpnGateList>>> = OnceLock::new();

fn vpngate_cache() -> &'static RwLock<HashMap<String, CachedVpnGate>> {
    VPNGATE_CACHE.get_or_init(|| RwLock::new(HashMap::new()))
}

fn vpngate_list_cache() -> &'static RwLock<Option<CachedVpnGateList>> {
    VPNGATE_LIST_CACHE.get_or_init(|| RwLock::new(None))
}

#[derive(Debug, Clone)]
struct CachedVpnGateList {
    servers: Vec<VpnGateServer>,
    checked_count: usize,
    fetched_at: Instant,
}

#[derive(Debug, Deserialize)]
pub struct VpnGateQuery {
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Clone)]
struct CachedVpnGate {
    profile_name: String,
    ovpn_content: String,
}

#[derive(Debug, Serialize)]
pub struct VpnProfile {
    pub name: String,
    pub active: bool,
}

#[derive(Debug, Serialize)]
pub struct VpnListResponse {
    pub profiles: Vec<VpnProfile>,
    pub active: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct VpnStatusResponse {
    pub nmcli_available: bool,
    pub openvpn_plugin_available: bool,
    pub ready: bool,
    pub has_profiles: bool,
    pub active: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct VpnGateServer {
    pub hostname: String,
    pub profile_name: String,
    pub ip: String,
    pub port: u16,
    pub country_short: String,
    pub country_long: String,
    pub speed_mbps: f64,
    pub ping_ms: u64,
    pub score: u64,
    pub sessions: u32,
}

#[derive(Debug, Serialize)]
pub struct VpnGateListResponse {
    pub servers: Vec<VpnGateServer>,
    pub checked_count: usize,
}

#[derive(Debug, Deserialize)]
pub struct ImportVpnRequest {
    pub name: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
pub struct ConnectVpnRequest {
    pub name: String,
}

#[derive(Debug, Deserialize)]
pub struct ConnectVpnGateRequest {
    pub hostname: Option<String>,
    #[serde(default = "default_true")]
    pub cleanup_stale: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone)]
struct RawVpnGateCandidate {
    hostname: String,
    ip: String,
    port: u16,
    is_tcp: bool,
    country_short: String,
    country_long: String,
    speed_bps: u64,
    score: u64,
    sessions: u32,
    ovpn_content: String,
}

fn vpn_dir() -> PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
        .unwrap_or_else(|| PathBuf::from("/home/deck/.local/share"));
    base.join("deck-agent").join("vpn")
}

fn sanitize_profile_name(raw: &str) -> Result<String, HttpApiError> {
    let trimmed = raw.trim().trim_end_matches(".ovpn");
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err(HttpApiError::bad_request("invalid profile name length"));
    }
    let valid = trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
    if !valid || trimmed.contains("..") {
        return Err(HttpApiError::bad_request(
            "profile name may only contain letters, numbers, '-', '_', '.'",
        ));
    }
    Ok(trimmed.to_string())
}

/// Ensures OpenVPN 2.6+ on SteamOS accepts legacy VPN Gate AES-128-CBC configs.
pub fn patch_ovpn_for_openvpn26(content: &str) -> String {
    let lower = content.to_ascii_lowercase();
    let has_data_ciphers = lower
        .lines()
        .any(|l| l.trim_start().starts_with("data-ciphers"));
    if has_data_ciphers {
        return content.to_string();
    }

    let mut patched = content.trim_end().to_string();
    patched.push_str(
        "\n# Added by DeckController for OpenVPN 2.6+ compatibility on SteamOS\n\
         data-ciphers AES-256-GCM:AES-128-GCM:CHACHA20-POLY1305:AES-128-CBC\n\
         data-ciphers-fallback AES-128-CBC\n",
    );
    patched
}

fn extract_remote_endpoint(ovpn: &str) -> Option<(String, u16, bool)> {
    let mut is_tcp = false;
    let mut remote: Option<(String, u16)> = None;

    for raw_line in ovpn.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        let mut parts = line.split_whitespace();
        let Some(directive) = parts.next() else {
            continue;
        };
        if directive.eq_ignore_ascii_case("proto") {
            if let Some(proto) = parts.next() {
                if proto.to_ascii_lowercase().starts_with("tcp") {
                    is_tcp = true;
                }
            }
        } else if directive.eq_ignore_ascii_case("remote") {
            if let (Some(host), Some(port_str)) = (parts.next(), parts.next()) {
                if let Ok(port) = port_str.parse::<u16>() {
                    remote = Some((host.to_string(), port));
                }
            }
        }
    }

    remote.map(|(h, p)| (h, p, is_tcp))
}

fn parse_vpngate_csv_line(line: &str) -> Option<RawVpnGateCandidate> {
    let trimmed = line.trim();
    if trimmed.is_empty() || trimmed.starts_with('*') || trimmed.starts_with('#') {
        return None;
    }
    let cols: Vec<&str> = trimmed.split(',').collect();
    if cols.len() < 15 {
        return None;
    }
    let hostname = cols[0].trim();
    let ip = cols[1].trim();
    let score = cols[2].trim().parse::<u64>().unwrap_or(0);
    let speed_bps = cols[4].trim().parse::<u64>().unwrap_or(0);
    let country_long = cols[5].trim();
    let country_short = cols[6].trim();
    let sessions = cols[7].trim().parse::<u32>().unwrap_or(0);
    let b64 = cols[14].trim();

    if hostname.is_empty() || ip.is_empty() || b64.is_empty() {
        return None;
    }

    let engine = base64::engine::general_purpose::STANDARD;
    let decoded_bytes = engine.decode(b64).ok()?;
    let ovpn_content = String::from_utf8(decoded_bytes).ok()?;
    let (remote_ip, port, is_tcp) = extract_remote_endpoint(&ovpn_content)?;

    Some(RawVpnGateCandidate {
        hostname: hostname.to_string(),
        ip: remote_ip,
        port,
        is_tcp,
        country_short: country_short.to_string(),
        country_long: country_long.to_string(),
        speed_bps,
        score,
        sessions,
        ovpn_content,
    })
}

#[cfg(test)]
fn parse_vpngate_csv(raw: &str) -> Vec<RawVpnGateCandidate> {
    let mut candidates: Vec<RawVpnGateCandidate> =
        raw.lines().filter_map(parse_vpngate_csv_line).collect();

    candidates.sort_by(|a, b| {
        b.is_tcp
            .cmp(&a.is_tcp)
            .then_with(|| b.score.cmp(&a.score))
            .then_with(|| b.speed_bps.cmp(&a.speed_bps))
    });
    candidates
}

fn make_vpngate_profile_name(country_short: &str, hostname: &str) -> String {
    let raw = format!(
        "vpngate-{}-{}",
        country_short.to_ascii_uppercase(),
        hostname
    );
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .take(60)
        .collect();
    cleaned
}

async fn fetch_and_probe_vpngate(force: bool) -> Result<(Vec<VpnGateServer>, usize), HttpApiError> {
    if !force {
        let guard = vpngate_list_cache().read().await;
        if let Some(cached) = guard.as_ref() {
            if cached.fetched_at.elapsed() < Duration::from_secs(PROBE_CACHE_TTL_SECS) {
                return Ok((cached.servers.clone(), cached.checked_count));
            }
        }
    }

    // Stream the gzipped VPN Gate CSV and stop as soon as we collect MAX_PROBE_CANDIDATES
    // top-ranked TCP servers (the CSV is pre-sorted by score descending, so we only download ~200 KB).
    let mut child = Command::new("curl")
        .args([
            "-fsSL",
            "--compressed",
            "--connect-timeout",
            "8",
            "--max-time",
            "20",
            VPNGATE_API_URL,
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| HttpApiError::internal(format!("failed to execute curl for VPN Gate: {e}")))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| HttpApiError::internal("failed to capture curl stdout"))?;

    let mut lines = BufReader::new(stdout).lines();
    let mut candidates = Vec::with_capacity(MAX_PROBE_CANDIDATES);

    while let Ok(Ok(Some(line))) =
        tokio::time::timeout(Duration::from_secs(12), lines.next_line()).await
    {
        if let Some(cand) = parse_vpngate_csv_line(&line) {
            if cand.is_tcp {
                candidates.push(cand);
                if candidates.len() >= MAX_PROBE_CANDIDATES {
                    break;
                }
            }
        }
    }

    let _ = child.kill().await;
    let _ = child.wait().await;

    if candidates.is_empty() {
        return Err(HttpApiError::internal(
            "failed to fetch VPN Gate server list (timed out or unreachable)",
        ));
    }

    let checked_count = candidates.len();

    let mut join_set = JoinSet::new();
    for cand in candidates {
        join_set.spawn(async move {
            let addr = format!("{}:{}", cand.ip, cand.port);
            let start = Instant::now();
            let res = tokio::time::timeout(
                Duration::from_millis(PROBE_TIMEOUT_MS),
                TcpStream::connect(&addr),
            )
            .await;

            match res {
                Ok(Ok(_stream)) => {
                    let ping_ms = start.elapsed().as_millis().max(1) as u64;
                    Some((cand, ping_ms))
                }
                _ => None,
            }
        });
    }

    let mut reachable = Vec::new();
    while let Some(res) = join_set.join_next().await {
        if let Ok(Some((cand, ping_ms))) = res {
            reachable.push((cand, ping_ms));
        }
    }

    // Rank reachable servers: highest effective throughput (speed_mbps / sqrt(ping_ms)) + VPN Gate score
    reachable.sort_by(|(a, ping_a), (b, ping_b)| {
        let rank_a = effective_rank(a.speed_bps, *ping_a, a.score);
        let rank_b = effective_rank(b.speed_bps, *ping_b, b.score);
        rank_b
            .partial_cmp(&rank_a)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut cache_map = HashMap::new();
    let mut servers = Vec::with_capacity(reachable.len());
    for (cand, ping_ms) in reachable {
        let profile_name = make_vpngate_profile_name(&cand.country_short, &cand.hostname);
        cache_map.insert(
            cand.hostname.clone(),
            CachedVpnGate {
                profile_name: profile_name.clone(),
                ovpn_content: cand.ovpn_content,
            },
        );
        servers.push(VpnGateServer {
            hostname: cand.hostname,
            profile_name,
            ip: cand.ip,
            port: cand.port,
            country_short: cand.country_short,
            country_long: cand.country_long,
            speed_mbps: ((cand.speed_bps as f64 / 1_000_000.0) * 10.0).round() / 10.0,
            ping_ms,
            score: cand.score,
            sessions: cand.sessions,
        });
    }

    {
        let mut guard = vpngate_cache().write().await;
        *guard = cache_map;
    }
    {
        let mut guard = vpngate_list_cache().write().await;
        *guard = Some(CachedVpnGateList {
            servers: servers.clone(),
            checked_count,
            fetched_at: Instant::now(),
        });
    }

    Ok((servers, checked_count))
}

fn effective_rank(speed_bps: u64, ping_ms: u64, score: u64) -> f64 {
    let mbps = (speed_bps as f64 / 1_000_000.0).max(1.0);
    let latency_factor = 100.0 / (ping_ms as f64 + 25.0);
    let score_bonus = (score as f64 / 1_000_000.0).min(10.0);
    mbps * latency_factor + score_bonus
}

async fn run_nmcli(args: &[&str]) -> Result<String, HttpApiError> {
    let output = Command::new("nmcli")
        .args(args)
        .output()
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to execute nmcli: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(HttpApiError::internal(format!("nmcli error: {detail}")));
    }

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

async fn query_nmcli_vpns() -> Result<Vec<VpnProfile>, HttpApiError> {
    let out = run_nmcli(&["-t", "-f", "NAME,TYPE,STATE", "connection", "show"]).await?;
    let mut profiles = Vec::new();
    for line in out.lines() {
        let mut parts = line.splitn(3, ':');
        let Some(name) = parts.next() else { continue };
        let Some(conn_type) = parts.next() else {
            continue;
        };
        let state = parts.next().unwrap_or("");
        if conn_type == "vpn" {
            profiles.push(VpnProfile {
                name: name.to_string(),
                active: state == "activated",
            });
        }
    }
    Ok(profiles)
}

async fn write_and_import_ovpn(safe_name: &str, content: &str) -> Result<(), HttpApiError> {
    let dir = vpn_dir();
    fs::create_dir_all(&dir)
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to create vpn dir: {e}")))?;

    let patched = patch_ovpn_for_openvpn26(content);
    let file_path = dir.join(format!("{safe_name}.ovpn"));
    fs::write(&file_path, patched.as_bytes())
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to write .ovpn file: {e}")))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&file_path, std::fs::Permissions::from_mode(0o600)).await;
    }

    let canonical = fs::canonicalize(&file_path)
        .await
        .map_err(|e| HttpApiError::internal(format!("failed to canonicalize path: {e}")))?;
    let path_str = canonical
        .to_str()
        .ok_or_else(|| HttpApiError::internal("non-utf8 path"))?;

    // Replace existing connection with the same name if present
    let _ = run_nmcli(&["connection", "delete", "id", safe_name]).await;
    run_nmcli(&["connection", "import", "type", "openvpn", "file", path_str]).await?;
    Ok(())
}

pub async fn vpn_status(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<VpnStatusResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let nmcli_available = Command::new("nmcli")
        .arg("--version")
        .output()
        .await
        .map(|o| o.status.success())
        .unwrap_or(false);

    let openvpn_plugin_available = Path::new("/usr/lib/NetworkManager/VPN/nm-openvpn-service.name")
        .exists()
        || Path::new("/etc/NetworkManager/VPN/nm-openvpn-service.name").exists()
        || Path::new("/usr/lib64/NetworkManager/VPN/nm-openvpn-service.name").exists();

    let profiles = if nmcli_available {
        query_nmcli_vpns().await.unwrap_or_default()
    } else {
        Vec::new()
    };
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());

    Ok(Json(VpnStatusResponse {
        nmcli_available,
        openvpn_plugin_available,
        ready: nmcli_available && openvpn_plugin_available,
        has_profiles: !profiles.is_empty(),
        active,
    }))
}

pub async fn list_vpngate_servers(
    headers: HeaderMap,
    State(state): State<AppState>,
    Query(query): Query<VpnGateQuery>,
) -> Result<Json<VpnGateListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let (servers, checked_count) = fetch_and_probe_vpngate(query.force).await?;
    Ok(Json(VpnGateListResponse {
        servers,
        checked_count,
    }))
}

pub async fn connect_vpngate(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<ConnectVpnGateRequest>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let target = match req
        .hostname
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(host) => {
            let cached = {
                let guard = vpngate_cache().read().await;
                guard.get(host).cloned()
            };
            match cached {
                Some(entry) => entry,
                None => {
                    let (servers, _) = fetch_and_probe_vpngate(false).await?;
                    let guard = vpngate_cache().read().await;
                    guard
                        .get(host)
                        .cloned()
                        .or_else(|| {
                            servers
                                .first()
                                .and_then(|s| guard.get(&s.hostname).cloned())
                        })
                        .ok_or_else(|| {
                            HttpApiError::bad_request(
                            "requested VPN Gate server is no longer reachable; refresh the list",
                        )
                        })?
                }
            }
        }
        None => {
            // Auto-select #1 strongest reachable server
            let (servers, _) = fetch_and_probe_vpngate(false).await?;
            let best = servers.first().ok_or_else(|| {
                HttpApiError::internal(
                    "no reachable VPN Gate servers found from this network right now",
                )
            })?;
            let guard = vpngate_cache().read().await;
            guard
                .get(&best.hostname)
                .cloned()
                .ok_or_else(|| HttpApiError::internal("failed to load cached VPN Gate config"))?
        }
    };

    let safe_name = sanitize_profile_name(&target.profile_name)?;

    // Disconnect active VPNs and optionally clean up old managed vpngate-* profiles
    let current = query_nmcli_vpns().await?;
    for p in current.iter().filter(|p| p.active && p.name != safe_name) {
        let _ = run_nmcli(&["connection", "down", "id", &p.name]).await;
    }
    if req.cleanup_stale {
        for p in current
            .iter()
            .filter(|p| p.name.starts_with("vpngate-") && p.name != safe_name)
        {
            let _ = run_nmcli(&["connection", "delete", "id", &p.name]).await;
            let old_file = vpn_dir().join(format!("{}.ovpn", p.name));
            if old_file.exists() {
                let _ = fs::remove_file(&old_file).await;
            }
        }
    }

    write_and_import_ovpn(&safe_name, &target.ovpn_content).await?;
    run_nmcli(&["connection", "up", "id", &safe_name]).await?;

    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

pub async fn list_profiles(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

pub async fn import_profile(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<ImportVpnRequest>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let safe_name = sanitize_profile_name(&req.name)?;
    if req.content.trim().is_empty() {
        return Err(HttpApiError::bad_request(".ovpn content cannot be empty"));
    }

    write_and_import_ovpn(&safe_name, &req.content).await?;

    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

pub async fn connect_profile(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<ConnectVpnRequest>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let safe_name = sanitize_profile_name(&req.name)?;

    let current = query_nmcli_vpns().await?;
    for p in current.iter().filter(|p| p.active && p.name != safe_name) {
        let _ = run_nmcli(&["connection", "down", "id", &p.name]).await;
    }

    run_nmcli(&["connection", "up", "id", &safe_name]).await?;

    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

pub async fn disconnect_vpn(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let current = query_nmcli_vpns().await?;
    for p in current.iter().filter(|p| p.active) {
        run_nmcli(&["connection", "down", "id", &p.name]).await?;
    }

    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

pub async fn delete_profile(
    headers: HeaderMap,
    State(state): State<AppState>,
    AxumPath(name): AxumPath<String>,
) -> Result<Json<VpnListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let safe_name = sanitize_profile_name(&name)?;

    let _ = run_nmcli(&["connection", "delete", "id", &safe_name]).await;
    let file_path = vpn_dir().join(format!("{safe_name}.ovpn"));
    if file_path.exists() {
        let _ = fs::remove_file(&file_path).await;
    }

    let profiles = query_nmcli_vpns().await?;
    let active = profiles.iter().find(|p| p.active).map(|p| p.name.clone());
    Ok(Json(VpnListResponse { profiles, active }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_vpn_profile_names() {
        assert_eq!(
            sanitize_profile_name("vpngate-jp.ovpn").unwrap(),
            "vpngate-jp"
        );
        assert_eq!(sanitize_profile_name("  my_vpn.1  ").unwrap(), "my_vpn.1");
        assert!(sanitize_profile_name("").is_err());
        assert!(sanitize_profile_name("../evil").is_err());
        assert!(sanitize_profile_name("bad name").is_err());
        assert!(sanitize_profile_name("bad;cmd").is_err());
    }

    #[test]
    fn patches_legacy_ovpn_for_openvpn26() {
        let legacy = "client\ndev tun\nproto tcp\nremote 1.2.3.4 443\ncipher AES-128-CBC\n";
        let patched = patch_ovpn_for_openvpn26(legacy);
        assert!(patched.contains("data-ciphers AES-256-GCM"));
        assert!(patched.contains("data-ciphers-fallback AES-128-CBC"));

        // Does not duplicate if already present
        let patched_again = patch_ovpn_for_openvpn26(&patched);
        assert_eq!(patched, patched_again);
    }

    #[test]
    fn parses_vpngate_csv_and_extracts_endpoint() {
        let ovpn = "client\nproto tcp\nremote 203.0.113.10 995\ncipher AES-128-CBC\n";
        let b64 = base64::engine::general_purpose::STANDARD.encode(ovpn);
        let csv = format!(
            "*vpn_servers\n\
             #HostName,IP,Score,Ping,Speed,CountryLong,CountryShort,NumVpnSessions,Uptime,TotalUsers,TotalTraffic,LogType,Operator,Message,OpenVPN_ConfigData_Base64\n\
             vpn123,203.0.113.10,950000,18,125000000,Japan,JP,42,1000,500,999,2weeks,op,,{b64}\n\
             *\n"
        );
        let parsed = parse_vpngate_csv(&csv);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].hostname, "vpn123");
        assert_eq!(parsed[0].ip, "203.0.113.10");
        assert_eq!(parsed[0].port, 995);
        assert!(parsed[0].is_tcp);
        assert_eq!(parsed[0].country_short, "JP");
    }
}
