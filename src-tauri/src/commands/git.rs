//! Git commands backed by the real `git` CLI.
//!
//! Using the CLI (instead of libgit2) means the user's SSH agent, GPG
//! signing, credential helpers, and `.gitconfig` all work exactly as
//! they do in their terminal. Every command runs inside `spawn_blocking`
//! with a bounded timeout; large outputs (diffs, blob contents) are
//! capped so lockfiles can't freeze the UI.

use crate::commands::fs::run_fs;
use crate::error::AvenError;
use crate::fsops;
use serde_json::{json, Value};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::State;

use crate::state::AppState;

const GIT_TIMEOUT: Duration = Duration::from_secs(20);
const GIT_TIMEOUT_LONG: Duration = Duration::from_secs(45);
const MAX_DIFF_BYTES: usize = 512 * 1024;
const MAX_BLOB_BYTES: u64 = 256 * 1024;
/// Total blob reads per status call — keeps huge repos responsive.
const MAX_STATUS_BLOBS: usize = 40;
/// Commit files that get full contents per commit.
const MAX_COMMIT_FILE_CONTENTS: usize = 3;

// ── git runner ─────────────────────────────────────────────────────────

/// Run `git -C <cwd> <args>` with prompts disabled and a hard timeout.
/// Returns `(stdout, stderr, exit_code)`; non-zero exits are NOT errors —
/// callers inspect stderr for friendly messages.
fn run_git(
    cwd: &Path,
    args: &[&str],
    timeout: Duration,
) -> Result<(Vec<u8>, Vec<u8>, i32), AvenError> {
    let mut child = Command::new("git")
        .arg("-C")
        .arg(cwd)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                AvenError::NotFound(
                    "git is not installed or not on PATH — install Git to use version control"
                        .into(),
                )
            } else {
                AvenError::Internal(format!("failed to run git: {e}"))
            }
        })?;

    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let mut out = Vec::new();
                let mut err = Vec::new();
                if let Some(mut s) = child.stdout.take() {
                    let _ = s.read_to_end(&mut out);
                }
                if let Some(mut s) = child.stderr.take() {
                    let _ = s.read_to_end(&mut err);
                }
                return Ok((out, err, status.code().unwrap_or(-1)));
            }
            Ok(None) => {
                if Instant::now() > deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(AvenError::Internal(format!(
                        "git {} timed out after {}s",
                        args.first().copied().unwrap_or(""),
                        timeout.as_secs()
                    )));
                }
                std::thread::sleep(Duration::from_millis(15));
            }
            Err(e) => return Err(AvenError::Internal(format!("git wait failed: {e}"))),
        }
    }
}

/// Convenience: run git, require exit 0, return trimmed stdout text.
fn git_ok(cwd: &Path, args: &[&str], timeout: Duration) -> Result<String, AvenError> {
    let (out, err, code) = run_git(cwd, args, timeout)?;
    if code != 0 {
        return Err(git_failure(&err));
    }
    Ok(String::from_utf8_lossy(&out).to_string())
}

/// Turn git stderr into a user-friendly `AvenError`.
fn git_failure(stderr: &[u8]) -> AvenError {
    let msg = String::from_utf8_lossy(stderr).trim().to_string();
    let first = msg.lines().next().unwrap_or("git command failed");
    if msg.contains("Please tell me who you are")
        || msg.contains("user.name") && msg.contains("user.email")
    {
        return AvenError::InvalidInput(
            "Git author identity is not configured — set user.name and user.email in your git config".into(),
        );
    }
    if msg.contains("not a git repository") {
        return AvenError::InvalidInput("not a git repository".into());
    }
    if msg.contains("nothing to commit") {
        return AvenError::InvalidInput(
            "nothing to commit — stage changes or write a message".into(),
        );
    }
    if msg.contains("empty ident") || msg.contains("empty ident name") {
        return AvenError::InvalidInput(
            "Git author identity is not configured — set user.name and user.email in your git config".into(),
        );
    }
    AvenError::Internal(if first.is_empty() {
        "git command failed".into()
    } else {
        first.chars().take(400).collect()
    })
}

fn is_repo(cwd: &Path) -> bool {
    run_git(cwd, &["rev-parse", "--is-inside-work-tree"], GIT_TIMEOUT)
        .map(|(_, _, code)| code == 0)
        .unwrap_or(false)
}

fn repo_root(cwd: &Path) -> PathBuf {
    git_ok(cwd, &["rev-parse", "--show-toplevel"], GIT_TIMEOUT)
        .map(|s| PathBuf::from(s.trim()))
        .unwrap_or_else(|_| cwd.to_path_buf())
}

// ── status parsing ─────────────────────────────────────────────────────

/// Parse `git status --porcelain=v1 -z` output into change entries.
/// Format per entry: `XY <path>\0`; renames/copies add a second NUL field
/// (with `-z` the order is `to` then `from`).
fn parse_porcelain(data: &[u8]) -> Vec<(String, String, bool)> {
    // (path, status_letter, staged)
    let mut out = Vec::new();
    let mut fields = data.split(|b| *b == 0).filter(|f| !f.is_empty());
    while let Some(field) = fields.next() {
        if field.len() < 4 {
            continue;
        }
        let x = field[0] as char;
        let y = field[1] as char;
        let path = String::from_utf8_lossy(&field[3..]).to_string();
        let is_rename = x == 'R' || x == 'C' || y == 'R' || y == 'C';
        let old = if is_rename { fields.next() } else { None };
        if x == '?' && y == '?' {
            out.push((path, "added".into(), false));
            continue;
        }
        // Staged side (X).
        if !matches!(x, ' ' | '?') {
            let letter = match x {
                'D' => "deleted",
                'A' => "added",
                'R' | 'C' => "added",
                _ => "modified",
            };
            out.push((path.clone(), letter.into(), true));
            // Rename/copy: the old path shows up as a deletion.
            if let Some(old_field) = old {
                let old_path = String::from_utf8_lossy(old_field).to_string();
                if !old_path.is_empty() && old_path != path {
                    out.push((old_path, "deleted".into(), true));
                }
            }
        }
        // Worktree side (Y).
        if !matches!(y, ' ' | '?') {
            let letter = match y {
                'D' => "deleted",
                'A' => "added",
                _ => "modified",
            };
            out.push((path, letter.into(), false));
        }
    }
    // Merge entries that share a path+staged flag are already unique;
    // collapse exact duplicates just in case.
    out.sort_by(|a, b| a.0.cmp(&b.0).then(a.2.cmp(&b.2)));
    out.dedup_by(|a, b| a.0 == b.0 && a.1 == b.1 && a.2 == b.2);
    out
}

// ── blob / file contents (bounded) ─────────────────────────────────────

/// `git show <rev>:<path>` as text, capped; `None` when missing/binary/huge.
fn git_blob_text(cwd: &Path, rev: &str, rel: &str) -> Option<String> {
    let spec = format!("{rev}:{rel}");
    // Cheap size check first so we never buffer a giant blob.
    if let Ok(size_s) = git_ok(cwd, &["cat-file", "-s", &spec], GIT_TIMEOUT) {
        if size_s.trim().parse::<u64>().unwrap_or(u64::MAX) > MAX_BLOB_BYTES {
            return None;
        }
    } else {
        return None;
    }
    let (out, _, code) = run_git(cwd, &["show", &spec], GIT_TIMEOUT).ok()?;
    if code != 0 {
        return None;
    }
    let sniff = &out[..out.len().min(8192)];
    if sniff.contains(&0) {
        return None;
    }
    String::from_utf8(out).ok()
}

/// Worktree file contents capped + binary-safe → `Some("")` for missing.
fn worktree_text(root: &Path, rel: &str) -> String {
    let path = root.join(rel);
    match fsops::read_text_file(&path, MAX_BLOB_BYTES) {
        Ok(r) => r.content,
        Err(_) => String::new(),
    }
}

fn head_text(cwd: &Path, rel: &str) -> String {
    git_blob_text(cwd, "HEAD", rel).unwrap_or_default()
}

// ── commits ────────────────────────────────────────────────────────────

fn parse_log(stdout: &str) -> Vec<Value> {
    stdout
        .lines()
        .filter(|l| !l.trim().is_empty())
        .filter_map(|line| {
            let mut parts = line.split('\u{1f}');
            let hash = parts.next()?.trim().to_string();
            let author = parts.next().unwrap_or("").to_string();
            let date = parts.next().unwrap_or("").to_string();
            let message = parts.next().unwrap_or("").to_string();
            if hash.is_empty() {
                return None;
            }
            Some(json!({
                "hash": hash,
                "message": message,
                "author": author,
                "createdAt": date,
                "filesChanged": 0,
                "files": [],
            }))
        })
        .collect()
}

/// `git show --name-status --format= <hash>` → file entries.
fn commit_files(cwd: &Path, hash: &str) -> Vec<Value> {
    let Ok(out) = git_ok(
        cwd,
        &["show", "--name-status", "--format=", "--no-renames", hash],
        GIT_TIMEOUT,
    ) else {
        return Vec::new();
    };
    let mut files = Vec::new();
    for line in out.lines() {
        let mut parts = line.split('\t');
        let Some(tag) = parts.next() else { continue };
        let letter = tag.chars().next().unwrap_or('M');
        let status = match letter {
            'D' => "deleted",
            'A' => "added",
            _ => "modified",
        };
        // With --no-renames every entry is `STATUS\tpath`.
        let Some(path) = parts.next() else { continue };
        files.push(json!({
            "path": path,
            "status": status,
            "previousContent": "",
            "currentContent": "",
        }));
        if files.len() >= 50 {
            break;
        }
    }
    files
}

fn load_commits(cwd: &Path, limit: usize) -> Result<Vec<Value>, AvenError> {
    let n = limit.clamp(1, 100);
    let log = git_ok(
        cwd,
        &[
            "log",
            "--pretty=format:%H\u{1f}%an\u{1f}%aI\u{1f}%s",
            "-n",
            &n.to_string(),
        ],
        GIT_TIMEOUT_LONG,
    )?;
    let mut commits = parse_log(&log);
    // Attach changed files; fill contents for the first few files of
    // each commit so the commit-diff view works without N more round trips.
    let mut blob_budget = MAX_STATUS_BLOBS;
    for c in &mut commits {
        let hash = c["hash"].as_str().unwrap_or("").to_string();
        let mut files = commit_files(cwd, &hash);
        let parent_ok = run_git(
            cwd,
            &["rev-parse", "--verify", &format!("{hash}^")],
            GIT_TIMEOUT,
        )
        .map(|(_, _, code)| code == 0)
        .unwrap_or(false);
        for f in files.iter_mut().take(MAX_COMMIT_FILE_CONTENTS) {
            if blob_budget == 0 {
                break;
            }
            let path = f["path"].as_str().unwrap_or("").to_string();
            if parent_ok {
                blob_budget = blob_budget.saturating_sub(1);
                f["previousContent"] =
                    json!(git_blob_text(cwd, &format!("{hash}^"), &path).unwrap_or_default());
            }
            blob_budget = blob_budget.saturating_sub(1);
            f["currentContent"] = json!(git_blob_text(cwd, &hash, &path).unwrap_or_default());
        }
        c["filesChanged"] = json!(files.len());
        c["files"] = json!(files);
    }
    Ok(commits)
}

// ── GitState assembly ──────────────────────────────────────────────────

fn build_state(cwd: &Path) -> Result<Value, AvenError> {
    let root = repo_root(cwd);

    let branch = git_ok(
        &root,
        &["symbolic-ref", "--short", "-q", "HEAD"],
        GIT_TIMEOUT,
    )
    .map(|s| s.trim().to_string())
    .ok()
    .filter(|s| !s.is_empty())
    .or_else(|| {
        git_ok(&root, &["rev-parse", "--short", "HEAD"], GIT_TIMEOUT)
            .ok()
            .map(|s| format!("(detached {})", s.trim()))
    })
    .unwrap_or_else(|| "main".into());

    // ahead/behind vs upstream (best effort)
    let (ahead, behind) = git_ok(
        &root,
        &["rev-list", "--left-right", "--count", "HEAD...@{upstream}"],
        GIT_TIMEOUT,
    )
    .ok()
    .and_then(|s| {
        let mut it = s.split_whitespace();
        Some((
            it.next()?.parse::<u32>().ok()?,
            it.next()?.parse::<u32>().ok()?,
        ))
    })
    .unwrap_or((0, 0));

    let porcelain = run_git(
        &root,
        &["status", "--porcelain=v1", "-z", "--untracked-files=all"],
        GIT_TIMEOUT_LONG,
    )?;
    if porcelain.2 != 0 {
        return Err(git_failure(&porcelain.1));
    }

    let mut blob_budget = MAX_STATUS_BLOBS;
    let mut changes = Vec::new();
    // parse_porcelain may emit two entries for a path (staged + unstaged);
    // attach contents to each.
    for (path, status, staged) in parse_porcelain(&porcelain.0) {
        let normalized = fsops::normalize_relative(&path).unwrap_or(path.clone());
        let mut prev = String::new();
        let mut cur = String::new();
        if blob_budget > 0 {
            prev = head_text(&root, &normalized);
            blob_budget = blob_budget.saturating_sub(1);
        }
        if blob_budget > 0 {
            cur = worktree_text(&root, &normalized);
            blob_budget = blob_budget.saturating_sub(1);
        }
        changes.push(json!({
            "path": normalized,
            "status": status,
            "staged": staged,
            "previousContent": prev,
            "currentContent": cur,
        }));
    }

    let branches_raw = git_ok(
        &root,
        &["branch", "--format=%(refname:short)%09%(HEAD)"],
        GIT_TIMEOUT,
    )
    .unwrap_or_default();
    let branches: Vec<String> = branches_raw
        .lines()
        .filter_map(|l| {
            let name = l.split('\t').next()?.trim().to_string();
            if name.is_empty() {
                None
            } else {
                Some(name)
            }
        })
        .collect();

    let commits = load_commits(&root, 30).unwrap_or_default();

    Ok(json!({
        "isRepo": true,
        "initialized": true,
        "branch": branch,
        "ahead": ahead,
        "behind": behind,
        "branches": branches,
        "changes": changes,
        "commits": commits,
        "lastCommittedSnapshot": {},
    }))
}

fn not_repo_state() -> Value {
    json!({
        "isRepo": false,
        "initialized": false,
        "branch": "",
        "ahead": 0,
        "behind": 0,
        "branches": [],
        "changes": [],
        "commits": [],
        "lastCommittedSnapshot": {},
    })
}

// ── commands ───────────────────────────────────────────────────────────

async fn with_repo<F>(project_path: String, f: F) -> Result<Value, AvenError>
where
    F: FnOnce(&Path) -> Result<Value, AvenError> + Send + 'static,
{
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !dir.is_dir() {
            return Err(AvenError::InvalidInput(format!(
                "project path is not a directory: {}",
                dir.display()
            )));
        }
        if !is_repo(&dir) {
            return Ok(not_repo_state());
        }
        f(&dir)
    })
    .await
}

#[tauri::command]
pub async fn git_status(
    _state: State<'_, AppState>,
    project_path: String,
) -> Result<Value, AvenError> {
    with_repo(project_path, build_state).await
}

#[tauri::command]
pub async fn git_init(
    _state: State<'_, AppState>,
    project_path: String,
) -> Result<Value, AvenError> {
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if is_repo(&dir) {
            return build_state(&dir);
        }
        git_ok(&dir, &["init", "-b", "main"], GIT_TIMEOUT)
            .or_else(|_| git_ok(&dir, &["init"], GIT_TIMEOUT))?;
        build_state(&dir)
    })
    .await
}

#[tauri::command]
pub async fn git_stage(
    _state: State<'_, AppState>,
    project_path: String,
    paths: Vec<String>,
) -> Result<Value, AvenError> {
    stage_paths(project_path, paths, false).await
}

#[tauri::command]
pub async fn git_unstage(
    _state: State<'_, AppState>,
    project_path: String,
    paths: Vec<String>,
) -> Result<Value, AvenError> {
    stage_paths(project_path, paths, true).await
}

async fn stage_paths(
    project_path: String,
    paths: Vec<String>,
    unstage: bool,
) -> Result<Value, AvenError> {
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !is_repo(&dir) {
            return Ok(not_repo_state());
        }
        let mut normalized = Vec::new();
        for p in &paths {
            normalized.push(fsops::normalize_relative(p)?);
        }
        if normalized.is_empty() {
            return build_state(&dir);
        }
        let mut args: Vec<&str> = vec![if unstage { "restore" } else { "add" }, "--"];
        if unstage {
            // `git restore --staged -- <paths>`
            args = vec!["restore", "--staged", "--"];
        }
        let refs: Vec<&str> = normalized.iter().map(|s| s.as_str()).collect();
        let mut full: Vec<&str> = args.clone();
        full.extend(refs.iter().copied());
        git_ok(&dir, &full, GIT_TIMEOUT)?;
        build_state(&dir)
    })
    .await
}

#[tauri::command]
pub async fn git_stage_all(
    _state: State<'_, AppState>,
    project_path: String,
) -> Result<Value, AvenError> {
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !is_repo(&dir) {
            return Ok(not_repo_state());
        }
        git_ok(&dir, &["add", "-A"], GIT_TIMEOUT_LONG)?;
        build_state(&dir)
    })
    .await
}

#[tauri::command]
pub async fn git_unstage_all(
    _state: State<'_, AppState>,
    project_path: String,
) -> Result<Value, AvenError> {
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !is_repo(&dir) {
            return Ok(not_repo_state());
        }
        // Unstage everything but keep worktree changes. `git reset` with
        // no args does exactly that; on a repo with no commits yet it
        // still succeeds (unstages into the empty index).
        let (_, err, code) = run_git(&dir, &["reset", "-q"], GIT_TIMEOUT)?;
        if code != 0 {
            // Fresh repo with no HEAD: `git rm --cached -r .` fallback.
            git_ok(&dir, &["rm", "--cached", "-r", "-q", "."], GIT_TIMEOUT)
                .map_err(|_| git_failure(&err))?;
        }
        build_state(&dir)
    })
    .await
}

#[tauri::command]
pub async fn git_commit(
    _state: State<'_, AppState>,
    project_path: String,
    message: String,
) -> Result<Value, AvenError> {
    let msg = message.trim().to_string();
    if msg.is_empty() {
        return Err(AvenError::InvalidInput("commit message is required".into()));
    }
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !is_repo(&dir) {
            return Ok(not_repo_state());
        }
        git_ok(&dir, &["commit", "-m", &msg], GIT_TIMEOUT_LONG)?;
        build_state(&dir)
    })
    .await
}

#[tauri::command]
pub async fn git_branches(
    _state: State<'_, AppState>,
    project_path: String,
) -> Result<Value, AvenError> {
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !is_repo(&dir) {
            return Ok(json!({ "isRepo": false, "branches": [], "current": "" }));
        }
        let root = repo_root(&dir);
        let current = git_ok(
            &root,
            &["symbolic-ref", "--short", "-q", "HEAD"],
            GIT_TIMEOUT,
        )
        .map(|s| s.trim().to_string())
        .unwrap_or_default();
        let raw = git_ok(&root, &["branch", "--format=%(refname:short)"], GIT_TIMEOUT)?;
        let branches: Vec<String> = raw
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        Ok(json!({ "isRepo": true, "branches": branches, "current": current }))
    })
    .await
}

#[tauri::command]
pub async fn git_switch_branch(
    _state: State<'_, AppState>,
    project_path: String,
    branch: String,
) -> Result<Value, AvenError> {
    let branch = branch.trim().to_string();
    if branch.is_empty() {
        return Err(AvenError::InvalidInput("branch name is required".into()));
    }
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !is_repo(&dir) {
            return Ok(not_repo_state());
        }
        git_ok(&dir, &["switch", &branch], GIT_TIMEOUT_LONG)?;
        build_state(&dir)
    })
    .await
}

#[tauri::command]
pub async fn git_create_branch(
    _state: State<'_, AppState>,
    project_path: String,
    name: String,
) -> Result<Value, AvenError> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err(AvenError::InvalidInput("branch name is required".into()));
    }
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !is_repo(&dir) {
            return Ok(not_repo_state());
        }
        // `git switch -c` creates AND checks out — matches the UI flow
        // where creating a branch immediately selects it.
        git_ok(&dir, &["switch", "-c", &name], GIT_TIMEOUT_LONG)?;
        build_state(&dir)
    })
    .await
}

#[tauri::command]
pub async fn git_log(
    _state: State<'_, AppState>,
    project_path: String,
    limit: Option<usize>,
) -> Result<Value, AvenError> {
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !is_repo(&dir) {
            return Ok(json!({ "isRepo": false, "commits": [] }));
        }
        let root = repo_root(&dir);
        let commits = load_commits(&root, limit.unwrap_or(30))?;
        Ok(json!({ "isRepo": true, "commits": commits }))
    })
    .await
}

#[tauri::command]
pub async fn git_diff(
    _state: State<'_, AppState>,
    project_path: String,
    file_path: Option<String>,
    commit_hash: Option<String>,
) -> Result<Value, AvenError> {
    run_fs(move || {
        let dir = fsops::canonical_existing(&PathBuf::from(&project_path))?;
        if !is_repo(&dir) {
            return Ok(json!({ "isRepo": false, "diff": "", "truncated": false }));
        }
        let root = repo_root(&dir);
        let mut git_args: Vec<String> = Vec::new();
        if let Some(hash) = commit_hash
            .as_deref()
            .map(str::trim)
            .filter(|h| !h.is_empty())
        {
            // `git show --format=` prints just the patch for the commit.
            git_args.push("show".into());
            git_args.push("--format=".into());
            git_args.push(hash.to_string());
        } else {
            // `git diff HEAD` covers staged + unstaged tracked changes.
            git_args.push("diff".into());
            git_args.push("HEAD".into());
        }
        git_args.push("--".into());
        if let Some(fp) = file_path
            .as_deref()
            .map(str::trim)
            .filter(|p| !p.is_empty())
        {
            git_args.push(fsops::normalize_relative(fp)?);
        }
        let arg_refs: Vec<&str> = git_args.iter().map(|s| s.as_str()).collect();
        let (out, err, code) = run_git(&root, &arg_refs, GIT_TIMEOUT_LONG)?;
        if code != 0 {
            return Err(git_failure(&err));
        }
        let truncated = out.len() > MAX_DIFF_BYTES;
        let slice = &out[..out.len().min(MAX_DIFF_BYTES)];
        Ok(json!({
            "isRepo": true,
            "diff": String::from_utf8_lossy(slice).to_string(),
            "truncated": truncated,
        }))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// Create a real git repo in a tempdir with one commit.
    fn make_repo() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        assert!(run_git(root, &["init", "-b", "main"], GIT_TIMEOUT).is_ok());
        // Local identity so commits work without global gitconfig.
        let _ = run_git(
            root,
            &["config", "user.email", "test@veyn.dev"],
            GIT_TIMEOUT,
        );
        let _ = run_git(root, &["config", "user.name", "Aven Test"], GIT_TIMEOUT);
        fs::write(root.join("hello.txt"), "hello\n").unwrap();
        assert!(run_git(root, &["add", "-A"], GIT_TIMEOUT).is_ok());
        assert!(run_git(root, &["commit", "-m", "initial"], GIT_TIMEOUT).is_ok());
        dir
    }

    #[test]
    fn porcelain_parses_modified_untracked_and_rename() {
        // " M file.txt\0?? new.txt\0R  new-name.txt\0old-name.txt\0"
        let raw = b" M file.txt\0?? new.txt\0R  new-name.txt\0old-name.txt\0";
        let entries = parse_porcelain(raw);
        assert!(entries.contains(&("file.txt".into(), "modified".into(), false)));
        assert!(entries.contains(&("new.txt".into(), "added".into(), false)));
        assert!(entries.contains(&("new-name.txt".into(), "added".into(), true)));
        assert!(entries.contains(&("old-name.txt".into(), "deleted".into(), true)));
    }

    #[test]
    fn status_reports_repo_branch_changes_and_commits() {
        let dir = make_repo();
        let root = dir.path();
        assert!(is_repo(root));

        let state = build_state(root).unwrap();
        assert_eq!(state["isRepo"], json!(true));
        assert_eq!(state["branch"], json!("main"));
        assert_eq!(state["commits"].as_array().unwrap().len(), 1);
        assert_eq!(state["changes"].as_array().unwrap().len(), 0);

        // Modify + add untracked → two unstaged changes with contents.
        fs::write(root.join("hello.txt"), "hello world\n").unwrap();
        fs::write(root.join("fresh.txt"), "brand new\n").unwrap();
        let state = build_state(root).unwrap();
        let changes = state["changes"].as_array().unwrap();
        assert_eq!(changes.len(), 2);
        let modified = changes.iter().find(|c| c["path"] == "hello.txt").unwrap();
        assert_eq!(modified["status"], json!("modified"));
        assert_eq!(modified["staged"], json!(false));
        assert_eq!(modified["previousContent"], json!("hello\n"));
        assert_eq!(modified["currentContent"], json!("hello world\n"));
        let added = changes.iter().find(|c| c["path"] == "fresh.txt").unwrap();
        assert_eq!(added["status"], json!("added"));
        assert_eq!(added["previousContent"], json!(""));
    }

    #[test]
    fn status_marks_staged_entries() {
        let dir = make_repo();
        let root = dir.path();
        fs::write(root.join("hello.txt"), "staged content\n").unwrap();
        assert!(run_git(root, &["add", "hello.txt"], GIT_TIMEOUT).is_ok());
        let state = build_state(root).unwrap();
        let changes = state["changes"].as_array().unwrap();
        let staged = changes.iter().find(|c| c["path"] == "hello.txt").unwrap();
        assert_eq!(staged["staged"], json!(true));
    }

    #[test]
    fn non_repo_dir_is_detected() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!is_repo(dir.path()));
        // build_state assumes a repo (all commands guard with is_repo
        // first) and surfaces a clean error rather than panicking.
        assert!(build_state(dir.path()).is_err());
    }

    #[test]
    fn commit_flow_end_to_end() {
        let dir = make_repo();
        let root = dir.path();
        fs::write(root.join("second.txt"), "second\n").unwrap();
        assert!(run_git(root, &["add", "-A"], GIT_TIMEOUT).is_ok());
        assert!(run_git(root, &["commit", "-m", "second"], GIT_TIMEOUT).is_ok());
        let commits = load_commits(root, 10).unwrap();
        assert_eq!(commits.len(), 2);
        assert_eq!(commits[0]["message"], json!("second"));
        let files = commits[0]["files"].as_array().unwrap();
        assert!(files.iter().any(|f| f["path"] == "second.txt"));
        // First file got real contents.
        let sf = files.iter().find(|f| f["path"] == "second.txt").unwrap();
        assert_eq!(sf["currentContent"], json!("second\n"));
    }

    #[test]
    fn diff_is_bounded_and_scoped() {
        let dir = make_repo();
        let root = dir.path();
        fs::write(root.join("hello.txt"), "changed\n").unwrap();
        let diff = git_ok(root, &["diff", "HEAD", "--", "hello.txt"], GIT_TIMEOUT).unwrap();
        assert!(diff.contains("+changed"));
    }
}
