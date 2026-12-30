//! Filesystem commands: native dialogs, project tree scanning, lazy file
//! reads, atomic writes, entry CRUD, scaffolding, import, reveal, and the
//! `notify`-backed project watcher.
//!
//! All commands are `async` and run blocking filesystem work inside
//! `tauri::async_runtime::spawn_blocking` so the UI thread never stalls
//! on large scans or slow disks.

use crate::error::AvenError;
use crate::fsops;
use crate::state::AppState;
use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, DebouncedEvent};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{Emitter, State};
use tauri_plugin_dialog::DialogExt;

pub(crate) async fn run_fs<F, R>(f: F) -> Result<R, AvenError>
where
    F: FnOnce() -> Result<R, AvenError> + Send + 'static,
    R: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| AvenError::Internal(format!("filesystem worker failed: {e}")))?
}

fn ignored_from(args: &[String]) -> std::collections::HashSet<String> {
    fsops::ignored_set(args)
}

// ── Native dialogs (tauri-plugin-dialog; runs on a worker thread) ─────

fn picked_path(fp: Option<tauri_plugin_dialog::FilePath>) -> Option<String> {
    fp.and_then(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn pick_folder_dialog(app: tauri::AppHandle) -> Result<Option<String>, AvenError> {
    run_fs(move || {
        Ok(picked_path(
            app.dialog()
                .file()
                .set_title("Select project folder")
                .blocking_pick_folder(),
        ))
    })
    .await
}

#[tauri::command]
pub async fn pick_file_dialog(
    app: tauri::AppHandle,
    filter_name: Option<String>,
    extensions: Option<Vec<String>>,
) -> Result<Option<String>, AvenError> {
    run_fs(move || {
        let mut dialog = app.dialog().file().set_title("Select file");
        if let (Some(name), Some(exts)) = (filter_name, extensions) {
            let exts: Vec<&str> = exts.iter().map(String::as_str).collect();
            dialog = dialog.add_filter(&name, &exts);
        }
        Ok(picked_path(dialog.blocking_pick_file()))
    })
    .await
}

/// Image-only variant for the background-image picker — extensions match
/// exactly what `mediaops::sniff_media` accepts, so the dialog can't
/// offer files the vault would reject.
#[tauri::command]
pub async fn pick_image_dialog(app: tauri::AppHandle) -> Result<Option<String>, AvenError> {
    run_fs(move || {
        Ok(picked_path(
            app.dialog()
                .file()
                .set_title("Select image")
                .add_filter(
                    "Images",
                    &["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"],
                )
                .blocking_pick_file(),
        ))
    })
    .await
}

// ── Tree scan ──────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeScan {
    pub root_path: String,
    #[serde(default)]
    pub ignored_dirs: Vec<String>,
    pub max_depth: Option<usize>,
}

/// Metadata-only project tree scan. File contents are NEVER read here —
/// the frontend lazy-loads them via `read_file_text`.
#[tauri::command]
pub async fn list_project_tree(scan: TreeScan) -> Result<Value, AvenError> {
    run_fs(move || {
        let root = PathBuf::from(&scan.root_path);
        let canon = fsops::canonical_existing(&root)?;
        let (files, truncated) = fsops::scan_tree(
            &canon,
            &ignored_from(&scan.ignored_dirs),
            scan.max_depth.unwrap_or(fsops::MAX_SCAN_DEPTH),
            fsops::MAX_SCAN_NODES,
        )?;
        Ok(json!({ "files": files, "truncated": truncated }))
    })
    .await
}

// ── Lazy file content ──────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileRef {
    pub project_root: String,
    pub relative_path: String,
    pub max_bytes: Option<u64>,
}

#[tauri::command]
pub async fn read_file_text(file_ref: FileRef) -> Result<Value, AvenError> {
    run_fs(move || {
        let root = PathBuf::from(&file_ref.project_root);
        let target = fsops::resolve_in_root(&root, &file_ref.relative_path)?;
        let result =
            fsops::read_text_file(&target, file_ref.max_bytes.unwrap_or(fsops::MAX_READ_BYTES))?;
        Ok(json!({ "content": result.content, "size": result.size }))
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AbsFileRef {
    pub path: String,
    pub max_bytes: Option<u64>,
}

/// Read a text file at an absolute path (native-picked files outside any
/// project root, e.g. draft `.md` imports). Same size/binary guards as
/// `read_file_text`.
#[tauri::command]
pub async fn read_text_file_absolute(file_ref: AbsFileRef) -> Result<Value, AvenError> {
    run_fs(move || {
        let target = fsops::canonical_existing(Path::new(&file_ref.path))?;
        let result =
            fsops::read_text_file(&target, file_ref.max_bytes.unwrap_or(fsops::MAX_READ_BYTES))?;
        Ok(json!({ "content": result.content, "size": result.size }))
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteFile {
    pub project_root: String,
    pub relative_path: String,
    pub content: String,
}

/// Atomic write: temp file + rename inside the project root.
#[tauri::command]
pub async fn write_file_atomic(write_file: WriteFile) -> Result<(), AvenError> {
    run_fs(move || {
        let root = PathBuf::from(&write_file.project_root);
        let target = fsops::resolve_in_root(&root, &write_file.relative_path)?;
        fsops::write_atomic(&target, &write_file.content)
    })
    .await
}

// ── Entry CRUD ─────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryOp {
    pub project_root: String,
    pub relative_path: String,
    pub kind: Option<String>,
    pub new_name: Option<String>,
    pub use_trash: Option<bool>,
}

#[tauri::command]
pub async fn create_entry(entry_op: EntryOp) -> Result<(), AvenError> {
    run_fs(move || {
        fsops::create_entry(
            Path::new(&entry_op.project_root),
            &entry_op.relative_path,
            entry_op.kind.as_deref().unwrap_or("file"),
        )
    })
    .await
}

/// Returns the new relative path after rename.
#[tauri::command]
pub async fn rename_entry(entry_op: EntryOp) -> Result<String, AvenError> {
    run_fs(move || {
        let new_name = entry_op
            .new_name
            .ok_or_else(|| AvenError::InvalidInput("newName is required".into()))?;
        fsops::rename_entry(
            Path::new(&entry_op.project_root),
            &entry_op.relative_path,
            &new_name,
        )
    })
    .await
}

#[tauri::command]
pub async fn delete_entry(entry_op: EntryOp) -> Result<(), AvenError> {
    run_fs(move || {
        fsops::delete_entry(
            Path::new(&entry_op.project_root),
            &entry_op.relative_path,
            entry_op.use_trash.unwrap_or(true),
        )
    })
    .await
}

// ── Scaffold / import / reveal / delete-project ────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaffoldFile {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScaffoldRequest {
    pub target_dir: String,
    pub files: Vec<ScaffoldFile>,
}

/// Materialize a whole project on disk in one command — template files,
/// `.veyn/` metadata, docs — off the UI thread.
#[tauri::command]
pub async fn scaffold_project(scaffold_request: ScaffoldRequest) -> Result<Value, AvenError> {
    run_fs(move || {
        let dir = PathBuf::from(&scaffold_request.target_dir);
        let files: Vec<(String, String)> = scaffold_request
            .files
            .into_iter()
            .map(|f| (f.path, f.content))
            .collect();
        let written = fsops::scaffold_project(&dir, &files)?;
        Ok(json!({ "written": written, "path": dir.display().to_string() }))
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRequest {
    pub folder_path: String,
    #[serde(default)]
    pub ignored_dirs: Vec<String>,
}

/// Scan an existing folder for registration as a project. Returns the
/// metadata-only tree plus git/package hints — never file contents.
#[tauri::command]
pub async fn import_existing_folder(import_request: ImportRequest) -> Result<Value, AvenError> {
    run_fs(move || {
        let info = fsops::import_folder(
            &import_request.folder_path,
            &ignored_from(&import_request.ignored_dirs),
        )?;
        Ok(json!({
            "path": info.path.display().to_string(),
            "name": info.name,
            "hasGit": info.has_git,
            "packageName": info.package_name,
            "files": info.files,
            "truncated": info.truncated,
        }))
    })
    .await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AbsPath {
    pub path: String,
}

/// Reveal a file/folder in the OS file manager (Explorer / Finder /
/// xdg-open). The path may be absolute or relative to nothing — it must
/// exist; no project-root restriction applies (user-facing action).
#[tauri::command]
pub async fn reveal_in_file_manager(abs_path: AbsPath) -> Result<(), AvenError> {
    run_fs(move || fsops::reveal_in_file_manager(Path::new(&abs_path.path))).await
}

/// Report whether an absolute path exists and whether it is an empty
/// directory. Used by generation flows to decide if a failed run may
/// safely remove the directory it was about to create.
#[tauri::command]
pub async fn probe_directory(abs_path: AbsPath) -> Result<Value, AvenError> {
    run_fs(move || {
        let path = PathBuf::from(&abs_path.path);
        if !path.exists() {
            return Ok(json!({ "exists": false, "empty": true }));
        }
        if !path.is_dir() {
            return Ok(json!({ "exists": true, "empty": false, "isDir": false }));
        }
        let empty = std::fs::read_dir(&path)
            .map(|mut it| it.next().is_none())
            .unwrap_or(false);
        Ok(json!({ "exists": true, "empty": empty, "isDir": true }))
    })
    .await
}

/// Permanently delete an absolute path (project "Delete files" flow).
/// Refuses filesystem roots, the home directory, and the Veyn data dir.
#[tauri::command]
pub async fn delete_absolute_path(
    state: State<'_, AppState>,
    abs_path: AbsPath,
) -> Result<(), AvenError> {
    let data_root = state.dirs.root.clone();
    run_fs(move || {
        let target = fsops::canonical_existing(Path::new(&abs_path.path))?;
        if target.parent().is_none() {
            return Err(AvenError::InvalidInput(
                "refusing to delete a filesystem root".into(),
            ));
        }
        if let Some(home) = dirs::home_dir() {
            if let Ok(hc) = fsops::canonical_existing(&home) {
                if target == hc {
                    return Err(AvenError::InvalidInput(
                        "refusing to delete the home directory".into(),
                    ));
                }
            }
        }
        if let Ok(root) = fsops::canonical_existing(&data_root) {
            if target == root || target.starts_with(&root) {
                return Err(AvenError::InvalidInput(
                    "refusing to delete inside the Veyn data directory".into(),
                ));
            }
        }
        fsops::delete_path(&target, false)
    })
    .await
}

// ── File watcher ───────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchRequest {
    pub root_path: String,
    #[serde(default)]
    pub ignored_dirs: Vec<String>,
    pub debounce_ms: Option<u64>,
}

/// Collect debounced fs events into project-relative `/`-separated
/// paths, pruning ignored dirs, `.git` internals, and our own
/// atomic-write temp files. Each `DebouncedEvent` is already
/// path-deduplicated and time-debounced by `notify-debouncer-mini`.
fn collect_changed_paths(
    events: &[DebouncedEvent],
    root: &Path,
    ignored: &std::collections::HashSet<String>,
) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for ev in events {
        let p = &ev.path;
        let Ok(rel) = p.strip_prefix(root) else {
            continue;
        };
        let rel_str = rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_string())
            .collect::<Vec<_>>()
            .join("/");
        if rel_str.is_empty() {
            continue;
        }
        let parts: Vec<&str> = rel_str.split('/').collect();
        if parts.iter().any(|seg| ignored.contains(*seg)) {
            continue;
        }
        // Skip our own atomic-write temp files.
        if parts
            .last()
            .map(|n| n.contains(".veyn-tmp-"))
            .unwrap_or(false)
        {
            continue;
        }
        if !out.contains(&rel_str) {
            out.push(rel_str);
        }
    }
    out
}

/// (Re)start watching `root_path`. Only one project is watched at a
/// time — calling this again replaces the previous watcher, and
/// `unwatch_project` stops it entirely (project switch / workspace exit).
#[tauri::command]
pub async fn watch_project(
    state: State<'_, AppState>,
    watch_request: WatchRequest,
) -> Result<(), AvenError> {
    let app_handle = state.app_handle.clone();
    let watcher_slot = state.watcher.clone();
    run_fs(move || {
        let root = fsops::canonical_existing(Path::new(&watch_request.root_path))?;
        if !root.is_dir() {
            return Err(AvenError::InvalidInput(format!(
                "not a directory: {}",
                watch_request.root_path
            )));
        }
        let ignored = ignored_from(&watch_request.ignored_dirs);
        let debounce = Duration::from_millis(watch_request.debounce_ms.unwrap_or(300).clamp(50, 10_000));
        tracing::info!(root = %root.display(), debounce_ms = debounce.as_millis(), "watching project");
        let app = app_handle;
        let emit_root = watch_request.root_path.clone();
        let root_for_filter = root.clone();

        let handler = move |res: DebounceEventResult| {
            let Ok(events) = res else { return };
            let paths = collect_changed_paths(&events, &root_for_filter, &ignored);
            if paths.is_empty() {
                return;
            }
            let _ = app.emit(
                "veyn://fs-changed",
                json!({ "root": emit_root, "paths": paths }),
            );
        };

        let mut debouncer = new_debouncer(debounce, handler)
            .map_err(|e| AvenError::Internal(format!("failed to start file watcher: {e}")))?;
        debouncer
            .watcher()
            .watch(&root, RecursiveMode::Recursive)
            .map_err(|e| AvenError::Internal(format!("failed to watch {}: {e}", root.display())))?;

        let mut guard = watcher_slot
            .lock()
            .map_err(|_| AvenError::Internal("watcher lock poisoned".into()))?;
        *guard = Some(debouncer);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn unwatch_project(state: State<'_, AppState>) -> Result<(), AvenError> {
    let watcher_slot = state.watcher.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = watcher_slot
            .lock()
            .map_err(|_| AvenError::Internal("watcher lock poisoned".into()))?;
        *guard = None;
        tracing::info!("project watcher stopped");
        Ok(())
    })
    .await
    .map_err(|e| AvenError::Internal(format!("watcher worker failed: {e}")))?
}
