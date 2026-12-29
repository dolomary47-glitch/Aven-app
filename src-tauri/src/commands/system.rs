//! System profile query — lets the frontend resolve real OS paths
//! (home dir, account name) instead of hard-coded placeholders.

use crate::error::AvenError;
use crate::platform;
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemProfile {
    pub os: &'static str,
    pub user_name: String,
    pub home_dir: String,
}

#[tauri::command]
pub fn get_system_profile() -> Result<SystemProfile, AvenError> {
    let p = platform::system_profile();
    Ok(SystemProfile {
        os: match p.os {
            platform::OsKind::Linux => "linux",
            platform::OsKind::Macos => "macos",
            platform::OsKind::Windows => "windows",
        },
        user_name: p.user_name,
        home_dir: p.home_dir,
    })
}
