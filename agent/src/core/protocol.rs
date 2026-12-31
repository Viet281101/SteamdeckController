use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AgentError {
    #[error("unauthorized: {0}")]
    Unauthorized(String),
    #[error("invalid pin")]
    InvalidPin,
    #[error("too many invalid PIN attempts; retry in {retry_after_secs}s")]
    RateLimited { retry_after_secs: u64 },
    #[error("invalid payload: {0}")]
    InvalidPayload(String),
}

impl AgentError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Unauthorized(_) => "UNAUTHORIZED",
            Self::InvalidPin => "INVALID_PIN",
            Self::RateLimited { .. } => "RATE_LIMITED",
            Self::InvalidPayload(_) => "INVALID_PAYLOAD",
        }
    }

    pub fn to_server_message(&self) -> ServerMessage {
        let details = match self {
            Self::RateLimited { retry_after_secs } => {
                Some(serde_json::json!({ "retry_after_secs": retry_after_secs }))
            }
            _ => None,
        };
        ServerMessage::Error {
            code: self.code().to_string(),
            message: self.to_string(),
            details,
        }
    }
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MouseButton {
    Left,
    Right,
    Middle,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GamepadButton {
    Steam,
    Qam,
    DpadUp,
    DpadDown,
    DpadLeft,
    DpadRight,
    A,
    B,
    X,
    Y,
    Lb,
    Rb,
    Lt,
    Rt,
    Start,
    Select,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMessage {
    Ping {
        ts: u64,
    },
    Pair {
        pin: String,
        client_name: String,
    },
    Auth {
        token: String,
    },
    KeyEvent {
        key: String,
        pressed: bool,
    },
    TextPaste {
        text: String,
    },
    MouseMove {
        dx: i32,
        dy: i32,
    },
    MouseButton {
        button: MouseButton,
        pressed: bool,
    },
    MouseScroll {
        dy: i32,
    },
    GamepadButton {
        button: GamepadButton,
        pressed: bool,
    },
    ReleaseAll,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMessage {
    Pong {
        ts: u64,
    },
    PairOk {
        token: String,
        device_name: String,
    },
    AuthOk {
        device_name: String,
    },
    TaskProgress {
        task_id: String,
        kind: String,
        action: String,
        target: String,
        status: String,
        message: String,
    },
    Error {
        code: String,
        message: String,
        details: Option<serde_json::Value>,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_client_messages() {
        let key: ClientMessage =
            serde_json::from_str(r#"{"type":"key_event","key":"KeyC","pressed":true}"#).unwrap();
        assert!(matches!(
            key,
            ClientMessage::KeyEvent { ref key, pressed: true } if key == "KeyC"
        ));

        let release: ClientMessage = serde_json::from_str(r#"{"type":"release_all"}"#).unwrap();
        assert!(matches!(release, ClientMessage::ReleaseAll));

        let gp: ClientMessage =
            serde_json::from_str(r#"{"type":"gamepad_button","button":"QAM","pressed":true}"#)
                .unwrap();
        assert!(matches!(
            gp,
            ClientMessage::GamepadButton {
                button: GamepadButton::Qam,
                pressed: true
            }
        ));
    }

    #[test]
    fn serializes_error_shape() {
        let msg = AgentError::InvalidPin.to_server_message();
        let val = serde_json::to_value(&msg).unwrap();
        assert_eq!(val["type"], "error");
        assert_eq!(val["code"], "INVALID_PIN");

        let rl = AgentError::RateLimited {
            retry_after_secs: 60,
        }
        .to_server_message();
        let rl_val = serde_json::to_value(&rl).unwrap();
        assert_eq!(rl_val["type"], "error");
        assert_eq!(rl_val["code"], "RATE_LIMITED");
        assert_eq!(rl_val["details"]["retry_after_secs"], 60);
    }
}
