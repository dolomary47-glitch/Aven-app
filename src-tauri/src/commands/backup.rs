//! Encrypted `Workspace.veyn` export/import — byte-for-byte compatible
//! with `src/services/avenArchive.ts`:
//!
//! ```text
//! [0..5]   magic "VEYN\x01\x01"
//! [6]      flags (bit0 = gzip)
//! [7..22]  16-byte PBKDF2 salt
//! [23..34] 12-byte AES-GCM nonce
//! [35..]   AES-256-GCM ciphertext + 16-byte auth tag
//! ```
//!
//! Key = PBKDF2-HMAC-SHA256(password = "veyn-ws-v1:{pin}", salt,
//! 150_000 iterations, 32 bytes). Archives produced here decrypt in the
//! browser path and vice versa.

use crate::commands::media::{vault_bytes, vault_store};
use crate::db::{self, Db};
use crate::error::AvenError;
use crate::fsops;
use crate::mediaops;
use crate::state::AppState;
use aes_gcm::aead::{Aead, Payload};
use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
use base64::Engine;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use rand::RngCore;
use serde_json::{json, Map, Value};
use sha2::Sha256;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::{Emitter, State};
use tauri_plugin_dialog::DialogExt;
use zeroize::Zeroizing;

const MAGIC: [u8; 6] = [0x56, 0x45, 0x59, 0x4e, 0x01, 0x01]; // "VEYN\x01\x01"
const HEADER_LEN: usize = 6 + 1 + 16 + 12; // 35
const PBKDF2_ITERATIONS: u32 = 150_000;
const MAX_ARCHIVE_BYTES: u64 = 512 * 1024 * 1024;
const PROGRESS_EVENT: &str = "veyn://backup-progress";

// ── crypto envelope ────────────────────────────────────────────────────

fn derive_key(pin: &str, salt: &[u8]) -> Zeroizing<[u8; 32]> {
    // The password embeds the PIN — keep every intermediate zeroized.
    let password = Zeroizing::new(format!("veyn-ws-v1:{pin}"));
    let mut key = Zeroizing::new([0u8; 32]);
    pbkdf2::pbkdf2_hmac::<Sha256>(password.as_bytes(), salt, PBKDF2_ITERATIONS, key.as_mut());
    key
}

fn gzip_compress(data: &[u8]) -> Result<Vec<u8>, AvenError> {
    let mut enc = GzEncoder::new(Vec::new(), Compression::default());
    enc.write_all(data)?;
    Ok(enc.finish()?)
}

fn gzip_decompress(data: &[u8]) -> Result<Vec<u8>, AvenError> {
    let mut out = Vec::new();
    GzDecoder::new(data).read_to_end(&mut out)?;
    Ok(out)
}

/// Build the full `.veyn` file bytes for `pin` + plaintext JSON payload.
fn seal_archive(pin: &str, json_bytes: &[u8]) -> Result<Vec<u8>, AvenError> {
    let packed = gzip_compress(json_bytes)?;
    let mut salt = [0u8; 16];
    let mut iv = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut iv);

    let key = derive_key(pin, &salt);
    let cipher = Aes256Gcm::new_from_slice(key.as_slice())
        .map_err(|_| AvenError::Internal("AES key init failed".into()))?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&iv), Payload::from(packed.as_slice()))
        .map_err(|_| AvenError::Internal("AES-GCM encryption failed".into()))?;

    let mut envelope = Vec::with_capacity(HEADER_LEN + ciphertext.len());
    envelope.extend_from_slice(&MAGIC);
    envelope.push(1); // flags: gzip
    envelope.extend_from_slice(&salt);
    envelope.extend_from_slice(&iv);
    envelope.extend_from_slice(&ciphertext);
    Ok(envelope)
}

/// Validate + decrypt a `.veyn` file into its JSON payload bytes.
/// Wrong PIN → `InvalidPin`; everything else structural → `InvalidArchive`.
fn open_archive(bytes: &[u8], pin: &str) -> Result<Vec<u8>, AvenError> {
    if bytes.len() < HEADER_LEN + 16 {
        return Err(AvenError::InvalidArchive(
            "file is too small to be a Veyn archive".into(),
        ));
    }
    if bytes[..MAGIC.len()] != MAGIC {
        return Err(AvenError::InvalidArchive(
            "missing Veyn archive magic header".into(),
        ));
    }
    let flags = bytes[MAGIC.len()];
    let compressed = flags & 1 == 1;
    let salt = &bytes[MAGIC.len() + 1..MAGIC.len() + 17];
    let iv = &bytes[MAGIC.len() + 17..HEADER_LEN];
    let ciphertext = &bytes[HEADER_LEN..];

    let key = derive_key(pin, salt);
    let cipher = Aes256Gcm::new_from_slice(key.as_slice())
        .map_err(|_| AvenError::Internal("AES key init failed".into()))?;
    let packed = cipher
        .decrypt(Nonce::from_slice(iv), Payload::from(ciphertext))
        .map_err(|_| {
            AvenError::InvalidPin(
                "Incorrect 4-digit code. Unable to unlock this workspace archive.".into(),
            )
        })?;

    if compressed {
        gzip_decompress(&packed).map_err(|_| {
            AvenError::InvalidArchive("archive payload failed gzip decompression".into())
        })
    } else {
        Ok(packed)
    }
}

fn valid_pin(pin: &str) -> bool {
    pin.len() == 4 && pin.bytes().all(|b| b.is_ascii_digit())
}

// ── payload assembly ───────────────────────────────────────────────────

/// Recursively prune build/dependency folders from a `FileNode` JSON
/// tree. Returns (removed_dir_paths, reclaimed_bytes).
fn prune_files_node(
    node: &mut Value,
    prune: &std::collections::HashSet<String>,
    removed: &mut Vec<String>,
    reclaimed: &mut u64,
) {
    let (name, is_dir, path) = {
        let Value::Object(map) = &*node else { return };
        (
            map.get("name")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
            map.get("type").and_then(Value::as_str) == Some("folder"),
            map.get("path")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
        )
    };
    if is_dir && prune.contains(&name) {
        *reclaimed += subtree_size(node);
        removed.push(if path.is_empty() { name } else { path });
        // Mark for removal by parent — handled via sentinel.
        if let Value::Object(map) = node {
            map.insert("__pruned".into(), json!(true));
        }
        return;
    }
    if let Value::Object(map) = node {
        if let Some(children) = map.get_mut("children").and_then(Value::as_array_mut) {
            children.retain_mut(|c| {
                prune_files_node(c, prune, removed, reclaimed);
                c.get("__pruned").is_none()
            });
        }
    }
}

fn subtree_size(node: &Value) -> u64 {
    let mut total = 0u64;
    if let Value::Object(map) = node {
        total += map.get("size").and_then(Value::as_u64).unwrap_or(0);
        if let Some(children) = map.get("children").and_then(Value::as_array) {
            for c in children {
                total += subtree_size(c);
            }
        }
    }
    total
}

/// Collect `veyn-media://<id>` / legacy `aven-media://<id>` references +
/// `backgroundImageId` from the state JSON.
fn collect_media_ids(state: &Value) -> Vec<String> {
    const SCHEMES: [&str; 2] = ["veyn-media://", "aven-media://"];
    let text = state.to_string();
    let mut ids = Vec::new();
    for scheme in SCHEMES {
        let mut rest = text.as_str();
        while let Some(pos) = rest.find(scheme) {
            rest = &rest[pos + scheme.len()..];
            let end = rest
                .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-'))
                .unwrap_or(rest.len());
            let id = &rest[..end];
            if !id.is_empty() && mediaops::valid_media_id(id) && !ids.iter().any(|i| i == id) {
                ids.push(id.to_string());
            }
            rest = &rest[end..];
        }
    }
    if let Some(bg) = state
        .get("settings")
        .and_then(|s| s.get("backgroundImageId"))
        .and_then(Value::as_str)
        .filter(|s| mediaops::valid_media_id(s))
    {
        if !ids.iter().any(|i| i == bg) {
            ids.push(bg.to_string());
        }
    }
    ids
}

struct PayloadStats {
    removed_dirs: Vec<String>,
    reclaimed_bytes: u64,
    media_count: usize,
}

// ── project file packing (.veyn portability) ───────────────────────────
//
// Each project's on-disk tree is tar+gzipped (minus the same prune set
// used for the metadata tree; `.git` is never pruned) and embedded as
// base64 under `projectFiles[]`. Import extracts each archive back to
// disk — original path when its parent exists, else
// `<defaultProjectDir>/<slug>`, else `~/Projects/<slug>`.

const MAX_EXTRACT_BYTES: u64 = 2 * 1024 * 1024 * 1024; // per project

struct PackStats {
    files: u64,
    bytes: u64,
    skipped: u64,
}

fn append_tree(
    builder: &mut tar::Builder<flate2::write::GzEncoder<Vec<u8>>>,
    abs_dir: &Path,
    rel: &Path,
    prune: &std::collections::HashSet<String>,
    stats: &mut PackStats,
) {
    let Ok(read) = std::fs::read_dir(abs_dir) else {
        stats.skipped += 1;
        return;
    };
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let ft = match entry.file_type() {
            Ok(ft) => ft,
            Err(_) => {
                stats.skipped += 1;
                continue;
            }
        };
        // Prune by directory name at any depth; symlinks are never
        // followed (file_type doesn't traverse them).
        if ft.is_dir() && prune.contains(&name.to_lowercase()) {
            stats.skipped += 1;
            continue;
        }
        let child_abs = entry.path();
        let child_rel = if rel.as_os_str().is_empty() {
            PathBuf::from(&name)
        } else {
            rel.join(&name)
        };
        match builder.append_path_with_name(&child_abs, &child_rel) {
            Ok(()) => {
                if ft.is_file() {
                    stats.files += 1;
                    stats.bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
                } else if ft.is_dir() {
                    append_tree(builder, &child_abs, &child_rel, prune, stats);
                }
            }
            Err(_) => stats.skipped += 1,
        }
    }
}

/// Tar+gzip every existing project directory into `projectFiles[]`
/// payload entries. Missing/unreadable roots are marked `unavailable`
/// rather than failing the whole export.
fn pack_project_files(
    state: &Value,
    prune: &std::collections::HashSet<String>,
    app: Option<&tauri::AppHandle>,
) -> Vec<Value> {
    let mut out = Vec::new();
    let Some(projects) = state.get("projects").and_then(Value::as_array) else {
        return out;
    };
    for p in projects {
        let id = p
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let slug = p
            .get("slug")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let name = p
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let path = p
            .get("path")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let root = PathBuf::from(&path);
        if path.is_empty() || !root.is_dir() {
            out.push(json!({
                "projectId": id, "slug": slug, "name": name,
                "unavailable": true, "path": path,
            }));
            continue;
        }
        if let Some(app) = app {
            emit_progress(app, "packing-files", Some(name.clone()));
        }
        let mut stats = PackStats {
            files: 0,
            bytes: 0,
            skipped: 0,
        };
        let packed = (|| -> Result<Vec<u8>, AvenError> {
            let mut builder = tar::Builder::new(flate2::write::GzEncoder::new(
                Vec::new(),
                flate2::Compression::default(),
            ));
            append_tree(&mut builder, &root, Path::new(""), prune, &mut stats);
            let enc = builder
                .into_inner()
                .map_err(|e| AvenError::Internal(format!("tar finalize failed: {e}")))?;
            Ok(enc.finish()?)
        })();
        match packed {
            Ok(bytes) => out.push(json!({
                "projectId": id,
                "slug": slug,
                "name": name,
                "path": path,
                "tarGz": base64::engine::general_purpose::STANDARD.encode(&bytes),
                "fileCount": stats.files,
                "bytes": stats.bytes,
                "skippedEntries": stats.skipped,
            })),
            Err(e) => out.push(json!({
                "projectId": id, "slug": slug, "name": name,
                "unavailable": true, "path": path,
                "error": e.to_string(),
            })),
        }
    }
    out
}

/// Pick a restore directory for an imported project: prefer the
/// original path when its parent exists on this machine; otherwise
/// `<defaultProjectDir>/<slug>` when that base is usable; finally
/// `~/Projects/<slug>`. Never overwrites — occupied slots get `-N`.
fn resolve_restore_dir(
    project: &Value,
    settings: &Value,
    slug: &str,
) -> Result<PathBuf, AvenError> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Some(orig_str) = project.get("path").and_then(Value::as_str) {
        let orig = PathBuf::from(orig_str);
        if orig.parent().map(|p| p.is_dir()).unwrap_or(false) {
            candidates.push(orig);
        }
    }

    if let Some(dpd) = settings.get("defaultProjectDir").and_then(Value::as_str) {
        let base = PathBuf::from(dpd);
        // Only trust absolute paths whose parent already exists — a
        // foreign-OS path (`C:\…` on Linux) or missing `/home/<other>`
        // must not cause us to create arbitrary directories.
        if base.is_absolute() && base.parent().map(|p| p.is_dir()).unwrap_or(false) {
            candidates.push(base.join(slug));
        }
    }

    if let Some(home) = dirs::home_dir() {
        candidates.push(home.join("Projects").join(slug));
    }

    for cand in candidates {
        for i in 0..20u32 {
            let dest = if i == 0 {
                cand.clone()
            } else {
                let mut name = cand.file_name().unwrap_or_default().to_os_string();
                name.push(format!("-{i}"));
                cand.with_file_name(name)
            };
            if dest.exists() {
                continue;
            }
            if let Some(parent) = dest.parent() {
                if std::fs::create_dir_all(parent).is_ok() {
                    return Ok(dest);
                }
            }
        }
    }
    Err(AvenError::InvalidInput(
        "no writable restore location for project files".into(),
    ))
}

/// Extract one base64 tar.gz payload into `dest`, rejecting traversal
/// entries and capping total uncompressed bytes.
fn extract_project_tar(b64: &str, dest: &Path) -> Result<u64, AvenError> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|_| AvenError::InvalidArchive("project archive is not valid base64".into()))?;
    let gz = flate2::read::GzDecoder::new(bytes.as_slice());
    let mut archive = tar::Archive::new(gz);
    std::fs::create_dir_all(dest)?;
    let mut total = 0u64;
    let entries = archive
        .entries()
        .map_err(|e| AvenError::InvalidArchive(format!("project archive unreadable: {e}")))?;
    for entry in entries {
        let mut entry = entry
            .map_err(|e| AvenError::InvalidArchive(format!("project archive entry error: {e}")))?;
        let rel = entry
            .path()
            .map_err(|e| AvenError::InvalidArchive(format!("bad entry path: {e}")))?
            .into_owned();
        // Never let a crafted archive escape the destination.
        if rel.is_absolute()
            || rel
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            continue;
        }
        let out = dest.join(&rel);
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent)?;
        }
        entry.unpack(&out).map_err(|e| {
            AvenError::Internal(format!("failed to restore {}: {e}", rel.display()))
        })?;
        total += entry.size();
        if total > MAX_EXTRACT_BYTES {
            return Err(AvenError::InvalidArchive(
                "project archive exceeds size limit".into(),
            ));
        }
    }
    Ok(total)
}

/// Load workspace state, prune trees, bundle referenced media → the
/// `AvenArchivePayload` JSON (format-compatible with avenArchive.ts).
fn build_payload(
    db: &Db,
    media_dir: &Path,
    app: Option<&tauri::AppHandle>,
) -> Result<(Value, PayloadStats), AvenError> {
    let mut state = {
        let conn = db
            .lock()
            .map_err(|_| AvenError::Internal("db poisoned".into()))?;
        db::load_state(&conn)?
    };

    // Prune settings.ignoredDirs + ARCHIVE_PRUNE_DIRS (.git hard-blocked).
    let ignored: Vec<String> = state
        .get("settings")
        .and_then(|s| s.get("ignoredDirs"))
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default();
    let prune = fsops::archive_prune_set(&ignored);

    let mut removed = Vec::new();
    let mut reclaimed = 0u64;
    if let Some(projects) = state.get_mut("projects").and_then(Value::as_array_mut) {
        for p in projects {
            if let Some(files) = p.get_mut("files").and_then(Value::as_array_mut) {
                for node in files.iter_mut() {
                    prune_files_node(node, &prune, &mut removed, &mut reclaimed);
                }
                // Root-level pruned nodes carry the sentinel too.
                files.retain(|f| f.get("__pruned").is_none());
                for f in files.iter_mut() {
                    if let Value::Object(m) = f {
                        m.remove("__pruned");
                    }
                }
            }
        }
    }

    // Bundle every referenced media file (ids preserved → settings stay valid).
    let media_ids = collect_media_ids(&state);
    let mut media_entries = Vec::new();
    for id in &media_ids {
        match vault_bytes(media_dir, db, id) {
            Ok((row, bytes)) => {
                media_entries.push(json!({
                    "id": row.id,
                    "name": row.name,
                    "mimeType": row.mime_type,
                    "kind": row.kind,
                    "ext": row.ext,
                    "dataBase64": base64::engine::general_purpose::STANDARD.encode(&bytes),
                }));
            }
            Err(_) => {
                // Missing vault file — skip rather than fail the export.
            }
        }
    }

    // Format-parity field: background image embedded as base64 (the JS
    // importer reads this; our importer reads `media` instead).
    // Real project sources — tar.gz per project so the archive is
    // genuinely portable across machines.
    let project_files = pack_project_files(&state, &prune, app);

    let mut payload_map = Map::new();
    payload_map.insert("format".into(), json!("veyn-workspace-archive"));
    payload_map.insert("version".into(), json!(1));
    payload_map.insert("projectFiles".into(), json!(project_files));
    payload_map.insert("exportedAt".into(), json!(chrono::Utc::now().to_rfc3339()));
    payload_map.insert("excludedDirs".into(), json!(removed.clone()));
    payload_map.insert("reclaimedBytes".into(), json!(reclaimed));
    payload_map.insert("state".into(), state.clone());
    payload_map.insert("media".into(), json!(media_entries));

    if let Some(bg_id) = state
        .get("settings")
        .and_then(|s| s.get("backgroundImageId"))
        .and_then(Value::as_str)
    {
        // Reuse the already-encoded media entry — no second copy.
        if let Some(entry) = media_entries
            .iter()
            .find(|m| m.get("id").and_then(Value::as_str) == Some(bg_id))
        {
            payload_map.insert(
                "backgroundImage".into(),
                json!({
                    "name": entry.get("name").cloned().unwrap_or(json!("background")),
                    "mimeType": entry.get("mimeType").cloned().unwrap_or(json!("")),
                    "base64": entry.get("dataBase64").cloned().unwrap_or(json!("")),
                }),
            );
        }
    }

    Ok((
        Value::Object(payload_map),
        PayloadStats {
            removed_dirs: removed,
            reclaimed_bytes: reclaimed,
            media_count: media_ids.len(),
        },
    ))
}

fn emit_progress(app: &tauri::AppHandle, stage: &str, detail: Option<String>) {
    let _ = app.emit(
        PROGRESS_EVENT,
        json!({ "stage": stage, "detail": detail.unwrap_or_default() }),
    );
}

// ── commands ───────────────────────────────────────────────────────────

#[tauri::command]
pub async fn export_workspace_archive(
    state: State<'_, AppState>,
    pin: String,
) -> Result<Value, AvenError> {
    if !valid_pin(&pin) {
        return Err(AvenError::InvalidInput(
            "Please enter a 4-digit numeric code.".into(),
        ));
    }
    let app = state.app_handle.clone();
    let db: Db = state.db.clone();
    let media_dir = state.dirs.media.clone();
    tracing::info!("workspace archive export started");

    tauri::async_runtime::spawn_blocking(move || {
        // Pick the destination first so a cancelled dialog doesn't burn
        // PBKDF2 + gzip time.
        let picked = app
            .dialog()
            .file()
            .set_title("Export Veyn workspace")
            .set_file_name("Workspace.veyn")
            .add_filter("Veyn workspace archive", &["veyn"])
            .blocking_save_file();
        let Some(picked) = picked else {
            return Ok(json!({ "cancelled": true }));
        };
        let mut dest = picked
            .into_path()
            .map_err(|_| AvenError::InvalidInput("invalid save location".into()))?
            .to_string_lossy()
            .to_string();
        if !dest.to_lowercase().ends_with(".veyn") {
            dest.push_str(".veyn");
        }

        emit_progress(&app, "packing", None);
        let (payload, stats) = build_payload(&db, &media_dir, Some(&app))?;
        let json_bytes = serde_json::to_vec(&payload)
            .map_err(|e| AvenError::Internal(format!("payload serialize failed: {e}")))?;

        emit_progress(&app, "encrypting", None);
        let pin_z = Zeroizing::new(pin.clone());
        let envelope = seal_archive(&pin_z, &json_bytes)?;

        emit_progress(&app, "writing", None);
        std::fs::write(PathBuf::from(&dest), &envelope)?;
        emit_progress(&app, "done", Some(dest.clone()));

        Ok(json!({
            "cancelled": false,
            "path": dest,
            "fileName": Path::new(&dest)
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "Workspace.veyn".into()),
            "removedDirsCount": stats.removed_dirs.len(),
            "reclaimedBytes": stats.reclaimed_bytes,
            "mediaCount": stats.media_count,
        }))
    })
    .await
    .map_err(|e| AvenError::Internal(format!("export join failed: {e}")))?
}

#[tauri::command]
pub async fn import_workspace_archive(
    state: State<'_, AppState>,
    file_path: String,
    pin: String,
) -> Result<Value, AvenError> {
    if !valid_pin(&pin) {
        return Err(AvenError::InvalidInput(
            "Enter the 4-digit numeric code.".into(),
        ));
    }
    let app = state.app_handle.clone();
    let db: Db = state.db.clone();
    let media_dir = state.dirs.media.clone();

    tauri::async_runtime::spawn_blocking(move || {
        emit_progress(&app, "reading", None);
        let src = fsops::canonical_existing(Path::new(&file_path))?;
        let meta = std::fs::metadata(&src)?;
        if !meta.is_file() {
            return Err(AvenError::InvalidInput("archive path is not a file".into()));
        }
        if meta.len() > MAX_ARCHIVE_BYTES {
            return Err(AvenError::InvalidArchive(
                "archive file is too large".into(),
            ));
        }
        let bytes = std::fs::read(&src)?;

        emit_progress(&app, "decrypting", None);
        let pin_z = Zeroizing::new(pin.clone());
        let json_bytes = open_archive(&bytes, &pin_z)?;

        emit_progress(&app, "verifying", None);
        let payload: Value = serde_json::from_slice(&json_bytes)
            .map_err(|_| AvenError::InvalidArchive("archive contents appear corrupted".into()))?;
        if payload.get("format").and_then(Value::as_str) != Some("veyn-workspace-archive")
            || payload.get("state").is_none()
            || payload
                .get("state")
                .and_then(|s| s.get("projects"))
                .and_then(Value::as_array)
                .is_none()
            || payload
                .get("state")
                .and_then(|s| s.get("settings"))
                .is_none()
        {
            return Err(AvenError::InvalidArchive(
                "unexpected archive format".into(),
            ));
        }

        // Restore project source trees to disk first — paths are patched
        // in `state` below so SQLite records point at the real locations.
        emit_progress(&app, "restoring-files", None);
        let mut state_json = payload.get("state").cloned().unwrap_or(json!({}));
        let mut files_restored = 0usize;
        let mut files_unavailable = 0usize;
        let mut files_failed: Vec<String> = Vec::new();
        if let Some(entries) = payload.get("projectFiles").and_then(Value::as_array) {
            let settings = state_json.get("settings").cloned().unwrap_or(json!({}));
            for e in entries {
                let pid = e.get("projectId").and_then(Value::as_str).unwrap_or("");
                let slug = e.get("slug").and_then(Value::as_str).unwrap_or("");
                let label = e
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or(pid)
                    .to_string();
                if e.get("unavailable")
                    .and_then(Value::as_bool)
                    .unwrap_or(false)
                {
                    files_unavailable += 1;
                    continue;
                }
                let Some(b64) = e.get("tarGz").and_then(Value::as_str) else {
                    files_failed.push(format!("{label}: missing payload"));
                    continue;
                };
                // Locate the project record inside the imported state.
                let project_idx = state_json
                    .get("projects")
                    .and_then(Value::as_array)
                    .and_then(|arr| {
                        arr.iter().position(|p| {
                            p.get("id").and_then(Value::as_str) == Some(pid)
                                || (!slug.is_empty()
                                    && p.get("slug").and_then(Value::as_str) == Some(slug))
                        })
                    });
                let Some(idx) = project_idx else {
                    files_failed.push(format!("{label}: project not in archive state"));
                    continue;
                };
                let project = state_json["projects"][idx].clone();
                let effective_slug = project
                    .get("slug")
                    .and_then(Value::as_str)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(slug)
                    .to_string();
                match resolve_restore_dir(&project, &settings, &effective_slug)
                    .and_then(|dest| extract_project_tar(b64, &dest).map(|_| dest))
                {
                    Ok(dest) => {
                        state_json["projects"][idx]["path"] = json!(dest.display().to_string());
                        files_restored += 1;
                    }
                    Err(err) => files_failed.push(format!("{label}: {err}")),
                }
            }
        }

        // Restore media files (orphaned files are harmless if the
        // state commit below fails).
        emit_progress(&app, "restoring-media", None);
        let mut media_count = 0usize;
        if let Some(entries) = payload.get("media").and_then(Value::as_array) {
            for m in entries {
                let id = m.get("id").and_then(Value::as_str).unwrap_or("");
                let name = m.get("name").and_then(Value::as_str).unwrap_or("media");
                let mime = m.get("mimeType").and_then(Value::as_str).unwrap_or("");
                let kind = m.get("kind").and_then(Value::as_str).unwrap_or("image");
                let ext = m.get("ext").and_then(Value::as_str).unwrap_or("");
                let b64 = m.get("dataBase64").and_then(Value::as_str).unwrap_or("");
                let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) else {
                    continue;
                };
                // ext is vault-controlled on export; re-derive defensively.
                let safe_ext = if ext.bytes().all(|b| b.is_ascii_alphanumeric()) && !ext.is_empty()
                {
                    ext.to_string()
                } else {
                    match mediaops::sniff_media(&bytes) {
                        Some(k) => k.ext.to_string(),
                        None => continue,
                    }
                };
                if vault_store(&media_dir, &db, id, name, mime, kind, &safe_ext, &bytes).is_ok() {
                    media_count += 1;
                }
            }
        }

        emit_progress(&app, "restoring-state", None);
        {
            let mut conn = db
                .lock()
                .map_err(|_| AvenError::Internal("db poisoned".into()))?;
            db::save_state(&mut conn, &state_json)?;
        }

        let project_count = state_json
            .get("projects")
            .and_then(Value::as_array)
            .map(|a| a.len())
            .unwrap_or(0);
        let draft_count = state_json
            .get("drafts")
            .and_then(Value::as_array)
            .map(|a| a.len())
            .unwrap_or(0);
        let exported_at = payload
            .get("exportedAt")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        emit_progress(&app, "done", None);

        Ok(json!({
            "importedAt": exported_at,
            "projectCount": project_count,
            "draftCount": draft_count,
            "mediaCount": media_count,
            "filesRestored": files_restored,
            "filesUnavailable": files_unavailable,
            "filesFailed": files_failed,
        }))
    })
    .await
    .map_err(|e| AvenError::Internal(format!("import join failed: {e}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_env() -> (tempfile::TempDir, Db, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("veyn.db");
        let db = db::open(&db_path).unwrap();
        let media_dir = dir.path().join("media");
        std::fs::create_dir_all(&media_dir).unwrap();
        (dir, db, media_dir)
    }

    fn sample_state() -> Value {
        json!({
            "settings": {"theme": "dark", "ignoredDirs": ["custom-cache"], "backgroundImageId": null},
            "projects": [{
                "id": "p1", "name": "Demo", "slug": "demo", "path": "/tmp/demo",
                "status": "Active", "files": [
                    {"id":"d1","name":"src","type":"folder","path":"src","children":[
                        {"id":"f1","name":"main.rs","type":"file","path":"src/main.rs","size":10}
                    ]},
                    {"id":"d2","name":"node_modules","type":"folder","path":"node_modules","children":[
                        {"id":"f2","name":"pkg.js","type":"file","path":"node_modules/pkg.js","size":999}
                    ]},
                    {"id":"d3","name":".git","type":"folder","path":".git","children":[
                        {"id":"f3","name":"HEAD","type":"file","path":".git/HEAD","size":5}
                    ]},
                    {"id":"d4","name":"custom-cache","type":"folder","path":"custom-cache","children":[]},
                    {"id":"f4","name":"note.txt","type":"file","path":"note.txt","size":3}
                ],
                "tasks": [],
                "notes": [{
                    "id": "n1", "title": "With media",
                    "content": "look aven-media://med_test123 here",
                    "updatedAt": "2026-01-01T00:00:00Z"
                }],
                "git": {"initialized": false}
            }],
            "drafts": [], "activities": [],
            "lastSection": "home", "sidebarCollapsed": true
        })
    }

    #[test]
    fn seal_open_roundtrip_valid_pin() {
        let payload =
            json!({"format":"veyn-workspace-archive","version":1,"state":{"projects":[]}});
        let bytes = seal_archive("1234", payload.to_string().as_bytes()).unwrap();
        // Envelope layout checks.
        assert_eq!(&bytes[..6], b"VEYN\x01\x01");
        assert_eq!(bytes[6], 1);
        assert!(bytes.len() > HEADER_LEN);
        let opened = open_archive(&bytes, "1234").unwrap();
        let back: Value = serde_json::from_slice(&opened).unwrap();
        assert_eq!(back["format"], json!("veyn-workspace-archive"));
    }

    #[test]
    fn wrong_pin_is_rejected() {
        let bytes = seal_archive("1234", b"{}").unwrap();
        let err = open_archive(&bytes, "9999").unwrap_err();
        assert!(matches!(err, AvenError::InvalidPin(_)));
    }

    #[test]
    fn corrupted_header_is_rejected() {
        let mut bytes = seal_archive("1234", b"{}").unwrap();
        bytes[0] = b'X';
        let err = open_archive(&bytes, "1234").unwrap_err();
        assert!(matches!(err, AvenError::InvalidArchive(_)));

        let short = vec![0u8; 10];
        assert!(matches!(
            open_archive(&short, "1234"),
            Err(AvenError::InvalidArchive(_))
        ));

        // Truncated ciphertext (still ≥ tag length) → GCM auth failure.
        let mut trunc = seal_archive("1234", b"{}").unwrap();
        trunc.truncate(HEADER_LEN + 20);
        assert!(matches!(
            open_archive(&trunc, "1234"),
            Err(AvenError::InvalidPin(_))
        ));
    }

    #[test]
    fn payload_prunes_but_keeps_git() {
        let (_dir, db, media_dir) = test_env();
        {
            let mut conn = db.lock().unwrap();
            db::save_state(&mut conn, &sample_state()).unwrap();
        }
        // Store a media file referenced by the note content.
        let png = b"\x89PNG\r\n\x1a\nrest";
        vault_store(
            &media_dir,
            &db,
            "med_test123",
            "pic.png",
            "image/png",
            "image",
            "png",
            png,
        )
        .unwrap();

        let (payload, stats) = build_payload(&db, &media_dir, None).unwrap();
        let files = payload["state"]["projects"][0]["files"].as_array().unwrap();
        let names: Vec<&str> = files.iter().map(|f| f["name"].as_str().unwrap()).collect();
        assert!(names.contains(&"src"));
        assert!(names.contains(&".git"), ".git must be preserved");
        assert!(!names.contains(&"node_modules"));
        assert!(!names.contains(&"custom-cache"));
        assert!(stats
            .removed_dirs
            .iter()
            .any(|d| d.contains("node_modules")));
        assert!(stats.reclaimed_bytes >= 999);
        // Media bundled by id.
        let media = payload["media"].as_array().unwrap();
        assert_eq!(media.len(), 1);
        assert_eq!(media[0]["id"], json!("med_test123"));
        assert!(media[0]["dataBase64"].as_str().unwrap().len() > 4);
    }

    #[test]
    fn full_export_import_state_roundtrip() {
        let (_dir, db, media_dir) = test_env();
        {
            let mut conn = db.lock().unwrap();
            db::save_state(&mut conn, &sample_state()).unwrap();
        }
        let (payload, _stats) = build_payload(&db, &media_dir, None).unwrap();
        let envelope = seal_archive("4321", &serde_json::to_vec(&payload).unwrap()).unwrap();
        let json_bytes = open_archive(&envelope, "4321").unwrap();
        let back: Value = serde_json::from_slice(&json_bytes).unwrap();
        assert_eq!(back["format"], json!("veyn-workspace-archive"));
        // State survives the round trip.
        let loaded_projects = back["state"]["projects"].as_array().unwrap().len();
        assert_eq!(loaded_projects, 1);
        // And can be committed back into a fresh DB.
        let dir2 = tempfile::tempdir().unwrap();
        let db2 = db::open(&dir2.path().join("veyn.db")).unwrap();
        let mut conn = db2.lock().unwrap();
        db::save_state(&mut conn, &back["state"]).unwrap();
        let loaded = db::load_state(&conn).unwrap();
        assert_eq!(loaded["projects"][0]["name"], json!("Demo"));
        // .git folder survived inside the exported tree.
        let names: Vec<&str> = loaded["projects"][0]["files"]
            .as_array()
            .unwrap()
            .iter()
            .map(|f| f["name"].as_str().unwrap())
            .collect();
        assert!(names.contains(&".git"));
        assert!(!names.contains(&"node_modules"));
    }

    #[test]
    fn project_files_pack_extract_roundtrip_and_restore_dir() {
        // Real project dir on disk with prunable + kept content.
        let src_dir = tempfile::tempdir().unwrap();
        let root = src_dir.path().join("myproj");
        std::fs::create_dir_all(root.join("src/deep")).unwrap();
        std::fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        std::fs::create_dir_all(root.join(".git/objects")).unwrap();
        std::fs::write(root.join("src/deep/main.rs"), "fn main() {}").unwrap();
        std::fs::write(root.join("node_modules/pkg/index.js"), "x").unwrap();
        std::fs::write(root.join(".git/HEAD"), "ref: main").unwrap();
        std::fs::write(root.join("README.md"), "hi").unwrap();

        let state = json!({
            "projects": [{
                "id": "p1", "slug": "myproj", "name": "MyProj",
                "path": root.display().to_string(),
            }],
            "settings": {"ignoredDirs": ["custom-cache"], "defaultProjectDir": "/nonexistent-base"},
        });
        let prune = fsops::archive_prune_set(&[]);
        let entries = pack_project_files(&state, &prune, None);
        assert_eq!(entries.len(), 1);
        assert!(entries[0].get("unavailable").is_none());
        let b64 = entries[0]["tarGz"].as_str().unwrap();

        // Extract to a fresh destination — pruned dirs absent, .git kept.
        let dest_root = tempfile::tempdir().unwrap();
        let dest = dest_root.path().join("restored");
        extract_project_tar(b64, &dest).unwrap();
        assert_eq!(
            std::fs::read_to_string(dest.join("src/deep/main.rs")).unwrap(),
            "fn main() {}"
        );
        assert_eq!(
            std::fs::read_to_string(dest.join("README.md")).unwrap(),
            "hi"
        );
        assert_eq!(
            std::fs::read_to_string(dest.join(".git/HEAD")).unwrap(),
            "ref: main"
        );
        assert!(!dest.join("node_modules").exists());

        // resolve_restore_dir: original path parent exists → original wins.
        let settings = json!({"defaultProjectDir": "/nonexistent-base"});
        let d = resolve_restore_dir(&state["projects"][0], &settings, "myproj-2").unwrap();
        // Original path slot is occupied (root exists) → -1 suffix used.
        assert!(d.to_string_lossy().contains("myproj"));
        assert_ne!(d, root);

        // Foreign/missing parent → falls back to ~/Projects/<slug>.
        let foreign = json!({"path": "/definitely/missing/parent/proj"});
        let d2 = resolve_restore_dir(&foreign, &settings, "fallback-slug").unwrap();
        assert!(d2.ends_with("fallback-slug"));
        assert_ne!(d2, PathBuf::from("/definitely/missing/parent/proj"));
    }

    #[test]
    fn vault_store_and_read_roundtrip() {
        let (_dir, db, media_dir) = test_env();
        let bytes = b"\x89PNG\r\n\x1a\nfakepng";
        vault_store(
            &media_dir,
            &db,
            "med_rt1",
            "a.png",
            "image/png",
            "image",
            "png",
            bytes,
        )
        .unwrap();
        let (row, got) = vault_bytes(&media_dir, &db, "med_rt1").unwrap();
        assert_eq!(row.mime_type, "image/png");
        assert_eq!(got, bytes);
        assert!(vault_bytes(&media_dir, &db, "med_missing").is_err());
        assert!(vault_store(&media_dir, &db, "../evil", "x", "", "", "", bytes).is_err());
    }
}
