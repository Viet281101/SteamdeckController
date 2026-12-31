use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use crate::input::uinput::InputCommand;
use crate::steam::games::scan_steam_games;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::Response;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path as StdPath, PathBuf};
use std::process::Command;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio_util::io::ReaderStream;
use tracing::info;

#[derive(Debug, Clone, Serialize)]
pub struct SteamRecordingItem {
    pub id: String,
    pub app_id: String,
    pub game_name: String,
    pub kind: String, // "clip" | "background"
    pub created_at: u64,
    pub duration_secs: Option<f64>,
    pub size_bytes: u64,
    pub has_thumbnail: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExportedClipItem {
    pub filename: String,
    pub size_bytes: u64,
    pub created_at: u64,
}

#[derive(Debug, Serialize)]
pub struct RecordingsListResponse {
    pub ffmpeg_available: bool,
    pub clips: Vec<SteamRecordingItem>,
    pub exports: Vec<ExportedClipItem>,
}

#[derive(Debug, Deserialize)]
pub struct TriggerRecordingRequest {
    pub action: String, // "toggle_record" | "save_clip"
}

#[derive(Debug, Serialize)]
pub struct TriggerRecordingResponse {
    pub triggered: bool,
    pub action: String,
    pub shortcut: String,
}

#[derive(Debug, Deserialize)]
pub struct ExportRecordingRequest {
    pub start_secs: Option<f64>,
    pub end_secs: Option<f64>,
    #[serde(default = "default_true")]
    pub editor_compatible: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Serialize)]
pub struct ExportRecordingResponse {
    pub export: ExportedClipItem,
    pub editor_compatible: bool,
}

#[derive(Debug, Deserialize)]
pub struct MediaAuthQuery {
    pub token: Option<String>,
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/home/deck"))
}

fn steam_root_dir() -> PathBuf {
    let home = home_dir();
    let local = home.join(".local/share/Steam");
    if local.is_dir() {
        local
    } else {
        home.join(".steam/root")
    }
}

fn exports_root_dir() -> PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home_dir().join(".local/share"));
    base.join("deck-agent").join("exports")
}

fn is_ffmpeg_available() -> bool {
    Command::new("which")
        .arg("ffmpeg")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn is_safe_segment(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 160
        && !s.contains('/')
        && !s.contains('\\')
        && !s.contains("..")
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

async fn authorize_media(
    headers: &HeaderMap,
    query: &MediaAuthQuery,
    state: &AppState,
) -> Result<(), HttpApiError> {
    if headers.get(header::AUTHORIZATION).is_some() {
        return require_bearer(headers, state).await;
    }
    if let Some(ref tok) = query.token {
        if state.config.read().await.is_valid_token(tok) {
            return Ok(());
        }
    }
    Err(HttpApiError::unauthorized(
        "missing or invalid bearer token",
    ))
}

pub fn parse_recording_folder_name(folder: &str) -> (String, String) {
    let parts: Vec<&str> = folder.split('_').collect();
    if parts.len() >= 2 && parts[1].bytes().all(|b| b.is_ascii_digit()) {
        let kind = if parts[0].eq_ignore_ascii_case("clip") {
            "clip"
        } else {
            "background"
        };
        return (kind.to_string(), parts[1].to_string());
    }
    ("clip".to_string(), "0".to_string())
}

pub fn parse_mpd_duration_secs(mpd_xml: &str) -> Option<f64> {
    let marker = "mediaPresentationDuration=\"PT";
    let start = mpd_xml.find(marker)? + marker.len();
    let rest = &mpd_xml[start..];
    let end = rest.find('"')?;
    let body = &rest[..end];

    let mut total = 0.0f64;
    let mut num_buf = String::new();
    for ch in body.chars() {
        if ch.is_ascii_digit() || ch == '.' {
            num_buf.push(ch);
        } else {
            let val: f64 = num_buf.parse().ok()?;
            num_buf.clear();
            match ch {
                'H' | 'h' => total += val * 3600.0,
                'M' | 'm' => total += val * 60.0,
                'S' | 's' => total += val,
                _ => return None,
            }
        }
    }
    if total > 0.0 {
        Some(total)
    } else {
        None
    }
}

fn find_mpd_in_recording(dir: &StdPath) -> Option<PathBuf> {
    let direct = dir.join("session.mpd");
    if direct.is_file() {
        return Some(direct);
    }
    let video_dir = dir.join("video");
    if video_dir.is_dir() {
        if let Ok(entries) = fs::read_dir(&video_dir) {
            for entry in entries.flatten() {
                let p = entry.path().join("session.mpd");
                if p.is_file() {
                    return Some(p);
                }
            }
        }
    }
    None
}

fn dir_size_bytes(dir: &StdPath) -> u64 {
    let mut total = 0u64;
    let Ok(entries) = fs::read_dir(dir) else {
        return 0;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        let Ok(meta) = fs::symlink_metadata(&p) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            total = total.saturating_add(dir_size_bytes(&p));
        } else if meta.is_file() {
            total = total.saturating_add(meta.len());
        }
    }
    total
}

fn discover_recording_dirs() -> Vec<(String, PathBuf)> {
    let mut found = Vec::new();
    let mut seen = HashSet::new();
    let home = home_dir();
    let steam_roots = [
        home.join(".local/share/Steam/userdata"),
        home.join(".steam/root/userdata"),
    ];

    for userdata in steam_roots {
        let Ok(users) = fs::read_dir(&userdata) else {
            continue;
        };
        for user_entry in users.flatten() {
            let gr = user_entry.path().join("gamerecordings");
            for sub in ["clips", "video"] {
                let parent = gr.join(sub);
                let Ok(items) = fs::read_dir(&parent) else {
                    continue;
                };
                for item in items.flatten() {
                    let p = item.path();
                    if !p.is_dir() {
                        continue;
                    }
                    let Ok(canon) = fs::canonicalize(&p) else {
                        continue;
                    };
                    if !seen.insert(canon.clone()) {
                        continue;
                    }
                    if find_mpd_in_recording(&canon).is_none() {
                        continue;
                    }
                    let id = item.file_name().to_string_lossy().to_string();
                    if is_safe_segment(&id) {
                        found.push((id, canon));
                    }
                }
            }
        }
    }
    found
}

fn list_exports() -> Vec<ExportedClipItem> {
    let root = exports_root_dir();
    let Ok(entries) = fs::read_dir(root) else {
        return Vec::new();
    };
    let mut list = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let filename = entry.file_name().to_string_lossy().to_string();
        if !filename.ends_with(".mp4") || !is_safe_segment(&filename) {
            continue;
        }
        let created_at = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        list.push(ExportedClipItem {
            filename,
            size_bytes: meta.len(),
            created_at,
        });
    }
    list.sort_by_key(|a| std::cmp::Reverse(a.created_at));
    list
}

pub fn parse_http_byte_range(range_header: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let spec = range_header.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;
    if start_str.is_empty() {
        let suffix: u64 = end_str.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }
    let start: u64 = start_str.parse().ok()?;
    if start >= total_len {
        return None;
    }
    let end = if end_str.is_empty() {
        total_len - 1
    } else {
        end_str.parse::<u64>().ok()?.min(total_len - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

pub async fn list_recordings(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<RecordingsListResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let resp = tokio::task::spawn_blocking(|| {
        let ffmpeg_available = is_ffmpeg_available();
        let games = scan_steam_games(&steam_root_dir()).games;
        let name_by_id: HashMap<String, String> =
            games.into_iter().map(|g| (g.app_id, g.name)).collect();

        let mut clips = Vec::new();
        for (id, dir) in discover_recording_dirs() {
            let (kind, app_id) = parse_recording_folder_name(&id);
            let game_name = name_by_id
                .get(&app_id)
                .cloned()
                .unwrap_or_else(|| format!("AppID {app_id}"));
            let created_at = fs::metadata(&dir)
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let duration_secs = find_mpd_in_recording(&dir)
                .and_then(|mpd| fs::read_to_string(mpd).ok())
                .and_then(|xml| parse_mpd_duration_secs(&xml));
            let size_bytes = dir_size_bytes(&dir);
            let has_thumbnail = dir.join("thumbnail.jpg").is_file();

            clips.push(SteamRecordingItem {
                id,
                app_id,
                game_name,
                kind,
                created_at,
                duration_secs,
                size_bytes,
                has_thumbnail,
            });
        }
        clips.sort_by_key(|c| std::cmp::Reverse(c.created_at));
        let exports = list_exports();

        RecordingsListResponse {
            ffmpeg_available,
            clips,
            exports,
        }
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("recording scan failed: {e}")))?;

    Ok(Json(resp))
}

pub async fn get_recording_thumbnail(
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(query): Query<MediaAuthQuery>,
    State(state): State<AppState>,
) -> Result<Response, HttpApiError> {
    authorize_media(&headers, &query, &state).await?;
    if !is_safe_segment(&id) {
        return Err(HttpApiError::bad_request("invalid recording id"));
    }

    let bytes = tokio::task::spawn_blocking(move || {
        let dir = discover_recording_dirs()
            .into_iter()
            .find(|(cid, _)| cid == &id)
            .map(|(_, p)| p)?;
        fs::read(dir.join("thumbnail.jpg")).ok()
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("thumbnail read failed: {e}")))?
    .ok_or_else(|| HttpApiError::not_found("thumbnail not found"))?;

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "image/jpeg")
        .header(header::CACHE_CONTROL, "private, max-age=300")
        .body(Body::from(bytes))
        .map_err(|e| HttpApiError::internal(format!("response build error: {e}")))
}

pub async fn trigger_recording_hotkey(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<TriggerRecordingRequest>,
) -> Result<Json<TriggerRecordingResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let (action, key_name, shortcut) = match req.action.trim() {
        "toggle_record" => ("toggle_record", "F11", "Ctrl+F11"),
        "save_clip" => ("save_clip", "F12", "Ctrl+F12"),
        _ => {
            return Err(HttpApiError::bad_request(
                "action must be 'toggle_record' or 'save_clip'",
            ));
        }
    };

    state
        .input
        .send(InputCommand::KeyEvent {
            key: "ControlLeft".into(),
            pressed: true,
        })
        .await;
    state
        .input
        .send(InputCommand::KeyEvent {
            key: key_name.into(),
            pressed: true,
        })
        .await;
    tokio::time::sleep(Duration::from_millis(60)).await;
    state
        .input
        .send(InputCommand::KeyEvent {
            key: key_name.into(),
            pressed: false,
        })
        .await;
    state
        .input
        .send(InputCommand::KeyEvent {
            key: "ControlLeft".into(),
            pressed: false,
        })
        .await;

    info!("triggered Steam Game Recording hotkey {shortcut} ({action})");
    Ok(Json(TriggerRecordingResponse {
        triggered: true,
        action: action.to_string(),
        shortcut: shortcut.to_string(),
    }))
}

pub async fn export_recording_mp4(
    headers: HeaderMap,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(req): Json<ExportRecordingRequest>,
) -> Result<Json<ExportRecordingResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !is_safe_segment(&id) {
        return Err(HttpApiError::bad_request("invalid recording id"));
    }
    if let Some(s) = req.start_secs {
        if !s.is_finite() || s < 0.0 {
            return Err(HttpApiError::bad_request("start_secs must be >= 0"));
        }
    }
    if let Some(e) = req.end_secs {
        if !e.is_finite() || e <= 0.0 {
            return Err(HttpApiError::bad_request("end_secs must be > 0"));
        }
        if let Some(s) = req.start_secs {
            if e <= s {
                return Err(HttpApiError::bad_request(
                    "end_secs must be greater than start_secs",
                ));
            }
        }
    }

    let id_bg = id.clone();
    let editor_compatible = req.editor_compatible;
    let start_secs = req.start_secs;
    let end_secs = req.end_secs;

    let export = tokio::task::spawn_blocking(move || -> Result<ExportedClipItem, String> {
        if !is_ffmpeg_available() {
            return Err(
                "ffmpeg is not installed on SteamOS. Install ffmpeg to export Steam recordings to .mp4."
                    .into(),
            );
        }

        let dir = discover_recording_dirs()
            .into_iter()
            .find(|(cid, _)| cid == &id_bg)
            .map(|(_, p)| p)
            .ok_or_else(|| format!("recording '{id_bg}' not found"))?;
        let mpd = find_mpd_in_recording(&dir)
            .ok_or_else(|| "session.mpd manifest not found in recording".to_string())?;

        let exports_dir = exports_root_dir();
        fs::create_dir_all(&exports_dir)
            .map_err(|e| format!("failed to create exports dir: {e}"))?;

        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let suffix = if start_secs.is_some() || end_secs.is_some() {
            "trim"
        } else if editor_compatible {
            "editor"
        } else {
            "remux"
        };
        let filename = format!("{id_bg}_{suffix}_{ts}.mp4");
        let dest = exports_dir.join(&filename);

        let mut cmd = Command::new("ffmpeg");
        cmd.arg("-y");
        if let Some(s) = start_secs {
            if s > 0.0 {
                cmd.args(["-ss", &format!("{s:.3}")]);
            }
        }
        cmd.arg("-i").arg(&mpd);
        if let Some(e) = end_secs {
            let dur = e - start_secs.unwrap_or(0.0).max(0.0);
            if dur > 0.0 {
                cmd.args(["-t", &format!("{dur:.3}")]);
            }
        }

        if editor_compatible {
            // Standard editor-ready H.264 yuv420p CFR + AAC 48kHz stereo + faststart
            // Compatible with Adobe Premiere Pro, Kdenlive, and CapCut.
            cmd.args([
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-r",
                "60",
                "-preset",
                "veryfast",
                "-crf",
                "18",
                "-c:a",
                "aac",
                "-ar",
                "48000",
                "-ac",
                "2",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
            ]);
        } else {
            cmd.args(["-c", "copy", "-movflags", "+faststart"]);
        }

        cmd.arg(&dest);
        let out = cmd
            .output()
            .map_err(|e| format!("failed to run ffmpeg: {e}"))?;
        if !out.status.success() {
            let _ = fs::remove_file(&dest);
            let stderr = String::from_utf8_lossy(&out.stderr);
            let tail: String = stderr
                .lines()
                .rev()
                .take(4)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
                .join(" | ");
            return Err(format!("ffmpeg export failed: {tail}"));
        }

        let meta = fs::metadata(&dest).map_err(|e| format!("stat error: {e}"))?;
        Ok(ExportedClipItem {
            filename,
            size_bytes: meta.len(),
            created_at: ts,
        })
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("export task failed: {e}")))?
    .map_err(HttpApiError::bad_request)?;

    info!(
        "exported Steam recording '{}' -> {} ({} bytes)",
        id, export.filename, export.size_bytes
    );

    Ok(Json(ExportRecordingResponse {
        export,
        editor_compatible,
    }))
}

pub async fn stream_exported_mp4(
    headers: HeaderMap,
    Path(filename): Path<String>,
    Query(query): Query<MediaAuthQuery>,
    State(state): State<AppState>,
) -> Result<Response, HttpApiError> {
    authorize_media(&headers, &query, &state).await?;
    if !filename.ends_with(".mp4") || !is_safe_segment(&filename) {
        return Err(HttpApiError::bad_request("invalid export filename"));
    }

    let path = exports_root_dir().join(&filename);
    let range_hdr = headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    if let Some(rh) = range_hdr {
        let path_bg = path.clone();
        let partial = tokio::task::spawn_blocking(move || -> Result<_, HttpApiError> {
            let mut file = fs::File::open(&path_bg)
                .map_err(|_| HttpApiError::not_found("exported video not found"))?;
            let total_len = file
                .metadata()
                .map_err(|e| HttpApiError::internal(format!("stat error: {e}")))?
                .len();

            if let Some((start, end)) = parse_http_byte_range(&rh, total_len) {
                // Cap single chunk to 4 MB for smooth seeking without large RAM spikes
                let capped_end = end.min(start.saturating_add(4 * 1024 * 1024 - 1));
                let len = (capped_end - start + 1) as usize;
                file.seek(SeekFrom::Start(start))
                    .map_err(|e| HttpApiError::internal(format!("seek error: {e}")))?;
                let mut buf = vec![0u8; len];
                file.read_exact(&mut buf)
                    .map_err(|e| HttpApiError::internal(format!("read error: {e}")))?;
                return Ok(Some((
                    format!("bytes {start}-{capped_end}/{total_len}"),
                    buf,
                )));
            }
            Ok(None)
        })
        .await
        .map_err(|e| HttpApiError::internal(format!("stream task failed: {e}")))??;

        if let Some((content_range, bytes)) = partial {
            return Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, "video/mp4")
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, bytes.len().to_string())
                .header(header::CONTENT_RANGE, content_range)
                .body(Body::from(bytes))
                .map_err(|e| HttpApiError::internal(format!("response build error: {e}")));
        }
    }

    // Full download: stream directly from disk (constant ~64KB RAM even for multi-GB videos)
    let file = tokio::fs::File::open(&path)
        .await
        .map_err(|_| HttpApiError::not_found("exported video not found"))?;
    let total_len = file
        .metadata()
        .await
        .map_err(|e| HttpApiError::internal(format!("stat error: {e}")))?
        .len();
    let stream = ReaderStream::new(file);

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "video/mp4")
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, total_len.to_string())
        .header(
            header::CONTENT_DISPOSITION,
            format!("inline; filename=\"{filename}\""),
        )
        .body(Body::from_stream(stream))
        .map_err(|e| HttpApiError::internal(format!("response build error: {e}")))
}

pub async fn delete_exported_mp4(
    headers: HeaderMap,
    Path(filename): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    if !filename.ends_with(".mp4") || !is_safe_segment(&filename) {
        return Err(HttpApiError::bad_request("invalid export filename"));
    }

    let path = exports_root_dir().join(&filename);
    if !path.is_file() {
        return Err(HttpApiError::not_found("exported clip not found"));
    }
    fs::remove_file(&path)
        .map_err(|e| HttpApiError::internal(format!("failed to delete export: {e}")))?;

    Ok(Json(serde_json::json!({
        "deleted": true,
        "filename": filename
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_steam_recording_folder_names() {
        assert_eq!(
            parse_recording_folder_name("clip_1245620_20261230_194500"),
            ("clip".to_string(), "1245620".to_string())
        );
        assert_eq!(
            parse_recording_folder_name("bg_1091500_20261230_201000"),
            ("background".to_string(), "1091500".to_string())
        );
    }

    #[test]
    fn parses_mpd_iso8601_durations() {
        let xml = r#"<MPD mediaPresentationDuration="PT2M15.5S"></MPD>"#;
        let d = parse_mpd_duration_secs(xml).unwrap();
        assert!((d - 135.5).abs() < 0.01);

        let xml2 = r#"<MPD mediaPresentationDuration="PT1H01M05S"></MPD>"#;
        let d2 = parse_mpd_duration_secs(xml2).unwrap();
        assert!((d2 - 3665.0).abs() < 0.01);
    }

    #[test]
    fn parses_http_byte_ranges() {
        assert_eq!(parse_http_byte_range("bytes=0-1023", 4096), Some((0, 1023)));
        assert_eq!(parse_http_byte_range("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_http_byte_range("bytes=-200", 1000), Some((800, 999)));
        assert_eq!(parse_http_byte_range("bytes=2000-3000", 1000), None);
    }
}
