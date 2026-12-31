use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::time::Duration;
use tokio::process::Command;

const JOURNAL_TIMEOUT: Duration = Duration::from_secs(4);
const MAX_JOURNAL_LINES: &str = "200";
const MAX_NOTABLE_ENTRIES: usize = 30;
const MAX_MESSAGE_CHARS: usize = 240;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct NotableLogEntry {
    pub category: String,
    pub severity: String,
    pub unit: String,
    pub message: String,
    pub count: u32,
    pub first_seen_ts: u64,
    pub last_seen_ts: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct NotableLogsResponse {
    pub entries: Vec<NotableLogEntry>,
    pub total_scanned: usize,
    pub source: String,
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let mut chars = s.chars();
    let truncated: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{truncated}...")
    } else {
        truncated
    }
}

fn severity_from_priority(priority: u8) -> &'static str {
    if priority <= 3 {
        "error"
    } else if priority == 4 {
        "warning"
    } else {
        "info"
    }
}

fn severity_rank(severity: &str) -> u8 {
    match severity {
        "error" => 0,
        "warning" => 1,
        _ => 2,
    }
}

/// Known benign SteamOS/Linux journald messages that routinely log at priority `err`
/// during normal operation (Wi-Fi driver quirks, Bluetooth sleep, VPN disconnect,
/// ACPI sensor probe) and would otherwise alarm users unnecessarily.
fn is_harmless_steamos_noise(combined_lower: &str) -> bool {
    combined_lower.contains("multicast rx registrations are not supported")
        || combined_lower.contains("btd_adv_monitor_power_down")
        || combined_lower.contains("event_wait : interrupted system call")
        || combined_lower.contains("invalid sensor type")
}

/// Classifies a journald message into a Steam Deck diagnostic category.
/// Returns `None` for low-signal warnings that don't match known health categories.
fn classify_category(unit: &str, message: &str, priority: u8) -> Option<&'static str> {
    let combined = format!(
        "{} {}",
        unit.to_ascii_lowercase(),
        message.to_ascii_lowercase()
    );

    if is_harmless_steamos_noise(&combined) {
        return None;
    }

    if combined.contains("oom-killer")
        || combined.contains("out of memory")
        || combined.contains("killed process")
        || combined.contains("oom_kill")
    {
        return Some("memory");
    }

    if combined.contains("amdgpu")
        || combined.contains("gpu hang")
        || combined.contains("ring gfx")
        || combined.contains("drm:")
        || combined.contains("radeon")
    {
        return Some("gpu");
    }

    if combined.contains("thermal")
        || combined.contains("overheat")
        || combined.contains("throttl")
        || combined.contains("temperature above threshold")
        || combined.contains("jupiter-fan")
    {
        return Some("thermal");
    }

    if combined.contains("nvme")
        || combined.contains("mmcblk")
        || combined.contains("blk_update_request")
        || combined.contains("i/o error")
        || combined.contains("btrfs")
        || combined.contains("ext4-fs error")
        || combined.contains("read-only file system")
        || combined.contains("no space left on device")
    {
        return Some("storage");
    }

    if combined.contains("deck-agent") || combined.contains("uinput") {
        return Some("agent");
    }

    if combined.contains("gamescope")
        || combined.contains("steamwebhelper")
        || combined.contains("steam.service")
        || combined.contains("steamos")
        || combined.contains("proton")
    {
        return Some("steam");
    }

    // Keep critical/error system logs even if they don't match a specialized category
    if priority <= 3 {
        return Some("system");
    }

    None
}

/// Normalizes volatile numbers (PIDs, hex addresses, timestamps) to group repeated logs cleanly.
fn normalize_group_key(msg: &str) -> String {
    let mut out = String::with_capacity(msg.len().min(96));
    let mut in_digits = false;
    for ch in msg.chars().take(120) {
        if ch.is_ascii_digit() {
            if !in_digits {
                out.push('#');
                in_digits = true;
            }
        } else {
            in_digits = false;
            out.push(ch.to_ascii_lowercase());
        }
    }
    out.trim().to_string()
}

fn extract_message(obj: &Value) -> Option<String> {
    match obj.get("MESSAGE")? {
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        Value::Array(bytes) => {
            let raw: Vec<u8> = bytes
                .iter()
                .filter_map(|v| v.as_u64().and_then(|n| u8::try_from(n).ok()))
                .collect();
            let s = String::from_utf8_lossy(&raw).trim().to_string();
            if s.is_empty() {
                None
            } else {
                Some(s)
            }
        }
        _ => None,
    }
}

/// Parses newline-delimited `journalctl --output=json` output into deduplicated notable entries.
pub fn parse_and_classify_journal_lines(raw: &str) -> (Vec<NotableLogEntry>, usize) {
    let mut total_scanned = 0usize;
    let mut grouped: HashMap<(String, String, String), NotableLogEntry> = HashMap::new();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(obj) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        total_scanned += 1;

        let Some(message) = extract_message(&obj) else {
            continue;
        };

        let priority = obj
            .get("PRIORITY")
            .and_then(|v| {
                v.as_str()
                    .and_then(|s| s.parse::<u8>().ok())
                    .or_else(|| v.as_u64().and_then(|n| u8::try_from(n).ok()))
            })
            .unwrap_or(4);

        let unit = obj
            .get("SYSLOG_IDENTIFIER")
            .and_then(|v| v.as_str())
            .or_else(|| obj.get("_SYSTEMD_UNIT").and_then(|v| v.as_str()))
            .or_else(|| obj.get("_COMM").and_then(|v| v.as_str()))
            .unwrap_or("system")
            .trim()
            .to_string();

        let Some(category) = classify_category(&unit, &message, priority) else {
            continue;
        };

        let ts_secs = obj
            .get("__REALTIME_TIMESTAMP")
            .and_then(|v| {
                v.as_str()
                    .and_then(|s| s.parse::<u64>().ok())
                    .or_else(|| v.as_u64())
            })
            .map(|us| us / 1_000_000)
            .unwrap_or(0);

        let severity = severity_from_priority(priority).to_string();
        let display_msg = truncate_chars(&message, MAX_MESSAGE_CHARS);
        let key = (
            category.to_string(),
            unit.to_ascii_lowercase(),
            normalize_group_key(&display_msg),
        );

        grouped
            .entry(key)
            .and_modify(|existing| {
                existing.count = existing.count.saturating_add(1);
                if ts_secs > 0 {
                    if existing.first_seen_ts == 0 || ts_secs < existing.first_seen_ts {
                        existing.first_seen_ts = ts_secs;
                    }
                    if ts_secs > existing.last_seen_ts {
                        existing.last_seen_ts = ts_secs;
                    }
                }
                if severity_rank(&severity) < severity_rank(&existing.severity) {
                    existing.severity = severity.clone();
                }
            })
            .or_insert_with(|| NotableLogEntry {
                category: category.to_string(),
                severity,
                unit,
                message: display_msg,
                count: 1,
                first_seen_ts: ts_secs,
                last_seen_ts: ts_secs,
            });
    }

    let mut entries: Vec<NotableLogEntry> = grouped.into_values().collect();
    entries.sort_by(|a, b| {
        severity_rank(&a.severity)
            .cmp(&severity_rank(&b.severity))
            .then_with(|| b.last_seen_ts.cmp(&a.last_seen_ts))
            .then_with(|| b.count.cmp(&a.count))
    });
    entries.truncate(MAX_NOTABLE_ENTRIES);

    (entries, total_scanned)
}

async fn run_journalctl(user_scope: bool) -> Option<String> {
    let mut cmd = Command::new("journalctl");
    if user_scope {
        cmd.arg("--user");
    }
    cmd.args([
        "--no-pager",
        "--priority=warning..emerg",
        "--since=7 days ago",
        "-n",
        MAX_JOURNAL_LINES,
        "--output=json",
    ]);

    let output = tokio::time::timeout(JOURNAL_TIMEOUT, cmd.output())
        .await
        .ok()?
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    if stdout.trim().is_empty() {
        None
    } else {
        Some(stdout)
    }
}

pub async fn collect_notable_logs() -> NotableLogsResponse {
    if let Some(raw) = run_journalctl(false).await {
        let (entries, total_scanned) = parse_and_classify_journal_lines(&raw);
        return NotableLogsResponse {
            entries,
            total_scanned,
            source: "system".to_string(),
        };
    }

    if let Some(raw) = run_journalctl(true).await {
        let (entries, total_scanned) = parse_and_classify_journal_lines(&raw);
        return NotableLogsResponse {
            entries,
            total_scanned,
            source: "user".to_string(),
        };
    }

    NotableLogsResponse {
        entries: Vec::new(),
        total_scanned: 0,
        source: "unavailable".to_string(),
    }
}

pub async fn get_notable_logs(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<NotableLogsResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    Ok(Json(collect_notable_logs().await))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_and_deduplicates_journal_entries() {
        let sample = r#"
{"__REALTIME_TIMESTAMP":"1700000100000000","PRIORITY":"3","SYSLOG_IDENTIFIER":"kernel","MESSAGE":"amdgpu 0000:04:00.0: ring gfx_0.0.0 timeout"}
{"__REALTIME_TIMESTAMP":"1700000200000000","PRIORITY":"3","SYSLOG_IDENTIFIER":"kernel","MESSAGE":"amdgpu 0000:04:00.0: ring gfx_0.0.0 timeout"}
{"__REALTIME_TIMESTAMP":"1700000300000000","PRIORITY":"4","SYSLOG_IDENTIFIER":"kernel","MESSAGE":"mmcblk0: I/O error on microSD card"}
{"__REALTIME_TIMESTAMP":"1700000400000000","PRIORITY":"3","SYSLOG_IDENTIFIER":"kernel","MESSAGE":"Out of memory: Killed process 4210 (eldenring.exe)"}
{"__REALTIME_TIMESTAMP":"1700000500000000","PRIORITY":"4","SYSLOG_IDENTIFIER":"random-daemon","MESSAGE":"benign warning that should be ignored"}
"#;

        let (entries, scanned) = parse_and_classify_journal_lines(sample);
        assert_eq!(scanned, 5);
        assert_eq!(entries.len(), 3);

        // Errors sorted first by last_seen_ts descending
        assert_eq!(entries[0].category, "memory");
        assert_eq!(entries[0].severity, "error");
        assert_eq!(entries[0].count, 1);

        assert_eq!(entries[1].category, "gpu");
        assert_eq!(entries[1].severity, "error");
        assert_eq!(entries[1].count, 2);
        assert_eq!(entries[1].first_seen_ts, 1_700_000_100);
        assert_eq!(entries[1].last_seen_ts, 1_700_000_200);

        assert_eq!(entries[2].category, "storage");
        assert_eq!(entries[2].severity, "warning");
    }

    #[test]
    fn filters_known_harmless_steamos_noise() {
        let sample = r#"
{"__REALTIME_TIMESTAMP":"1700000100000000","PRIORITY":"3","SYSLOG_IDENTIFIER":"wpa_supplicant","MESSAGE":"wlan0: nl80211: kernel reports: multicast RX registrations are not supported"}
{"__REALTIME_TIMESTAMP":"1700000200000000","PRIORITY":"3","SYSLOG_IDENTIFIER":"bluetoothd","MESSAGE":"src/adv_monitor.c:btd_adv_monitor_power_down() Unexpected NULL btd_adv_monitor_manager object upon power down"}
{"__REALTIME_TIMESTAMP":"1700000300000000","PRIORITY":"3","SYSLOG_IDENTIFIER":"nm-openvpn","MESSAGE":"event_wait : Interrupted system call (fd=-1,code=4)"}
{"__REALTIME_TIMESTAMP":"1700000400000000","PRIORITY":"3","SYSLOG_IDENTIFIER":"thermald","MESSAGE":"XML zone: invalid sensor type TVGA"}
"#;

        let (entries, scanned) = parse_and_classify_journal_lines(sample);
        assert_eq!(scanned, 4);
        assert!(entries.is_empty());
    }
}
