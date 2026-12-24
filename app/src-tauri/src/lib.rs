use mdns_sd::{ServiceDaemon, ServiceEvent};
use serde::Serialize;
use std::collections::HashSet;
use std::net::IpAddr;
use std::time::{Duration, Instant};

#[derive(Debug, Serialize)]
pub struct DiscoveredDeck {
    pub name: String,
    pub host: String,
    pub port: u16,
}

fn format_host(ip: IpAddr) -> String {
    match ip {
        IpAddr::V4(v4) => v4.to_string(),
        IpAddr::V6(v6) => format!("[{v6}]"),
    }
}

#[tauri::command]
async fn discover_decks(timeout_ms: Option<u64>) -> Result<Vec<DiscoveredDeck>, String> {
    let wait_ms = timeout_ms.unwrap_or(1500).clamp(200, 10_000);
    tauri::async_runtime::spawn_blocking(move || {
        let daemon = ServiceDaemon::new().map_err(|e| e.to_string())?;
        let receiver = daemon
            .browse("_deckcontrol._tcp.local.")
            .map_err(|e| e.to_string())?;

        let deadline = Instant::now() + Duration::from_millis(wait_ms);
        let mut found = Vec::new();
        let mut seen = HashSet::new();

        while Instant::now() < deadline {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                break;
            }
            match receiver.recv_timeout(remaining.min(Duration::from_millis(200))) {
                Ok(ServiceEvent::ServiceResolved(info)) => {
                    let addrs = info.get_addresses();
                    let chosen_ip = addrs
                        .iter()
                        .find(|ip| ip.is_ipv4())
                        .or_else(|| addrs.iter().next());

                    if let Some(ip) = chosen_ip {
                        let host = format_host(*ip);
                        let port = info.get_port();
                        if seen.insert((host.clone(), port)) {
                            found.push(DiscoveredDeck {
                                name: info
                                    .get_property_val_str("hostname")
                                    .unwrap_or("steamdeck")
                                    .to_string(),
                                host,
                                port,
                            });
                        }
                    }
                }
                Ok(_) => {}
                Err(flume_err) => {
                    if flume_err.to_string().contains("disconnected") {
                        break;
                    }
                }
            }
        }

        let _ = daemon.shutdown();
        Ok(found)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![discover_decks])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
