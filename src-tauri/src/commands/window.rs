//! Window chrome commands: readiness handshake, state queries, and the
//! events that keep the frontend's rounded-corner treatment in sync.

use crate::error::AvenError;
use serde::Serialize;
use tauri::{Emitter, WebviewWindow};

/// Payload emitted on `aven-window-state` and returned by
/// `get_window_state`. The frontend derives `framed` vs `flush` chrome
/// (rounded corners + hairline) from `maximized`/`fullscreen`.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowChromeState {
    pub maximized: bool,
    pub fullscreen: bool,
    pub visible: bool,
    /// Logical scale factor at emit time — lets the frontend adjust
    /// blur/radius if DPI-aware tweaks are ever needed.
    pub scale_factor: f64,
}

pub const WINDOW_STATE_EVENT: &str = "aven-window-state";

impl WindowChromeState {
    fn read(window: &WebviewWindow) -> Self {
        Self {
            maximized: window.is_maximized().unwrap_or(false),
            fullscreen: window.is_fullscreen().unwrap_or(false),
            visible: window.is_visible().unwrap_or(false),
            scale_factor: window.scale_factor().unwrap_or(1.0),
        }
    }
}

/// Push the current chrome state to the frontend. Called from Rust-side
/// window event hooks; failures to emit are non-fatal (frontend falls back
/// to `get_window_state` on next interaction).
pub fn emit_window_state(window: &WebviewWindow) {
    let state = WindowChromeState::read(window);
    let _ = window.emit(WINDOW_STATE_EVENT, state);
}

/// Register resize/move/scale hooks on the main window so chrome state
/// stays in sync without polling.
pub fn hook_window_events(window: &WebviewWindow) {
    let win = window.clone();
    window.on_window_event(move |event| {
        use tauri::WindowEvent::*;
        match event {
            Resized(_) | Moved(_) | ScaleFactorChanged { .. } => emit_window_state(&win),
            _ => {}
        }
    });
}

/// Called by the frontend once first paint is ready. Reveals the
/// (initially hidden) window and focuses it — prevents the blank
/// white/black flash on slower machines while `LaunchReveal` plays.
#[tauri::command]
pub fn window_ready(window: WebviewWindow) -> Result<(), AvenError> {
    if !window.is_visible().unwrap_or(false) {
        window.show()?;
    }
    let _ = window.unminimize();
    let _ = window.set_focus();
    emit_window_state(&window);
    Ok(())
}

/// One-shot query for the current chrome state (used on app mount before
/// the first event arrives).
#[tauri::command]
pub fn get_window_state(window: WebviewWindow) -> Result<WindowChromeState, AvenError> {
    Ok(WindowChromeState::read(&window))
}
