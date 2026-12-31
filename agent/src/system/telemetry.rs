use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use serde::Serialize;
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
pub struct TelemetryResponse {
    pub battery_percent: Option<u8>,
    pub battery_status: Option<String>,
    pub cpu_temp_c: Option<f32>,
    pub gpu_temp_c: Option<f32>,
    pub ram_used_mb: u64,
    pub ram_total_mb: u64,
    pub load_1m: f32,
    pub uptime_secs: u64,
}

fn read_trimmed(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok().map(|s| s.trim().to_string())
}

fn read_battery() -> (Option<u8>, Option<String>) {
    let base = Path::new("/sys/class/power_supply");
    let Ok(entries) = fs::read_dir(base) else {
        return (None, None);
    };

    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with("BAT") {
            continue;
        }
        let dir = entry.path();
        let cap = read_trimmed(&dir.join("capacity")).and_then(|v| v.parse::<u8>().ok());
        let status = read_trimmed(&dir.join("status"));
        if cap.is_some() || status.is_some() {
            return (cap, status);
        }
    }

    (None, None)
}

fn read_millidegrees_c(path: &Path) -> Option<f32> {
    let raw = read_trimmed(path)?.parse::<i64>().ok()?;
    if raw <= 0 {
        return None;
    }
    Some((raw as f32 / 1000.0 * 10.0).round() / 10.0)
}

fn read_temperatures() -> (Option<f32>, Option<f32>) {
    let mut cpu_temp: Option<f32> = None;
    let mut gpu_temp: Option<f32> = None;

    if let Ok(entries) = fs::read_dir("/sys/class/hwmon") {
        for entry in entries.flatten() {
            let dir = entry.path();
            let Some(name) = read_trimmed(&dir.join("name")) else {
                continue;
            };
            let lower = name.to_ascii_lowercase();
            let temp = read_millidegrees_c(&dir.join("temp1_input"))
                .or_else(|| read_millidegrees_c(&dir.join("temp2_input")));

            if (lower.contains("amdgpu") || lower.contains("radeon")) && gpu_temp.is_none() {
                gpu_temp = temp;
            } else if (lower.contains("k10temp")
                || lower.contains("zenpower")
                || lower.contains("coretemp")
                || lower.contains("acpitz")
                || lower.contains("cpu"))
                && cpu_temp.is_none()
            {
                cpu_temp = temp;
            }
        }
    }

    // Fallback to thermal_zone0 if hwmon didn't report a CPU sensor
    if cpu_temp.is_none() {
        if let Ok(entries) = fs::read_dir("/sys/class/thermal") {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.starts_with("thermal_zone") {
                    continue;
                }
                if let Some(t) = read_millidegrees_c(&entry.path().join("temp")) {
                    cpu_temp = Some(t);
                    break;
                }
            }
        }
    }

    (cpu_temp, gpu_temp)
}

/// Parses `/proc/meminfo` text and returns `(used_mb, total_mb)`.
pub fn parse_meminfo(raw: &str) -> (u64, u64) {
    let mut total_kb = 0u64;
    let mut avail_kb = 0u64;
    let mut free_kb = 0u64;

    for line in raw.lines() {
        if let Some(rest) = line.strip_prefix("MemTotal:") {
            total_kb = rest
                .split_whitespace()
                .next()
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(0);
        } else if let Some(rest) = line.strip_prefix("MemAvailable:") {
            avail_kb = rest
                .split_whitespace()
                .next()
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(0);
        } else if let Some(rest) = line.strip_prefix("MemFree:") {
            free_kb = rest
                .split_whitespace()
                .next()
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(0);
        }
    }

    let effective_avail = if avail_kb > 0 { avail_kb } else { free_kb };
    let used_kb = total_kb.saturating_sub(effective_avail);
    (used_kb / 1024, total_kb / 1024)
}

/// Parses `/proc/loadavg` and returns the 1-minute load average.
pub fn parse_loadavg_1m(raw: &str) -> f32 {
    raw.split_whitespace()
        .next()
        .and_then(|v| v.parse::<f32>().ok())
        .unwrap_or(0.0)
}

/// Parses `/proc/uptime` and returns whole uptime seconds.
pub fn parse_uptime_secs(raw: &str) -> u64 {
    raw.split_whitespace()
        .next()
        .and_then(|v| v.parse::<f64>().ok())
        .map(|s| s.max(0.0) as u64)
        .unwrap_or(0)
}

fn collect_telemetry() -> TelemetryResponse {
    let (battery_percent, battery_status) = read_battery();
    let (cpu_temp_c, gpu_temp_c) = read_temperatures();

    let (ram_used_mb, ram_total_mb) = fs::read_to_string("/proc/meminfo")
        .map(|raw| parse_meminfo(&raw))
        .unwrap_or((0, 0));

    let load_1m = fs::read_to_string("/proc/loadavg")
        .map(|raw| parse_loadavg_1m(&raw))
        .unwrap_or(0.0);

    let uptime_secs = fs::read_to_string("/proc/uptime")
        .map(|raw| parse_uptime_secs(&raw))
        .unwrap_or(0);

    TelemetryResponse {
        battery_percent,
        battery_status,
        cpu_temp_c,
        gpu_temp_c,
        ram_used_mb,
        ram_total_mb,
        load_1m,
        uptime_secs,
    }
}

pub async fn get_telemetry(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<TelemetryResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let resp = tokio::task::spawn_blocking(collect_telemetry)
        .await
        .map_err(|e| HttpApiError::internal(format!("telemetry failed: {e}")))?;

    Ok(Json(resp))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_meminfo_loadavg_and_uptime() {
        let meminfo = "\
MemTotal:       16384000 kB
MemFree:         2048000 kB
MemAvailable:    6144000 kB
";
        let (used, total) = parse_meminfo(meminfo);
        assert_eq!(total, 16000);
        assert_eq!(used, 10000);

        assert!((parse_loadavg_1m("1.25 0.90 0.75 2/412 12345") - 1.25).abs() < 0.001);
        assert_eq!(parse_uptime_secs("3661.42 12000.00"), 3661);
    }
}
