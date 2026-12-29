//! OS-specific directory helpers.
//!
//! Veyn keeps all app-managed data under a single per-OS root:
//! - Linux:   `~/.local/aven`
//! - macOS:   `~/Library/Application Support/AVEN`
//! - Windows: `%LOCALAPPDATA%\AVEN`
//!
//! User projects always live wherever the user puts them; only Veyn's own
//! data (SQLite db, media blobs, archives, backups) lives under this root.
//! (Directory names keep the legacy `aven` spelling for compatibility.)

use crate::error::{path_err, AvenError};
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OsKind {
    Linux,
    Macos,
    Windows,
}

pub fn detect_os() -> OsKind {
    if cfg!(target_os = "macos") {
        OsKind::Macos
    } else if cfg!(target_os = "windows") {
        OsKind::Windows
    } else {
        OsKind::Linux
    }
}

/// Per-OS Veyn data root. Does not create the directory.
pub fn aven_root_dir() -> Result<PathBuf, AvenError> {
    let dir = match detect_os() {
        OsKind::Linux => dirs::home_dir()
            .map(|h| h.join(".local").join("aven"))
            .ok_or_else(|| AvenError::Path("home directory unavailable".into()))?,
        OsKind::Macos => dirs::home_dir()
            .map(|h| {
                h.join("Library")
                    .join("Application Support")
                    .join("AVEN")
            })
            .ok_or_else(|| AvenError::Path("home directory unavailable".into()))?,
        OsKind::Windows => dirs::data_local_dir()
            .map(|d| d.join("AVEN"))
            .ok_or_else(|| AvenError::Path("local app data unavailable".into()))?,
    };
    Ok(dir)
}

#[allow(dead_code)] // used by later phases
fn subdir(name: &str) -> Result<PathBuf, AvenError> {
    Ok(aven_root_dir()?.join(name))
}

#[allow(dead_code)] // used by later phases
pub fn aven_db_path() -> Result<PathBuf, AvenError> {
    Ok(aven_root_dir()?.join("aven.db"))
}

#[allow(dead_code)] // used by later phases
pub fn aven_media_dir() -> Result<PathBuf, AvenError> {
    subdir("media")
}

#[allow(dead_code)] // used by later phases
pub fn aven_archive_dir() -> Result<PathBuf, AvenError> {
    subdir("archive")
}

#[allow(dead_code)] // used by later phases
pub fn aven_backups_dir() -> Result<PathBuf, AvenError> {
    subdir("backups")
}

/// `<aven_root>/logs` — rolling `aven.log.*` files live here.
pub fn aven_logs_dir() -> Result<PathBuf, AvenError> {
    subdir("logs")
}

/// OS account profile used to resolve real default paths (e.g. the
/// `~/Projects` workspace root) instead of placeholder usernames.
#[derive(Debug, Clone)]
pub struct SystemProfile {
    pub os: OsKind,
    pub user_name: String,
    pub home_dir: String,
}

/// Best-effort account profile: `$USER`/`$USERNAME` + `dirs::home_dir`.
/// Never fails hard — falls back to `"user"`/empty rather than blocking
/// first-run path resolution.
pub fn system_profile() -> SystemProfile {
    let user_name = std::env::var("USER")
        .or_else(|_| std::env::var("USERNAME"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "user".to_string());
    let home_dir = dirs::home_dir()
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    SystemProfile {
        os: detect_os(),
        user_name,
        home_dir,
    }
}

/// Ensures `dir` exists, creating parents as needed.
pub fn ensure_dir(dir: &std::path::Path) -> Result<(), AvenError> {
    std::fs::create_dir_all(dir).map_err(|e| {
        AvenError::Path(format!("failed to create {}: {e}", dir.display()))
    })?;
    Ok(())
}

/// Re-export for callers that need the wrapped variant.
#[allow(dead_code)] // used by later phases
pub fn unavailable_dir(context: &str) -> AvenError {
    path_err(context, None)
}
