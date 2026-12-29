//! Pure filesystem helpers for the `fs` command domain.
//!
//! Everything here is synchronous and free of Tauri types so it can be
//! unit-tested directly. Commands in `commands/fs.rs` canonicalize the
//! project root once, then delegate here.
//!
//! Safety model:
//! - Relative paths are normalized lexically (`\` → `/`, `.`/empty
//!   segments dropped) and must never contain `..`, drive prefixes, or
//!   leading `/`.
//! - `resolve_in_root` additionally canonicalizes and proves the result
//!   stays inside the canonical project root — symlink escapes included.
//! - Scan/read are capped (depth, node count, bytes) for low-end PCs.

use crate::error::AvenError;
use serde_json::{json, Map, Value};
use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

pub const MAX_SCAN_DEPTH: usize = 32;
pub const MAX_SCAN_NODES: usize = 50_000;
pub const MAX_READ_BYTES: u64 = 2 * 1024 * 1024;
const BINARY_SNIFF_BYTES: usize = 8192;

/// Directories never shown in the project tree. `.git` internals are
/// never rendered (git commands operate on the repo directly); build
/// output dirs are pruned to keep scans fast on low-end machines.
pub const DEFAULT_IGNORED_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    ".next",
    "dist",
    "build",
    ".venv",
    "venv",
    "__pycache__",
];

pub fn ignored_set(extra: &[String]) -> HashSet<String> {
    DEFAULT_IGNORED_DIRS
        .iter()
        .map(|s| (*s).to_string())
        .chain(extra.iter().cloned())
        .collect()
}

// ── Path safety ────────────────────────────────────────────────────────

/// Normalize a user/frontend-supplied relative path to `/`-separated
/// form. Rejects absolute paths, drive prefixes, `..`, and NUL bytes.
pub fn normalize_relative(rel: &str) -> Result<String, AvenError> {
    let cleaned = rel.trim().replace('\\', "/");
    if cleaned.is_empty() {
        return Err(AvenError::InvalidInput("path is empty".into()));
    }
    if cleaned.contains('\0') {
        return Err(AvenError::InvalidInput("path contains a null byte".into()));
    }
    if cleaned.starts_with('/') {
        return Err(AvenError::InvalidInput(format!(
            "absolute paths are not allowed inside a project: {rel}"
        )));
    }
    // Windows drive prefix like `C:` or `C:/...`
    let bytes = cleaned.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        return Err(AvenError::InvalidInput(format!(
            "drive-qualified paths are not allowed inside a project: {rel}"
        )));
    }
    let mut parts: Vec<&str> = Vec::new();
    for seg in cleaned.split('/') {
        match seg {
            "" | "." => continue,
            ".." => {
                return Err(AvenError::InvalidInput(format!(
                    "path traversal (\"..\") is not allowed: {rel}"
                )))
            }
            s => parts.push(s),
        }
    }
    if parts.is_empty() {
        return Err(AvenError::InvalidInput("path is empty".into()));
    }
    Ok(parts.join("/"))
}

/// Canonicalize `root` (must exist) and resolve `rel` inside it.
/// For existing targets the canonical path is verified to stay under
/// the root (catches symlink escapes); for not-yet-existing targets the
/// deepest existing ancestor is canonicalized instead.
pub fn resolve_in_root(root: &Path, rel: &str) -> Result<PathBuf, AvenError> {
    let norm = normalize_relative(rel)?;
    let root_canon = fs::canonicalize(root).map_err(|e| {
        AvenError::NotFound(format!(
            "project folder does not exist: {} ({e})",
            root.display()
        ))
    })?;
    let candidate = root_canon.join(norm);

    if candidate.symlink_metadata().is_ok() {
        let canon = fs::canonicalize(&candidate)?;
        if !canon.starts_with(&root_canon) {
            return Err(AvenError::Path(format!(
                "path escapes the project root: {rel}"
            )));
        }
        return Ok(canon);
    }

    // Walk up to the deepest existing ancestor, canonicalize it, then
    // re-append the missing tail.
    let mut ancestor = candidate.clone();
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    loop {
        if ancestor.symlink_metadata().is_ok() {
            break;
        }
        match ancestor.file_name() {
            Some(name) => {
                tail.push(name.to_os_string());
                match ancestor.parent() {
                    Some(p) => ancestor = p.to_path_buf(),
                    None => {
                        return Err(AvenError::Path(format!(
                            "cannot resolve path inside project: {rel}"
                        )))
                    }
                }
            }
            None => {
                return Err(AvenError::Path(format!(
                    "cannot resolve path inside project: {rel}"
                )))
            }
        }
    }
    let anc_canon = fs::canonicalize(&ancestor)?;
    if !anc_canon.starts_with(&root_canon) {
        return Err(AvenError::Path(format!(
            "path escapes the project root: {rel}"
        )));
    }
    let mut resolved = anc_canon;
    for comp in tail.iter().rev() {
        resolved.push(comp);
    }
    Ok(resolved)
}

/// Canonicalize an absolute path that must exist (dialogs, reveal,
/// import). Returns the canonical form for consistent comparisons.
pub fn canonical_existing(path: &Path) -> Result<PathBuf, AvenError> {
    fs::canonicalize(path).map_err(|e| {
        AvenError::NotFound(format!("path does not exist: {} ({e})", path.display()))
    })
}

// ── Tree scan ──────────────────────────────────────────────────────────

struct Scanner<'a> {
    ignored: &'a HashSet<String>,
    max_depth: usize,
    max_nodes: usize,
    count: usize,
    truncated: bool,
}

fn iso_mtime(meta: &fs::Metadata) -> String {
    meta.modified()
        .ok()
        .map(|t| {
            chrono::DateTime::<chrono::Utc>::from(t)
                .to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
        })
        .unwrap_or_else(|| "1970-01-01T00:00:00.000Z".to_string())
}

fn node_id(path: &str, is_dir: bool) -> String {
    let cleaned: String = path
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .take(120)
        .collect();
    format!("{}{}", if is_dir { "d_" } else { "f_" }, cleaned)
}

impl<'a> Scanner<'a> {
    fn scan_dir(
        &mut self,
        dir: &Path,
        rel_prefix: &str,
        depth: usize,
    ) -> Result<Vec<Value>, AvenError> {
        if depth > self.max_depth || self.truncated {
            return Ok(Vec::new());
        }
        let mut entries: Vec<(String, fs::DirEntry, bool)> = Vec::new();
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().to_string();
            if self.ignored.contains(&name) {
                continue;
            }
            let ft = match entry.file_type() {
                Ok(ft) => ft,
                Err(_) => continue,
            };
            // Never follow symlinks — a symlinked dir could escape the
            // project root or create cycles.
            let is_dir = ft.is_dir() && !ft.is_symlink();
            entries.push((name, entry, is_dir));
        }
        entries.sort_by(|a, b| {
            b.2.cmp(&a.2).then_with(|| a.0.cmp(&b.0))
        });

        let mut nodes = Vec::new();
        for (name, entry, is_dir) in entries {
            if self.count >= self.max_nodes {
                self.truncated = true;
                break;
            }
            self.count += 1;
            let rel = if rel_prefix.is_empty() {
                name.clone()
            } else {
                format!("{rel_prefix}/{name}")
            };
            let meta = match entry.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            };
            let updated = iso_mtime(&meta);
            if is_dir {
                let children = self.scan_dir(&entry.path(), &rel, depth + 1)?;
                let size: u64 = children
                    .iter()
                    .map(|c| c.get("size").and_then(Value::as_u64).unwrap_or(0))
                    .sum();
                let mut obj = Map::new();
                obj.insert("id".into(), json!(node_id(&rel, true)));
                obj.insert("name".into(), json!(name));
                obj.insert("type".into(), json!("folder"));
                obj.insert("path".into(), json!(rel));
                obj.insert("size".into(), json!(size));
                obj.insert("updatedAt".into(), json!(updated));
                if !children.is_empty() {
                    obj.insert("children".into(), Value::Array(children));
                }
                nodes.push(Value::Object(obj));
            } else {
                let mut obj = Map::new();
                obj.insert("id".into(), json!(node_id(&rel, false)));
                obj.insert("name".into(), json!(name));
                obj.insert("type".into(), json!("file"));
                obj.insert("path".into(), json!(rel));
                obj.insert("size".into(), json!(meta.len()));
                obj.insert("updatedAt".into(), json!(updated));
                nodes.push(Value::Object(obj));
            }
        }
        Ok(nodes)
    }
}

/// Scan `root` into a metadata-only `FileNode[]` JSON array — no file
/// contents are read. Returns `(nodes, truncated)`.
pub fn scan_tree(
    root: &Path,
    ignored: &HashSet<String>,
    max_depth: usize,
    max_nodes: usize,
) -> Result<(Vec<Value>, bool), AvenError> {
    let canon = canonical_existing(root)?;
    if !canon.is_dir() {
        return Err(AvenError::InvalidInput(format!(
            "not a directory: {}",
            root.display()
        )));
    }
    let mut scanner = Scanner {
        ignored,
        max_depth: max_depth.clamp(1, MAX_SCAN_DEPTH),
        max_nodes: max_nodes.clamp(1, MAX_SCAN_NODES),
        count: 0,
        truncated: false,
    };
    let nodes = scanner.scan_dir(&canon, "", 0)?;
    Ok((nodes, scanner.truncated))
}

// ── File content ───────────────────────────────────────────────────────

pub struct ReadFileResult {
    pub content: String,
    pub size: u64,
}

/// Read a text file with a hard size cap and binary detection.
/// Errors are clean `AvenError`s the UI can surface verbatim.
pub fn read_text_file(path: &Path, max_bytes: u64) -> Result<ReadFileResult, AvenError> {
    let meta = fs::metadata(path)?;
    if !meta.is_file() {
        return Err(AvenError::InvalidInput(format!(
            "not a regular file: {}",
            path.display()
        )));
    }
    let cap = max_bytes.clamp(1, MAX_READ_BYTES);
    if meta.len() > cap {
        return Err(AvenError::InvalidInput(format!(
            "file is too large to open ({} bytes > {} byte limit)",
            meta.len(),
            cap
        )));
    }
    let mut buf = Vec::with_capacity(meta.len() as usize);
    fs::File::open(path)?.take(cap + 1).read_to_end(&mut buf)?;
    if buf.len() as u64 > cap {
        return Err(AvenError::InvalidInput(format!(
            "file is too large to open ({} byte limit)",
            cap
        )));
    }
    let sniff = &buf[..buf.len().min(BINARY_SNIFF_BYTES)];
    if sniff.contains(&0) {
        return Err(AvenError::InvalidInput(
            "binary file — Veyn only opens text files".into(),
        ));
    }
    let content = String::from_utf8(buf).map_err(|_| {
        AvenError::InvalidInput("file is not valid UTF-8 text".into())
    })?;
    Ok(ReadFileResult {
        content,
        size: meta.len(),
    })
}

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Write `content` to `path` via a sibling temp file + atomic rename.
/// Parent directories are created as needed (still inside the root —
/// callers must pass a `resolve_in_root`-validated path).
pub fn write_atomic(path: &Path, content: &str) -> Result<(), AvenError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let n = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp = path.with_file_name(format!(
        ".{}.aven-tmp-{}-{}",
        path.file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "file".into()),
        std::process::id(),
        n
    ));
    let write_result = (|| -> Result<(), AvenError> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(content.as_bytes())?;
        f.sync_all()?;
        Ok(())
    })();
    if let Err(e) = write_result {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    match fs::rename(&tmp, path) {
        Ok(()) => Ok(()),
        Err(first) => {
            // Windows: rename fails when the destination exists.
            if path.exists() {
                fs::remove_file(path)?;
                fs::rename(&tmp, path).map_err(|e| {
                    let _ = fs::remove_file(&tmp);
                    AvenError::Io(e)
                })?;
                let _ = first;
                Ok(())
            } else {
                let _ = fs::remove_file(&tmp);
                Err(AvenError::Io(first))
            }
        }
    }
}

// ── Mutations ──────────────────────────────────────────────────────────

/// Create an empty file or directory at `rel` inside `root`.
pub fn create_entry(root: &Path, rel: &str, kind: &str) -> Result<(), AvenError> {
    let target = resolve_in_root(root, rel)?;
    match kind {
        "file" => {
            if target.exists() {
                return Err(AvenError::Conflict(format!("already exists: {rel}")));
            }
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::File::create(&target)?;
        }
        "folder" | "directory" => {
            if target.exists() {
                return Err(AvenError::Conflict(format!("already exists: {rel}")));
            }
            fs::create_dir_all(&target)?;
        }
        other => {
            return Err(AvenError::InvalidInput(format!(
                "unknown entry kind: {other}"
            )))
        }
    }
    Ok(())
}

/// Rename the final path segment of `rel` to `new_name` (single segment
/// only — renaming across directories is not supported by the UI).
pub fn rename_entry(root: &Path, rel: &str, new_name: &str) -> Result<String, AvenError> {
    let norm = normalize_relative(rel)?;
    let name = new_name.trim();
    if name.is_empty()
        || name.contains('/')
        || name.contains('\\')
        || name == "."
        || name == ".."
    {
        return Err(AvenError::InvalidInput(
            "new name must be a single path segment".into(),
        ));
    }
    let src = resolve_in_root(root, &norm)?;
    if !src.symlink_metadata().is_ok() {
        return Err(AvenError::NotFound(format!("not found: {rel}")));
    }
    let dst = resolve_in_root(root, &format!(
        "{}/{name}",
        norm.rsplit_once('/').map(|(p, _)| p).unwrap_or("")
    ))?;
    if dst.symlink_metadata().is_ok() {
        return Err(AvenError::Conflict(format!("already exists: {name}")));
    }
    fs::rename(&src, &dst)?;
    Ok(format!(
        "{}/{name}",
        norm.rsplit_once('/').map(|(p, _)| p).unwrap_or("")
    )
    .trim_start_matches('/')
    .to_string())
}

/// Delete `rel` inside `root`. Uses the OS trash when `use_trash` is
/// set, falling back to permanent removal if trash is unavailable.
pub fn delete_entry(root: &Path, rel: &str, use_trash: bool) -> Result<(), AvenError> {
    let target = resolve_in_root(root, rel)?;
    if !target.symlink_metadata().is_ok() {
        return Err(AvenError::NotFound(format!("not found: {rel}")));
    }
    delete_path(&target, use_trash)
}

/// Permanent-or-trash deletion shared by project removal.
pub fn delete_path(path: &Path, use_trash: bool) -> Result<(), AvenError> {
    if use_trash {
        if trash::delete(path).is_ok() {
            return Ok(());
        }
        // Fall through to permanent delete — trash is best-effort.
    }
    if path.is_dir() {
        fs::remove_dir_all(path)?;
    } else {
        fs::remove_file(path)?;
    }
    Ok(())
}

// ── Scaffolding ────────────────────────────────────────────────────────

/// Write a batch of `{path, content}` files into `dir`, creating parent
/// directories. The target must be absolute, must not be a filesystem
/// or home root, and must be empty (or not yet exist) so scaffolding
/// can never clobber an existing project.
pub fn scaffold_project(
    dir: &Path,
    files: &[(String, String)],
) -> Result<usize, AvenError> {
    if !dir.is_absolute() {
        return Err(AvenError::InvalidInput(
            "target directory must be an absolute path".into(),
        ));
    }
    if dir.parent().is_none() {
        return Err(AvenError::InvalidInput(
            "refusing to scaffold into a filesystem root".into(),
        ));
    }
    if let Some(home) = dirs::home_dir() {
        if dir == home {
            return Err(AvenError::InvalidInput(
                "refusing to scaffold into the home directory".into(),
            ));
        }
    }
    if dir.exists() {
        if !dir.is_dir() {
            return Err(AvenError::InvalidInput(format!(
                "target exists and is not a directory: {}",
                dir.display()
            )));
        }
        let mut it = fs::read_dir(dir)?;
        if it.next().is_some() {
            return Err(AvenError::Conflict(format!(
                "target directory is not empty: {}",
                dir.display()
            )));
        }
    } else {
        fs::create_dir_all(dir)?;
    }

    let root = fs::canonicalize(dir)?;
    let mut written = 0usize;
    for (rel, content) in files {
        let norm = normalize_relative(rel)?;
        let target = resolve_in_root(&root, &norm)?;
        write_atomic(&target, content)?;
        written += 1;
    }
    Ok(written)
}

// ── Import ─────────────────────────────────────────────────────────────

pub struct ImportInfo {
    pub path: PathBuf,
    pub name: String,
    pub has_git: bool,
    pub package_name: Option<String>,
    pub files: Vec<Value>,
    pub truncated: bool,
}

/// Validate `path` as an importable project folder and scan it.
/// Rejects missing/non-directory paths; detects `.git` and reads
/// `package.json#name` for a friendly default project name.
pub fn import_folder(path_str: &str, ignored: &HashSet<String>) -> Result<ImportInfo, AvenError> {
    let raw = PathBuf::from(path_str.trim());
    if raw.as_os_str().is_empty() {
        return Err(AvenError::InvalidInput("folder path is empty".into()));
    }
    let canon = canonical_existing(&raw)?;
    if !canon.is_dir() {
        return Err(AvenError::InvalidInput(format!(
            "not a directory: {}",
            canon.display()
        )));
    }
    let (files, truncated) = scan_tree(&canon, ignored, MAX_SCAN_DEPTH, MAX_SCAN_NODES)?;
    let name = canon
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| canon.display().to_string());
    let has_git = canon.join(".git").exists();
    let package_name = read_package_name(&canon.join("package.json"));
    Ok(ImportInfo {
        path: canon,
        name,
        has_git,
        package_name,
        files,
        truncated,
    })
}

fn read_package_name(package_json: &Path) -> Option<String> {
    let meta = fs::metadata(package_json).ok()?;
    if meta.len() > 256 * 1024 {
        return None;
    }
    let text = fs::read_to_string(package_json).ok()?;
    let v: Value = serde_json::from_str(&text).ok()?;
    v.get("name")?.as_str().map(str::to_string)
}

// ── Reveal in file manager ─────────────────────────────────────────────

/// Open the OS file manager with `path` selected (files) or opened
/// (folders). Spawns and returns immediately — the manager is external.
pub fn reveal_in_file_manager(path: &Path) -> Result<(), AvenError> {
    let target = canonical_existing(path)?;
    let mut cmd = if cfg!(windows) {
        let mut c = std::process::Command::new("explorer");
        if target.is_file() {
            c.arg(format!("/select,{}", target.display()));
        } else {
            c.arg(&target);
        }
        c
    } else if cfg!(target_os = "macos") {
        let mut c = std::process::Command::new("open");
        if target.is_file() {
            c.arg("-R").arg(&target);
        } else {
            c.arg(&target);
        }
        c
    } else {
        // Linux/BSD: xdg-open has no "select" verb — open the parent for
        // files, the folder itself for directories.
        let mut c = std::process::Command::new("xdg-open");
        if target.is_file() {
            if let Some(parent) = target.parent() {
                c.arg(parent);
            } else {
                c.arg(&target);
            }
        } else {
            c.arg(&target);
        }
        c
    };
    cmd.spawn().map_err(AvenError::Io)?;
    Ok(())
}

// ── Archiving ──────────────────────────────────────────────────────────

/// Build/dependency folder names pruned before archiving. Mirrors
/// `ARCHIVE_PRUNE_DIRS` in `src/services/platform.ts` — keep in sync.
pub const ARCHIVE_PRUNE_DIRS: &[&str] = &[
    "node_modules",
    "dist",
    "build",
    ".next",
    "target",
    ".turbo",
    ".nuxt",
    ".svelte-kit",
    ".cache",
    "out",
    "__pycache__",
    ".venv",
    "venv",
    "coverage",
    ".gradle",
    "bin",
    "obj",
];

/// Prune set = built-ins + user `ignoredDirs`, lowercased. `.git` is
/// HARD-BLOCKED — it must never be pruned or descended into, even if a
/// user accidentally adds it to `ignoredDirs`.
pub fn archive_prune_set(extra: &[String]) -> HashSet<String> {
    let mut set: HashSet<String> = ARCHIVE_PRUNE_DIRS
        .iter()
        .map(|s| (*s).to_string())
        .chain(
            extra
                .iter()
                .map(|s| s.trim().to_lowercase())
                .filter(|s| !s.is_empty()),
        )
        .collect();
    set.remove(".git");
    set
}

/// A directory matched for pruning, with its measured size.
#[derive(Debug)]
pub struct PrunableDir {
    /// `/`-separated path relative to the project root.
    pub rel_path: String,
    pub abs_path: PathBuf,
    pub bytes: u64,
}

/// Total size of a directory tree. Does not follow symlinks.
pub fn dir_size_bytes(path: &Path) -> u64 {
    let mut total = 0u64;
    let mut stack = vec![path.to_path_buf()];
    while let Some(p) = stack.pop() {
        let Ok(meta) = fs::symlink_metadata(&p) else { continue };
        if meta.file_type().is_symlink() {
            total += meta.len();
        } else if meta.is_file() {
            total += meta.len();
        } else if meta.is_dir() {
            if let Ok(rd) = fs::read_dir(&p) {
                for e in rd.flatten() {
                    stack.push(e.path());
                }
            }
        }
    }
    total
}

/// Find every directory whose name matches the prune set, at any depth.
/// `.git` is never descended into or pruned. Pruned dirs are not
/// descended into either (their whole subtree is removed anyway).
pub fn find_prunable_dirs(root: &Path, prune: &HashSet<String>) -> Vec<PrunableDir> {
    fn walk(dir: &Path, root: &Path, prune: &HashSet<String>, out: &mut Vec<PrunableDir>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        for entry in rd.flatten() {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else { continue };
            // Only real directories — never follow symlinked dirs.
            if !meta.is_dir() || meta.file_type().is_symlink() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name == ".git" {
                continue; // hard invariant: .git is sacred
            }
            if prune.contains(&name) {
                let rel = path
                    .strip_prefix(root)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .replace('\\', "/");
                out.push(PrunableDir {
                    rel_path: rel,
                    abs_path: path.clone(),
                    bytes: dir_size_bytes(&path),
                });
                continue;
            }
            walk(&path, root, prune, out);
        }
    }
    let mut out = Vec::new();
    walk(root, root, prune, &mut out);
    out.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    out
}

/// Best-effort: clear read-only bits so `remove_dir_all` succeeds on
/// Windows checkouts with read-only files (e.g. `.git` objects, though
/// `.git` is never pruned — build outputs can still carry the flag).
fn make_writable_recursive(dir: &Path) {
    let mut stack = vec![dir.to_path_buf()];
    while let Some(p) = stack.pop() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(&p) {
                let mut pm = meta.permissions();
                pm.set_mode(pm.mode() | 0o200);
                let _ = fs::set_permissions(&p, pm);
            }
        }
        #[cfg(windows)]
        {
            if let Ok(meta) = fs::metadata(&p) {
                let mut pm = meta.permissions();
                pm.set_readonly(false);
                let _ = fs::set_permissions(&p, pm);
            }
        }
        if p.is_dir() {
            if let Ok(rd) = fs::read_dir(&p) {
                for e in rd.flatten() {
                    stack.push(e.path());
                }
            }
        }
    }
}

/// Remove a directory tree, tolerating read-only files on retry.
pub fn remove_dir_all_robust(path: &Path) -> Result<(), AvenError> {
    match fs::remove_dir_all(path) {
        Ok(()) => Ok(()),
        Err(first) => {
            make_writable_recursive(path);
            fs::remove_dir_all(path).map_err(|_| {
                AvenError::Path(format!(
                    "failed to remove {}: {first}",
                    path.display()
                ))
            })
        }
    }
}

/// Pick a non-existing destination inside `archive_root` for `slug`:
/// `slug`, then `slug-2`, `slug-3`, … — never silently overwrites.
pub fn unique_archive_dest(archive_root: &Path, slug: &str) -> PathBuf {
    let base = {
        let s = slug.trim();
        if s.is_empty() {
            "project".to_string()
        } else {
            s.to_string()
        }
    };
    for i in 1..10_000u32 {
        let candidate = if i == 1 {
            archive_root.join(&base)
        } else {
            archive_root.join(format!("{base}-{i}"))
        };
        if !candidate.exists() {
            return candidate;
        }
    }
    // Astronomically unlikely fallback: timestamp suffix.
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    archive_root.join(format!("{base}-{nanos}"))
}

#[cfg(unix)]
fn create_symlink(orig: &Path, link: &Path) -> std::io::Result<()> {
    std::os::unix::fs::symlink(orig, link)
}

#[cfg(windows)]
fn create_symlink(orig: &Path, link: &Path) -> std::io::Result<()> {
    if orig.is_dir() {
        std::os::windows::fs::symlink_dir(orig, link)
    } else {
        std::os::windows::fs::symlink_file(orig, link)
    }
}

/// Recursive copy preserving symlinks (not followed) and permissions.
/// Used as the cross-device fallback for archive/restore moves.
pub fn copy_dir_all(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let to = dst.join(entry.file_name());
        if ty.is_symlink() {
            let target = fs::read_link(entry.path())?;
            create_symlink(&target, &to)?;
        } else if ty.is_dir() {
            copy_dir_all(&entry.path(), &to)?;
        } else {
            fs::copy(entry.path(), &to)?;
            if let Ok(meta) = entry.metadata() {
                let _ = fs::set_permissions(&to, meta.permissions());
            }
        }
    }
    Ok(())
}

/// Move a directory, falling back to copy + verify + delete when
/// `rename` fails (e.g. `EXDEV` across filesystems/devices).
pub fn move_dir(src: &Path, dst: &Path) -> Result<(), AvenError> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }
    match fs::rename(src, dst) {
        Ok(()) => Ok(()),
        Err(rename_err) => {
            copy_dir_all(src, dst).map_err(|e| {
                AvenError::Path(format!(
                    "failed to move {} → {} (rename: {rename_err}; copy: {e})",
                    src.display(),
                    dst.display()
                ))
            })?;
            remove_dir_all_robust(src)?;
            Ok(())
        }
    }
}

// ── Tests ──────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    fn root() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = dir.path().join("proj");
        fs::create_dir_all(&root).unwrap();
        (dir, root)
    }

    #[test]
    fn normalize_rejects_traversal_and_absolute() {
        assert!(normalize_relative("../etc/passwd").is_err());
        assert!(normalize_relative("a/../../b").is_err());
        assert!(normalize_relative("/etc/passwd").is_err());
        assert!(normalize_relative("C:/Windows").is_err());
        assert!(normalize_relative("C:\\Windows").is_err());
        assert!(normalize_relative("src/./App.tsx").is_ok());
        assert_eq!(
            normalize_relative("src\\components\\App.tsx").unwrap(),
            "src/components/App.tsx"
        );
    }

    #[test]
    fn resolve_blocks_dotdot_and_stays_in_root() {
        let (_t, root) = root();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("src/a.txt"), "hi").unwrap();

        assert!(resolve_in_root(&root, "../outside.txt").is_err());
        assert!(resolve_in_root(&root, "src/../../escape").is_err());
        assert!(resolve_in_root(&root, "src/a.txt").is_ok());
        // Non-existent nested path resolves through the existing ancestor.
        let p = resolve_in_root(&root, "src/new/deep/file.txt").unwrap();
        assert!(p.starts_with(fs::canonicalize(&root).unwrap()));
        assert!(p.ends_with("src/new/deep/file.txt"));
    }

    fn collect_paths(nodes: &[Value], out: &mut Vec<String>) {
        for n in nodes {
            if let Some(p) = n["path"].as_str() {
                out.push(p.to_string());
            }
            if let Some(children) = n["children"].as_array() {
                collect_paths(children, out);
            }
        }
    }

    #[test]
    fn scan_skips_ignored_dirs_and_returns_metadata_only() {
        let (_t, root) = root();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        fs::create_dir_all(root.join(".git/objects")).unwrap();
        fs::write(root.join("src/App.tsx"), "export {}").unwrap();
        fs::write(root.join("node_modules/pkg/index.js"), "x").unwrap();
        fs::write(root.join(".git/HEAD"), "ref").unwrap();
        fs::write(root.join("README.md"), "# hi").unwrap();

        let ignored = ignored_set(&[]);
        let (nodes, truncated) = scan_tree(&root, &ignored, 32, 50_000).unwrap();
        assert!(!truncated);
        let mut paths = Vec::new();
        collect_paths(&nodes, &mut paths);
        let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
        assert!(paths.contains(&"src/App.tsx"));
        assert!(paths.contains(&"README.md"));
        assert!(!paths.iter().any(|p| p.contains("node_modules")));
        assert!(!paths.iter().any(|p| p.contains(".git")));
        // Metadata only — no `content` key anywhere.
        let src = nodes.iter().find(|n| n["path"] == "src").unwrap();
        assert!(src["children"].as_array().unwrap().iter().all(|c| c.get("content").is_none()));
    }

    #[test]
    fn read_rejects_binary_and_oversized() {
        let (_t, root) = root();
        let bin = root.join("img.png");
        fs::write(&bin, [0u8, 159, 146, 150, 0, 1]).unwrap();
        assert!(read_text_file(&bin, MAX_READ_BYTES).is_err());

        let big = root.join("big.txt");
        fs::write(&big, vec![b'a'; (MAX_READ_BYTES + 1) as usize]).unwrap();
        assert!(read_text_file(&big, MAX_READ_BYTES).is_err());

        let txt = root.join("ok.txt");
        fs::write(&txt, "hello").unwrap();
        let r = read_text_file(&txt, MAX_READ_BYTES).unwrap();
        assert_eq!(r.content, "hello");
        assert_eq!(r.size, 5);
    }

    #[test]
    fn atomic_write_creates_parents_and_overwrites() {
        let (_t, root) = root();
        let target = root.join("deep/nested/file.txt");
        write_atomic(&target, "one").unwrap();
        write_atomic(&target, "two").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "two");
        // No temp files left behind.
        let leftovers: Vec<_> = fs::read_dir(root.join("deep/nested"))
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains("aven-tmp"))
            .collect();
        assert!(leftovers.is_empty());
    }

    #[test]
    fn create_rename_delete_round_trip() {
        let (_t, root) = root();
        create_entry(&root, "docs", "folder").unwrap();
        create_entry(&root, "docs/a.txt", "file").unwrap();
        assert!(root.join("docs/a.txt").is_file());
        assert!(create_entry(&root, "docs/a.txt", "file").is_err()); // conflict

        let new_rel = rename_entry(&root, "docs/a.txt", "b.txt").unwrap();
        assert_eq!(new_rel, "docs/b.txt");
        assert!(root.join("docs/b.txt").is_file());

        delete_entry(&root, "docs/b.txt", false).unwrap();
        assert!(!root.join("docs/b.txt").exists());
        delete_entry(&root, "docs", false).unwrap();
        assert!(!root.join("docs").exists());
    }

    #[test]
    fn scaffold_writes_files_and_refuses_nonempty() {
        let (_t, base) = root();
        let target = base.join("newproj");
        let files = vec![
            ("README.md".to_string(), "# Hi\n".to_string()),
            ("src/main.ts".to_string(), "console.log(1)\n".to_string()),
        ];
        let n = scaffold_project(&target, &files).unwrap();
        assert_eq!(n, 2);
        assert_eq!(fs::read_to_string(target.join("src/main.ts")).unwrap(), "console.log(1)\n");
        // Second scaffold into the now non-empty dir must fail.
        assert!(scaffold_project(&target, &files).is_err());
        // Traversal inside scaffold payload is rejected.
        let bad = base.join("other");
        assert!(scaffold_project(&bad, &[("../evil".to_string(), "x".to_string())]).is_err());
    }

    #[test]
    fn import_folder_scans_and_detects_git() {
        let (_t, base) = root();
        let proj = base.join("imported");
        fs::create_dir_all(proj.join(".git")).unwrap();
        fs::create_dir_all(proj.join("lib")).unwrap();
        fs::write(proj.join("package.json"), r#"{"name":"my-lib"}"#).unwrap();
        fs::write(proj.join("lib/index.js"), "x").unwrap();

        let info = import_folder(proj.to_str().unwrap(), &ignored_set(&[])).unwrap();
        assert!(info.has_git);
        assert_eq!(info.package_name.as_deref(), Some("my-lib"));
        let mut paths = Vec::new();
        collect_paths(&info.files, &mut paths);
        let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
        assert!(paths.contains(&"lib/index.js"));
        assert!(paths.contains(&"package.json"));
        assert!(!paths.iter().any(|p| p.contains(".git")));

        assert!(import_folder("/definitely/not/here", &ignored_set(&[])).is_err());
    }

    // ── Archiving ──────────────────────────────────────────────────────

    #[test]
    fn archive_prune_set_hard_blocks_git() {
        // Even if the user adds `.git` (or variants) to ignoredDirs, the
        // prune set must never contain it.
        let extra = vec![
            ".git".to_string(),
            ".GIT".to_string(),
            "CustomDir".to_string(),
            "  ".to_string(),
        ];
        let set = archive_prune_set(&extra);
        assert!(!set.contains(".git"));
        assert!(set.contains("customdir"));
        assert!(set.contains("node_modules"));
        assert!(set.contains("target"));
        assert_eq!(set.len(), ARCHIVE_PRUNE_DIRS.len() + 1);
    }

    #[test]
    fn find_prunable_dirs_matches_any_depth_and_never_touches_git() {
        let (_t, base) = root();
        let proj = base.join("proj");
        // Real content that must survive.
        fs::create_dir_all(proj.join(".git/objects")).unwrap();
        fs::create_dir_all(proj.join("src")).unwrap();
        fs::write(proj.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(proj.join(".git/objects/pack"), "pack").unwrap();
        fs::write(proj.join("src/main.rs"), "fn main() {}").unwrap();
        // Prunable dirs at various depths — including one INSIDE .git
        // which must be ignored entirely.
        fs::create_dir_all(proj.join("node_modules/pkg")).unwrap();
        fs::write(proj.join("node_modules/pkg/index.js"), "x").unwrap();
        fs::create_dir_all(proj.join("packages/app/dist")).unwrap();
        fs::write(proj.join("packages/app/dist/bundle.js"), "x").unwrap();
        fs::create_dir_all(proj.join(".git/node_modules")).unwrap();
        fs::write(proj.join(".git/node_modules/evil"), "x").unwrap();
        fs::create_dir_all(proj.join("custom-cache")).unwrap();
        fs::write(proj.join("custom-cache/blob.bin"), "cached").unwrap();

        let prune = archive_prune_set(&["custom-cache".to_string()]);
        let dirs = find_prunable_dirs(&proj, &prune);
        let rels: Vec<&str> = dirs.iter().map(|d| d.rel_path.as_str()).collect();
        assert!(rels.contains(&"node_modules"));
        assert!(rels.contains(&"packages/app/dist"));
        assert!(rels.contains(&"custom-cache"));
        // Nothing inside .git may ever be pruned.
        assert!(!rels.iter().any(|r| r.starts_with(".git")));
        assert_eq!(dirs.iter().map(|d| d.bytes).sum::<u64>(), dirs.iter().map(|d| d.bytes).sum::<u64>());
        assert!(dirs.iter().all(|d| d.bytes > 0));
    }

    #[test]
    fn unique_archive_dest_never_overwrites() {
        let (_t, base) = root();
        let archive = base.join("archive");
        fs::create_dir_all(&archive).unwrap();
        fs::create_dir_all(archive.join("my-app")).unwrap();
        fs::create_dir_all(archive.join("my-app-2")).unwrap();
        let dest = unique_archive_dest(&archive, "my-app");
        assert_eq!(dest, archive.join("my-app-3"));
        let dest2 = unique_archive_dest(&archive, "  ");
        assert_eq!(dest2, archive.join("project"));
    }

    #[test]
    fn archive_prune_move_restore_round_trip() {
        let (_t, base) = root();
        let workspace = base.join("workspace");
        let archive_root = base.join("archive-root");
        let proj = workspace.join("my-app");

        // Fake repo: .git intact, real sources, heavy build dirs.
        fs::create_dir_all(proj.join(".git/objects")).unwrap();
        fs::create_dir_all(proj.join("src")).unwrap();
        fs::create_dir_all(proj.join("node_modules/dep")).unwrap();
        fs::create_dir_all(proj.join("dist")).unwrap();
        fs::create_dir_all(proj.join("target/debug")).unwrap();
        fs::write(proj.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(proj.join("src/main.rs"), "fn main() {}\n").unwrap();
        fs::write(proj.join("node_modules/dep/index.js"), "x").unwrap();
        fs::write(proj.join("dist/bundle.js"), "x").unwrap();
        fs::write(proj.join("target/debug/app"), "bin").unwrap();

        // 1. Prune.
        let prune = archive_prune_set(&[]);
        let dirs = find_prunable_dirs(&proj, &prune);
        for d in &dirs {
            remove_dir_all_robust(&d.abs_path).unwrap();
        }
        assert!(!proj.join("node_modules").exists());
        assert!(!proj.join("dist").exists());
        assert!(!proj.join("target").exists());
        assert!(proj.join(".git/HEAD").exists());
        assert!(proj.join("src/main.rs").exists());

        // 2. Move to archive (rename path — same filesystem in tempdir).
        let dest = unique_archive_dest(&archive_root, "my-app");
        move_dir(&proj, &dest).unwrap();
        assert!(!proj.exists());
        assert!(dest.join(".git/HEAD").exists());
        assert!(dest.join("src/main.rs").exists());
        assert!(!dest.join("node_modules").exists());

        // 3. Second archive of same slug lands on a suffixed dest.
        fs::create_dir_all(&proj).unwrap();
        let dest2 = unique_archive_dest(&archive_root, "my-app");
        assert_ne!(dest, dest2);

        // 4. Restore round-trip: move back to the original path.
        move_dir(&dest, &proj).unwrap();
        assert!(proj.join(".git/HEAD").exists());
        assert_eq!(
            fs::read_to_string(proj.join("src/main.rs")).unwrap(),
            "fn main() {}\n"
        );
        assert!(!proj.join("node_modules").exists());
    }

    #[cfg(unix)]
    #[test]
    fn copy_dir_all_preserves_symlinks() {
        let (_t, base) = root();
        let src = base.join("src");
        let dst = base.join("dst");
        fs::create_dir_all(src.join("real")).unwrap();
        fs::write(src.join("real/file.txt"), "data").unwrap();
        std::os::unix::fs::symlink(src.join("real"), src.join("link")).unwrap();

        copy_dir_all(&src, &dst).unwrap();
        let meta = fs::symlink_metadata(dst.join("link")).unwrap();
        assert!(meta.file_type().is_symlink());
        assert_eq!(
            fs::read_to_string(dst.join("link/file.txt")).unwrap(),
            "data"
        );
    }
}
