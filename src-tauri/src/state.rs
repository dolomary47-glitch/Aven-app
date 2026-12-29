//! Shared application state, managed by Tauri and injected into commands.

use crate::error::AvenError;
use crate::platform;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::AppHandle;

/// Resolved AVEN directory layout. All paths are absolute and validated
/// once at startup so commands never re-derive OS conventions.
#[derive(Debug)]
#[allow(dead_code)] // fields are consumed by command domains in later phases
pub struct AvenDirs {
    pub root: PathBuf,
    pub db: PathBuf,
    pub media: PathBuf,
    pub archive: PathBuf,
    pub backups: PathBuf,
}

impl AvenDirs {
    fn resolve() -> Result<Self, AvenError> {
        let root = platform::aven_root_dir()?;
        Ok(Self {
            db: root.join("aven.db"),
            media: root.join("media"),
            archive: root.join("archive"),
            backups: root.join("backups"),
            root,
        })
    }
}

/// Thread-safe shared state. Grows phase by phase (SQLite connection,
/// PTY session registry, file-watch handles land here).
#[allow(dead_code)] // fields are consumed by command domains in later phases
pub struct AppState {
    pub dirs: AvenDirs,
    /// Reserved for the SQLite connection (Phase 1+).
    pub store: Mutex<Option<()>>,
    pub app_handle: AppHandle,
}

impl AppState {
    pub fn new(app: &AppHandle) -> Result<Self, AvenError> {
        let dirs = AvenDirs::resolve()?;
        // Ensure the root exists so later phases can rely on it.
        platform::ensure_dir(&dirs.root)?;
        platform::ensure_dir(&dirs.media)?;
        platform::ensure_dir(&dirs.archive)?;
        platform::ensure_dir(&dirs.backups)?;
        Ok(Self {
            dirs,
            store: Mutex::new(None),
            app_handle: app.clone(),
        })
    }

    /// Ordered teardown run on `RunEvent::Exit`. Everything here must be
    /// total (no panics): later phases register PTY kills, watcher drops,
    /// and SQLite checkpoint/flush through this single entry point.
    pub fn shutdown(&self) {
        // Phase 4+: kill PTY sessions; Phase 1 store: flush + checkpoint.
        // Nothing to tear down yet — the hook exists so ordering is fixed.
    }
}
