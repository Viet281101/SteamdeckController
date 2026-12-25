use crate::config::AgentConfig;
use crate::protocol::{AgentError, ClientMessage, ServerMessage};
use crate::uinput::{InputCommand, InputHandle};
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{State, WebSocketUpgrade};
use axum::response::IntoResponse;
use futures_util::{SinkExt, StreamExt};
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::{broadcast, RwLock};
use tracing::{info, warn};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<RwLock<AgentConfig>>,
    pub config_path: PathBuf,
    pub input: InputHandle,
    pub events: broadcast::Sender<ServerMessage>,
}

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, state))
}

async fn handle_socket(socket: WebSocket, state: AppState) {
    let (mut sender, mut receiver) = socket.split();
    let mut events_rx = state.events.subscribe();
    let mut authenticated = false;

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

                let reply = process_message(parsed, &state, &mut authenticated).await;
                if let Some(resp) = reply {
                    if send_json(&mut sender, &resp).await.is_err() {
                        break;
                    }
                }
            }
            event = events_rx.recv() => {
                match event {
                    Ok(server_msg) if authenticated => {
                        if send_json(&mut sender, &server_msg).await.is_err() {
                            break;
                        }
                    }
                    Ok(_) => {}
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }

    // Invariant: always release all virtual keys/buttons when an authenticated client disconnects.
    if authenticated {
        state.input.send(InputCommand::ReleaseAll).await;
        info!("websocket client disconnected; released virtual inputs");
    } else {
        info!("unauthenticated websocket client disconnected");
    }
}

async fn process_message(
    msg: ClientMessage,
    state: &AppState,
    authenticated: &mut bool,
) -> Option<ServerMessage> {
    match msg {
        ClientMessage::Ping { ts } => Some(ServerMessage::Pong { ts }),
        ClientMessage::Pair { pin, client_name } => {
            let mut cfg = state.config.write().await;
            if cfg.pairing_pin != pin {
                return Some(AgentError::InvalidPin.to_server_message());
            }
            match cfg.register_client(client_name, &state.config_path) {
                Ok(token) => {
                    *authenticated = true;
                    Some(ServerMessage::PairOk {
                        token,
                        device_name: cfg.device_name.clone(),
                    })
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
            let cfg = state.config.read().await;
            if cfg.is_valid_token(&token) {
                *authenticated = true;
                Some(ServerMessage::AuthOk {
                    device_name: cfg.device_name.clone(),
                })
            } else {
                Some(
                    AgentError::Unauthorized("invalid bearer token".into()).to_server_message(),
                )
            }
        }
        input_msg => {
            if !*authenticated {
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
    let json = serde_json::to_string(msg).map_err(|_| ())?;
    sender.send(Message::Text(json.into())).await.map_err(|_| ())
}
