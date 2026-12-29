//! PTY terminal commands — spawn/write/resize/close real shell sessions.
//!
//! Sessions live in `AppState::terminals` keyed by the frontend session
//! id. All session-map mutations run inside `spawn_blocking`; PTY I/O
//! itself happens on dedicated reader/writer threads inside `pty.rs`.
//! JS args map snake_case params to camelCase keys.

use crate::error::AvenError;
use crate::fsops;
use crate::pty::{self, PtySession};
use crate::state::AppState;
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::collections::HashMap;
use tauri::State;

type TerminalMap = Arc<Mutex<HashMap<String, PtySession>>>;

fn take_session(terminals: &TerminalMap, session_id: &str) -> Option<PtySession> {
    terminals.lock().ok()?.remove(session_id)
}

#[tauri::command]
pub async fn pty_spawn(
    state: State<'_, AppState>,
    session_id: String,
    cwd: String,
    shell: Option<String>,
    cols: u16,
    rows: u16,
) -> Result<(), AvenError> {
    if session_id.is_empty() {
        return Err(AvenError::InvalidInput("session_id is required".into()));
    }
    let app = state.app_handle.clone();
    let terminals = state.terminals_arc();

    tauri::async_runtime::spawn_blocking(move || {
        // Validate cwd exists (project root or any directory).
        let dir = fsops::canonical_existing(&PathBuf::from(&cwd))?;
        if !dir.is_dir() {
            return Err(AvenError::InvalidInput(format!(
                "terminal cwd is not a directory: {}",
                dir.display()
            )));
        }
        let preference = shell.unwrap_or_default();
        let preference = if preference.trim().is_empty() {
            "auto".to_string()
        } else {
            preference
        };

        // Respawn semantics: close any existing session with this id.
        if let Some(old) = take_session(&terminals, &session_id) {
            old.kill();
        }

        let session = pty::spawn_session(&session_id, &dir, &preference, cols, rows, &app)?;
        terminals
            .lock()
            .map_err(|_| AvenError::Internal("terminal map poisoned".into()))?
            .insert(session_id, session);
        Ok(())
    })
    .await
    .map_err(|e| AvenError::Internal(format!("pty_spawn join failed: {e}")))?
}

#[tauri::command]
pub async fn pty_write(
    state: State<'_, AppState>,
    session_id: String,
    data: String,
) -> Result<(), AvenError> {
    let terminals = state.terminals_arc();
    tauri::async_runtime::spawn_blocking(move || {
        let guard = terminals
            .lock()
            .map_err(|_| AvenError::Internal("terminal map poisoned".into()))?;
        let session = guard
            .get(&session_id)
            .ok_or_else(|| AvenError::NotFound(format!("no PTY session '{session_id}'")))?;
        let mut writer = session
            .writer
            .lock()
            .map_err(|_| AvenError::Internal("pty writer poisoned".into()))?;
        writer
            .write_all(data.as_bytes())
            .and_then(|_| writer.flush())
            .map_err(|e| AvenError::Internal(format!("pty write failed: {e}")))
    })
    .await
    .map_err(|e| AvenError::Internal(format!("pty_write join failed: {e}")))?
}

#[tauri::command]
pub async fn pty_resize(
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> Result<(), AvenError> {
    let terminals = state.terminals_arc();
    tauri::async_runtime::spawn_blocking(move || {
        let guard = terminals
            .lock()
            .map_err(|_| AvenError::Internal("terminal map poisoned".into()))?;
        let session = guard
            .get(&session_id)
            .ok_or_else(|| AvenError::NotFound(format!("no PTY session '{session_id}'")))?;
        session
            .master
            .resize(portable_pty::PtySize {
                rows: rows.max(1),
                cols: cols.max(1),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| AvenError::Internal(format!("pty resize failed: {e}")))
    })
    .await
    .map_err(|e| AvenError::Internal(format!("pty_resize join failed: {e}")))?
}

#[tauri::command]
pub async fn pty_close(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<(), AvenError> {
    let terminals = state.terminals_arc();
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(session) = take_session(&terminals, &session_id) {
            session.kill();
        }
        Ok(())
    })
    .await
    .map_err(|e| AvenError::Internal(format!("pty_close join failed: {e}")))?
}
