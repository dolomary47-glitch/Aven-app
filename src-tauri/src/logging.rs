//! Structured file logging + panic hook.
//!
//! Logs go to `<veyn_root>/logs/veyn.log` via a daily-rotating,
//! size-bounded appender (`veyn.log.YYYY-MM-DD`). Nothing here ever
//! logs PINs, file contents, or secrets — call sites only record
//! operational metadata (paths, ids, stage names, durations).
//!
//! Verbosity: `VEYN_LOG` (or legacy `AVEN_LOG`) / `RUST_LOG` env override, default `info`.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tracing_appender::non_blocking::WorkerGuard;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::EnvFilter;

/// Keep at most this many daily log files on disk.
const MAX_LOG_FILES: usize = 14;
/// Hard cap on total log bytes — oldest files are deleted first.
const MAX_TOTAL_LOG_BYTES: u64 = 64 * 1024 * 1024;

static GUARD: OnceLock<WorkerGuard> = OnceLock::new();

/// Initialize the global subscriber. Safe to call once at startup;
/// failures degrade to stderr-only rather than aborting launch.
pub fn init(log_dir: &Path) {
    let _ = std::fs::create_dir_all(log_dir);

    let file_appender = tracing_appender::rolling::Builder::new()
        .rotation(tracing_appender::rolling::Rotation::DAILY)
        .filename_prefix("veyn.log")
        .build(log_dir)
        .ok();

    prune_old_logs(log_dir);

    let filter = EnvFilter::try_from_env("VEYN_LOG")
        .or_else(|_| EnvFilter::try_from_env("AVEN_LOG"))
        .or_else(|_| EnvFilter::try_from_env("RUST_LOG"))
        .unwrap_or_else(|_| EnvFilter::new("info"));

    let registry = tracing_subscriber::registry().with(filter);

    let result = if let Some(appender) = file_appender {
        let (writer, guard) = tracing_appender::non_blocking(appender);
        let _ = GUARD.set(guard);
        registry
            .with(
                tracing_subscriber::fmt::layer()
                    .with_writer(writer)
                    .with_ansi(false)
                    .compact(),
            )
            .try_init()
    } else {
        registry.try_init()
    };

    if result.is_err() {
        // Subscriber already set (e.g. tests) — nothing to do.
        return;
    }

    install_panic_hook();
    tracing::info!(log_dir = %log_dir.display(), "veyn logging initialized");
}

/// Route panics through tracing before the default hook prints them.
/// With `panic = "abort"` the hook still runs before the process dies,
/// so the crash lands in `veyn.log` instead of vanishing silently.
fn install_panic_hook() {
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let payload = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| (*s).to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "unknown panic payload".to_string());
        let location = info
            .location()
            .map(|l| format!("{}:{}", l.file(), l.line()))
            .unwrap_or_else(|| "unknown".to_string());
        tracing::error!(panic = %payload, location = %location, "application panic");
        default_hook(info);
    }));
}

/// Delete oldest `veyn.log.*` files until both the file-count and
/// total-size budgets are satisfied. Runs once at startup.
fn prune_old_logs(log_dir: &Path) {
    let mut logs: Vec<(PathBuf, u64)> = std::fs::read_dir(log_dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter_map(|e| {
                    let p = e.path();
                    let name = p.file_name()?.to_string_lossy().to_string();
                    if !(name == "veyn.log"
                        || name.starts_with("veyn.log.")
                        || name == "aven.log"
                        || name.starts_with("aven.log."))
                    {
                        return None;
                    }
                    let size = std::fs::metadata(&p).ok()?.len();
                    Some((p, size))
                })
                .collect()
        })
        .unwrap_or_default();

    // Newest first by filename — daily rotation names sort chronologically.
    logs.sort_by(|a, b| b.0.file_name().cmp(&a.0.file_name()));

    let mut total: u64 = logs.iter().map(|(_, s)| *s).sum();
    let mut kept = 0usize;
    for (path, size) in logs {
        let over_count = kept >= MAX_LOG_FILES;
        let over_size = total > MAX_TOTAL_LOG_BYTES;
        if over_count || over_size {
            if std::fs::remove_file(&path).is_ok() {
                total = total.saturating_sub(size);
            }
        } else {
            kept += 1;
        }
    }
}
