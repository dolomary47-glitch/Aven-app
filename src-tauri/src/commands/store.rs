//! Workspace-store commands backed by SQLite (`crate::db`).
//!
//! Every command is `async` and runs its DB work inside
//! `tauri::async_runtime::spawn_blocking` so SQLite never blocks the UI
//! thread. Payload arguments are `serde_json::Value` documents matching
//! the frontend types in `src/types/aven.ts` — TypeScript stays the single
//! source of truth for shapes.
//!
//! NOTE: Tauri exposes snake_case Rust args to JS as camelCase
//! (`project_id` → `projectId`, `ordered_ids` → `orderedIds`).

use crate::db::{self, Db};
use crate::error::AvenError;
use crate::state::AppState;
use serde_json::Value;
use tauri::State;

async fn run_db<F, R>(db: Db, f: F) -> Result<R, AvenError>
where
    F: FnOnce(&mut rusqlite::Connection) -> Result<R, AvenError> + Send + 'static,
    R: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(move || {
        let mut conn = db
            .lock()
            .map_err(|_| AvenError::Internal("database lock poisoned".into()))?;
        f(&mut conn)
    })
    .await
    .map_err(|e| AvenError::Internal(format!("database worker failed: {e}")))?
}

/// Full `AvenStoreState` document. Empty DB → skeleton with empty
/// collections; the frontend merges its own defaults.
#[tauri::command]
pub async fn load_workspace_state(state: State<'_, AppState>) -> Result<Value, AvenError> {
    let db = state.db.clone();
    run_db(db, |c| db::load_state(c)).await
}

/// Transactional full-store rewrite (the frontend `saveStore` path).
#[tauri::command]
pub async fn save_workspace_state(
    state: State<'_, AppState>,
    state_json: Value,
) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::save_state(c, &state_json)).await
}

/// One-time import of a legacy `localStorage` export.
#[tauri::command]
pub async fn import_legacy_store(
    state: State<'_, AppState>,
    state_json: Value,
) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::save_state(c, &state_json)).await
}

#[tauri::command]
pub async fn save_settings(state: State<'_, AppState>, settings: Value) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::save_settings(c, &settings)).await
}

#[tauri::command]
pub async fn upsert_project(state: State<'_, AppState>, project: Value) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::upsert_project(c, &project)).await
}

#[tauri::command]
pub async fn delete_project_record(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::delete_project_record(c, &id)).await
}

#[tauri::command]
pub async fn upsert_task(
    state: State<'_, AppState>,
    project_id: String,
    task: Value,
) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::upsert_task(c, &project_id, &task)).await
}

#[tauri::command]
pub async fn delete_task(state: State<'_, AppState>, id: String) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::delete_task(c, &id)).await
}

#[tauri::command]
pub async fn reorder_tasks(
    state: State<'_, AppState>,
    project_id: String,
    ordered_ids: Vec<String>,
) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::reorder_tasks(c, &project_id, &ordered_ids)).await
}

#[tauri::command]
pub async fn upsert_note(
    state: State<'_, AppState>,
    project_id: String,
    note: Value,
) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::upsert_note(c, &project_id, &note)).await
}

#[tauri::command]
pub async fn delete_note(state: State<'_, AppState>, id: String) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::delete_note(c, &id)).await
}

#[tauri::command]
pub async fn upsert_draft(state: State<'_, AppState>, draft: Value) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::upsert_draft(c, &draft)).await
}

#[tauri::command]
pub async fn delete_draft(state: State<'_, AppState>, id: String) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::delete_draft(c, &id)).await
}

#[tauri::command]
pub async fn log_activity(state: State<'_, AppState>, event: Value) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| db::log_activity(c, &event)).await
}

#[tauri::command]
pub async fn set_ui_state(
    state: State<'_, AppState>,
    last_section: String,
    sidebar_collapsed: bool,
) -> Result<(), AvenError> {
    let db = state.db.clone();
    run_db(db, move |c| {
        db::set_ui_state(c, &last_section, sidebar_collapsed)
    })
    .await
}

/// Clears all workspace tables in one transaction and deletes stored
/// media files. Equivalent to `createEmptyStore()` — no demo re-seeding.
#[tauri::command]
pub async fn reset_workspace_to_empty(state: State<'_, AppState>) -> Result<(), AvenError> {
    let db = state.db.clone();
    let media_dir = state.dirs.media.clone();
    run_db(db, move |c| db::reset_workspace(c, Some(&media_dir))).await
}
