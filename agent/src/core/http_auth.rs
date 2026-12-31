use crate::core::ws::AppState;
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct HttpErrorBody {
    pub code: String,
    pub message: String,
    pub details: Option<serde_json::Value>,
}

#[derive(Debug)]
pub struct HttpApiError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
}

impl HttpApiError {
    pub fn unauthorized(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::UNAUTHORIZED,
            code: "UNAUTHORIZED",
            message: msg.into(),
        }
    }

    pub fn forbidden(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::FORBIDDEN,
            code: "FORBIDDEN",
            message: msg.into(),
        }
    }

    pub fn not_found(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::NOT_FOUND,
            code: "NOT_FOUND",
            message: msg.into(),
        }
    }

    pub fn too_many_requests(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::TOO_MANY_REQUESTS,
            code: "RATE_LIMITED",
            message: msg.into(),
        }
    }

    pub fn bad_request(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            code: "BAD_REQUEST",
            message: msg.into(),
        }
    }

    pub fn internal(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            code: "INTERNAL_ERROR",
            message: msg.into(),
        }
    }
}

impl IntoResponse for HttpApiError {
    fn into_response(self) -> Response {
        let body = HttpErrorBody {
            code: self.code.to_string(),
            message: self.message,
            details: None,
        };
        (self.status, Json(body)).into_response()
    }
}

pub async fn require_bearer(headers: &HeaderMap, state: &AppState) -> Result<(), HttpApiError> {
    let _ = require_bearer_token(headers, state).await?;
    Ok(())
}

pub async fn require_bearer_token(
    headers: &HeaderMap,
    state: &AppState,
) -> Result<String, HttpApiError> {
    let raw = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| HttpApiError::unauthorized("missing Authorization header"))?;

    let token = raw
        .strip_prefix("Bearer ")
        .ok_or_else(|| HttpApiError::unauthorized("expected Bearer token"))?;

    let cfg = state.config.read().await;
    if !cfg.is_valid_token(token) {
        return Err(HttpApiError::unauthorized("invalid bearer token"));
    }
    Ok(token.to_string())
}
