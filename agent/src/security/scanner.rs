use crate::core::http_auth::{require_bearer, HttpApiError};
use crate::core::ws::AppState;
use axum::extract::{Multipart, Query, State};
use axum::http::HeaderMap;
use axum::Json;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::io::AsyncWriteExt;
use tracing::info;

const MAX_DIR_SCAN_FILES: usize = 50;
const MAX_ZIP_PAYLOADS: usize = 15;
const MAX_AUTO_VT_LOOKUPS: usize = 4;

const EXECUTABLE_EXTS: &[&str] = &[
    "exe", "dll", "appimage", "so", "bat", "cmd", "ps1", "sh", "msi", "scr",
];
const SCAN_DIR_EXTS: &[&str] = &[
    "exe", "dll", "appimage", "zip", "so", "bat", "cmd", "ps1", "sh", "msi",
];

#[derive(Debug, Serialize)]
pub struct ScannerConfigResponse {
    pub virustotal_configured: bool,
    pub clamscan_available: bool,
}

#[derive(Debug, Deserialize)]
pub struct SetVirusTotalKeyRequest {
    pub api_key: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ScanUploadQuery {
    #[serde(default)]
    pub check_virustotal: bool,
    #[serde(default)]
    pub use_clamscan: bool,
}

#[derive(Debug, Deserialize)]
pub struct ScanPathRequest {
    pub path: String,
    #[serde(default)]
    pub check_virustotal: bool,
    #[serde(default)]
    pub use_clamscan: bool,
}

#[derive(Debug, Deserialize)]
pub struct HashLookupRequest {
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct VirusTotalVerdict {
    pub status: String, // "clean" | "suspicious" | "malicious" | "not_found" | "error"
    pub malicious: u32,
    pub suspicious: u32,
    pub harmless: u32,
    pub undetected: u32,
    pub total_engines: u32,
    pub permalink: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScannedFileEntry {
    pub name: String,
    pub relative_path: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub kind: String, // "file" | "archive_member"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub virustotal: Option<VirusTotalVerdict>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clamscan: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ScanReportResponse {
    pub target: String,
    pub scanned_count: usize,
    pub truncated: bool,
    pub virustotal_configured: bool,
    pub clamscan_available: bool,
    pub entries: Vec<ScannedFileEntry>,
}

pub fn sha256_reader<R: Read>(mut reader: R) -> io::Result<(String, u64)> {
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total: u64 = 0;
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }
    let digest = hasher.finalize();
    let hex = digest.iter().map(|b| format!("{b:02x}")).collect();
    Ok((hex, total))
}

fn sha256_file(path: &Path) -> io::Result<(String, u64)> {
    let file = File::open(path)?;
    sha256_reader(file)
}

fn file_ext_lower(name: &str) -> Option<String> {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
}

fn is_executable_ext(name: &str) -> bool {
    file_ext_lower(name)
        .map(|ext| EXECUTABLE_EXTS.contains(&ext.as_str()))
        .unwrap_or(false)
}

fn is_dir_scan_ext(name: &str) -> bool {
    file_ext_lower(name)
        .map(|ext| SCAN_DIR_EXTS.contains(&ext.as_str()))
        .unwrap_or(false)
}

fn is_clamscan_available() -> bool {
    Command::new("which")
        .arg("clamscan")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

fn run_clamscan_file(path: &Path) -> Option<String> {
    let out = Command::new("clamscan")
        .args(["--no-summary", "--infected"])
        .arg(path)
        .output()
        .ok()?;
    match out.status.code() {
        Some(0) => Some("clean".to_string()),
        Some(1) => {
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            Some(if stdout.is_empty() {
                "infected".to_string()
            } else {
                format!("infected: {stdout}")
            })
        }
        _ => Some("error".to_string()),
    }
}

pub fn inspect_zip_executables(zip_path: &Path) -> Vec<ScannedFileEntry> {
    let Ok(file) = File::open(zip_path) else {
        return Vec::new();
    };
    let Ok(mut archive) = zip::ZipArchive::new(file) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for i in 0..archive.len() {
        if out.len() >= MAX_ZIP_PAYLOADS {
            break;
        }
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        if entry.is_dir() {
            continue;
        }
        let raw_name = entry.name().to_string();
        if !is_executable_ext(&raw_name) {
            continue;
        }
        let display_name = Path::new(&raw_name)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&raw_name)
            .to_string();
        if let Ok((sha256, size_bytes)) = sha256_reader(entry) {
            out.push(ScannedFileEntry {
                name: display_name,
                relative_path: raw_name,
                size_bytes,
                sha256,
                kind: "archive_member".to_string(),
                virustotal: None,
                clamscan: None,
            });
        }
    }
    out
}

pub fn parse_virustotal_response(sha256: &str, body: &str) -> VirusTotalVerdict {
    let permalink = format!("https://www.virustotal.com/gui/file/{sha256}");
    let Ok(val) = serde_json::from_str::<serde_json::Value>(body) else {
        return VirusTotalVerdict {
            status: "error".into(),
            malicious: 0,
            suspicious: 0,
            harmless: 0,
            undetected: 0,
            total_engines: 0,
            permalink,
            message: Some("invalid VirusTotal response".into()),
        };
    };

    if let Some(err_code) = val
        .pointer("/error/code")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
    {
        if err_code == "NotFoundError" {
            return VirusTotalVerdict {
                status: "not_found".into(),
                malicious: 0,
                suspicious: 0,
                harmless: 0,
                undetected: 0,
                total_engines: 0,
                permalink,
                message: Some("Hash not found in VirusTotal database".into()),
            };
        }
        let msg = val
            .pointer("/error/message")
            .and_then(|v| v.as_str())
            .unwrap_or(&err_code)
            .to_string();
        return VirusTotalVerdict {
            status: "error".into(),
            malicious: 0,
            suspicious: 0,
            harmless: 0,
            undetected: 0,
            total_engines: 0,
            permalink,
            message: Some(msg),
        };
    }

    let stats = val.pointer("/data/attributes/last_analysis_stats");
    let malicious = stats
        .and_then(|s| s.get("malicious"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let suspicious = stats
        .and_then(|s| s.get("suspicious"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let harmless = stats
        .and_then(|s| s.get("harmless"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let undetected = stats
        .and_then(|s| s.get("undetected"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0) as u32;
    let total_engines = malicious + suspicious + harmless + undetected;

    let status = if malicious > 0 {
        "malicious"
    } else if suspicious > 0 {
        "suspicious"
    } else {
        "clean"
    };

    VirusTotalVerdict {
        status: status.into(),
        malicious,
        suspicious,
        harmless,
        undetected,
        total_engines,
        permalink,
        message: None,
    }
}

fn lookup_virustotal_blocking(sha256: &str, api_key: &str) -> VirusTotalVerdict {
    let permalink = format!("https://www.virustotal.com/gui/file/{sha256}");
    let url = format!("https://www.virustotal.com/api/v3/files/{sha256}");
    let out = Command::new("curl")
        .args([
            "-sS",
            "--max-time",
            "15",
            "-H",
            &format!("x-apikey: {api_key}"),
            &url,
        ])
        .output();

    match out {
        Ok(o) if o.status.success() => {
            let body = String::from_utf8_lossy(&o.stdout);
            parse_virustotal_response(sha256, &body)
        }
        Ok(o) => {
            let stderr = String::from_utf8_lossy(&o.stderr).trim().to_string();
            VirusTotalVerdict {
                status: "error".into(),
                malicious: 0,
                suspicious: 0,
                harmless: 0,
                undetected: 0,
                total_engines: 0,
                permalink,
                message: Some(if stderr.is_empty() {
                    "VirusTotal request failed".into()
                } else {
                    stderr
                }),
            }
        }
        Err(e) => VirusTotalVerdict {
            status: "error".into(),
            malicious: 0,
            suspicious: 0,
            harmless: 0,
            undetected: 0,
            total_engines: 0,
            permalink,
            message: Some(format!("failed to invoke curl: {e}")),
        },
    }
}

fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/home/deck"))
}

fn resolve_allowed_scan_path(raw: &str) -> Result<PathBuf, HttpApiError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(HttpApiError::bad_request("scan path cannot be empty"));
    }
    let home = home_dir();
    let expanded = if trimmed == "~" {
        home.clone()
    } else if let Some(rest) = trimmed.strip_prefix("~/") {
        home.join(rest)
    } else {
        PathBuf::from(trimmed)
    };

    let canonical = fs::canonicalize(&expanded)
        .map_err(|_| HttpApiError::not_found(format!("path not found: {trimmed}")))?;

    let allowed_roots = [
        fs::canonicalize(&home).unwrap_or(home),
        PathBuf::from("/run/media"),
    ];

    if !allowed_roots.iter().any(|root| canonical.starts_with(root)) {
        return Err(HttpApiError::forbidden(
            "scan path must be inside your home directory or /run/media",
        ));
    }

    Ok(canonical)
}

fn collect_dir_files(dir: &Path, depth: usize, out: &mut Vec<PathBuf>, truncated: &mut bool) {
    if depth > 4 || out.len() >= MAX_DIR_SCAN_FILES {
        if out.len() >= MAX_DIR_SCAN_FILES {
            *truncated = true;
        }
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= MAX_DIR_SCAN_FILES {
            *truncated = true;
            return;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            collect_dir_files(&path, depth + 1, out, truncated);
        } else if meta.is_file() {
            let name = entry.file_name().to_string_lossy().to_string();
            if is_dir_scan_ext(&name) {
                out.push(path);
            }
        }
    }
}

pub async fn get_scanner_config(
    headers: HeaderMap,
    State(state): State<AppState>,
) -> Result<Json<ScannerConfigResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let virustotal_configured = state.config.read().await.virustotal_api_key.is_some();
    let clamscan_available = tokio::task::spawn_blocking(is_clamscan_available)
        .await
        .unwrap_or(false);
    Ok(Json(ScannerConfigResponse {
        virustotal_configured,
        clamscan_available,
    }))
}

pub async fn set_virustotal_key(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<SetVirusTotalKeyRequest>,
) -> Result<Json<ScannerConfigResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let virustotal_configured = {
        let mut cfg = state.config.write().await;
        cfg.set_virustotal_api_key(req.api_key, &state.config_path)
            .map_err(|e| HttpApiError::internal(format!("failed to save VirusTotal key: {e}")))?
    };

    state.audit_log.lock().await.record(
        "info",
        "security",
        "virustotal_key_updated",
        None,
        if virustotal_configured {
            "Configured VirusTotal API key for hash lookups"
        } else {
            "Cleared VirusTotal API key"
        },
    );

    let clamscan_available = tokio::task::spawn_blocking(is_clamscan_available)
        .await
        .unwrap_or(false);

    Ok(Json(ScannerConfigResponse {
        virustotal_configured,
        clamscan_available,
    }))
}

pub async fn lookup_hash(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<HashLookupRequest>,
) -> Result<Json<VirusTotalVerdict>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let hash = req.sha256.trim().to_ascii_lowercase();
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(HttpApiError::bad_request(
            "sha256 must be a valid 64-character hex digest",
        ));
    }
    let Some(api_key) = state.config.read().await.virustotal_api_key.clone() else {
        return Err(HttpApiError::bad_request(
            "VirusTotal API key is not configured",
        ));
    };

    let verdict = tokio::task::spawn_blocking(move || lookup_virustotal_blocking(&hash, &api_key))
        .await
        .map_err(|e| HttpApiError::internal(format!("VirusTotal lookup failed: {e}")))?;

    Ok(Json(verdict))
}

pub async fn scan_uploaded_file(
    headers: HeaderMap,
    Query(query): Query<ScanUploadQuery>,
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> Result<Json<ScanReportResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;

    let mut original_name = String::from("uploaded.bin");
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp_path = std::env::temp_dir().join(format!("deck-agent-scan-{ts}.tmp"));
    let mut wrote_file = false;

    if let Some(mut field) = multipart
        .next_field()
        .await
        .map_err(|e| HttpApiError::bad_request(format!("multipart error: {e}")))?
    {
        if let Some(fname) = field.file_name() {
            let clean = Path::new(fname)
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("uploaded.bin");
            original_name = clean.to_string();
        }
        let mut out = tokio::fs::File::create(&tmp_path)
            .await
            .map_err(|e| HttpApiError::internal(format!("failed to stage file: {e}")))?;
        while let Some(chunk) = match field.chunk().await {
            Ok(c) => c,
            Err(e) => {
                let _ = fs::remove_file(&tmp_path);
                return Err(HttpApiError::bad_request(format!("upload read error: {e}")));
            }
        } {
            if let Err(e) = out.write_all(&chunk).await {
                let _ = fs::remove_file(&tmp_path);
                return Err(HttpApiError::internal(format!(
                    "failed to write staged file: {e}"
                )));
            }
        }
        if let Err(e) = out.flush().await {
            let _ = fs::remove_file(&tmp_path);
            return Err(HttpApiError::internal(format!(
                "failed to flush staged file: {e}"
            )));
        }
        wrote_file = true;
    }

    if !wrote_file {
        let _ = fs::remove_file(&tmp_path);
        return Err(HttpApiError::bad_request("no file uploaded"));
    }

    let api_key = state.config.read().await.virustotal_api_key.clone();
    let check_vt = query.check_virustotal;
    let use_clam = query.use_clamscan;
    let name_for_worker = original_name.clone();
    let tmp_for_worker = tmp_path.clone();

    let report = tokio::task::spawn_blocking(move || {
        let clam_avail = is_clamscan_available();
        let mut entries = Vec::new();

        if let Ok((sha256, size_bytes)) = sha256_file(&tmp_for_worker) {
            let clamscan = if use_clam && clam_avail {
                run_clamscan_file(&tmp_for_worker)
            } else {
                None
            };
            entries.push(ScannedFileEntry {
                name: name_for_worker.clone(),
                relative_path: name_for_worker.clone(),
                size_bytes,
                sha256,
                kind: "file".to_string(),
                virustotal: None,
                clamscan,
            });
        }

        if file_ext_lower(&name_for_worker).as_deref() == Some("zip") {
            let members = inspect_zip_executables(&tmp_for_worker);
            entries.extend(members);
        }

        if check_vt {
            if let Some(ref key) = api_key {
                for entry in entries.iter_mut().take(MAX_AUTO_VT_LOOKUPS) {
                    entry.virustotal = Some(lookup_virustotal_blocking(&entry.sha256, key));
                }
            }
        }

        let _ = fs::remove_file(&tmp_for_worker);

        ScanReportResponse {
            target: name_for_worker,
            scanned_count: entries.len(),
            truncated: false,
            virustotal_configured: api_key.is_some(),
            clamscan_available: clam_avail,
            entries,
        }
    })
    .await
    .map_err(|e| {
        let _ = fs::remove_file(&tmp_path);
        HttpApiError::internal(format!("scan task failed: {e}"))
    })?;

    info!(
        "scanned uploaded file '{}' ({} item(s))",
        report.target, report.scanned_count
    );
    state.audit_log.lock().await.record(
        "info",
        "security",
        "file_scanned",
        None,
        format!(
            "Scanned uploaded file '{}' ({} hash(es) computed)",
            report.target, report.scanned_count
        ),
    );

    Ok(Json(report))
}

pub async fn scan_path(
    headers: HeaderMap,
    State(state): State<AppState>,
    Json(req): Json<ScanPathRequest>,
) -> Result<Json<ScanReportResponse>, HttpApiError> {
    require_bearer(&headers, &state).await?;
    let canonical = resolve_allowed_scan_path(&req.path)?;
    let api_key = state.config.read().await.virustotal_api_key.clone();
    let check_vt = req.check_virustotal;
    let use_clam = req.use_clamscan;
    let display_target = canonical.display().to_string();

    let report = tokio::task::spawn_blocking(move || {
        let clam_avail = is_clamscan_available();
        let mut entries = Vec::new();
        let mut truncated = false;

        if canonical.is_file() {
            let name = canonical
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("file")
                .to_string();
            if let Ok((sha256, size_bytes)) = sha256_file(&canonical) {
                let clamscan = if use_clam && clam_avail {
                    run_clamscan_file(&canonical)
                } else {
                    None
                };
                entries.push(ScannedFileEntry {
                    name: name.clone(),
                    relative_path: name.clone(),
                    size_bytes,
                    sha256,
                    kind: "file".to_string(),
                    virustotal: None,
                    clamscan,
                });
            }
            if file_ext_lower(&name).as_deref() == Some("zip") {
                entries.extend(inspect_zip_executables(&canonical));
            }
        } else if canonical.is_dir() {
            let mut files = Vec::new();
            collect_dir_files(&canonical, 0, &mut files, &mut truncated);
            for file_path in files {
                let rel = file_path
                    .strip_prefix(&canonical)
                    .unwrap_or(&file_path)
                    .display()
                    .to_string();
                let name = file_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(&rel)
                    .to_string();
                if let Ok((sha256, size_bytes)) = sha256_file(&file_path) {
                    let clamscan = if use_clam && clam_avail {
                        run_clamscan_file(&file_path)
                    } else {
                        None
                    };
                    entries.push(ScannedFileEntry {
                        name,
                        relative_path: rel,
                        size_bytes,
                        sha256,
                        kind: "file".to_string(),
                        virustotal: None,
                        clamscan,
                    });
                }
            }
        }

        if check_vt {
            if let Some(ref key) = api_key {
                for entry in entries.iter_mut().take(MAX_AUTO_VT_LOOKUPS) {
                    entry.virustotal = Some(lookup_virustotal_blocking(&entry.sha256, key));
                }
            }
        }

        ScanReportResponse {
            target: display_target,
            scanned_count: entries.len(),
            truncated,
            virustotal_configured: api_key.is_some(),
            clamscan_available: clam_avail,
            entries,
        }
    })
    .await
    .map_err(|e| HttpApiError::internal(format!("directory scan failed: {e}")))?;

    if report.scanned_count > 0 {
        state.audit_log.lock().await.record(
            "info",
            "security",
            "path_scanned",
            None,
            format!(
                "Scanned '{}' ({} executable/archive file(s))",
                report.target, report.scanned_count
            ),
        );
    }

    Ok(Json(report))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn sha256_matches_nist_vector() {
        let (hash, size) = sha256_reader(&b"abc"[..]).unwrap();
        assert_eq!(size, 3);
        assert_eq!(
            hash,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn inspects_executable_members_inside_zip() {
        let tmp = std::env::temp_dir().join(format!(
            "deck-agent-zip-scan-{}.zip",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        {
            let f = File::create(&tmp).unwrap();
            let mut zip_w = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            zip_w.start_file("readme.txt", opts).unwrap();
            zip_w.write_all(b"harmless readme").unwrap();
            zip_w.start_file("mods/dinput8.dll", opts).unwrap();
            zip_w.write_all(b"abc").unwrap();
            zip_w.finish().unwrap();
        }

        let found = inspect_zip_executables(&tmp);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].name, "dinput8.dll");
        assert_eq!(found[0].relative_path, "mods/dinput8.dll");
        assert_eq!(
            found[0].sha256,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn parses_virustotal_json_stats_and_not_found() {
        let sha = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        let ok_json = r#"{
          "data": {
            "attributes": {
              "last_analysis_stats": {
                "malicious": 2,
                "suspicious": 1,
                "harmless": 50,
                "undetected": 17
              }
            }
          }
        }"#;
        let v = parse_virustotal_response(sha, ok_json);
        assert_eq!(v.status, "malicious");
        assert_eq!(v.malicious, 2);
        assert_eq!(v.total_engines, 70);

        let nf_json = r#"{"error":{"code":"NotFoundError","message":"File not found"}}"#;
        let nf = parse_virustotal_response(sha, nf_json);
        assert_eq!(nf.status, "not_found");
    }
}
