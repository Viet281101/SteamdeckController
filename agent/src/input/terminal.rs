use crate::core::config::constant_time_eq;
use crate::core::http_auth::HttpApiError;
use crate::core::ws::AppState;
use crate::security::access::validate_ws_origin;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::http::HeaderMap;
use axum::response::IntoResponse;
use futures_util::{SinkExt, StreamExt};
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;
use std::time::Duration;
use tokio::sync::{broadcast, mpsc};
use tracing::{info, warn};

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum TermClientMsg {
    Auth {
        token: String,
        #[serde(default)]
        cols: Option<u16>,
        #[serde(default)]
        rows: Option<u16>,
    },
    Input {
        data: String,
    },
    Resize {
        cols: u16,
        rows: u16,
    },
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum TermServerMsg {
    Ready { shell: String },
    Output { data: String },
    Exit { code: Option<u32> },
    Error { code: String, message: String },
}

fn clamp_pty_size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols: cols.clamp(20, 300),
        rows: rows.clamp(5, 120),
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn resolve_shell() -> String {
    if let Ok(sh) = std::env::var("SHELL") {
        if !sh.trim().is_empty() && PathBuf::from(&sh).is_file() {
            return sh;
        }
    }
    if PathBuf::from("/bin/bash").is_file() {
        "/bin/bash".to_string()
    } else {
        "/bin/sh".to_string()
    }
}

async fn send_json(
    tx: &mut futures_util::stream::SplitSink<WebSocket, Message>,
    msg: &TermServerMsg,
) -> Result<(), ()> {
    let Ok(payload) = serde_json::to_string(msg) else {
        return Err(());
    };
    tx.send(Message::Text(payload.into())).await.map_err(|_| ())
}

pub async fn terminal_ws_handler(
    headers: HeaderMap,
    ConnectInfo(peer_addr): ConnectInfo<SocketAddr>,
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
) -> Result<impl IntoResponse, HttpApiError> {
    validate_ws_origin(&headers, state.port)?;
    Ok(ws.on_upgrade(move |socket| handle_terminal_socket(socket, state, peer_addr.ip())))
}

async fn handle_terminal_socket(socket: WebSocket, state: AppState, peer_ip: IpAddr) {
    let (mut ws_tx, mut ws_rx) = socket.split();
    let mut revoked_rx = state.revoked_tokens.subscribe();

    // Step 1: Wait up to 10s for an authenticated `auth` frame
    let auth_frame = tokio::time::timeout(Duration::from_secs(10), async {
        while let Some(Ok(msg)) = ws_rx.next().await {
            if let Message::Text(text) = msg {
                return Some(text.to_string());
            }
        }
        None
    })
    .await;

    let Ok(Some(raw_auth)) = auth_frame else {
        let _ = send_json(
            &mut ws_tx,
            &TermServerMsg::Error {
                code: "UNAUTHORIZED".into(),
                message: "authentication required".into(),
            },
        )
        .await;
        return;
    };

    let (auth_token, cols, rows) = match serde_json::from_str::<TermClientMsg>(&raw_auth) {
        Ok(TermClientMsg::Auth { token, cols, rows }) => {
            let valid = state.config.read().await.is_valid_token(&token);
            if !valid {
                let _ = send_json(
                    &mut ws_tx,
                    &TermServerMsg::Error {
                        code: "UNAUTHORIZED".into(),
                        message: "invalid bearer token".into(),
                    },
                )
                .await;
                return;
            }
            state.audit_log.lock().await.record(
                "info",
                "terminal",
                "terminal_opened",
                Some(peer_ip.to_string()),
                "Opened interactive PTY terminal session",
            );
            (token, cols.unwrap_or(100), rows.unwrap_or(28))
        }
        _ => {
            let _ = send_json(
                &mut ws_tx,
                &TermServerMsg::Error {
                    code: "UNAUTHORIZED".into(),
                    message: "expected auth frame as first message".into(),
                },
            )
            .await;
            return;
        }
    };

    // Step 2: Spawn PTY shell
    let shell = resolve_shell();
    let pty_system = native_pty_system();
    let pair = match pty_system.openpty(clamp_pty_size(cols, rows)) {
        Ok(p) => p,
        Err(e) => {
            let _ = send_json(
                &mut ws_tx,
                &TermServerMsg::Error {
                    code: "PTY_ERROR".into(),
                    message: format!("failed to open PTY: {e}"),
                },
            )
            .await;
            return;
        }
    };

    let mut cmd = CommandBuilder::new(&shell);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    if let Some(home) = std::env::var_os("HOME") {
        cmd.cwd(home);
    }

    let mut child = match pair.slave.spawn_command(cmd) {
        Ok(c) => c,
        Err(e) => {
            let _ = send_json(
                &mut ws_tx,
                &TermServerMsg::Error {
                    code: "PTY_ERROR".into(),
                    message: format!("failed to spawn shell '{shell}': {e}"),
                },
            )
            .await;
            return;
        }
    };
    drop(pair.slave);

    let mut reader = match pair.master.try_clone_reader() {
        Ok(r) => r,
        Err(e) => {
            let _ = child.kill();
            let _ = send_json(
                &mut ws_tx,
                &TermServerMsg::Error {
                    code: "PTY_ERROR".into(),
                    message: format!("failed to clone PTY reader: {e}"),
                },
            )
            .await;
            return;
        }
    };

    let mut writer = match pair.master.take_writer() {
        Ok(w) => w,
        Err(e) => {
            let _ = child.kill();
            let _ = send_json(
                &mut ws_tx,
                &TermServerMsg::Error {
                    code: "PTY_ERROR".into(),
                    message: format!("failed to open PTY writer: {e}"),
                },
            )
            .await;
            return;
        }
    };

    info!("terminal PTY session started ({shell})");
    if send_json(
        &mut ws_tx,
        &TermServerMsg::Ready {
            shell: shell.clone(),
        },
    )
    .await
    .is_err()
    {
        let _ = child.kill();
        return;
    }

    // Step 3: Dedicated OS thread reads PTY output -> async channel
    let (out_tx, mut out_rx) = mpsc::channel::<String>(128);
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let text = String::from_utf8_lossy(&buf[..n]).to_string();
                    if out_tx.blocking_send(text).is_err() {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });

    // Step 4: Multiplex PTY output and WebSocket input
    let master = pair.master;
    loop {
        tokio::select! {
            maybe_out = out_rx.recv() => {
                match maybe_out {
                    Some(data) => {
                        if send_json(&mut ws_tx, &TermServerMsg::Output { data }).await.is_err() {
                            break;
                        }
                    }
                    None => {
                        let code = child.try_wait().ok().flatten().map(|s| s.exit_code());
                        let _ = send_json(&mut ws_tx, &TermServerMsg::Exit { code }).await;
                        break;
                    }
                }
            }
            maybe_in = ws_rx.next() => {
                match maybe_in {
                    Some(Ok(Message::Text(text))) => {
                        match serde_json::from_str::<TermClientMsg>(&text) {
                            Ok(TermClientMsg::Input { data }) => {
                                if writer.write_all(data.as_bytes()).is_err() || writer.flush().is_err() {
                                    break;
                                }
                            }
                            Ok(TermClientMsg::Resize { cols, rows }) => {
                                if let Err(e) = master.resize(clamp_pty_size(cols, rows)) {
                                    warn!("PTY resize failed: {e}");
                                }
                            }
                            Ok(TermClientMsg::Auth { .. }) => {}
                            Err(_) => {
                                let _ = send_json(&mut ws_tx, &TermServerMsg::Error {
                                    code: "BAD_REQUEST".into(),
                                    message: "invalid terminal message".into(),
                                }).await;
                            }
                        }
                    }
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(_)) => {}
                    Some(Err(_)) => break,
                }
            }
            revoked = revoked_rx.recv() => {
                match revoked {
                    Ok(revoked_tok) => {
                        if constant_time_eq(auth_token.as_bytes(), revoked_tok.as_bytes()) {
                            let _ = send_json(
                                &mut ws_tx,
                                &TermServerMsg::Error {
                                    code: "UNAUTHORIZED".into(),
                                    message: "session revoked".into(),
                                },
                            )
                            .await;
                            info!("terminating PTY session for revoked client");
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            }
        }
    }

    // Step 5: Cleanly terminate PTY child shell on disconnect
    drop(writer);
    drop(master);
    let _ = tokio::task::spawn_blocking(move || {
        let _ = child.kill();
        let _ = child.wait();
    })
    .await;
    info!("terminal PTY session closed");
}
