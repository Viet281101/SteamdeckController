use crate::core::config::{constant_time_eq, AgentConfig};
use crate::core::http_auth::HttpApiError;
use crate::core::protocol::{AgentError, ClientMessage, ServerMessage};
use crate::input::uinput::{InputCommand, InputHandle};
use crate::security::access::{validate_ws_origin, AuditLog, PairingGuard};
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{ConnectInfo, State, WebSocketUpgrade};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use futures_util::{SinkExt, StreamExt};
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::{broadcast, Mutex, RwLock};
use tracing::{info, warn};

#[derive(Clone)]
pub struct AppState {
    pub port: u16,
    pub config: Arc<RwLock<AgentConfig>>,
    pub config_path: PathBuf,
    pub input: InputHandle,
    pub events: broadcast::Sender<ServerMessage>,
    pub pairing_guard: Arc<Mutex<PairingGuard>>,
    pub audit_log: Arc<Mutex<AuditLog>>,
    pub revoked_tokens: broadcast::Sender<String>,
}

pub async fn ws_handler(
    headers: HeaderMap,
    ConnectInfo(peer_addr): ConnectInfo<SocketAddr>,
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
) -> Result<impl IntoResponse, HttpApiError> {
    validate_ws_origin(&headers, state.port)?;
    Ok(ws.on_upgrade(move |socket| handle_socket(socket, state, peer_addr.ip())))
}

async fn handle_socket(socket: WebSocket, state: AppState, peer_ip: IpAddr) {
    let (mut sender, mut receiver) = socket.split();
    let mut events_rx = state.events.subscribe();
    let mut revoked_rx = state.revoked_tokens.subscribe();
    let mut auth_token: Option<String> = None;

    loop {
        tokio::select! {
            incoming = receiver.next() => {
                let Some(Ok(msg)) = incoming else {
                    break;
                };
                let text = match msg {
                    Message::Text(t) => t,
                    Message::Close(_) => break,
                    _ => continue,
                };

                let parsed: ClientMessage = match serde_json::from_str(&text) {
                    Ok(m) => m,
                    Err(err) => {
                        let err_msg = AgentError::InvalidPayload(err.to_string()).to_server_message();
                        let _ = send_json(&mut sender, &err_msg).await;
                        continue;
                    }
                };

                let reply = process_message(parsed, &state, peer_ip, &mut auth_token).await;
                if let Some(resp) = reply {
                    if send_json(&mut sender, &resp).await.is_err() {
                        break;
                    }
                }
            }
            event = events_rx.recv() => {
                match event {
                    Ok(server_msg) if auth_token.is_some() => {
                        if send_json(&mut sender, &server_msg).await.is_err() {
                            break;
                        }
                    }
                    Ok(_) => {}
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
            revoked = revoked_rx.recv() => {
                match revoked {
                    Ok(revoked_tok) => {
                        if let Some(ref cur) = auth_token {
                            if constant_time_eq(cur.as_bytes(), revoked_tok.as_bytes()) {
                                let err_msg = AgentError::Unauthorized("session revoked".into())
                                    .to_server_message();
                                let _ = send_json(&mut sender, &err_msg).await;
                                info!("disconnecting revoked websocket client ({peer_ip})");
                                break;
                            }
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }

    // Invariant: always release all virtual keys/buttons when an authenticated client disconnects.
    if auth_token.is_some() {
        state.input.send(InputCommand::ReleaseAll).await;
        info!("websocket client disconnected; released virtual inputs");
    } else {
        info!("unauthenticated websocket client disconnected");
    }
}

async fn process_message(
    msg: ClientMessage,
    state: &AppState,
    peer_ip: IpAddr,
    auth_token: &mut Option<String>,
) -> Option<ServerMessage> {
    match msg {
        ClientMessage::Ping { ts } => Some(ServerMessage::Pong { ts }),
        ClientMessage::Pair { pin, client_name } => {
            if let Some(retry_after_secs) = state.pairing_guard.lock().await.check_locked(peer_ip) {
                warn!("blocked rate-limited pairing attempt from {peer_ip} ({retry_after_secs}s left)");
                return Some(AgentError::RateLimited { retry_after_secs }.to_server_message());
            }

            let mut cfg = state.config.write().await;
            if cfg.pairing_locked {
                drop(cfg);
                warn!("blocked pairing attempt from {peer_ip} because pairing is locked");
                state.audit_log.lock().await.record(
                    "warning",
                    "auth",
                    "pairing_blocked_locked",
                    Some(peer_ip.to_string()),
                    format!("Blocked pairing request from '{client_name}' while Pairing Lock is enabled"),
                );
                return Some(
                    AgentError::Unauthorized(
                        "Pairing is currently locked on this Steam Deck".into(),
                    )
                    .to_server_message(),
                );
            }

            if !cfg.verify_pin(&pin) {
                drop(cfg);
                let locked = state.pairing_guard.lock().await.record_failure(peer_ip);
                if let Some(retry_after_secs) = locked {
                    warn!("locked out pairing from {peer_ip} for {retry_after_secs}s after repeated invalid PINs");
                    state.audit_log.lock().await.record(
                        "critical",
                        "auth",
                        "pairing_lockout",
                        Some(peer_ip.to_string()),
                        format!("IP locked out for {retry_after_secs}s after repeated invalid pairing PINs"),
                    );
                    return Some(AgentError::RateLimited { retry_after_secs }.to_server_message());
                }
                warn!("invalid pairing PIN attempt from {peer_ip}");
                state.audit_log.lock().await.record(
                    "warning",
                    "auth",
                    "pairing_failed",
                    Some(peer_ip.to_string()),
                    format!("Invalid pairing PIN submitted by '{client_name}'"),
                );
                return Some(AgentError::InvalidPin.to_server_message());
            }

            state.pairing_guard.lock().await.record_success(peer_ip);
            let display_name = client_name.clone();
            match cfg.register_client(client_name, Some(peer_ip.to_string()), &state.config_path) {
                Ok(token) => {
                    *auth_token = Some(token.clone());
                    let device_name = cfg.device_name.clone();
                    drop(cfg);
                    state.audit_log.lock().await.record(
                        "info",
                        "auth",
                        "pairing_succeeded",
                        Some(peer_ip.to_string()),
                        format!("Paired new device '{display_name}'"),
                    );
                    Some(ServerMessage::PairOk { token, device_name })
                }
                Err(err) => {
                    warn!("failed to persist paired client: {err}");
                    Some(
                        AgentError::InvalidPayload("failed to save pairing".into())
                            .to_server_message(),
                    )
                }
            }
        }
        ClientMessage::Auth { token } => {
            let mut cfg = state.config.write().await;
            if cfg.is_valid_token(&token) {
                cfg.touch_client(&token, Some(peer_ip.to_string()));
                let device_name = cfg.device_name.clone();
                *auth_token = Some(token);
                Some(ServerMessage::AuthOk { device_name })
            } else {
                Some(AgentError::Unauthorized("invalid bearer token".into()).to_server_message())
            }
        }
        input_msg => {
            if auth_token.is_none() {
                return Some(
                    AgentError::Unauthorized("authenticate or pair first".into())
                        .to_server_message(),
                );
            }
            let cmd = match input_msg {
                ClientMessage::KeyEvent { key, pressed } => InputCommand::KeyEvent { key, pressed },
                ClientMessage::TextPaste { text } => InputCommand::TextPaste { text },
                ClientMessage::MouseMove { dx, dy } => InputCommand::MouseMove { dx, dy },
                ClientMessage::MouseButton { button, pressed } => {
                    InputCommand::MouseButton { button, pressed }
                }
                ClientMessage::MouseScroll { dy } => InputCommand::MouseScroll { dy },
                ClientMessage::GamepadButton { button, pressed } => {
                    InputCommand::GamepadButton { button, pressed }
                }
                ClientMessage::ReleaseAll => InputCommand::ReleaseAll,
                ClientMessage::Ping { .. }
                | ClientMessage::Pair { .. }
                | ClientMessage::Auth { .. } => unreachable!(),
            };
            state.input.send(cmd).await;
            None
        }
    }
}

async fn send_json(
    sender: &mut futures_util::stream::SplitSink<WebSocket, Message>,
    msg: &ServerMessage,
) -> Result<(), ()> {
    let Ok(payload) = serde_json::to_string(msg) else {
        return Err(());
    };
    sender
        .send(Message::Text(payload.into()))
        .await
        .map_err(|_| ())
}
