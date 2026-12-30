//! Veyn desktop backend.
//!
//! Module layout:
//! - `error`     — unified `AvenError` serialized to the frontend
//! - `state`     — thread-safe shared `AppState`
//! - `platform`  — OS-specific directory helpers
//! - `commands`  — Tauri command domains (populated phase by phase)

mod commands;
mod db;
mod error;
mod fsops;
mod logging;
mod mediaops;
mod platform;
mod pty;
mod state;

use state::AppState;
use tauri::{Manager, WebviewWindow};

/// If the restored window geometry lands fully outside every connected
/// monitor (e.g. an unplugged display), recenter it. Runs once at setup,
/// after `tauri-plugin-window-state` has restored the saved rect.
fn ensure_window_on_screen(
    app: &tauri::AppHandle,
    window: &WebviewWindow,
) -> Result<(), error::AvenError> {
    let scale = window.scale_factor().unwrap_or(1.0);
    let pos = window.outer_position()?;
    // Compare in logical coordinates so mixed-DPI monitor layouts work.
    let (wx, wy) = (pos.x as f64 / scale, pos.y as f64 / scale);

    let monitors = app.available_monitors()?;
    if monitors.is_empty() {
        return Ok(());
    }

    let on_screen = monitors.iter().any(|m| {
        let mpos = m.position();
        let msize = m.size();
        let mscale = m.scale_factor();
        let (mx, my) = (mpos.x as f64 / mscale, mpos.y as f64 / mscale);
        let (mw, mh) = (
            msize.width as f64 / mscale,
            msize.height as f64 / mscale,
        );
        // The window's top-left corner must land inside some monitor.
        wx >= mx - 1.0 && wx < mx + mw && wy >= my - 1.0 && wy < my + mh
    });

    if !on_screen {
        let _ = window.center();
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // File logging must be live before anything else can fail — a
    // startup crash should still land in veyn.log. Falls back to
    // no-file logging if the data dir is unavailable this early.
    match platform::veyn_logs_dir() {
        Ok(dir) => logging::init(&dir),
        Err(e) => eprintln!("veyn: cannot resolve log dir: {e}"),
    }

    let app = tauri::Builder::default()
        // Single-instance MUST be registered first so a second launch
        // focuses the running window instead of building a duplicate.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // Media vault streaming: veyn-media://localhost/<id> →
        // <data_dir>/media/<id>.<ext> with HTTP Range support.
        // `aven-media` stays registered so pre-rebrand note content keeps playing.
        .register_uri_scheme_protocol("veyn-media", commands::media::media_protocol)
        .register_uri_scheme_protocol("aven-media", commands::media::media_protocol)
        .setup(|app| {
            let state = AppState::new(app.handle())?;
            app.manage(state);
            tracing::info!("Veyn backend initialized");

            if let Some(window) = app.get_webview_window("main") {
                commands::window::hook_window_events(&window);
                ensure_window_on_screen(app.handle(), &window)?;

                // Safety net: if the frontend never signals readiness
                // (JS error, very slow machine), reveal the window anyway
                // so the app is never invisible.
                let win = window.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(15));
                    if !win.is_visible().unwrap_or(false) {
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::window::window_ready,
            commands::window::get_window_state,
            commands::system::get_system_profile,
            commands::store::load_workspace_state,
            commands::store::save_workspace_state,
            commands::store::import_legacy_store,
            commands::store::save_settings,
            commands::store::upsert_project,
            commands::store::delete_project_record,
            commands::store::upsert_task,
            commands::store::delete_task,
            commands::store::reorder_tasks,
            commands::store::upsert_note,
            commands::store::delete_note,
            commands::store::upsert_draft,
            commands::store::delete_draft,
            commands::store::log_activity,
            commands::store::set_ui_state,
            commands::store::reset_workspace_to_empty,
            commands::fs::pick_folder_dialog,
            commands::fs::pick_file_dialog,
            commands::fs::pick_image_dialog,
            commands::fs::read_text_file_absolute,
            commands::setup::run_project_setup,
            commands::setup::cancel_project_setup,
            commands::fs::list_project_tree,
            commands::fs::read_file_text,
            commands::fs::write_file_atomic,
            commands::fs::create_entry,
            commands::fs::rename_entry,
            commands::fs::delete_entry,
            commands::fs::scaffold_project,
            commands::fs::import_existing_folder,
            commands::fs::reveal_in_file_manager,
            commands::fs::delete_absolute_path,
            commands::fs::probe_directory,
            commands::fs::watch_project,
            commands::fs::unwatch_project,
            commands::archive::preview_archive_project,
            commands::archive::archive_project,
            commands::archive::restore_project,
            commands::editors::detect_installed_editors,
            commands::editors::launch_editor,
            commands::terminal::pty_spawn,
            commands::terminal::pty_write,
            commands::terminal::pty_resize,
            commands::terminal::pty_close,
            commands::git::git_status,
            commands::git::git_init,
            commands::git::git_stage,
            commands::git::git_unstage,
            commands::git::git_stage_all,
            commands::git::git_unstage_all,
            commands::git::git_commit,
            commands::git::git_branches,
            commands::git::git_switch_branch,
            commands::git::git_create_branch,
            commands::git::git_log,
            commands::git::git_diff,
            commands::media::save_media_bytes,
            commands::media::save_media_from_path,
            commands::media::read_media_bytes,
            commands::media::delete_media,
            commands::media::get_media_url,
            commands::media::clear_all_media,
            commands::backup::export_workspace_archive,
            commands::backup::import_workspace_archive,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Veyn");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            commands::on_exit(app_handle);
        }
    });
}
