//! PTY session management for the terminal domain.
//!
//! Each frontend terminal tab owns one `PtySession` keyed by session id
//! in `AppState::terminals`. Output is streamed to the webview as
//! base64 chunks on `veyn://pty-out` (`{ sessionId, data }`) — xterm.js
//! accepts `Uint8Array`, so bytes survive UTF-8 boundaries intact.

use crate::commands::editors::find_on_path;
use crate::error::AvenError;
use base64::Engine;
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde_json::json;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::Mutex;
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
    // Explicit environment so the prompt renders identically regardless
    // of how the app was launched (dock, .desktop file, ssh -A, …).
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    if let Ok(home) = std::env::var("HOME") {
        command.env("HOME", home);
    }
    if let Ok(user) = std::env::var("USER") {
        command.env("USER", user);
    }
    command.env("SHELL", &shell);
    // Interactive login shell: `-l` loads profile/rc files (prompt,
    // aliases), `-i` forces the interactive prompt even if the spawned
    // process would otherwise detect non-interactive stdin. fish/zsh
    // accept the same flags; `sh`/dash only knows `-i`.
    let name = Path::new(&shell)
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    match name.as_str() {
        "pwsh" | "powershell" => {
            command.arg("-NoLogo");
        }
        "zsh" | "bash" | "fish" => {
            command.arg("-l");
            command.arg("-i");
        }
        _ => {
            command.arg("-i");
        }
    }

    let child = pair
        .slave
        .spawn_command(command)
        .map_err(|e| AvenError::Internal(format!("failed to spawn shell '{shell}': {e}")))?;
    drop(pair.slave);

    // Re-assert winsize post-spawn — guarantees the shell's idea of the
    // terminal matches the real layout even if it queried before the
    // openpty size propagated.
    let _ = pair.master.resize(PtySize {
        rows: rows.max(1),
        cols: cols.max(1),
        pixel_width: 0,
        pixel_height: 0,
    });

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| AvenError::Internal(format!("failed to clone PTY reader: {e}")))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| AvenError::Internal(format!("failed to take PTY writer: {e}")))?;

    // Output pump: raw byte reads (shell prompts have no trailing
    // newline, so never line-buffer) flushed immediately per chunk —
    // the first prompt must reach xterm without waiting for a timer.
    let app = app.clone();
    let sid = session_id.to_string();
    std::thread::spawn(move || {
        let mut chunk = [0u8; READ_BUF];
        loop {
            match reader.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    let encoded =
                        base64::engine::general_purpose::STANDARD.encode(&chunk[..n]);
                    let _ = app.emit(
                        "veyn://pty-out",
                        json!({ "sessionId": sid, "data": encoded }),
                    );
                }
            }
        }
    });

    Ok(PtySession {
        writer: Mutex::new(writer),
        master: pair.master,
        child: Mutex::new(child),
    })
}
