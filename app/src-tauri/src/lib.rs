use mdns_sd::{ServiceDaemon, ServiceEvent};
use serde::Serialize;
use std::collections::HashSet;
use std::net::IpAddr;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tauri::Manager;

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

const MAX_LOCAL_DROP_BYTES: u64 = 512 * 1024 * 1024; // 512 MiB

#[tauri::command]
async fn read_local_file(path: String) -> Result<tauri::ipc::Response, String> {
    let file_path = PathBuf::from(&path);

    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let meta = std::fs::metadata(&file_path)
            .map_err(|e| format!("Failed to inspect dropped file: {e}"))?;
        if !meta.is_file() {
            return Err("Dropped item is not a regular file".to_string());
        }
        if meta.len() > MAX_LOCAL_DROP_BYTES {
            return Err(format!(
                "Dropped file exceeds the {} MB drag-and-drop limit; use the file picker instead",
                MAX_LOCAL_DROP_BYTES / (1024 * 1024)
            ));
        }
        std::fs::read(&file_path).map_err(|e| format!("Failed to read dropped file: {e}"))
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![discover_decks, read_local_file])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                window.app_handle().exit(0);
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                std::process::exit(0);
            }
        });
}
