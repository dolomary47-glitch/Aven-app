//! Project archiving & restoration.
//!
//! `archive_project` prunes reproducible build/dependency folders
//! (`.git` is hard-blocked), then moves the project directory into the
//! OS archive root (`~/.local/veyn/archive`, `~/Library/Application
//! Support/Veyn/archive`, `%LOCALAPPDATA%\Veyn\archive`) — falling back
//! to copy+delete across filesystems — and patches the SQLite record.
//! `restore_project` moves it back to `archivedFromPath`, asking for a
//! destination via native dialog when the original location is gone or
//! occupied.
//!
//! Progress is reported on `veyn://archive-progress`:
//! `{ projectId, stage: "scanning"|"pruning"|"moving"|"done"|"error",
//!   message?, reclaimedBytes?, prunedCount?, destination? }`

use crate::commands::fs::run_fs;
use crate::db::{self, Db};
use crate::error::AvenError;
use crate::fsops;
use crate::state::AppState;
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::{Emitter, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchivePreviewRequest {
    pub project_path: String,
    /// Project slug — must match what `archive_project` will use so the
    /// previewed destination is exact.
    pub slug: String,
    #[serde(default)]
    pub extra_ignored_dirs: Vec<String>,
}

fn emit_progress(
    app: &tauri::AppHandle,
    project_id: &str,
    stage: &str,
    extra: Value,
) {
    let mut payload = json!({ "projectId": project_id, "stage": stage });
    if let (Some(dst), Some(src)) = (payload.as_object_mut(), extra.as_object()) {
        for (k, v) in src {
            dst.insert(k.clone(), v.clone());
        }
    }
    let _ = app.emit("veyn://archive-progress", payload);
}

/// Scan a project and report exactly what archiving would do: unique
/// destination, folders to prune, bytes to reclaim, `.git` presence.
#[tauri::command]
pub async fn preview_archive_project(
    preview: ArchivePreviewRequest,
) -> Result<Value, AvenError> {
    run_fs(move || {
        let root = fsops::canonical_existing(Path::new(&preview.project_path))?;
        if !root.is_dir() {
            return Err(AvenError::InvalidInput(format!(
                "not a directory: {}",
                preview.project_path
            )));
        }
        let archive_root = crate::platform::veyn_archive_dir()?;
        let dest = fsops::unique_archive_dest(&archive_root, &preview.slug);
        let prune = fsops::archive_prune_set(&preview.extra_ignored_dirs);
        let dirs = fsops::find_prunable_dirs(&root, &prune);
        let pruned: Vec<Value> = dirs
            .iter()
            .map(|d| json!({ "path": d.rel_path, "bytes": d.bytes }))
            .collect();
        let total: u64 = dirs.iter().map(|d| d.bytes).sum();
        Ok(json!({
            "destination": dest.display().to_string(),
            "prunedDirs": pruned,
            "totalBytes": total,
            "hasGit": root.join(".git").exists(),
        }))
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveProjectRequest {
    pub project_id: String,
    pub project_path: String,
    pub slug: String,
    #[serde(default)]
    pub extra_ignored_dirs: Vec<String>,
}

/// Prune build dirs, move the project into the archive root, and patch
/// the SQLite record. Emits `veyn://archive-progress` at each stage.
#[tauri::command]
pub async fn archive_project(
    state: State<'_, AppState>,
    archive_request: ArchiveProjectRequest,
) -> Result<Value, AvenError> {
    let app = state.app_handle.clone();
    let db: Db = state.db.clone();
    let archive_root = state.dirs.archive.clone();
    run_fs(move || {
        let pid = archive_request.project_id.clone();
        emit_progress(&app, &pid, "scanning", json!({}));

        let src = fsops::canonical_existing(Path::new(&archive_request.project_path))?;
        if !src.is_dir() {
            return Err(AvenError::InvalidInput(format!(
                "not a directory: {}",
                archive_request.project_path
            )));
        }
        // Never archive the archive root itself or Veyn's data dir.
        if let Ok(root_canon) = fsops::canonical_existing(&archive_root) {
            if src == root_canon || src.starts_with(&root_canon) {
                return Err(AvenError::InvalidInput(
                    "refusing to archive inside the Veyn archive directory".into(),
                ));
            }
        }
        let dest = fsops::unique_archive_dest(&archive_root, &archive_request.slug);
        let prune = fsops::archive_prune_set(&archive_request.extra_ignored_dirs);

        emit_progress(&app, &pid, "pruning", json!({}));
        let dirs = fsops::find_prunable_dirs(&src, &prune);
        let mut removed: Vec<String> = Vec::new();
        let mut reclaimed: u64 = 0;
        for d in &dirs {
            reclaimed += d.bytes;
            removed.push(d.rel_path.clone());
            fsops::remove_dir_all_robust(&d.abs_path)?;
        }
        emit_progress(
            &app,
            &pid,
            "pruning",
            json!({ "prunedCount": removed.len(), "reclaimedBytes": reclaimed }),
        );

        emit_progress(
            &app,
            &pid,
            "moving",
            json!({ "destination": dest.display().to_string() }),
        );
        crate::platform::ensure_dir(&archive_root)?;
        fsops::move_dir(&src, &dest)?;

        let now = chrono_now();
        let conn = db
            .lock()
            .map_err(|_| AvenError::Internal("database lock poisoned".into()))?;
        let updated = db::patch_project(
            &conn,
            &pid,
            &json!({
                "status": "Archived",
                "path": dest.display().to_string(),
                "archivedFromPath": archive_request.project_path,
                "archivedAt": now,
                "archivedPrunedDirs": removed,
                "archivedReclaimedBytes": reclaimed,
            }),
        )?;
        drop(conn);

        let result = json!({
            "project": updated,
            "destination": dest.display().to_string(),
            "prunedDirs": removed,
            "reclaimedBytes": reclaimed,
        });
        emit_progress(
            &app,
            &pid,
            "done",
            json!({
                "destination": dest.display().to_string(),
                "reclaimedBytes": reclaimed,
                "prunedCount": removed.len(),
            }),
        );
        Ok(result)
    })
    .await
}

/// Resolve the archive destination for a restore: prefer
/// `archivedFromPath` when its parent exists and the slot is free;
/// otherwise ask the user for a folder via native dialog.
fn restore_destination(
    project: &Value,
    slug: &str,
    app: &tauri::AppHandle,
) -> Result<PathBuf, AvenError> {
    let original = project
        .get("archivedFromPath")
        .and_then(Value::as_str)
        .map(PathBuf::from);
    let folder_name = original
        .as_ref()
        .and_then(|p| p.file_name().map(|n| n.to_string_lossy().to_string()))
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            slug.trim().to_string()
        });

    if let Some(orig) = &original {
        if orig.parent().map(|p| p.is_dir()).unwrap_or(false) && !orig.exists() {
            return Ok(orig.clone());
        }
    }

    // Original location unavailable — ask the user for a parent folder.
    let picked = app
        .dialog()
        .file()
        .set_title("Choose where to restore the project")
        .blocking_pick_folder()
        .ok_or_else(|| AvenError::InvalidInput("restore cancelled: no destination chosen".into()))?;
    let parent = picked
        .into_path()
        .map_err(|_| AvenError::InvalidInput("invalid restore destination".into()))?;
    let dest = parent.join(&folder_name);
    if dest.exists() {
        // Suffix like the archive dir does — never overwrite.
        for i in 2..10_000u32 {
            let candidate = parent.join(format!("{folder_name}-{i}"));
            if !candidate.exists() {
                return Ok(candidate);
            }
        }
        return Err(AvenError::InvalidInput(
            "could not find a free restore destination".into(),
        ));
    }
    Ok(dest)
}

/// Move a project out of the archive back to its original location (or
/// a user-picked one), then clear the archive metadata in SQLite.
#[tauri::command]
pub async fn restore_project(state: State<'_, AppState>, project_id: String) -> Result<Value, AvenError> {
    let app = state.app_handle.clone();
    let db: Db = state.db.clone();
    run_fs(move || {
        emit_progress(&app, &project_id, "scanning", json!({}));

        let project = {
            let conn = db
                .lock()
                .map_err(|_| AvenError::Internal("database lock poisoned".into()))?;
            db::get_project(&conn, &project_id)?
                .ok_or_else(|| AvenError::NotFound(format!("project not found: {project_id}")))?
        };
        let current = project
            .get("path")
            .and_then(Value::as_str)
            .map(PathBuf::from)
            .ok_or_else(|| AvenError::InvalidInput("project has no path".into()))?;
        let src = fsops::canonical_existing(&current)?;
        if !src.is_dir() {
            return Err(AvenError::NotFound(format!(
                "archived folder missing: {}",
                current.display()
            )));
        }
        let slug = project
            .get("slug")
            .and_then(Value::as_str)
            .unwrap_or("project")
            .to_string();

        let dest = restore_destination(&project, &slug, &app)?;
        if dest.exists() {
            return Err(AvenError::InvalidInput(format!(
                "restore destination already exists: {}",
                dest.display()
            )));
        }

        emit_progress(
            &app,
            &project_id,
            "moving",
            json!({ "destination": dest.display().to_string() }),
        );
        fsops::move_dir(&src, &dest)?;

        let conn = db
            .lock()
            .map_err(|_| AvenError::Internal("database lock poisoned".into()))?;
        let updated = db::patch_project(
            &conn,
            &project_id,
            &json!({
                "status": "Active",
                "path": dest.display().to_string(),
                "archivedFromPath": Value::Null,
                "archivedAt": Value::Null,
                "archivedPrunedDirs": Value::Null,
                "archivedReclaimedBytes": Value::Null,
            }),
        )?;
        drop(conn);

        let result = json!({
            "project": updated,
            "destination": dest.display().to_string(),
        });
        emit_progress(
            &app,
            &project_id,
            "done",
            json!({ "destination": dest.display().to_string() }),
        );
        Ok(result)
    })
    .await
}

fn chrono_now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}
