//! Unified error type for all Veyn Tauri commands.
//!
//! Every command returns `Result<T, AvenError>`. `AvenError` serializes to
//! `{ "code": string, "message": string }` so the frontend can switch on
//! `code` without parsing prose. Never `unwrap()`/`panic!()` on user data
//! or filesystem paths — map failures into a variant here.

use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};
use std::path::PathBuf;
use thiserror::Error;

#[derive(Debug, Error)]
#[allow(dead_code)] // variants are constructed as command domains land
pub enum AvenError {
    #[error("I/O error: {0}")]
    Io(#[source] std::io::Error),

    #[error("path error: {0}")]
    Path(String),

    #[error("not found: {0}")]
    NotFound(String),

    #[error("invalid input: {0}")]
    InvalidInput(String),

    #[error("conflict: {0}")]
    Conflict(String),

    #[error("invalid archive: {0}")]
    InvalidArchive(String),

    #[error("invalid PIN: {0}")]
    InvalidPin(String),

    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),

    #[error("internal error: {0}")]
    Internal(String),
}

impl AvenError {
    pub fn code(&self) -> &'static str {
        match self {
            AvenError::Io(_) => "io",
            AvenError::Path(_) => "path",
            AvenError::NotFound(_) => "not_found",
            AvenError::InvalidInput(_) => "invalid_input",
            AvenError::Conflict(_) => "conflict",
            AvenError::InvalidArchive(_) => "invalid_archive",
            AvenError::InvalidPin(_) => "invalid_pin",
            AvenError::Database(_) => "database",
            AvenError::Internal(_) => "internal",
        }
    }
}

impl From<std::io::Error> for AvenError {
    fn from(err: std::io::Error) -> Self {
        AvenError::Io(err)
    }
}

impl From<tauri::Error> for AvenError {
    fn from(err: tauri::Error) -> Self {
        AvenError::Internal(err.to_string())
    }
}

impl Serialize for AvenError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(2))?;
        map.serialize_entry("code", self.code())?;
        map.serialize_entry("message", &self.to_string())?;
        map.end()
    }
}

/// Convenience: wrap an optional OS path lookup failure.
#[allow(dead_code)] // used by later phases
pub fn path_err(context: impl Into<String>, path: Option<PathBuf>) -> AvenError {
    match path {
        Some(p) => AvenError::Path(format!("{}: {}", context.into(), p.display())),
        None => AvenError::Path(format!(
            "{}: OS directory unavailable",
            context.into()
        )),
    }
}
