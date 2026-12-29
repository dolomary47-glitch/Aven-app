//! PTY session management for the terminal domain.
//!
//! Each frontend terminal tab owns one `PtySession` keyed by session id
//! in `AppState::terminals`. Output is streamed to the webview as
//! base64 chunks on `aven://pty-out` (`{ sessionId, data }`) — xterm.js
//! accepts `Uint8Array`, so bytes survive UTF-8 boundaries intact.

use crate::commands::editors::find_on_path;
use crate::error::AvenError;
use base64::Engine;
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde_json::json;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

/// One live PTY: writer for `pty_write`, master for `pty_resize`, child
/// for `pty_close`/shutdown kills.
pub struct PtySession {
    pub writer: Mutex<Box<dyn Write + Send>>,
    pub master: Box<dyn MasterPty + Send>,
    pub child: Mutex<Box<dyn Child + Send + Sync>>,
}

impl PtySession {
    /// Best-effort kill; safe to call on an already-exited child.
    pub fn kill(&self) {
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
        }
    }
}

/// Map the frontend `ShellType` preference to an ordered candidate list
/// per OS, falling back to the user's `$SHELL` and finally `sh`/`cmd`.
fn shell_candidates(preference: &str) -> Vec<String> {
    let pref = preference.trim();
    if cfg!(windows) {
        let pwsh = match pref {
            "bash" => vec!["bash".to_string()],
            _ => Vec::new(),
        };
        let mut v = pwsh;
        v.extend(["pwsh", "powershell", "cmd"].iter().map(|s| s.to_string()));
        return v;
    }
    let mut v: Vec<String> = match pref {
        "zsh" => vec!["zsh".into(), "bash".into(), "sh".into()],
        "bash" => vec!["bash".into(), "zsh".into(), "sh".into()],
        "fish" => vec!["fish".into(), "bash".into(), "zsh".into(), "sh".into()],
        "pwsh" => vec!["pwsh".into(), "bash".into(), "zsh".into(), "sh".into()],
        _ => Vec::new(),
    };
    if let Ok(shell) = std::env::var("SHELL") {
        if !shell.trim().is_empty() {
            v.insert(0, shell);
        }
    }
    if v.is_empty() {
        v = vec!["zsh".into(), "bash".into(), "sh".into()];
    }
    v
}

/// Resolve a shell preference to a concrete executable path.
fn resolve_shell(preference: &str) -> Result<String, AvenError> {
    for cand in shell_candidates(preference) {
        // Absolute/relative path candidates are checked directly.
        if cand.contains('/') || cand.contains('\\') {
            if Path::new(&cand).exists() {
                return Ok(cand);
            }
            continue;
        }
        if let Some(p) = find_on_path(&cand) {
            return Ok(p.display().to_string());
        }
    }
    Err(AvenError::NotFound(format!(
        "no usable shell found for preference '{preference}'"
    )))
}

const READ_BUF: usize = 8 * 1024;
const FLUSH_BYTES: usize = 32 * 1024;
const FLUSH_INTERVAL: Duration = Duration::from_millis(12);

/// Spawn a PTY for `session_id` in `cwd` and start the output pump.
/// Returns the session handle; caller stores it in `AppState::terminals`.
pub fn spawn_session(
    session_id: &str,
    cwd: &Path,
    shell_preference: &str,
    cols: u16,
    rows: u16,
    app: &AppHandle,
) -> Result<PtySession, AvenError> {
    let shell = resolve_shell(shell_preference)?;
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows: rows.max(1),
            cols: cols.max(1),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| AvenError::Internal(format!("failed to open PTY: {e}")))?;

    let mut command = CommandBuilder::new(&shell);
    command.cwd(cwd);
    // Login shell on unix picks up the user's env/aliases; Windows
    // shells have no `-l` convention worth relying on.
    #[cfg(unix)]
    {
        let name = Path::new(&shell)
            .file_name()
            .map(|n| n.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if !matches!(name.as_str(), "cmd" | "powershell" | "pwsh") {
            command.arg("-l");
        }
    }

    let child = pair
        .slave
        .spawn_command(command)
        .map_err(|e| AvenError::Internal(format!("failed to spawn shell '{shell}': {e}")))?;
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| AvenError::Internal(format!("failed to clone PTY reader: {e}")))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| AvenError::Internal(format!("failed to take PTY writer: {e}")))?;

    // Output pump: accumulate bytes and flush as base64 on a ~12ms
    // cadence (or 32KB) so bursts render smoothly without per-byte IPC.
    let app = app.clone();
    let sid = session_id.to_string();
    std::thread::spawn(move || {
        let mut pending: Vec<u8> = Vec::with_capacity(FLUSH_BYTES);
        let mut chunk = [0u8; READ_BUF];
        let mut last_flush = Instant::now();
        loop {
            match reader.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    pending.extend_from_slice(&chunk[..n]);
                    if pending.len() >= FLUSH_BYTES || last_flush.elapsed() >= FLUSH_INTERVAL {
                        flush_pty_out(&app, &sid, &mut pending);
                        last_flush = Instant::now();
                    }
                }
            }
        }
        flush_pty_out(&app, &sid, &mut pending);
    });

    Ok(PtySession {
        writer: Mutex::new(writer),
        master: pair.master,
        child: Mutex::new(child),
    })
}

fn flush_pty_out(app: &AppHandle, session_id: &str, pending: &mut Vec<u8>) {
    if pending.is_empty() {
        return;
    }
    let encoded = base64::engine::general_purpose::STANDARD.encode(&pending);
    pending.clear();
    let _ = app.emit(
        "aven://pty-out",
        json!({ "sessionId": session_id, "data": encoded }),
    );
}
