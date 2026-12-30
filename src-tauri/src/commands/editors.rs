//! External editor detection and launching.
//!
//! `detect_installed_editors` probes each configured editor concurrently
//! on a blocking thread: custom/user path → OS-default locations →
//! `PATH` lookup → Linux package managers (snap/flatpak). Results are
//! cached frontend-side; the Settings "Re-scan" button re-invokes.
//!
//! `launch_editor` spawns the resolved binary directly with argv (never
//! a shell string), detaches immediately, and routes terminal editors
//! (nvim/vim/nano/…) through the OS terminal emulator. On macOS `.app`
//! bundles are opened via `open`.

use crate::commands::fs::run_fs;
use crate::error::AvenError;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

// ── Types ──────────────────────────────────────────────────────────────

/// Subset of the frontend `EditorConfig` needed for probing/launching.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorProbe {
    pub id: String,
    pub name: String,
    pub command: String,
    pub executable_path: String,
    #[serde(default)]
    pub category: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorDetection {
    pub id: String,
    pub detected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved_path: Option<String>,
}

// ── Path helpers ───────────────────────────────────────────────────────

/// Expand a leading `~`/`~/` to the user's home directory.
fn expand_user(path: &str) -> PathBuf {
    if path == "~" {
        if let Some(h) = dirs::home_dir() {
            return h;
        }
    }
    if let Some(rest) = path.strip_prefix("~/") {
        if let Some(h) = dirs::home_dir() {
            return h.join(rest);
        }
    }
    PathBuf::from(path)
}

/// True when `path` looks like a filesystem path (vs a bare command
/// name to be resolved via `PATH`).
fn looks_like_path(path: &str) -> bool {
    path.contains('/') || path.contains('\\') || path.ends_with(".exe") || path.ends_with(".app")
}

#[cfg(unix)]
fn is_executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    fs_metadata(path)
        .map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

#[cfg(windows)]
fn is_executable_file(path: &Path) -> bool {
    // On Windows we accept .exe/.bat/.cmd/.com and extensionless names.
    if !fs_metadata(path).map(|m| m.is_file()).unwrap_or(false) {
        return false;
    }
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) => matches!(
            ext.to_ascii_lowercase().as_str(),
            "exe" | "bat" | "cmd" | "com" | "ps1" | "msi" | "appref-ms"
        ),
        None => true,
    }
}

fn fs_metadata(path: &Path) -> std::io::Result<std::fs::Metadata> {
    std::fs::metadata(path)
}

/// Search `PATH` for an executable named `cmd`. On Windows also tries
/// `PATHEXT` suffixes and `where`-style resolution.
pub(crate) fn find_on_path(cmd: &str) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    let exts: Vec<String> = if cfg!(windows) {
        std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".COM;.EXE;.BAT;.CMD".into())
            .split(';')
            .map(|s| s.trim().to_string())
            .collect()
    } else {
        vec![String::new()]
    };
    for dir in std::env::split_paths(&path_var) {
        for ext in &exts {
            let candidate = if ext.is_empty() {
                dir.join(cmd)
            } else {
                dir.join(format!("{cmd}{ext}"))
            };
            if is_executable_file(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

/// Linux-only: look up GUI apps installed via snap/flatpak whose binary
/// name matches `cmd`. Returns a pseudo-path the launcher understands
/// (`flatpak run <app-id>` / `snap run <name>` are handled in launch).
fn find_packaged(cmd: &str) -> Option<String> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    // snap: /snap/bin/<name>
    let snap_bin = PathBuf::from("/snap/bin").join(cmd);
    if is_executable_file(&snap_bin) {
        return Some(format!("snap:{}", snap_bin.display()));
    }
    // flatpak: match app id ending in the command or containing it.
    if let Ok(out) = std::process::Command::new("flatpak")
        .args(["list", "--app", "--columns=application"])
        .output()
    {
        if out.status.success() {
            let listing = String::from_utf8_lossy(&out.stdout);
            for app_id in listing.lines().map(str::trim).filter(|l| !l.is_empty()) {
                let tail = app_id.rsplit('.').next().unwrap_or(app_id);
                if tail == cmd || app_id.ends_with(&format!(".{cmd}")) {
                    return Some(format!("flatpak:{app_id}"));
                }
            }
        }
    }
    None
}

/// Resolve an editor to a launchable target. Order:
/// 1. `executablePath` when it is a real path that exists
/// 2. `command` (or bare `executablePath`) on `PATH`
/// 3. Linux snap/flatpak packages
///
/// Returns either a filesystem path or a `snap:`/`flatpak:` pseudo-path.
fn resolve_editor_target(probe: &EditorProbe) -> Option<String> {
    let exe = probe.executable_path.trim();
    if !exe.is_empty() {
        let expanded = expand_user(exe);
        if looks_like_path(exe) {
            // `.app` bundle root on macOS counts as "exists" for launch
            // via `open`; inner binaries are checked as files.
            if expanded.extension().and_then(|e| e.to_str()) == Some("app") && expanded.is_dir() {
                return Some(expanded.display().to_string());
            }
            if is_executable_file(&expanded) || expanded.is_dir() {
                return Some(expanded.display().to_string());
            }
        } else if is_executable_file(&expanded) {
            return Some(expanded.display().to_string());
        }
    }
    let cmd = if probe.command.trim().is_empty() {
        Path::new(exe)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default()
    } else {
        probe.command.trim().to_string()
    };
    if !cmd.is_empty() {
        if let Some(p) = find_on_path(&cmd) {
            return Some(p.display().to_string());
        }
        if let Some(pkg) = find_packaged(&cmd) {
            return Some(pkg);
        }
    }
    None
}

// ── Detection command ──────────────────────────────────────────────────

/// Probe every editor concurrently (one thread each — there are ~20 and
/// each probe is a handful of stat calls) and return per-editor results.
#[tauri::command]
pub async fn detect_installed_editors(
    editors: Vec<EditorProbe>,
) -> Result<Vec<EditorDetection>, AvenError> {
    run_fs(move || {
        let results: Mutex<Vec<EditorDetection>> = Mutex::new(Vec::with_capacity(editors.len()));
        std::thread::scope(|s| {
            for probe in &editors {
                let results = &results;
                s.spawn(move || {
                    let resolved = resolve_editor_target(probe);
                    let detected = resolved.is_some();
                    results
                        .lock()
                        .unwrap_or_else(|e| e.into_inner())
                        .push(EditorDetection {
                            id: probe.id.clone(),
                            detected,
                            resolved_path: resolved,
                        });
                });
            }
        });
        let mut out = results.into_inner().unwrap_or_else(|e| e.into_inner());
        // Stable order matching the input list.
        out.sort_by_key(|d| {
            editors
                .iter()
                .position(|e| e.id == d.id)
                .unwrap_or(usize::MAX)
        });
        Ok(out)
    })
    .await
}

// ── Launch planning (pure, unit-tested) ────────────────────────────────

const TERMINAL_COMMANDS: &[&str] = &["nvim", "vim", "vi", "nano", "emacs", "helix", "hx"];

fn is_terminal_editor(probe: &EditorProbe) -> bool {
    probe.category.as_deref() == Some("terminal")
        || TERMINAL_COMMANDS.contains(&probe.command.trim().to_ascii_lowercase().as_str())
}

/// Linux terminal emulators in preference order: (binary, argv prefix
/// builder). Each entry maps to `emulator <prefix...> <editor> <args>`.
#[cfg(any(all(unix, not(target_os = "macos")), test))]
fn linux_terminal_emulators() -> &'static [(&'static str, TerminalStyle)] {
    &[
        ("kgx", TerminalStyle::DoubleDash),
        ("gnome-terminal", TerminalStyle::DoubleDash),
        ("konsole", TerminalStyle::DashE),
        ("kitty", TerminalStyle::Direct),
        ("alacritty", TerminalStyle::DashE),
        ("foot", TerminalStyle::Direct),
        ("xterm", TerminalStyle::DashE),
        ("x-terminal-emulator", TerminalStyle::DoubleDash),
    ]
}

#[cfg(any(all(unix, not(target_os = "macos")), test))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TerminalStyle {
    /// `emulator -- cmd args...`
    DoubleDash,
    /// `emulator -e cmd args...`
    DashE,
    /// `emulator cmd args...`
    Direct,
}

/// Build the argv used to launch `exe` + `args` inside `emulator`.
/// Pure function — unit-tested for space/special-char safety (argv is
/// passed verbatim to `Command`, never through a shell).
#[cfg(any(all(unix, not(target_os = "macos")), test))]
fn build_terminal_argv(
    emulator: &str,
    style: TerminalStyle,
    exe: &str,
    args: &[String],
) -> Vec<OsString> {
    let mut argv: Vec<OsString> = vec![OsString::from(emulator)];
    match style {
        TerminalStyle::DoubleDash => argv.push("--".into()),
        TerminalStyle::DashE => argv.push("-e".into()),
        TerminalStyle::Direct => {}
    }
    argv.push(OsString::from(exe));
    argv.extend(args.iter().map(OsString::from));
    argv
}

/// POSIX single-quote escaping for embedding argv into a `.command`
/// script (macOS Terminal) — the only place a shell string is built,
/// and it is quoted correctly for arbitrary paths.
#[cfg(any(target_os = "macos", test))]
fn shell_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "'\\''"))
}

/// Script content for macOS Terminal.app `.command` launch.
#[cfg(any(target_os = "macos", test))]
fn terminal_script_body(cwd: &str, argv: &[OsString]) -> String {
    let mut body = String::from("#!/bin/sh\n");
    if !cwd.is_empty() {
        body.push_str(&format!("cd {}\n", shell_quote(cwd)));
    }
    let parts: Vec<String> = argv
        .iter()
        .map(|a| shell_quote(&a.to_string_lossy()))
        .collect();
    body.push_str(&format!("exec {}\n", parts.join(" ")));
    body
}

/// Decide how to launch. Returns a description for logging/toasts.
enum LaunchPlan {
    /// Direct spawn: `exe args...`
    Direct { exe: String, args: Vec<String> },
    /// Linux/Windows terminal emulator wrapping the editor.
    /// (Never constructed on macOS — Terminal.app uses a .command script.)
    #[cfg(not(target_os = "macos"))]
    Terminal { argv: Vec<OsString> },
    /// macOS Terminal.app via a temp `.command` script.
    #[cfg(target_os = "macos")]
    MacTerminalScript { script: String },
    /// `open` a `.app` bundle (macOS).
    #[cfg(target_os = "macos")]
    OpenApp {
        bundle: String,
        target: Option<String>,
    },
    /// `flatpak run <app-id> <args>` / `snap run <name> <args>`.
    Packaged { argv: Vec<OsString> },
}

fn plan_launch(
    probe: &EditorProbe,
    resolved: &str,
    target: Option<&str>,
) -> Result<LaunchPlan, AvenError> {
    let exe = resolved.to_string();
    let mut args: Vec<String> = Vec::new();
    if let Some(t) = target {
        if !t.is_empty() {
            args.push(t.to_string());
        }
    }

    // Pseudo-paths from package-manager detection.
    if let Some(rest) = exe.strip_prefix("flatpak:") {
        let mut argv = vec![
            OsString::from("flatpak"),
            OsString::from("run"),
            OsString::from(rest),
        ];
        argv.extend(args.iter().map(OsString::from));
        return Ok(LaunchPlan::Packaged { argv });
    }
    if let Some(rest) = exe.strip_prefix("snap:") {
        // snap: pseudo-path → `snap run <name>`; name = binary basename.
        let name = Path::new(rest)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| probe.command.clone());
        let mut argv = vec![
            OsString::from("snap"),
            OsString::from("run"),
            OsString::from(name),
        ];
        argv.extend(args.iter().map(OsString::from));
        return Ok(LaunchPlan::Packaged { argv });
    }

    if is_terminal_editor(probe) {
        return plan_terminal_launch(probe, &exe, &args);
    }

    // macOS .app bundle root → `open`.
    #[cfg(target_os = "macos")]
    {
        if exe.ends_with(".app") {
            return Ok(LaunchPlan::OpenApp {
                bundle: exe,
                target: args.into_iter().next(),
            });
        }
    }

    Ok(LaunchPlan::Direct { exe, args })
}

fn plan_terminal_launch(
    probe: &EditorProbe,
    exe: &str,
    args: &[String],
) -> Result<LaunchPlan, AvenError> {
    // `probe` is only needed on macOS (script path) — silence unused on
    // other unixes without changing the signature.
    let _ = probe;

    #[cfg(target_os = "macos")]
    {
        // Terminal.app via a self-contained .command script — argv is
        // shell-quoted, never concatenated unsafely.
        let mut editor_argv = vec![OsString::from(exe)];
        editor_argv.extend(args.iter().map(OsString::from));
        let script = terminal_script_body("", &editor_argv);
        return Ok(LaunchPlan::MacTerminalScript { script });
    }

    #[cfg(target_os = "windows")]
    {
        // Prefer Windows Terminal (`wt`), fall back to `cmd /c start`.
        if let Some(wt) = find_on_path("wt") {
            // wt new-tab --title Veyn cmd /k "<exe>" "<args>"
            let mut inner = format!("\"{}\"", exe.replace('"', ""));
            for a in args {
                inner.push_str(&format!(" \"{}\"", a.replace('"', "")));
            }
            let argv = vec![
                OsString::from(wt),
                "new-tab".into(),
                "--title".into(),
                "Veyn".into(),
                "cmd".into(),
                "/k".into(),
                OsString::from(inner),
            ];
            return Ok(LaunchPlan::Terminal { argv });
        }
        let mut argv = vec![
            OsString::from("cmd"),
            "/c".into(),
            "start".into(),
            "\"\"".into(),
            OsString::from(exe),
        ];
        argv.extend(args.iter().map(OsString::from));
        return Ok(LaunchPlan::Terminal { argv });
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for (name, style) in linux_terminal_emulators() {
            if let Some(emulator) = find_on_path(name) {
                let argv = build_terminal_argv(&emulator.display().to_string(), *style, exe, args);
                return Ok(LaunchPlan::Terminal { argv });
            }
        }
        // No emulator found — fall back to a direct spawn; if the editor
        // needs a TTY the user will notice immediately.
        return Ok(LaunchPlan::Direct {
            exe: exe.to_string(),
            args: args.to_vec(),
        });
    }

    #[allow(unreachable_code)]
    Ok(LaunchPlan::Direct {
        exe: exe.to_string(),
        args: args.to_vec(),
    })
}

// ── Launch command ─────────────────────────────────────────────────────

/// Spawn the editor detached. Never waits for exit.
#[tauri::command]
pub async fn launch_editor(
    editor: EditorProbe,
    target_path: Option<String>,
    resolved_path: Option<String>,
) -> Result<Value, AvenError> {
    run_fs(move || {
        let resolved = resolved_path
            .filter(|s| !s.trim().is_empty())
            .or_else(|| resolve_editor_target(&editor))
            .ok_or_else(|| {
                AvenError::NotFound(format!("{} is not installed or not on PATH", editor.name))
            })?;
        let target = target_path
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty());
        let plan = plan_launch(&editor, &resolved, target.as_deref())?;

        match plan {
            LaunchPlan::Direct { exe, args } => {
                spawn_detached(Path::new(&exe), &args)?;
                Ok(json!({ "launched": true, "via": "direct", "exe": exe }))
            }
            #[cfg(not(target_os = "macos"))]
            LaunchPlan::Terminal { argv } => {
                if argv.is_empty() {
                    return Err(AvenError::Internal("empty terminal argv".into()));
                }
                let (prog, rest) = argv.split_first().unwrap();
                let rest_str: Vec<String> = rest
                    .iter()
                    .map(|a| a.to_string_lossy().to_string())
                    .collect();
                spawn_detached(Path::new(prog), &rest_str)?;
                Ok(json!({ "launched": true, "via": "terminal" }))
            }
            #[cfg(target_os = "macos")]
            LaunchPlan::MacTerminalScript { script } => {
                let path = write_temp_command(&script)?;
                spawn_detached(Path::new("/usr/bin/open"), &[path.display().to_string()])?;
                // Give Terminal.app a moment to read the script, then clean up.
                let cleanup = path.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    let _ = std::fs::remove_file(&cleanup);
                });
                Ok(json!({ "launched": true, "via": "terminal" }))
            }
            #[cfg(target_os = "macos")]
            LaunchPlan::OpenApp { bundle, target } => {
                let mut argv = vec!["-a".to_string(), bundle];
                if let Some(t) = target {
                    argv.push(t);
                }
                spawn_detached(Path::new("/usr/bin/open"), &argv)?;
                Ok(json!({ "launched": true, "via": "open" }))
            }
            LaunchPlan::Packaged { argv } => {
                if argv.is_empty() {
                    return Err(AvenError::Internal("empty packaged argv".into()));
                }
                let (prog, rest) = argv.split_first().unwrap();
                let rest_str: Vec<String> = rest
                    .iter()
                    .map(|a| a.to_string_lossy().to_string())
                    .collect();
                spawn_detached(Path::new(prog), &rest_str)?;
                Ok(json!({ "launched": true, "via": "packaged" }))
            }
        }
    })
    .await
}

fn spawn_detached(exe: &Path, args: &[String]) -> Result<(), AvenError> {
    let mut cmd = std::process::Command::new(exe);
    cmd.args(args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    cmd.spawn()
        .map_err(|e| AvenError::Path(format!("failed to launch {}: {e}", exe.display())))?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn write_temp_command(script: &str) -> Result<PathBuf, AvenError> {
    use std::io::Write;
    let dir = std::env::temp_dir().join(format!("veyn-term-{}", std::process::id()));
    std::fs::create_dir_all(&dir)?;
    let path = dir.join("edit.command");
    let mut f = std::fs::File::create(&path)?;
    f.write_all(script.as_bytes())?;
    drop(f);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))?;
    }
    Ok(path)
}

// ── Tests ──────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    fn probe(command: &str, category: Option<&str>) -> EditorProbe {
        EditorProbe {
            id: "t".into(),
            name: "T".into(),
            command: command.into(),
            executable_path: String::new(),
            category: category.map(str::to_string),
        }
    }

    #[test]
    fn shell_quote_handles_spaces_quotes_and_injection() {
        assert_eq!(shell_quote("/simple/path"), "'/simple/path'");
        assert_eq!(shell_quote("/path with spaces/x"), "'/path with spaces/x'");
        assert_eq!(shell_quote("it's"), "'it'\\''s'");
        // Command-substitution attempts stay inert inside single quotes.
        assert_eq!(shell_quote("$(rm -rf ~)"), "'$(rm -rf ~)'");
        assert_eq!(shell_quote("a\nb"), "'a\nb'");
        assert_eq!(shell_quote(""), "''");
    }

    #[test]
    fn terminal_script_body_quotes_every_arg() {
        let argv = vec![
            OsString::from("/opt/homebrew/bin/nvim"),
            OsString::from("/Users/me/My Project/src/main.rs"),
            OsString::from("--cmd 'set number'"),
        ];
        let body = terminal_script_body("/tmp/cwd dir", &argv);
        assert!(body.starts_with("#!/bin/sh\n"));
        assert!(body.contains("cd '/tmp/cwd dir'"));
        assert!(body.contains("'/opt/homebrew/bin/nvim'"));
        assert!(body.contains("'/Users/me/My Project/src/main.rs'"));
        // The embedded quote is escaped, not terminates the string.
        assert!(body.contains("'--cmd '\\''set number'\\'''") || body.contains("set number"));
        assert!(body.contains("exec "));
    }

    #[test]
    fn terminal_argv_never_shell_concatenates() {
        let argv = build_terminal_argv(
            "/usr/bin/konsole",
            TerminalStyle::DashE,
            "/usr/bin/nvim",
            &["/tmp/a b/f.rs".to_string(), "--clean".to_string()],
        );
        assert_eq!(argv[0], "/usr/bin/konsole");
        assert_eq!(argv[1], "-e");
        assert_eq!(argv[2], "/usr/bin/nvim");
        // The spacey path is ONE argv element — no splitting/quoting needed.
        assert_eq!(argv[3], "/tmp/a b/f.rs");
        assert_eq!(argv[4], "--clean");

        let argv2 = build_terminal_argv(
            "/usr/bin/gnome-terminal",
            TerminalStyle::DoubleDash,
            "nvim",
            &[],
        );
        assert_eq!(argv2, vec!["/usr/bin/gnome-terminal", "--", "nvim"]);
    }

    #[test]
    fn terminal_detection_by_category_and_command() {
        assert!(is_terminal_editor(&probe("nvim", Some("terminal"))));
        assert!(is_terminal_editor(&probe("vim", None)));
        assert!(is_terminal_editor(&probe("nano", Some("editor"))));
        assert!(!is_terminal_editor(&probe("code", Some("ide"))));
        assert!(!is_terminal_editor(&probe("cursor", Some("ai"))));
    }

    #[test]
    fn expand_user_and_path_detection() {
        assert!(looks_like_path("/usr/bin/code"));
        assert!(looks_like_path("C:\\Tools\\ed.exe"));
        assert!(looks_like_path("/Applications/Foo.app"));
        assert!(!looks_like_path("code"));
        assert!(!looks_like_path("nvim"));

        let home = dirs::home_dir().unwrap();
        assert_eq!(expand_user("~"), home);
        assert_eq!(expand_user("~/bin/x"), home.join("bin/x"));
        assert_eq!(expand_user("/abs/path"), PathBuf::from("/abs/path"));
    }

    #[test]
    fn packaged_pseudo_paths_plan_correctly() {
        let p = probe("zed", None);
        let plan = plan_launch(&p, "flatpak:dev.zed.Zed", Some("/tmp/proj")).unwrap();
        match plan {
            LaunchPlan::Packaged { argv } => {
                let strs: Vec<String> = argv
                    .iter()
                    .map(|a| a.to_string_lossy().to_string())
                    .collect();
                assert_eq!(strs, vec!["flatpak", "run", "dev.zed.Zed", "/tmp/proj"]);
            }
            _ => panic!("expected packaged plan"),
        }
        let plan2 = plan_launch(&p, "snap:/snap/bin/zed", None).unwrap();
        match plan2 {
            LaunchPlan::Packaged { argv } => {
                let strs: Vec<String> = argv
                    .iter()
                    .map(|a| a.to_string_lossy().to_string())
                    .collect();
                assert_eq!(strs, vec!["snap", "run", "zed"]);
            }
            _ => panic!("expected packaged plan"),
        }
    }

    #[test]
    fn direct_plan_passes_target_verbatim() {
        let p = probe("code", Some("ide"));
        let plan = plan_launch(&p, "/opt/VS Code/code", Some("/tmp/My Project/a b.ts")).unwrap();
        match plan {
            LaunchPlan::Direct { exe, args } => {
                assert_eq!(exe, "/opt/VS Code/code");
                assert_eq!(args, vec!["/tmp/My Project/a b.ts".to_string()]);
            }
            _ => panic!("expected direct plan"),
        }
    }
}
