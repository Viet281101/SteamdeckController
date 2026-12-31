use axum::body::Body;
use axum::http::{header, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use rust_embed::Embed;

#[derive(Embed)]
#[folder = "../app/dist"]
struct WebAssets;

pub async fn static_handler(uri: Uri) -> Response {
    let raw_path = uri.path().trim_start_matches('/');

    // Never serve index.html for missing API or WebSocket endpoints.
    if is_reserved_backend_path(raw_path) {
        return StatusCode::NOT_FOUND.into_response();
    }

    let path = if raw_path.is_empty() {
        "index.html"
    } else {
        raw_path
    };

    if let Some(asset) = WebAssets::get(path) {
        return build_asset_response(path, asset.data.into_owned());
    }

    // SPA client-side route fallback (paths without a file extension in the final segment)
    let last_segment = path.rsplit('/').next().unwrap_or(path);
    if !last_segment.contains('.') {
        if let Some(index) = WebAssets::get("index.html") {
            return build_asset_response("index.html", index.data.into_owned());
        }
    }

    StatusCode::NOT_FOUND.into_response()
}

fn is_reserved_backend_path(path: &str) -> bool {
    path == "api"
        || path.starts_with("api/")
        || path == "ws"
        || path.starts_with("ws/")
        || path == "health"
}

fn build_asset_response(path: &str, bytes: Vec<u8>) -> Response {
    let mime = mime_for_path(path);
    let cache = if path.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, cache)
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn mime_for_path(path: &str) -> &'static str {
    let ext = path
        .rsplit('.')
        .next()
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "wasm" => "application/wasm",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_common_web_mime_types() {
        assert_eq!(mime_for_path("index.html"), "text/html; charset=utf-8");
        assert_eq!(
            mime_for_path("assets/index-abc.js"),
            "application/javascript; charset=utf-8"
        );
        assert_eq!(mime_for_path("assets/style.css"), "text/css; charset=utf-8");
        assert_eq!(mime_for_path("logo.svg"), "image/svg+xml");
        assert_eq!(mime_for_path("unknown.bin"), "application/octet-stream");
    }

    #[test]
    fn reserves_backend_paths_from_spa_fallback() {
        assert!(is_reserved_backend_path("api/games"));
        assert!(is_reserved_backend_path("api"));
        assert!(is_reserved_backend_path("ws"));
        assert!(is_reserved_backend_path("ws/terminal"));
        assert!(is_reserved_backend_path("health"));
        assert!(!is_reserved_backend_path(""));
        assert!(!is_reserved_backend_path("index.html"));
        assert!(!is_reserved_backend_path("assets/app.js"));
    }
}
