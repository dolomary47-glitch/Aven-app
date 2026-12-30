//! Media vault commands — note images/videos and custom backgrounds live
//! as real files under `<data_dir>/media/<id>.<ext>` with metadata in
//! the `media` SQLite table. The `veyn-media://` protocol (registered in
//! lib.rs) streams them with HTTP Range support for smooth video.

use crate::db::{self, Db, MediaRow};
use crate::error::AvenError;
use crate::mediaops;
use crate::state::AppState;
use base64::Engine;
use serde_json::{json, Value};
use std::borrow::Cow;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{Manager, State, UriSchemeContext};

fn media_dir(state: &AppState) -> PathBuf {
    state.dirs.media.clone()
}

fn new_media_id() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let rand: u32 = rand::random();
    format!("med_{millis:x}_{rand:08x}")
}

fn row_json(m: &MediaRow) -> Value {
    json!({
        "id": m.id,
        "name": m.name,
        "mimeType": m.mime_type,
        "size": m.size,
        "kind": m.kind,
        "createdAt": m.created_at,
    })
}

/// Shared ingest pipeline: sniff → size-check → write vault file →
/// insert row. Returns the stored metadata.
fn ingest_media(
    media_dir: &Path,
    db: &Db,
    name: &str,
    declared_kind: &str,
    bytes: &[u8],
) -> Result<Value, AvenError> {
    let sniffed = mediaops::sniff_media(bytes).ok_or_else(|| {
        AvenError::InvalidInput(
            "unrecognized media format — supported: png, jpg, gif, webp, bmp, avif, mp4, mov, webm"
                .into(),
        )
    })?;
    // The caller's kind must agree with the magic bytes — no trusting
    // client-declared MIME types.
    if sniffed.kind != declared_kind {
        return Err(AvenError::InvalidInput(format!(
            "file content is a {} but was declared as {}",
            sniffed.kind, declared_kind
        )));
    }
    mediaops::check_size(bytes.len() as u64, sniffed.kind)?;

    std::fs::create_dir_all(media_dir)?;
    let id = new_media_id();
    let file_name = mediaops::media_file_name(&id, sniffed.ext);
    let dest = media_dir.join(&file_name);
    std::fs::write(&dest, bytes)?;

    let created_at = iso_now();
    let row = MediaRow {
        id: id.clone(),
        name: sanitize_name(name),
        mime_type: sniffed.mime.to_string(),
        size: bytes.len() as i64,
        kind: sniffed.kind.to_string(),
        ext: sniffed.ext.to_string(),
        created_at,
    };
    {
        let conn = db
            .lock()
            .map_err(|_| AvenError::Internal("db poisoned".into()))?;
        db::media_insert(&conn, &row)?;
    }
    Ok(row_json(&row))
}

fn iso_now() -> String {
    chrono::Utc::now().to_rfc3339()
}

fn sanitize_name(name: &str) -> String {
    let n = name.trim();
    if n.is_empty() || n.len() > 200 {
        "media".to_string()
    } else {
        n.to_string()
    }
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveMediaBytes {
    pub name: String,
    pub kind: String,
    /// Base64-encoded file bytes.
    pub data_base64: String,
}

#[tauri::command]
pub async fn save_media_bytes(
    state: State<'_, AppState>,
    args: SaveMediaBytes,
) -> Result<Value, AvenError> {
    let dir = media_dir(&state);
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(args.data_base64.as_bytes())
            .map_err(|_| AvenError::InvalidInput("media payload is not valid base64".into()))?;
        ingest_media(&dir, &db, &args.name, &args.kind, &bytes)
    })
    .await
    .map_err(|e| AvenError::Internal(format!("save_media_bytes join failed: {e}")))?
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveMediaFromPath {
    pub source_path: String,
    #[serde(default)]
    pub name: Option<String>,
    pub kind: String,
}

#[tauri::command]
pub async fn save_media_from_path(
    state: State<'_, AppState>,
    args: SaveMediaFromPath,
) -> Result<Value, AvenError> {
    let dir = media_dir(&state);
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let src = crate::fsops::canonical_existing(std::path::Path::new(&args.source_path))?;
        let meta = std::fs::metadata(&src)?;
        if !meta.is_file() {
            return Err(AvenError::InvalidInput("media source is not a file".into()));
        }
        // Cheap reject before reading anything huge.
        mediaops::check_size(meta.len(), &args.kind)?;
        let bytes = std::fs::read(&src)?;
        let name = args
            .name
            .clone()
            .or_else(|| src.file_name().map(|n| n.to_string_lossy().to_string()))
            .unwrap_or_else(|| "media".into());
        ingest_media(&dir, &db, &name, &args.kind, &bytes)
    })
    .await
    .map_err(|e| AvenError::Internal(format!("save_media_from_path join failed: {e}")))?
}

/// Read vault bytes back out — used by the archive exporter and by the
/// browser-compat `getNoteMediaBlob` path.
#[tauri::command]
pub async fn read_media_bytes(state: State<'_, AppState>, id: String) -> Result<Value, AvenError> {
    let dir = media_dir(&state);
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !mediaops::valid_media_id(&id) {
            return Err(AvenError::InvalidInput("invalid media id".into()));
        }
        let row = {
            let conn = db
                .lock()
                .map_err(|_| AvenError::Internal("db poisoned".into()))?;
            db::media_get(&conn, &id)?
        }
        .ok_or_else(|| AvenError::NotFound(format!("no media '{id}'")))?;
        let path = dir.join(mediaops::media_file_name(&id, &row.ext));
        let bytes = std::fs::read(&path)
            .map_err(|_| AvenError::NotFound(format!("media file missing for '{id}'")))?;
        Ok(json!({
            "id": row.id,
            "name": row.name,
            "mimeType": row.mime_type,
            "kind": row.kind,
            "size": row.size,
            "dataBase64": base64::engine::general_purpose::STANDARD.encode(&bytes),
        }))
    })
    .await
    .map_err(|e| AvenError::Internal(format!("read_media_bytes join failed: {e}")))?
}

#[tauri::command]
pub async fn delete_media(state: State<'_, AppState>, id: String) -> Result<(), AvenError> {
    let dir = media_dir(&state);
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !mediaops::valid_media_id(&id) {
            return Err(AvenError::InvalidInput("invalid media id".into()));
        }
        let ext = {
            let conn = db
                .lock()
                .map_err(|_| AvenError::Internal("db poisoned".into()))?;
            match db::media_get(&conn, &id)? {
                Some(row) => {
                    db::media_delete(&conn, &id)?;
                    row.ext
                }
                None => return Ok(()),
            }
        };
        let _ = std::fs::remove_file(dir.join(mediaops::media_file_name(&id, &ext)));
        Ok(())
    })
    .await
    .map_err(|e| AvenError::Internal(format!("delete_media join failed: {e}")))?
}

/// URL the frontend uses for `<img>`/`<video>` src. On Windows the custom
/// scheme is served over `http://<scheme>.localhost`; elsewhere it's a
/// direct `scheme://localhost/` URL.
#[tauri::command]
pub async fn get_media_url(state: State<'_, AppState>, id: String) -> Result<String, AvenError> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !mediaops::valid_media_id(&id) {
            return Err(AvenError::InvalidInput("invalid media id".into()));
        }
        let conn = db
            .lock()
            .map_err(|_| AvenError::Internal("db poisoned".into()))?;
        if db::media_get(&conn, &id)?.is_none() {
            return Err(AvenError::NotFound(format!("no media '{id}'")));
        }
        #[cfg(windows)]
        let url = format!("http://veyn-media.localhost/{id}");
        #[cfg(not(windows))]
        let url = format!("veyn-media://localhost/{id}");
        Ok(url)
    })
    .await
    .map_err(|e| AvenError::Internal(format!("get_media_url join failed: {e}")))?
}

/// Delete every vault file + row (called by Reset Everything).
#[tauri::command]
pub async fn clear_all_media(state: State<'_, AppState>) -> Result<(), AvenError> {
    let dir = media_dir(&state);
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        {
            let conn = db
                .lock()
                .map_err(|_| AvenError::Internal("db poisoned".into()))?;
            db::media_clear(&conn)?;
        }
        if dir.is_dir() {
            for entry in std::fs::read_dir(&dir)? {
                let entry = entry?;
                if entry.path().is_file() {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| AvenError::Internal(format!("clear_all_media join failed: {e}")))?
}

// ── veyn-media:// protocol handler ─────────────────────────────────────
// Registered in lib.rs. Streams vault files with HTTP Range support so
// Video.js can seek smoothly. Strictly scoped: the id must exist in the
// media table and map to a vault-controlled filename — no traversal.

fn media_response(status: StatusCode, mime: &str, body: Vec<u8>) -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CONTENT_LENGTH, body.len().to_string())
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-cache")
        .body(Cow::Owned(body))
        .unwrap_or_else(|_| Response::new(Cow::Borrowed(&[][..])))
}

fn media_error(status: StatusCode, msg: &str) -> Response<Cow<'static, [u8]>> {
    media_response(status, "text/plain", msg.as_bytes().to_vec())
}

/// Read `len` bytes of `path` starting at `start`.
fn read_slice(path: &Path, start: u64, len: u64) -> std::io::Result<Vec<u8>> {
    let mut f = std::fs::File::open(path)?;
    f.seek(SeekFrom::Start(start))?;
    let mut buf = Vec::with_capacity(len.min(8 * 1024 * 1024) as usize);
    f.take(len).read_to_end(&mut buf)?;
    Ok(buf)
}

pub fn media_protocol(
    ctx: UriSchemeContext<'_, tauri::Wry>,
    request: Request<Vec<u8>>,
) -> Response<Cow<'static, [u8]>> {
    // URL path is "/<id>" — anything else is rejected before touching fs.
    let id = request.uri().path().trim_start_matches('/');
    if !mediaops::valid_media_id(id) {
        return media_error(StatusCode::BAD_REQUEST, "invalid media id");
    }
    let Some(state) = ctx.app_handle().try_state::<AppState>() else {
        return media_error(StatusCode::SERVICE_UNAVAILABLE, "app not ready");
    };

    let row = {
        let Ok(conn) = state.db.lock() else {
            return media_error(StatusCode::INTERNAL_SERVER_ERROR, "db unavailable");
        };
        match db::media_get(&conn, id) {
            Ok(Some(r)) => r,
            _ => return media_error(StatusCode::NOT_FOUND, "media not found"),
        }
    };

    let path = state
        .dirs
        .media
        .join(mediaops::media_file_name(id, &row.ext));
    let total = match std::fs::metadata(&path) {
        Ok(m) if m.is_file() => m.len(),
        _ => return media_error(StatusCode::NOT_FOUND, "media file missing"),
    };
    let mime = if row.mime_type.is_empty() {
        "application/octet-stream"
    } else {
        row.mime_type.as_str()
    };

    let method = request.method().clone();
    if method == tauri::http::Method::HEAD {
        return media_response(StatusCode::OK, mime, Vec::new());
    }

    if let Some(range) = request
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
    {
        match mediaops::parse_range_header(range, total) {
            Some((start, end)) => {
                let len = end - start + 1;
                match read_slice(&path, start, len) {
                    Ok(bytes) => {
                        let mut res = media_response(StatusCode::PARTIAL_CONTENT, mime, bytes);
                        let headers = res.headers_mut();
                        headers.insert(
                            header::CONTENT_RANGE,
                            format!("bytes {start}-{end}/{total}")
                                .parse()
                                .unwrap_or_else(|_| header::HeaderValue::from_static("")),
                        );
                        res
                    }
                    Err(_) => media_error(StatusCode::INTERNAL_SERVER_ERROR, "read failed"),
                }
            }
            None => {
                let mut res =
                    media_error(StatusCode::RANGE_NOT_SATISFIABLE, "range not satisfiable");
                res.headers_mut().insert(
                    header::CONTENT_RANGE,
                    format!("bytes */{total}").parse().unwrap(),
                );
                res
            }
        }
    } else {
        match std::fs::read(&path) {
            Ok(bytes) => media_response(StatusCode::OK, mime, bytes),
            Err(_) => media_error(StatusCode::INTERNAL_SERVER_ERROR, "read failed"),
        }
    }
}

/// Internal helper for the backup exporter: read vault bytes for an id.
pub fn vault_bytes(media_dir: &Path, db: &Db, id: &str) -> Result<(MediaRow, Vec<u8>), AvenError> {
    let conn = db
        .lock()
        .map_err(|_| AvenError::Internal("db poisoned".into()))?;
    let row =
        db::media_get(&conn, id)?.ok_or_else(|| AvenError::NotFound(format!("no media '{id}'")))?;
    drop(conn);
    let path = media_dir.join(mediaops::media_file_name(id, &row.ext));
    let bytes = std::fs::read(&path)
        .map_err(|_| AvenError::NotFound(format!("media file missing for '{id}'")))?;
    Ok((row, bytes))
}

/// Write vault bytes during archive import (id preserved from export).
#[allow(clippy::too_many_arguments)]
pub fn vault_store(
    media_dir: &Path,
    db: &Db,
    id: &str,
    name: &str,
    mime: &str,
    kind: &str,
    ext: &str,
    bytes: &[u8],
) -> Result<(), AvenError> {
    if !mediaops::valid_media_id(id) {
        return Err(AvenError::InvalidInput(
            "invalid media id in archive".into(),
        ));
    }
    mediaops::check_size(bytes.len() as u64, kind)?;
    std::fs::create_dir_all(media_dir)?;
    std::fs::write(media_dir.join(mediaops::media_file_name(id, ext)), bytes)?;
    let row = MediaRow {
        id: id.to_string(),
        name: sanitize_name(name),
        mime_type: mime.to_string(),
        size: bytes.len() as i64,
        kind: kind.to_string(),
        ext: ext.to_string(),
        created_at: iso_now(),
    };
    let conn = db
        .lock()
        .map_err(|_| AvenError::Internal("db poisoned".into()))?;
    db::media_insert(&conn, &row)
}
