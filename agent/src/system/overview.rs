use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use crate::steam::games::{scan_steam_games, SteamGame};
use crate::steam::shortcuts::steam_root_dir;
use crate::system::logs::{collect_notable_logs, NotableLogsResponse};
use crate::system::maintenance::{collect_storage_volumes, StorageVolume};
use crate::system::telemetry::parse_uptime_secs;
use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
pub struct DeviceInfo {
    pub device_name: String,
    pub hostname: String,
    pub model: String,
    pub os_name: String,
    pub steamos_version: Option<String>,
    pub kernel_version: String,
    pub agent_version: String,
    pub uptime_secs: u64,
    pub wifi_ssid: Option<String>,
    pub wifi_signal_pct: Option<u8>,
    pub active_vpn: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BatteryDiagnostics {
    pub percent: Option<u8>,
    pub status: Option<String>,
    pub health_percent: Option<f32>,
    pub cycle_count: Option<u32>,
    pub power_watts: Option<f32>,
    pub voltage_volts: Option<f32>,
    pub temp_c: Option<f32>,
    pub energy_full_wh: Option<f32>,
    pub energy_design_wh: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ThermalSensorReading {
    pub name: String,
    pub label: String,
    pub temp_c: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct ThermalDiagnostics {
    pub cpu_temp_c: Option<f32>,
    pub gpu_temp_c: Option<f32>,
    pub nvme_temp_c: Option<f32>,
    pub battery_temp_c: Option<f32>,
    pub fan_rpm: Option<u32>,
    pub sensors: Vec<ThermalSensorReading>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MemoryDiagnostics {
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub swap_used_mb: u64,
    pub swap_total_mb: u64,
    pub load_1m: f32,
    pub load_5m: f32,
    pub load_15m: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct GamePlaySummary {
    pub app_id: String,
    pub name: String,
    pub playtime_forever_mins: u64,
    pub playtime_2wks_mins: u64,
    pub last_played: u64,
    pub size_on_disk: u64,
    pub is_sd_card: bool,
    pub is_non_steam: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct DeckOverviewResponse {
    pub collected_at_ts: u64,
    pub device: DeviceInfo,
    pub battery: BatteryDiagnostics,
    pub thermals: ThermalDiagnostics,
    pub memory: MemoryDiagnostics,
    pub storage_volumes: Vec<StorageVolume>,
    pub installed_game_count: usize,
    pub top_games: Vec<GamePlaySummary>,
    pub recent_games: Vec<GamePlaySummary>,
    pub notable_logs: NotableLogsResponse,
}

fn read_trimmed(path: &Path) -> Option<String> {
    fs::read_to_string(path)
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn read_i64(path: &Path) -> Option<i64> {
    read_trimmed(path)?.parse::<i64>().ok()
}

fn round1(v: f32) -> f32 {
    (v * 10.0).round() / 10.0
}

fn round2(v: f32) -> f32 {
    (v * 100.0).round() / 100.0
}

/// Maps DMI product/board names to friendly Steam Deck model names.
pub fn detect_deck_model(product_name: Option<&str>, board_name: Option<&str>) -> String {
    let combined = format!(
        "{} {}",
        product_name.unwrap_or_default(),
        board_name.unwrap_or_default()
    )
    .to_ascii_lowercase();

    if combined.contains("galileo") {
        return "Steam Deck (OLED)".to_string();
    }
    if combined.contains("jupiter") {
        return "Steam Deck (LCD)".to_string();
    }
    if let Some(prod) = product_name.map(str::trim).filter(|s| !s.is_empty()) {
        return prod.to_string();
    }
    if let Some(board) = board_name.map(str::trim).filter(|s| !s.is_empty()) {
        return board.to_string();
    }
    "SteamOS Device".to_string()
}

/// Parses `/etc/os-release` and returns `(pretty_name, version_opt)`.
pub fn parse_os_release(raw: &str) -> (String, Option<String>) {
    let mut pretty_name: Option<String> = None;
    let mut version_id: Option<String> = None;
    let mut build_id: Option<String> = None;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        let cleaned = v.trim().trim_matches('"').trim_matches('\'').to_string();
        if cleaned.is_empty() {
            continue;
        }
        match k.trim() {
            "PRETTY_NAME" => pretty_name = Some(cleaned),
            "VERSION_ID" => version_id = Some(cleaned),
            "BUILD_ID" => build_id = Some(cleaned),
            _ => {}
        }
    }

    let os_name = pretty_name.unwrap_or_else(|| "Linux".to_string());
    let version = match (version_id, build_id) {
        (Some(v), Some(b)) if !b.is_empty() && b != v => Some(format!("{v} ({b})")),
        (Some(v), _) => Some(v),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    };

    (os_name, version)
}

/// Computes battery health percentage from `full` and `design` capacity values.
pub fn compute_battery_health_pct(full: u64, design: u64) -> Option<f32> {
    if full == 0 || design == 0 {
        return None;
    }
    let pct = (full as f64 / design as f64) * 100.0;
    Some(round1(pct.clamp(0.0, 100.0) as f32))
}

fn read_battery_diagnostics() -> BatteryDiagnostics {
    let base = Path::new("/sys/class/power_supply");
    let Ok(entries) = fs::read_dir(base) else {
        return BatteryDiagnostics {
            percent: None,
            status: None,
            health_percent: None,
            cycle_count: None,
            power_watts: None,
            voltage_volts: None,
            temp_c: None,
            energy_full_wh: None,
            energy_design_wh: None,
        };
    };

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with("BAT") {
            continue;
        }
        let dir = entry.path();
        let percent = read_trimmed(&dir.join("capacity")).and_then(|v| v.parse::<u8>().ok());
        let status = read_trimmed(&dir.join("status"));

        let energy_full_uwh = read_i64(&dir.join("energy_full")).filter(|&v| v > 0);
        let energy_design_uwh = read_i64(&dir.join("energy_full_design")).filter(|&v| v > 0);

        let charge_full_uah = read_i64(&dir.join("charge_full")).filter(|&v| v > 0);
        let charge_design_uah = read_i64(&dir.join("charge_full_design")).filter(|&v| v > 0);

        let health_percent = match (energy_full_uwh, energy_design_uwh) {
            (Some(f), Some(d)) => compute_battery_health_pct(f as u64, d as u64),
            _ => match (charge_full_uah, charge_design_uah) {
                (Some(f), Some(d)) => compute_battery_health_pct(f as u64, d as u64),
                _ => None,
            },
        };

        let cycle_count = read_i64(&dir.join("cycle_count"))
            .filter(|&v| v >= 0)
            .and_then(|v| u32::try_from(v).ok());

        let voltage_uv = read_i64(&dir.join("voltage_now")).filter(|&v| v > 0);
        let voltage_volts = voltage_uv.map(|uv| round2(uv as f32 / 1_000_000.0));

        let power_watts = read_i64(&dir.join("power_now"))
            .map(|uw| round1(uw.unsigned_abs() as f32 / 1_000_000.0))
            .or_else(|| {
                let current_ua = read_i64(&dir.join("current_now"))?;
                let v_uv = voltage_uv?;
                let watts = (current_ua.unsigned_abs() as f64 * v_uv as f64) / 1_000_000_000_000.0;
                Some(round1(watts as f32))
            });

        // Linux power_supply `temp` is reported in tenths of a degree Celsius
        let temp_c = read_i64(&dir.join("temp"))
            .filter(|&v| v > -400 && v < 1500)
            .map(|t| round1(t as f32 / 10.0));

        let energy_full_wh = energy_full_uwh
            .map(|uwh| round1(uwh as f32 / 1_000_000.0))
            .or_else(|| {
                let cf = charge_full_uah? as f64;
                let v = read_i64(&dir.join("voltage_min_design"))
                    .or(voltage_uv)?
                    .max(1) as f64;
                Some(round1(((cf * v) / 1_000_000_000_000.0) as f32))
            });

        let energy_design_wh = energy_design_uwh
            .map(|uwh| round1(uwh as f32 / 1_000_000.0))
            .or_else(|| {
                let cd = charge_design_uah? as f64;
                let v = read_i64(&dir.join("voltage_min_design"))
                    .or(voltage_uv)?
                    .max(1) as f64;
                Some(round1(((cd * v) / 1_000_000_000_000.0) as f32))
            });

        return BatteryDiagnostics {
            percent,
            status,
            health_percent,
            cycle_count,
            power_watts,
            voltage_volts,
            temp_c,
            energy_full_wh,
            energy_design_wh,
        };
    }

    BatteryDiagnostics {
        percent: None,
        status: None,
        health_percent: None,
        cycle_count: None,
        power_watts: None,
        voltage_volts: None,
        temp_c: None,
        energy_full_wh: None,
        energy_design_wh: None,
    }
}

fn read_millidegrees_c(path: &Path) -> Option<f32> {
    let raw = read_i64(path)?;
    if raw <= 0 || raw > 150_000 {
        return None;
    }
    Some(round1(raw as f32 / 1000.0))
}

fn read_thermal_diagnostics(battery_temp_hint: Option<f32>) -> ThermalDiagnostics {
    let mut cpu_temp_c: Option<f32> = None;
    let mut gpu_temp_c: Option<f32> = None;
    let mut nvme_temp_c: Option<f32> = None;
    let mut battery_temp_c: Option<f32> = battery_temp_hint;
    let mut fan_rpm: Option<u32> = None;
    let mut sensors: Vec<ThermalSensorReading> = Vec::new();

    if let Ok(entries) = fs::read_dir("/sys/class/hwmon") {
        for entry in entries.flatten() {
            let dir = entry.path();
            let Some(name) = read_trimmed(&dir.join("name")) else {
                continue;
            };
            let lower = name.to_ascii_lowercase();

            // Check fan RPM (Steam Deck exposes `jupiter` / `steamdeck_hwmon` fan1_input)
            if let Some(rpm) = read_i64(&dir.join("fan1_input"))
                .filter(|&v| (0..25_000).contains(&v))
                .and_then(|v| u32::try_from(v).ok())
            {
                let is_deck_fan = lower.contains("jupiter")
                    || lower.contains("galileo")
                    || lower.contains("steamdeck");
                if is_deck_fan || fan_rpm.is_none() {
                    fan_rpm = Some(rpm);
                }
            }

            // Read temp1..temp8 inputs
            let mut primary_temp: Option<f32> = None;
            for idx in 1..=8 {
                let temp_path = dir.join(format!("temp{idx}_input"));
                let Some(temp_c) = read_millidegrees_c(&temp_path) else {
                    continue;
                };
                if primary_temp.is_none() {
                    primary_temp = Some(temp_c);
                }
                let label = read_trimmed(&dir.join(format!("temp{idx}_label")))
                    .unwrap_or_else(|| format!("temp{idx}"));
                let label_lower = label.to_ascii_lowercase();

                if battery_temp_c.is_none() && label_lower.contains("bat") {
                    battery_temp_c = Some(temp_c);
                }

                sensors.push(ThermalSensorReading {
                    name: name.clone(),
                    label,
                    temp_c,
                });
            }

            if let Some(temp) = primary_temp {
                if (lower.contains("amdgpu") || lower.contains("radeon")) && gpu_temp_c.is_none() {
                    gpu_temp_c = Some(temp);
                } else if lower.contains("nvme") && nvme_temp_c.is_none() {
                    nvme_temp_c = Some(temp);
                } else if (lower.contains("k10temp")
                    || lower.contains("zenpower")
                    || lower.contains("coretemp")
                    || lower.contains("acpitz")
                    || lower.contains("cpu"))
                    && cpu_temp_c.is_none()
                {
                    cpu_temp_c = Some(temp);
                }
            }
        }
    }

    // Fallback to thermal_zone if no CPU hwmon sensor was found
    if cpu_temp_c.is_none() {
        if let Ok(entries) = fs::read_dir("/sys/class/thermal") {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.starts_with("thermal_zone") {
                    continue;
                }
                if let Some(t) = read_millidegrees_c(&entry.path().join("temp")) {
                    cpu_temp_c = Some(t);
                    break;
                }
            }
        }
    }

    sensors.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.label.cmp(&b.label)));
    sensors.truncate(16);

    ThermalDiagnostics {
        cpu_temp_c,
        gpu_temp_c,
        nvme_temp_c,
        battery_temp_c,
        fan_rpm,
        sensors,
    }
}

/// Parses `/proc/meminfo` and returns `(ram_used_mb, ram_total_mb, swap_used_mb, swap_total_mb)`.
pub fn parse_meminfo_extended(raw: &str) -> (u64, u64, u64, u64) {
    let mut mem_total_kb = 0u64;
    let mut mem_avail_kb = 0u64;
    let mut mem_free_kb = 0u64;
    let mut swap_total_kb = 0u64;
    let mut swap_free_kb = 0u64;

    let parse_kb = |rest: &str| {
        rest.split_whitespace()
            .next()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0)
    };

    for line in raw.lines() {
        if let Some(rest) = line.strip_prefix("MemTotal:") {
            mem_total_kb = parse_kb(rest);
        } else if let Some(rest) = line.strip_prefix("MemAvailable:") {
            mem_avail_kb = parse_kb(rest);
        } else if let Some(rest) = line.strip_prefix("MemFree:") {
            mem_free_kb = parse_kb(rest);
        } else if let Some(rest) = line.strip_prefix("SwapTotal:") {
            swap_total_kb = parse_kb(rest);
        } else if let Some(rest) = line.strip_prefix("SwapFree:") {
            swap_free_kb = parse_kb(rest);
        }
    }

    let effective_avail = if mem_avail_kb > 0 {
        mem_avail_kb
    } else {
        mem_free_kb
    };
    let ram_used_mb = mem_total_kb.saturating_sub(effective_avail) / 1024;
    let ram_total_mb = mem_total_kb / 1024;
    let swap_used_mb = swap_total_kb.saturating_sub(swap_free_kb) / 1024;
    let swap_total_mb = swap_total_kb / 1024;

    (ram_used_mb, ram_total_mb, swap_used_mb, swap_total_mb)
}

/// Parses `/proc/loadavg` and returns `(load_1m, load_5m, load_15m)`.
pub fn parse_loadavg_all(raw: &str) -> (f32, f32, f32) {
    let mut parts = raw.split_whitespace();
    let l1 = parts
        .next()
        .and_then(|v| v.parse::<f32>().ok())
        .unwrap_or(0.0);
    let l5 = parts
        .next()
        .and_then(|v| v.parse::<f32>().ok())
        .unwrap_or(0.0);
    let l15 = parts
        .next()
        .and_then(|v| v.parse::<f32>().ok())
        .unwrap_or(0.0);
    (round2(l1), round2(l5), round2(l15))
}

/// Parses `nmcli -t -f ACTIVE,SSID,SIGNAL dev wifi` output for the active Wi-Fi SSID & signal.
pub fn parse_nmcli_active_wifi(raw: &str) -> (Option<String>, Option<u8>) {
    for line in raw.lines() {
        let trimmed = line.trim();
        if !trimmed.starts_with("yes:") {
            continue;
        }
        let rest = &trimmed["yes:".len()..];
        let Some((ssid_part, signal_part)) = rest.rsplit_once(':') else {
            continue;
        };
        let ssid = ssid_part.replace("\\:", ":").trim().to_string();
        let signal = signal_part.trim().parse::<u8>().ok();
        if !ssid.is_empty() {
            return (Some(ssid), signal);
        }
    }
    (None, None)
}

/// Parses `nmcli -t -f NAME,TYPE,STATE con show --active` for an active VPN connection name.
pub fn parse_nmcli_active_vpn(raw: &str) -> Option<String> {
    for line in raw.lines() {
        let parts: Vec<&str> = line.trim().split(':').collect();
        if parts.len() < 3 {
            continue;
        }
        let conn_type = parts[parts.len() - 2];
        let state = parts[parts.len() - 1];
        if (conn_type == "vpn" || conn_type == "wireguard") && state == "activated" {
            let name = parts[..parts.len() - 2].join(":");
            if !name.is_empty() {
                return Some(name);
            }
        }
    }
    None
}

fn query_network_summary() -> (Option<String>, Option<u8>, Option<String>) {
    let wifi = Command::new("nmcli")
        .args(["-t", "-f", "ACTIVE,SSID,SIGNAL", "dev", "wifi"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| parse_nmcli_active_wifi(&String::from_utf8_lossy(&o.stdout)))
        .unwrap_or((None, None));

    let active_vpn = Command::new("nmcli")
        .args(["-t", "-f", "NAME,TYPE,STATE", "con", "show", "--active"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| parse_nmcli_active_vpn(&String::from_utf8_lossy(&o.stdout)));

    (wifi.0, wifi.1, active_vpn)
}

fn to_game_summary(g: &SteamGame) -> GamePlaySummary {
    GamePlaySummary {
        app_id: g.app_id.clone(),
        name: g.name.clone(),
        playtime_forever_mins: g.playtime_forever_mins,
        playtime_2wks_mins: g.playtime_2wks_mins,
        last_played: g.last_played,
        size_on_disk: g.size_on_disk,
        is_sd_card: g.is_sd_card,
        is_non_steam: g.is_non_steam,
    }
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/home/deck"))
}

struct SyncOverviewData {
    device: DeviceInfo,
    battery: BatteryDiagnostics,
    thermals: ThermalDiagnostics,
    memory: MemoryDiagnostics,
    storage_volumes: Vec<StorageVolume>,
    installed_game_count: usize,
    top_games: Vec<GamePlaySummary>,
    recent_games: Vec<GamePlaySummary>,
}

fn collect_sync_overview(device_name: String) -> SyncOverviewData {
    let hostname =
        read_trimmed(Path::new("/proc/sys/kernel/hostname")).unwrap_or_else(|| device_name.clone());
    let product_name = read_trimmed(Path::new("/sys/class/dmi/id/product_name"));
    let board_name = read_trimmed(Path::new("/sys/class/dmi/id/board_name"));
    let model = detect_deck_model(product_name.as_deref(), board_name.as_deref());

    let (os_name, steamos_version) = fs::read_to_string("/etc/os-release")
        .map(|raw| parse_os_release(&raw))
        .unwrap_or_else(|_| ("Linux".to_string(), None));

    let kernel_version = read_trimmed(Path::new("/proc/sys/kernel/osrelease"))
        .unwrap_or_else(|| "unknown".to_string());

    let uptime_secs = fs::read_to_string("/proc/uptime")
        .map(|raw| parse_uptime_secs(&raw))
        .unwrap_or(0);

    let (wifi_ssid, wifi_signal_pct, active_vpn) = query_network_summary();

    let device = DeviceInfo {
        device_name,
        hostname,
        model,
        os_name,
        steamos_version,
        kernel_version,
        agent_version: env!("CARGO_PKG_VERSION").to_string(),
        uptime_secs,
        wifi_ssid,
        wifi_signal_pct,
        active_vpn,
    };

    let battery = read_battery_diagnostics();
    let thermals = read_thermal_diagnostics(battery.temp_c);

    let (ram_used_mb, ram_total_mb, swap_used_mb, swap_total_mb) =
        fs::read_to_string("/proc/meminfo")
            .map(|raw| parse_meminfo_extended(&raw))
            .unwrap_or((0, 0, 0, 0));

    let (load_1m, load_5m, load_15m) = fs::read_to_string("/proc/loadavg")
        .map(|raw| parse_loadavg_all(&raw))
        .unwrap_or((0.0, 0.0, 0.0));

    let memory = MemoryDiagnostics {
        ram_used_mb,
        ram_total_mb,
        swap_used_mb,
        swap_total_mb,
        load_1m,
        load_5m,
        load_15m,
    };

    let storage_volumes = collect_storage_volumes(&home_dir());

    let steam_root = steam_root_dir();
    let games_resp = scan_steam_games(&steam_root);
    let playable_games: Vec<&SteamGame> = games_resp.games.iter().filter(|g| !g.is_tool).collect();
    let installed_game_count = playable_games.len();

    let mut top_sorted = playable_games.clone();
    top_sorted.sort_by(|a, b| {
        b.playtime_forever_mins
            .cmp(&a.playtime_forever_mins)
            .then_with(|| b.last_played.cmp(&a.last_played))
            .then_with(|| b.size_on_disk.cmp(&a.size_on_disk))
    });
    let top_games = top_sorted
        .into_iter()
        .take(6)
        .map(to_game_summary)
        .collect();

    let mut recent_sorted: Vec<&SteamGame> = playable_games
        .into_iter()
        .filter(|g| g.last_played > 0)
        .collect();
    recent_sorted.sort_by_key(|a| std::cmp::Reverse(a.last_played));
    let recent_games = recent_sorted
        .into_iter()
        .take(6)
        .map(to_game_summary)
        .collect();

    SyncOverviewData {
        device,
        battery,
        thermals,
        memory,
        storage_volumes,
        installed_game_count,
        top_games,
        recent_games,
    }
}

pub async fn get_overview(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<DeckOverviewResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let device_name = state.config.read().await.device_name.clone();

    let sync_handle = tokio::task::spawn_blocking(move || collect_sync_overview(device_name));
    let (sync_res, notable_logs) = tokio::join!(sync_handle, collect_notable_logs());

    let sync_data = sync_res
        .map_err(|e| HttpApiError::internal(format!("overview diagnostics failed: {e}")))?;

    let collected_at_ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    Ok(Json(DeckOverviewResponse {
        collected_at_ts,
        device: sync_data.device,
        battery: sync_data.battery,
        thermals: sync_data.thermals,
        memory: sync_data.memory,
        storage_volumes: sync_data.storage_volumes,
        installed_game_count: sync_data.installed_game_count,
        top_games: sync_data.top_games,
        recent_games: sync_data.recent_games,
        notable_logs,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_steam_deck_models() {
        assert_eq!(detect_deck_model(Some("Jupiter"), None), "Steam Deck (LCD)");
        assert_eq!(
            detect_deck_model(Some("Valve"), Some("Galileo")),
            "Steam Deck (OLED)"
        );
        assert_eq!(detect_deck_model(Some("ThinkPad X1"), None), "ThinkPad X1");
    }

    #[test]
    fn parses_os_release_and_battery_health() {
        let os_rel = r#"
NAME="SteamOS"
PRETTY_NAME="SteamOS 3.6.20"
VERSION_ID=3.6.20
BUILD_ID=20241030.1
"#;
        let (name, ver) = parse_os_release(os_rel);
        assert_eq!(name, "SteamOS 3.6.20");
        assert_eq!(ver.as_deref(), Some("3.6.20 (20241030.1)"));

        assert_eq!(
            compute_battery_health_pct(38_500_000, 40_040_000),
            Some(96.2)
        );
        assert_eq!(compute_battery_health_pct(0, 40_040_000), None);
    }

    #[test]
    fn parses_meminfo_loadavg_and_nmcli() {
        let mem = "\
MemTotal:       16384000 kB
MemAvailable:    6144000 kB
SwapTotal:       1048576 kB
SwapFree:         524288 kB
";
        let (ru, rt, su, st) = parse_meminfo_extended(mem);
        assert_eq!((ru, rt, su, st), (10000, 16000, 512, 1024));

        let (l1, l5, l15) = parse_loadavg_all("1.234 0.89 0.45 2/400 999");
        assert!((l1 - 1.23).abs() < 0.01);
        assert!((l5 - 0.89).abs() < 0.01);
        assert!((l15 - 0.45).abs() < 0.01);

        let wifi = "no:NeighborWiFi:42\nyes:Home\\:5G:88\n";
        assert_eq!(
            parse_nmcli_active_wifi(wifi),
            (Some("Home:5G".to_string()), Some(88))
        );

        let vpn = "HomeWiFi:802-11-wireless:activated\nvpngate-jp:vpn:activated\n";
        assert_eq!(parse_nmcli_active_vpn(vpn).as_deref(), Some("vpngate-jp"));
    }
}
