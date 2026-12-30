//! Shared application state, managed by Tauri and injected into commands.

use crate::db::{self, Db};
use crate::error::AvenError;
use crate::platform;
use crate::pty::PtySession;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::AppHandle;

/// Resolved Veyn directory layout. All paths are absolute and validated
/// once at startup so commands never re-derive OS conventions.
#[derive(Debug)]
#[allow(dead_code)] // fields are consumed by command domains in later phases
pub struct VeynDirs {
    pub root: PathBuf,
    pub db: PathBuf,
    pub media: PathBuf,
    pub archive: PathBuf,
    pub backups: PathBuf,
    pub logs: PathBuf,
}

impl VeynDirs {
    fn resolve() -> Result<Self, AvenError> {
        let root = platform::veyn_root_dir()?;
        Ok(Self {
            db: root.join("veyn.db"),
            media: root.join("media"),
            archive: root.join("archive"),
            backups: root.join("backups"),
            logs: root.join("logs"),
            root,
        })
    }
}

/// Thread-safe shared state. Grows phase by phase (SQLite connection,
/// PTY session registry, file-watch handles land here).
pub struct AppState {
    pub dirs: VeynDirs,
    /// SQLite handle shared with `spawn_blocking` workers.
    pub db: Db,
    /// Active project file watcher (`notify` debouncer). Only one
    /// project is watched at a time; `None` when no project is open.
    /// `Arc` so commands can clone it into `spawn_blocking` workers.
    pub watcher: Arc<Mutex<Option<notify_debouncer_mini::Debouncer<notify::RecommendedWatcher>>>>,
    /// Live PTY sessions keyed by frontend session id.
    pub terminals: Arc<Mutex<HashMap<String, PtySession>>>,
    /// Session ids whose `pty_close` arrived before `pty_spawn` finished
    /// registering — the spawn must kill its fresh session instead of
    /// leaving an orphan. Entries are removed on the next spawn attempt.
    pub terminal_tombstones: Arc<Mutex<std::collections::HashSet<String>>>,
    /// Running framework-CLI setup jobs (project generation / creation),
    /// keyed by frontend job id — used for cancel/kill.
    pub setup_jobs: crate::commands::setup::SetupJobs,
    #[allow(dead_code)] // used by event-emitting commands in later phases
    pub app_handle: AppHandle,
}

impl AppState {
    pub fn new(app: &AppHandle) -> Result<Self, AvenError> {
        let dirs = VeynDirs::resolve()?;
        // Ensure the root exists so later phases can rely on it.
        platform::ensure_dir(&dirs.root)?;
        platform::ensure_dir(&dirs.media)?;
        platform::ensure_dir(&dirs.archive)?;
        platform::ensure_dir(&dirs.backups)?;
        platform::ensure_dir(&dirs.logs)?;
        let db = db::open(&dirs.db)?;
        Ok(Self {
            dirs,
            db,
            watcher: Arc::new(Mutex::new(None)),
            terminals: Arc::new(Mutex::new(HashMap::new())),
            terminal_tombstones: Arc::new(Mutex::new(std::collections::HashSet::new())),
            setup_jobs: Arc::new(Mutex::new(HashMap::new())),
            app_handle: app.clone(),
        })
    }

    /// Clone of the PTY session map for use inside `spawn_blocking`.
    pub fn terminals_arc(&self) -> Arc<Mutex<HashMap<String, PtySession>>> {
        self.terminals.clone()
    }

    /// Ordered teardown run on `RunEvent::Exit`. Everything here must be
    /// total (no panics): later phases register PTY kills, watcher drops,
    /// and SQLite checkpoint/flush through this single entry point.
    pub fn shutdown(&self) {
        // Stop the file watcher first so no events fire during teardown.
        if let Ok(mut guard) = self.watcher.lock() {
            *guard = None;
        }
        // Kill every PTY child before the process exits.
        if let Ok(mut terms) = self.terminals.lock() {
            for (_, session) in terms.drain() {
                session.kill();
            }
        }
        // Kill any in-flight CLI setup jobs.
        if let Ok(mut jobs) = self.setup_jobs.lock() {
            for (_, job) in jobs.drain() {
                job.cancelled
                    .store(true, std::sync::atomic::Ordering::SeqCst);
                let pid = job.pid.load(std::sync::atomic::Ordering::SeqCst);
                if pid > 0 {
                    #[cfg(unix)]
                    unsafe {
                        libc::kill(-pid, libc::SIGKILL);
                    }
                }
            }
        }
        // Phase 1 store: SQLite checkpoint/flush lands here.
    }
}
