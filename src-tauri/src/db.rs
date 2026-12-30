//! SQLite persistence layer for the Veyn workspace store.
//!
//! Design notes:
//! - Domain payloads (projects, tasks, notes, drafts) are stored as JSON
//!   documents in `data_json` columns — the TypeScript types remain the
//!   single source of truth. Relational columns exist for indexing,
//!   constraints, and the queries later phases need.
//! - `projects.data_json` currently still embeds `files`/`git` as
//!   transitional payloads so the app stays fully functional until the
//!   filesystem (Phase: fs) and git phases take those over and strip them.
//! - All fallible paths return `AvenError`; nothing here panics on data.

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Map, Value};
use std::path::Path;
use std::sync::{Arc, Mutex};

use crate::error::AvenError;

/// Shared DB handle: `Arc<Mutex<Connection>>` cloned into `spawn_blocking`
/// workers so SQLite never runs on the UI/async executor thread.
pub type Db = Arc<Mutex<Connection>>;

/// Retention cap for the activities feed (oldest rows are trimmed on write).
const ACTIVITIES_KEEP: i64 = 2000;

const MIGRATIONS: &[(&str, &str)] = &[
    (
        "0001_initial_schema",
        r#"
    CREATE TABLE settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        data_json TEXT NOT NULL
    );

    CREATE TABLE ui_state (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );

    CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        slug TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'Active',
        type TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        template_id TEXT NOT NULL DEFAULT '',
        favorite INTEGER NOT NULL DEFAULT 0,
        accent_color TEXT,
        last_opened_at TEXT,
        created_at TEXT,
        archived_at TEXT,
        data_json TEXT NOT NULL
    );
    CREATE INDEX idx_projects_status ON projects(status);
    CREATE INDEX idx_projects_last_opened ON projects(last_opened_at DESC);

    CREATE TABLE project_tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'todo',
        sort_order INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL
    );
    CREATE INDEX idx_tasks_project ON project_tasks(project_id, status, sort_order);

    CREATE TABLE project_notes (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        updated_at TEXT,
        data_json TEXT NOT NULL
    );
    CREATE INDEX idx_notes_project ON project_notes(project_id, updated_at DESC);

    CREATE TABLE drafts (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'draft',
        generated_project_id TEXT,
        updated_at TEXT,
        data_json TEXT NOT NULL
    );

    CREATE TABLE activities (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL DEFAULT '',
        project_name TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL DEFAULT '',
        target TEXT,
        detail TEXT,
        timestamp TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX idx_activities_time ON activities(timestamp DESC);
    CREATE INDEX idx_activities_project ON activities(project_id, timestamp DESC);
    "#,
    ),
    (
        "0002_media_vault",
        r#"
    CREATE TABLE media (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        mime_type TEXT NOT NULL DEFAULT '',
        size INTEGER NOT NULL DEFAULT 0,
        kind TEXT NOT NULL DEFAULT 'image',
        ext TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT ''
    );
    "#,
    ),
];

/// Opens (creating if needed) the Veyn database at `path`, enables WAL +
/// foreign keys, and runs pending migrations.
pub fn open(path: &Path) -> Result<Db, AvenError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "busy_timeout", 5000)?;
    migrate(&mut conn)?;
    Ok(Arc::new(Mutex::new(conn)))
}

fn migrate(conn: &mut Connection) -> Result<(), AvenError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at INTEGER NOT NULL
        );",
    )?;
    let applied: i64 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |r| r.get(0),
    )?;

    for (idx, (name, sql)) in MIGRATIONS.iter().enumerate() {
        let version = idx as i64 + 1;
        if version <= applied {
            continue;
        }
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.execute(
            "INSERT INTO schema_migrations(version, name, applied_at) VALUES(?1, ?2, ?3)",
            params![version, name, unix_now()],
        )?;
        tx.commit()?;
    }
    Ok(())
}

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

// ── JSON field helpers (all fallible paths degrade to defaults) ────────

fn jstr(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or("").to_string()
}

fn jstr_opt(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn jbool(v: &Value, key: &str) -> i64 {
    if v.get(key).and_then(Value::as_bool).unwrap_or(false) {
        1
    } else {
        0
    }
}

/// Recursively removes `content` keys from a `FileNode` JSON tree so
/// file bodies never land in SQLite.
fn strip_file_node_contents(node: &mut Value) {
    if let Value::Object(map) = node {
        map.remove("content");
        if let Some(children) = map.get_mut("children").and_then(Value::as_array_mut) {
            for child in children {
                strip_file_node_contents(child);
            }
        }
    }
}

fn parse_json(s: &str) -> Value {
    serde_json::from_str(s).unwrap_or(Value::Null)
}

// ── Whole-state load / save ────────────────────────────────────────────

/// Reassembles the full `AvenStoreState` JSON the frontend expects.
/// Missing rows degrade to empty collections — never an error.
pub fn load_state(conn: &Connection) -> Result<Value, AvenError> {
    let settings_raw: Option<String> = conn
        .query_row("SELECT data_json FROM settings WHERE id = 1", [], |r| {
            r.get(0)
        })
        .optional()?;
    let settings = settings_raw
        .map(|s| parse_json(&s))
        .filter(|v| v.is_object())
        .unwrap_or_else(|| json!({}));

    let mut ui = Map::new();
    {
        let mut stmt = conn.prepare("SELECT key, value FROM ui_state")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (k, v) = row?;
            ui.insert(k, Value::String(v));
        }
    }
    let last_section = ui
        .get("last_section")
        .and_then(Value::as_str)
        .unwrap_or("home")
        .to_string();
    let sidebar_collapsed = ui
        .get("sidebar_collapsed")
        .and_then(Value::as_str)
        .map(|v| v == "true" || v == "1")
        .unwrap_or(true);

    let mut projects = Vec::new();
    {
        let mut stmt =
            conn.prepare("SELECT id, data_json FROM projects ORDER BY created_at ASC")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (pid, raw) = row?;
            let mut project = parse_json(&raw);
            if let Value::Object(ref mut obj) = project {
                obj.insert(
                    "tasks".into(),
                    load_children(conn, "project_tasks", &pid, "sort_order ASC, rowid ASC")?,
                );
                obj.insert(
                    "notes".into(),
                    load_children(conn, "project_notes", &pid, "updated_at DESC")?,
                );
            }
            projects.push(project);
        }
    }

    let mut drafts = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT data_json FROM drafts ORDER BY COALESCE(updated_at, '') DESC, rowid DESC",
        )?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for row in rows {
            drafts.push(parse_json(&row?));
        }
    }

    // created_at lives inside data_json, so order by rowid as a stable
    // fallback and sort client-side if needed. Activities are returned
    // newest-first which matches the UI's prepend behavior.
    let mut activities = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, project_id, project_name, category, action, target, detail, timestamp
             FROM activities ORDER BY timestamp DESC, rowid DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![ACTIVITIES_KEEP], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, String>(7)?,
            ))
        })?;
        for row in rows {
            let (id, pid, pname, cat, action, target, detail, ts) = row?;
            let mut ev = Map::new();
            ev.insert("id".into(), json!(id));
            ev.insert("projectId".into(), json!(pid));
            ev.insert("projectName".into(), json!(pname));
            ev.insert("category".into(), json!(cat));
            ev.insert("action".into(), json!(action));
            if let Some(t) = target {
                ev.insert("target".into(), json!(t));
            }
            if let Some(d) = detail {
                ev.insert("detail".into(), json!(d));
            }
            ev.insert("timestamp".into(), json!(ts));
            activities.push(Value::Object(ev));
        }
    }

    Ok(json!({
        "version": 2,
        "projects": projects,
        "drafts": drafts,
        "activities": activities,
        "settings": settings,
        "lastSection": last_section,
        "sidebarCollapsed": sidebar_collapsed,
    }))
}

fn load_children(
    conn: &Connection,
    table: &str,
    project_id: &str,
    order: &str,
) -> Result<Value, AvenError> {
    // `table`/`order` are compile-time constants at every call site.
    let sql = format!("SELECT data_json FROM {table} WHERE project_id = ?1 ORDER BY {order}");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![project_id], |r| r.get::<_, String>(0))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(parse_json(&row?));
    }
    Ok(Value::Array(out))
}

/// Full transactional rewrite of the workspace store. Used by the
/// frontend's whole-state `saveStore` path and by legacy import.
pub fn save_state(conn: &mut Connection, state: &Value) -> Result<(), AvenError> {
    let tx = conn.transaction()?;
    tx.execute_batch(
        "DELETE FROM project_tasks;
         DELETE FROM project_notes;
         DELETE FROM projects;
         DELETE FROM drafts;
         DELETE FROM activities;",
    )?;

    // settings: single JSON document row
    let settings = state.get("settings").cloned().unwrap_or_else(|| json!({}));
    tx.execute(
        "INSERT INTO settings(id, data_json) VALUES(1, ?1)
         ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json",
        params![settings.to_string()],
    )?;

    // ui_state KV
    let last_section = jstr(state, "lastSection");
    let sidebar_collapsed = if state
        .get("sidebarCollapsed")
        .and_then(Value::as_bool)
        .unwrap_or(true)
    {
        "true"
    } else {
        "false"
    };
    for (k, v) in [
        ("last_section", last_section.as_str()),
        ("sidebar_collapsed", sidebar_collapsed),
    ] {
        tx.execute(
            "INSERT INTO ui_state(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![k, v],
        )?;
    }

    // projects + embedded tasks/notes
    if let Some(projects) = state.get("projects").and_then(Value::as_array) {
        for p in projects {
            upsert_project_tx(&tx, p)?;
        }
    }

    // drafts
    if let Some(drafts) = state.get("drafts").and_then(Value::as_array) {
        for d in drafts {
            upsert_draft_tx(&tx, d)?;
        }
    }

    // activities (already newest-first; trim to retention cap)
    if let Some(activities) = state.get("activities").and_then(Value::as_array) {
        for a in activities {
            insert_activity_tx(&tx, a)?;
        }
        tx.execute(
            "DELETE FROM activities WHERE rowid NOT IN (
                SELECT rowid FROM activities ORDER BY timestamp DESC, rowid DESC LIMIT ?1
            )",
            params![ACTIVITIES_KEEP],
        )?;
    }

    tx.commit()?;
    Ok(())
}

// ── Project / task / note writes ───────────────────────────────────────

type ProjectColumns = (
    String,
    String,
    String,
    String,
    String,
    String,
    String,
    String,
    i64,
    Option<String>,
    Option<String>,
    Option<String>,
    Option<String>,
);

fn project_columns(p: &Value) -> ProjectColumns {
    (
        jstr(p, "id"),
        jstr(p, "name"),
        jstr(p, "slug"),
        jstr(p, "path"),
        jstr(p, "status"),
        jstr(p, "type"),
        jstr(p, "category"),
        jstr(p, "templateId"),
        jbool(p, "favorite"),
        jstr_opt(p, "accentColor"),
        jstr_opt(p, "lastOpenedAt"),
        jstr_opt(p, "createdAt"),
        jstr_opt(p, "archivedAt"),
    )
}

/// Inserts/replaces a project row plus its task/note children.
/// `data_json` excludes `tasks`/`notes` (they live in their own tables)
/// but still carries `files`/`git` until the fs/git phases take over.
fn upsert_project_tx(tx: &rusqlite::Transaction, p: &Value) -> Result<(), AvenError> {
    let id = jstr(p, "id");
    if id.is_empty() {
        return Err(AvenError::InvalidInput("project is missing id".into()));
    }
    tx.execute("DELETE FROM projects WHERE id = ?1", params![id])?;

    let mut obj = match p {
        Value::Object(m) => m.clone(),
        _ => {
            return Err(AvenError::InvalidInput(
                "project payload must be an object".into(),
            ))
        }
    };
    let tasks = obj.remove("tasks").unwrap_or_else(|| json!([]));
    let notes = obj.remove("notes").unwrap_or_else(|| json!([]));

    // File contents are disk-only in the desktop app — the tree persists
    // as metadata and `read_file_text` lazy-loads content on demand.
    // Stripping here is the single choke point for every write path.
    if let Some(files) = obj.get_mut("files").and_then(Value::as_array_mut) {
        for node in files {
            strip_file_node_contents(node);
        }
    }

    let (
        pid,
        name,
        slug,
        path,
        status,
        ptype,
        category,
        template_id,
        favorite,
        accent,
        last_opened,
        created,
        archived,
    ) = project_columns(p);

    tx.execute(
        "INSERT INTO projects(id, name, slug, path, status, type, category, template_id,
            favorite, accent_color, last_opened_at, created_at, archived_at, data_json)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
        params![
            pid,
            name,
            slug,
            path,
            status,
            ptype,
            category,
            template_id,
            favorite,
            accent,
            last_opened,
            created,
            archived,
            Value::Object(obj).to_string()
        ],
    )?;

    if let Value::Array(task_list) = tasks {
        for (idx, t) in task_list.iter().enumerate() {
            insert_task_tx(tx, &id, t, Some(idx as i64))?;
        }
    }
    if let Value::Array(note_list) = notes {
        for n in note_list {
            insert_note_tx(tx, &id, &n)?;
        }
    }
    Ok(())
}

pub fn upsert_project(conn: &mut Connection, p: &Value) -> Result<(), AvenError> {
    let tx = conn.transaction()?;
    upsert_project_tx(&tx, p)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_project_record(conn: &Connection, id: &str) -> Result<(), AvenError> {
    conn.execute("DELETE FROM projects WHERE id = ?1", params![id])?;
    Ok(())
}

/// Fetch a single project's stored document (tasks/notes live in their
/// own tables and are NOT included — use `load_state` for the full graph).
pub fn get_project(conn: &Connection, id: &str) -> Result<Option<Value>, AvenError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT data_json FROM projects WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(raw.map(|s| parse_json(&s)).filter(|v| v.is_object()))
}

/// Patch fields on a stored project: `null` removes the key, any other
/// value sets it. Indexed columns are recomputed from the merged doc so
/// `path`/`status`/`archived_at` stay queryable. Task/note child tables
/// are untouched. Returns the updated project document.
pub fn patch_project(conn: &Connection, id: &str, patch: &Value) -> Result<Value, AvenError> {
    let Value::Object(patch_map) = patch else {
        return Err(AvenError::InvalidInput(
            "project patch must be an object".into(),
        ));
    };
    let mut project = get_project(conn, id)?
        .ok_or_else(|| AvenError::NotFound(format!("project not found: {id}")))?;
    let Value::Object(obj) = &mut project else {
        return Err(AvenError::Internal("corrupt project record".into()));
    };
    for (k, v) in patch_map {
        if v.is_null() {
            obj.remove(k);
        } else {
            obj.insert(k.clone(), v.clone());
        }
    }
    // File contents are disk-only — strip defensively on every write.
    if let Some(files) = obj.get_mut("files").and_then(Value::as_array_mut) {
        for node in files {
            strip_file_node_contents(node);
        }
    }
    let (
        pid,
        name,
        slug,
        path,
        status,
        ptype,
        category,
        template_id,
        favorite,
        accent,
        last_opened,
        created,
        archived,
    ) = project_columns(&project);
    conn.execute(
        "UPDATE projects SET name=?2, slug=?3, path=?4, status=?5, type=?6, category=?7,
            template_id=?8, favorite=?9, accent_color=?10, last_opened_at=?11,
            created_at=?12, archived_at=?13, data_json=?14 WHERE id=?1",
        params![
            pid,
            name,
            slug,
            path,
            status,
            ptype,
            category,
            template_id,
            favorite,
            accent,
            last_opened,
            created,
            archived,
            project.to_string()
        ],
    )?;
    Ok(project)
}

fn task_sort_order(
    tx: &rusqlite::Transaction,
    task_id: &str,
    project_id: &str,
) -> Result<i64, AvenError> {
    let existing: Option<i64> = tx
        .query_row(
            "SELECT sort_order FROM project_tasks WHERE id = ?1",
            params![task_id],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(v) = existing {
        return Ok(v);
    }
    Ok(tx.query_row(
        "SELECT COALESCE(MAX(sort_order), -1) + 1 FROM project_tasks WHERE project_id = ?1",
        params![project_id],
        |r| r.get(0),
    )?)
}

fn insert_task_tx(
    tx: &rusqlite::Transaction,
    project_id: &str,
    t: &Value,
    sort_hint: Option<i64>,
) -> Result<(), AvenError> {
    let id = jstr(t, "id");
    if id.is_empty() {
        return Ok(());
    }
    tx.execute("DELETE FROM project_tasks WHERE id = ?1", params![id])?;
    let sort = match sort_hint {
        Some(v) => v,
        None => task_sort_order(tx, &id, project_id)?,
    };
    tx.execute(
        "INSERT INTO project_tasks(id, project_id, status, sort_order, data_json)
         VALUES(?1,?2,?3,?4,?5)",
        params![id, project_id, jstr(t, "status"), sort, t.to_string()],
    )?;
    Ok(())
}

pub fn upsert_task(conn: &mut Connection, project_id: &str, t: &Value) -> Result<(), AvenError> {
    let tx = conn.transaction()?;
    insert_task_tx(&tx, project_id, t, None)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_task(conn: &Connection, id: &str) -> Result<(), AvenError> {
    conn.execute("DELETE FROM project_tasks WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn reorder_tasks(
    conn: &Connection,
    project_id: &str,
    ordered_ids: &[String],
) -> Result<(), AvenError> {
    for (idx, id) in ordered_ids.iter().enumerate() {
        conn.execute(
            "UPDATE project_tasks SET sort_order = ?1 WHERE id = ?2 AND project_id = ?3",
            params![idx as i64, id, project_id],
        )?;
    }
    Ok(())
}

fn insert_note_tx(
    tx: &rusqlite::Transaction,
    project_id: &str,
    n: &Value,
) -> Result<(), AvenError> {
    let id = jstr(n, "id");
    if id.is_empty() {
        return Ok(());
    }
    tx.execute("DELETE FROM project_notes WHERE id = ?1", params![id])?;
    tx.execute(
        "INSERT INTO project_notes(id, project_id, updated_at, data_json)
         VALUES(?1,?2,?3,?4)",
        params![id, project_id, jstr_opt(n, "updatedAt"), n.to_string()],
    )?;
    Ok(())
}

pub fn upsert_note(conn: &mut Connection, project_id: &str, n: &Value) -> Result<(), AvenError> {
    let tx = conn.transaction()?;
    insert_note_tx(&tx, project_id, n)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_note(conn: &Connection, id: &str) -> Result<(), AvenError> {
    conn.execute("DELETE FROM project_notes WHERE id = ?1", params![id])?;
    Ok(())
}

// ── Drafts ─────────────────────────────────────────────────────────────

fn upsert_draft_tx(tx: &rusqlite::Transaction, d: &Value) -> Result<(), AvenError> {
    let id = jstr(d, "id");
    if id.is_empty() {
        return Err(AvenError::InvalidInput("draft is missing id".into()));
    }
    tx.execute("DELETE FROM drafts WHERE id = ?1", params![id])?;
    tx.execute(
        "INSERT INTO drafts(id, status, generated_project_id, updated_at, data_json)
         VALUES(?1,?2,?3,?4,?5)",
        params![
            id,
            jstr(d, "status"),
            jstr_opt(d, "generatedProjectId"),
            jstr_opt(d, "updatedAt"),
            d.to_string()
        ],
    )?;
    Ok(())
}

pub fn upsert_draft(conn: &mut Connection, d: &Value) -> Result<(), AvenError> {
    let tx = conn.transaction()?;
    upsert_draft_tx(&tx, d)?;
    tx.commit()?;
    Ok(())
}

pub fn delete_draft(conn: &Connection, id: &str) -> Result<(), AvenError> {
    conn.execute("DELETE FROM drafts WHERE id = ?1", params![id])?;
    Ok(())
}

// ── Activities ─────────────────────────────────────────────────────────

fn insert_activity_tx(tx: &rusqlite::Transaction, a: &Value) -> Result<(), AvenError> {
    let id = jstr(a, "id");
    if id.is_empty() {
        return Ok(());
    }
    tx.execute("DELETE FROM activities WHERE id = ?1", params![id])?;
    tx.execute(
        "INSERT INTO activities(id, project_id, project_name, category, action, target, detail, timestamp)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
        params![
            id,
            jstr(a, "projectId"),
            jstr(a, "projectName"),
            jstr(a, "category"),
            jstr(a, "action"),
            jstr_opt(a, "target"),
            jstr_opt(a, "detail"),
            jstr(a, "timestamp"),
        ],
    )?;
    Ok(())
}

/// Appends an activity event and trims the feed to the retention cap.
pub fn log_activity(conn: &mut Connection, a: &Value) -> Result<(), AvenError> {
    let tx = conn.transaction()?;
    insert_activity_tx(&tx, a)?;
    tx.execute(
        "DELETE FROM activities WHERE rowid NOT IN (
            SELECT rowid FROM activities ORDER BY timestamp DESC, rowid DESC LIMIT ?1
        )",
        params![ACTIVITIES_KEEP],
    )?;
    tx.commit()?;
    Ok(())
}

// ── Settings / UI state / reset ────────────────────────────────────────

pub fn save_settings(conn: &Connection, settings: &Value) -> Result<(), AvenError> {
    conn.execute(
        "INSERT INTO settings(id, data_json) VALUES(1, ?1)
         ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json",
        params![settings.to_string()],
    )?;
    Ok(())
}

pub fn set_ui_state(
    conn: &Connection,
    last_section: &str,
    sidebar_collapsed: bool,
) -> Result<(), AvenError> {
    for (k, v) in [
        ("last_section", last_section.to_string()),
        (
            "sidebar_collapsed",
            if sidebar_collapsed {
                "true".into()
            } else {
                "false".into()
            },
        ),
    ] {
        conn.execute(
            "INSERT INTO ui_state(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![k, v],
        )?;
    }
    Ok(())
}

/// Clears every workspace table inside one transaction and removes stored
/// media blobs. `schema_migrations` is intentionally preserved.
pub fn reset_workspace(conn: &mut Connection, media_dir: Option<&Path>) -> Result<(), AvenError> {
    {
        let tx = conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM project_tasks;
             DELETE FROM project_notes;
             DELETE FROM projects;
             DELETE FROM drafts;
             DELETE FROM activities;
             DELETE FROM settings;
             DELETE FROM ui_state;
             DELETE FROM media;",
        )?;
        tx.commit()?;
    }
    if let Some(dir) = media_dir {
        if dir.is_dir() {
            for entry in std::fs::read_dir(dir)? {
                let entry = entry?;
                let p = entry.path();
                if p.is_file() {
                    let _ = std::fs::remove_file(&p);
                }
            }
        }
    }
    Ok(())
}

// ── Media vault rows ───────────────────────────────────────────────────

/// One row of the `media` table — metadata for a file in the media vault.
#[derive(Debug, Clone)]
pub struct MediaRow {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    pub size: i64,
    pub kind: String,
    pub ext: String,
    pub created_at: String,
}

fn media_row_from(r: &rusqlite::Row) -> rusqlite::Result<MediaRow> {
    Ok(MediaRow {
        id: r.get(0)?,
        name: r.get(1)?,
        mime_type: r.get(2)?,
        size: r.get(3)?,
        kind: r.get(4)?,
        ext: r.get(5)?,
        created_at: r.get(6)?,
    })
}

const MEDIA_COLS: &str = "id, name, mime_type, size, kind, ext, created_at";

pub fn media_insert(conn: &Connection, m: &MediaRow) -> Result<(), AvenError> {
    conn.execute(
        "INSERT INTO media(id, name, mime_type, size, kind, ext, created_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, mime_type=excluded.mime_type,
             size=excluded.size, kind=excluded.kind, ext=excluded.ext, created_at=excluded.created_at",
        params![m.id, m.name, m.mime_type, m.size, m.kind, m.ext, m.created_at],
    )?;
    Ok(())
}

pub fn media_get(conn: &Connection, id: &str) -> Result<Option<MediaRow>, AvenError> {
    let mut stmt = conn.prepare(&format!("SELECT {MEDIA_COLS} FROM media WHERE id = ?1"))?;
    let mut rows = stmt.query_map(params![id], media_row_from)?;
    Ok(rows.next().transpose()?)
}

pub fn media_delete(conn: &Connection, id: &str) -> Result<(), AvenError> {
    conn.execute("DELETE FROM media WHERE id = ?1", params![id])?;
    Ok(())
}

#[allow(dead_code)] // used by diagnostics/future admin views
pub fn media_list(conn: &Connection) -> Result<Vec<MediaRow>, AvenError> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {MEDIA_COLS} FROM media ORDER BY created_at ASC"
    ))?;
    let rows = stmt.query_map([], media_row_from)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn media_clear(conn: &Connection) -> Result<(), AvenError> {
    conn.execute("DELETE FROM media", [])?;
    Ok(())
}

// ── Tests ──────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    fn test_db() -> (tempfile::TempDir, Db) {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("veyn.db");
        let db = open(&path).expect("open db");
        (dir, db)
    }

    fn sample_state() -> Value {
        json!({
            "version": 2,
            "lastSection": "projects",
            "sidebarCollapsed": false,
            "settings": {"theme": "dark", "preferredShell": "bash"},
            "projects": [{
                "id": "p1", "name": "Demo", "slug": "demo", "path": "/tmp/demo",
                "status": "Active", "type": "Web App", "category": "web",
                "templateId": "react_vite", "favorite": true,
                "accentColor": "#fff", "createdAt": "2026-01-01T00:00:00Z",
                "lastOpenedAt": "2026-01-02T00:00:00Z",
                "files": [{"id":"f1","name":"a.txt","type":"file","path":"a.txt","size":3}],
                "git": {"initialized": false},
                "tasks": [{"id":"t1","title":"Do","status":"todo","priority":"high"}],
                "notes": [{"id":"n1","title":"N","content":"hello","updatedAt":"2026-01-03T00:00:00Z"}]
            }],
            "drafts": [{"id":"d1","status":"ready","data":{"project":{"name":"X"}},"updatedAt":"2026-01-04T00:00:00Z"}],
            "activities": [{"id":"a1","projectId":"p1","projectName":"Demo","category":"file","action":"created","target":"a.txt","timestamp":"2026-01-05T00:00:00Z"}]
        })
    }

    #[test]
    fn migrations_are_idempotent() {
        let (dir, _db) = test_db();
        // Re-open the same file: migrations must not re-run or fail.
        let path = dir.path().join("veyn.db");
        let db = open(&path).expect("reopen");
        let g = db.lock().unwrap();
        let n: i64 = g
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, MIGRATIONS.len() as i64);
    }

    #[test]
    fn save_and_load_round_trip() {
        let (_dir, db) = test_db();
        let mut g = db.lock().unwrap();
        let state = sample_state();
        save_state(&mut g, &state).unwrap();
        let loaded = load_state(&g).unwrap();

        assert_eq!(loaded["lastSection"], json!("projects"));
        assert_eq!(loaded["sidebarCollapsed"], json!(false));
        assert_eq!(loaded["settings"]["theme"], json!("dark"));

        let p = &loaded["projects"][0];
        assert_eq!(p["id"], json!("p1"));
        assert_eq!(p["tasks"][0]["id"], json!("t1"));
        assert_eq!(p["notes"][0]["id"], json!("n1"));
        // transitional payloads preserved
        assert!(p.get("files").is_some());
        assert!(p.get("git").is_some());

        assert_eq!(loaded["drafts"][0]["id"], json!("d1"));
        assert_eq!(loaded["activities"][0]["id"], json!("a1"));
        assert_eq!(loaded["activities"][0]["projectId"], json!("p1"));
    }

    #[test]
    fn empty_db_loads_clean_state() {
        let (_dir, db) = test_db();
        let g = db.lock().unwrap();
        let loaded = load_state(&g).unwrap();
        assert_eq!(loaded["projects"], json!([]));
        assert_eq!(loaded["settings"], json!({}));
        assert_eq!(loaded["lastSection"], json!("home"));
        assert_eq!(loaded["sidebarCollapsed"], json!(true));
    }

    #[test]
    fn granular_crud_round_trip() {
        let (_dir, db) = test_db();
        let mut g = db.lock().unwrap();
        upsert_project(&mut g, &sample_state()["projects"][0]).unwrap();

        let task = json!({"id":"t2","title":"Two","status":"in_progress","priority":"low"});
        upsert_task(&mut g, "p1", &task).unwrap();
        upsert_note(
            &mut g,
            "p1",
            &json!({"id":"n2","title":"N2","content":"x","updatedAt":"2026-01-06T00:00:00Z"}),
        )
        .unwrap();
        upsert_draft(
            &mut g,
            &json!({"id":"d2","status":"draft","data":{},"updatedAt":"u"}),
        )
        .unwrap();
        log_activity(&mut g, &json!({"id":"a2","projectId":"p1","projectName":"Demo","category":"task","action":"added","timestamp":"2026-01-07T00:00:00Z"})).unwrap();

        let loaded = load_state(&g).unwrap();
        let p = &loaded["projects"][0];
        assert_eq!(p["tasks"].as_array().unwrap().len(), 2);
        assert_eq!(p["notes"].as_array().unwrap().len(), 2);
        assert_eq!(loaded["drafts"].as_array().unwrap().len(), 1);
        assert_eq!(loaded["activities"][0]["id"], json!("a2")); // newest first

        delete_task(&g, "t2").unwrap();
        delete_note(&g, "n2").unwrap();
        delete_draft(&g, "d2").unwrap();
        let loaded = load_state(&g).unwrap();
        assert_eq!(loaded["projects"][0]["tasks"].as_array().unwrap().len(), 1);
        assert_eq!(loaded["projects"][0]["notes"].as_array().unwrap().len(), 1);
        assert!(loaded["drafts"].as_array().unwrap().is_empty());

        delete_project_record(&g, "p1").unwrap();
        assert!(load_state(&g).unwrap()["projects"]
            .as_array()
            .unwrap()
            .is_empty());
    }

    #[test]
    fn reorder_tasks_updates_order() {
        let (_dir, db) = test_db();
        let mut g = db.lock().unwrap();
        upsert_project(&mut g, &sample_state()["projects"][0]).unwrap();
        upsert_task(
            &mut g,
            "p1",
            &json!({"id":"ta","title":"A","status":"todo"}),
        )
        .unwrap();
        upsert_task(
            &mut g,
            "p1",
            &json!({"id":"tb","title":"B","status":"todo"}),
        )
        .unwrap();
        reorder_tasks(&g, "p1", &["tb".into(), "ta".into(), "t1".into()]).unwrap();
        let loaded = load_state(&g).unwrap();
        let tasks = loaded["projects"][0]["tasks"].as_array().unwrap();
        assert_eq!(tasks[0]["id"], json!("tb"));
        assert_eq!(tasks[1]["id"], json!("ta"));
        assert_eq!(tasks[2]["id"], json!("t1"));
    }

    #[test]
    fn reset_clears_everything() {
        let (_dir, db) = test_db();
        let mut g = db.lock().unwrap();
        save_state(&mut g, &sample_state()).unwrap();
        let media = _dir.path().join("media");
        std::fs::create_dir_all(&media).unwrap();
        std::fs::write(media.join("blob1"), b"x").unwrap();

        reset_workspace(&mut g, Some(&media)).unwrap();
        let loaded = load_state(&g).unwrap();
        assert_eq!(loaded["projects"], json!([]));
        assert_eq!(loaded["drafts"], json!([]));
        assert_eq!(loaded["activities"], json!([]));
        assert_eq!(loaded["settings"], json!({}));
        assert!(std::fs::read_dir(&media).unwrap().next().is_none());
        // migrations table survives
        let n: i64 = g
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |r| r.get(0))
            .unwrap();
        assert!(n >= 1);
    }
}
