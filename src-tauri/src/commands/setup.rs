//! Framework CLI setup runner — executes scaffold/install commands off
//! the UI thread inside the target project directory.
//!
//! Commands run through the platform shell (`sh -c` / `cmd /C`) with
//! `stdin` closed and `CI=true`/`npm_config_yes=true` so interactive
//! CLI wizards never hang. stdout+stderr stream line-by-line (ANSI
//! stripped) on `veyn://generation-log`:
//! `{ jobId, stage, label, percent, command, logLine, logKind }`.
//!
//! Each job registers its child pid in `AppState::setup_jobs`; on Unix
//! the child is spawned into its own process group (`setpgid`) so
//! `cancel_project_setup` can kill the whole tree, not just the shell.

use crate::commands::editors::find_on_path;
use crate::error::AvenError;
use crate::state::AppState;
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, State};

const LOG_EVENT: &str = "veyn://generation-log";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupStepArg {
    pub label: String,
    pub command: String,
}

/// Shared cancel/kill handle for one running setup job.
pub struct SetupJob {
    /// Child pid (0 while between steps). Unix: process-group id too.
    pub pid: AtomicI32,
    pub cancelled: AtomicBool,
}

pub type SetupJobs = Arc<Mutex<std::collections::HashMap<String, Arc<SetupJob>>>>;

fn emit_log(
    app: &tauri::AppHandle,
    job_id: &str,
    label: &str,
    percent: u32,
    command: Option<&str>,
    log_line: Option<&str>,
    log_kind: &str,
) {
    let _ = app.emit(
        LOG_EVENT,
        json!({
            "jobId": job_id,
            "stage": "installing",
            "label": label,
            "percent": percent,
            "command": command,
            "logLine": log_line,
            "logKind": log_kind,
        }),
    );
}

/// Remove ANSI CSI/OSC escape sequences so log lines render as plain text.
fn strip_ansi(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == 0x1b {
            // CSI: ESC [ params final(0x40..=0x7e)
            if i + 1 < bytes.len() && bytes[i + 1] == b'[' {
                i += 2;
                while i < bytes.len() && !(0x40..=0x7e).contains(&bytes[i]) {
                    i += 1;
                }
                i += 1; // skip final byte
                continue;
            }
            // OSC: ESC ] ... BEL or ESC \
            if i + 1 < bytes.len() && bytes[i + 1] == b']' {
                i += 2;
                while i < bytes.len() {
                    if bytes[i] == 0x07 {
                        i += 1;
                        break;
                    }
                    if bytes[i] == 0x1b && i + 1 < bytes.len() && bytes[i + 1] == b'\\' {
                        i += 2;
                        break;
                    }
                    i += 1;
                }
                continue;
            }
            // Other single-char escapes (ESC c, ESC ( B, ...)
            i += 2;
            continue;
        }
        // Copy one UTF-8 char safely.
        let rest = &input[i..];
        let ch = rest.chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out.trim_end().to_string()
}

fn classify_line(line: &str) -> &'static str {
    let l = line.to_lowercase();
    if l.contains("npm error")
        || l.contains("err!")
        || l.contains("error:")
        || l.contains("error ")
        || l.contains("failed")
        || l.contains("exception")
        || l.contains("panic")
    {
        "error"
    } else if l.contains("build success")
        || l.contains("successfully")
        || l.contains("done in ")
        || l.contains("added ")
        || l.trim_end().ends_with('✓')
    {
        "success"
    } else {
        "output"
    }
}

/// First meaningful token of a shell command line — the binary to probe.
fn required_tool(command: &str) -> Option<String> {
    for tok in command.split_whitespace() {
        // Skip leading VAR=value env assignments.
        if tok.contains('=') && !tok.starts_with('/') && !tok.contains('/') {
            continue;
        }
        let t = tok.trim_matches(|c| c == '"' || c == '\'');
        if t.is_empty() {
            continue;
        }
        return Some(t.to_string());
    }
    None
}

fn tool_available(tool: &str) -> bool {
    if tool.contains('/') || tool.contains('\\') {
        return Path::new(tool).exists();
    }
    find_on_path(tool).is_some()
}

fn spawn_step(
    app: &tauri::AppHandle,
    job: &Arc<SetupJob>,
    job_id: &str,
    label: &str,
    percent: u32,
    command: &str,
    dir: &Path,
) -> Result<i32, AvenError> {
    // Probe the required binary before spawning — a missing tool should
    // produce a clean fallback, not a shell "command not found" trace.
    if let Some(tool) = required_tool(command) {
        if !tool_available(&tool) {
            emit_log(
                app,
                job_id,
                label,
                percent,
                Some(command),
                Some(&format!("Required tool '{tool}' was not found on PATH.")),
                "error",
            );
            return Err(AvenError::NotFound(format!(
                "required tool '{tool}' not found"
            )));
        }
    }

    emit_log(
        app,
        job_id,
        label,
        percent,
        Some(command),
        Some(command),
        "command",
    );

    let mut cmd = if cfg!(windows) {
        let mut c = Command::new("cmd");
        c.args(["/C", command]);
        c
    } else {
        let mut c = Command::new("sh");
        c.arg("-c").arg(command);
        c
    };
    cmd.current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("CI", "true")
        .env("npm_config_yes", "true")
        .env("TERM", "xterm-256color")
        .env("COLORTERM", "truecolor");

    // New process group on Unix so cancel can kill the whole tree
    // (npm/npx spawn grandchildren that would otherwise be orphaned).
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        unsafe {
            cmd.pre_exec(|| {
                libc::setpgid(0, 0);
                Ok(())
            });
        }
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| AvenError::Internal(format!("failed to spawn setup command: {e}")))?;

    job.pid.store(child.id() as i32, Ordering::SeqCst);

    // stdout + stderr → line stream → veyn://generation-log. Raw
    // read_line is fine here: CLI tools emit newline-terminated output
    // (unlike interactive shell prompts).
    if let Some(pipe) = child.stdout.take() {
        stream_lines(
            app.clone(),
            job_id.to_string(),
            label.to_string(),
            percent,
            pipe,
            false,
        );
    }
    if let Some(pipe) = child.stderr.take() {
        stream_lines(
            app.clone(),
            job_id.to_string(),
            label.to_string(),
            percent,
            pipe,
            true,
        );
    }

    // Poll so a cancel flag can interrupt wait() promptly.
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                job.pid.store(0, Ordering::SeqCst);
                return Ok(status.code().unwrap_or(-1));
            }
            Ok(None) => {
                if job.cancelled.load(Ordering::SeqCst) {
                    kill_child(&mut child);
                    job.pid.store(0, Ordering::SeqCst);
                    return Err(AvenError::Internal("setup cancelled".into()));
                }
                std::thread::sleep(Duration::from_millis(60));
            }
            Err(e) => {
                job.pid.store(0, Ordering::SeqCst);
                return Err(AvenError::Internal(format!("setup wait failed: {e}")));
            }
        }
    }
}

fn stream_lines<R: std::io::Read + Send + 'static>(
    app: tauri::AppHandle,
    job_id: String,
    label: String,
    percent: u32,
    pipe: R,
    is_err: bool,
) {
    std::thread::spawn(move || {
        let reader = BufReader::new(pipe);
        for line in reader.lines() {
            let Ok(raw) = line else { break };
            let text = strip_ansi(&raw);
            if text.is_empty() {
                continue;
            }
            let kind = if is_err {
                "error"
            } else {
                classify_line(&text)
            };
            emit_log(&app, &job_id, &label, percent, None, Some(&text), kind);
        }
    });
}

fn kill_child(child: &mut std::process::Child) {
    #[cfg(unix)]
    {
        // Child is a process-group leader (setpgid in pre_exec) — kill
        // the whole group so npm/npx grandchildren die too.
        let pid = child.id() as i32;
        unsafe {
            libc::kill(-pid, libc::SIGKILL);
        }
        let _ = child.kill();
    }
    #[cfg(windows)]
    {
        let _ = child.kill();
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = child.kill();
    }
}

#[tauri::command]
pub async fn run_project_setup(
    state: State<'_, AppState>,
    job_id: String,
    project_path: String,
    steps: Vec<SetupStepArg>,
) -> Result<Value, AvenError> {
    if job_id.is_empty() {
        return Err(AvenError::InvalidInput("job_id is required".into()));
    }
    if steps.is_empty() {
        return Err(AvenError::InvalidInput("no setup steps provided".into()));
    }
    let app = state.app_handle.clone();
    let jobs = state.setup_jobs.clone();
    let dir = PathBuf::from(&project_path);

    tauri::async_runtime::spawn_blocking(move || {
        std::fs::create_dir_all(&dir).map_err(|e| {
            AvenError::InvalidInput(format!("cannot create project directory: {e}"))
        })?;

        let job = Arc::new(SetupJob {
            pid: AtomicI32::new(0),
            cancelled: AtomicBool::new(false),
        });
        jobs.lock()
            .map_err(|_| AvenError::Internal("setup jobs poisoned".into()))?
            .insert(job_id.clone(), job.clone());

        let mut executed: Vec<String> = Vec::new();
        let total = steps.len() as u32;
        let mut outcome: Result<Value, AvenError> = Ok(json!({
            "ok": true,
            "executedCommands": [],
        }));

        for (i, step) in steps.iter().enumerate() {
            if job.cancelled.load(Ordering::SeqCst) {
                outcome = Ok(json!({
                    "ok": false,
                    "cancelled": true,
                    "executedCommands": executed.clone(),
                }));
                break;
            }
            let percent = 38 + (i as u32 * 34) / total.max(1);
            match spawn_step(
                &app,
                &job,
                &job_id,
                &step.label,
                percent,
                &step.command,
                &dir,
            ) {
                Ok(0) => {
                    executed.push(step.command.clone());
                    emit_log(
                        &app,
                        &job_id,
                        &step.label,
                        percent,
                        Some(&step.command),
                        Some(&format!("✓ {} (exit 0)", step.command)),
                        "success",
                    );
                }
                Ok(code) => {
                    emit_log(
                        &app,
                        &job_id,
                        &step.label,
                        percent,
                        Some(&step.command),
                        Some(&format!("✗ {} exited with code {code}", step.command)),
                        "error",
                    );
                    outcome = Ok(json!({
                        "ok": false,
                        "executedCommands": executed.clone(),
                        "failedCommand": step.command,
                        "error": format!("'{}' exited with code {code}", step.command),
                    }));
                    break;
                }
                Err(e) => {
                    let missing = matches!(e, AvenError::NotFound(_));
                    outcome = Ok(json!({
                        "ok": false,
                        "executedCommands": executed.clone(),
                        "missingTool": missing.then(|| required_tool(&step.command)).flatten(),
                        "error": e.to_string(),
                    }));
                    break;
                }
            }
        }

        jobs.lock().ok().map(|mut m| m.remove(&job_id));

        if let Ok(v) = &mut outcome {
            if v.get("ok").and_then(Value::as_bool) == Some(true) {
                if let Some(obj) = v.as_object_mut() {
                    obj.insert("executedCommands".to_string(), json!(executed));
                }
                emit_log(
                    &app,
                    &job_id,
                    "Setup complete",
                    72,
                    None,
                    Some("All setup commands finished successfully."),
                    "success",
                );
            }
        }
        outcome
    })
    .await
    .map_err(|e| AvenError::Internal(format!("run_project_setup join failed: {e}")))?
}

#[tauri::command]
pub async fn cancel_project_setup(
    state: State<'_, AppState>,
    job_id: String,
) -> Result<(), AvenError> {
    let jobs = state.setup_jobs.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let job = jobs
            .lock()
            .map_err(|_| AvenError::Internal("setup jobs poisoned".into()))?
            .get(&job_id)
            .cloned();
        if let Some(job) = job {
            job.cancelled.store(true, Ordering::SeqCst);
            let pid = job.pid.load(Ordering::SeqCst);
            if pid > 0 {
                kill_pid(pid);
            }
        }
        Ok(())
    })
    .await
    .map_err(|e| AvenError::Internal(format!("cancel_project_setup join failed: {e}")))?
}

fn kill_pid(pid: i32) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-pid, libc::SIGKILL);
        libc::kill(pid, libc::SIGKILL);
    }
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}
