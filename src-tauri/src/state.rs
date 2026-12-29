//! Shared application state, managed by Tauri and injected into commands.

use crate::db::{self, Db};
use crate::error::AvenError;
use crate::platform;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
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
pub struct AppState {
    pub dirs: AvenDirs,
    /// SQLite handle shared with `spawn_blocking` workers.
    pub db: Db,
    /// Active project file watcher (`notify` debouncer). Only one
    /// project is watched at a time; `None` when no project is open.
    /// `Arc` so commands can clone it into `spawn_blocking` workers.
    pub watcher:
        Arc<Mutex<Option<notify_debouncer_mini::Debouncer<notify::RecommendedWatcher>>>>,
    #[allow(dead_code)] // used by event-emitting commands in later phases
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
        let db = db::open(&dirs.db)?;
        Ok(Self {
            dirs,
            db,
            watcher: Arc::new(Mutex::new(None)),
            app_handle: app.clone(),
        })
    }

    /// Ordered teardown run on `RunEvent::Exit`. Everything here must be
    /// total (no panics): later phases register PTY kills, watcher drops,
    /// and SQLite checkpoint/flush through this single entry point.
    pub fn shutdown(&self) {
        // Stop the file watcher first so no events fire during teardown.
        if let Ok(mut guard) = self.watcher.lock() {
            *guard = None;
        }
        // Phase 4+: kill PTY sessions; Phase 1 store: flush + checkpoint.
    }
}
