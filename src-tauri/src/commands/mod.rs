//! Tauri command domains. Each module owns one concern and is populated
//! phase by phase; all commands return `Result<T, AvenError>`.

pub mod archive;
pub mod backup;
pub mod editors;
pub mod fs;
pub mod git;
pub mod media;
pub mod setup;
pub mod store;
pub mod system;
pub mod terminal;
pub mod window;

use tauri::Manager;

/// Ordered shutdown hook invoked on `RunEvent::Exit`. Later phases add
/// their cleanup here: PTY session teardown (Phase 4), SQLite flush +
/// WAL checkpoint (Phase 1 store), watcher shutdown (Phase 2).
pub fn on_exit(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<crate::state::AppState>() {
        state.shutdown();
    }
}
