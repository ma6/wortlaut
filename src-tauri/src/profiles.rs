//! Option profiles (#13): one JSON file per profile in
//! `<app data>/profiles/<id>.json`. The frontend checks the values; this
//! module only stores files, atomically, under safe names.

use std::io::Write;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};

/// The built-in profile (#67): the frontend computes it, it is never stored.
/// An older `standard.json` is read once, taken over and deleted.
pub const STANDARD_ID: &str = "standard";
/// Larger files are no profile of ours.
const MAX_BYTES: u64 = 256 * 1024;

#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum ProfileError {
    #[error("invalid profile id")]
    InvalidId,
    #[error("the standard profile cannot be changed")]
    Protected,
    #[error("{0}")]
    Io(String),
}

impl From<std::io::Error> for ProfileError {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e.to_string())
    }
}

impl From<tauri::Error> for ProfileError {
    fn from(e: tauri::Error) -> Self {
        Self::Io(e.to_string())
    }
}

/// Lowercase letters, digits and dashes only (UUIDs and "standard"), so an
/// id can never leave the profiles folder.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, ProfileError> {
    let dir = app.path().app_data_dir()?.join("profiles");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// All readable profiles; broken or foreign files are skipped.
pub fn list_in(dir: &Path) -> Vec<serde_json::Value> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return vec![];
    };
    let mut profiles: Vec<serde_json::Value> = entries
        .flatten()
        .filter(|e| {
            let path = e.path();
            path.extension().is_some_and(|x| x == "json")
                && path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .is_some_and(valid_id)
                && e.metadata().is_ok_and(|m| m.len() <= MAX_BYTES)
        })
        .filter_map(|e| {
            let text = std::fs::read_to_string(e.path()).ok()?;
            let mut value: serde_json::Value = serde_json::from_str(&text).ok()?;
            let id = e.path().file_stem()?.to_str()?.to_string();
            value.as_object_mut()?.insert("id".into(), id.into());
            Some(value)
        })
        .collect();
    profiles.sort_by_key(|p| p["id"].as_str() != Some(STANDARD_ID));
    profiles
}

pub fn save_in(dir: &Path, id: &str, profile: &serde_json::Value) -> Result<(), ProfileError> {
    if !valid_id(id) {
        return Err(ProfileError::InvalidId);
    }
    if id == STANDARD_ID {
        return Err(ProfileError::Protected);
    }
    let path = dir.join(format!("{id}.json"));
    let tmp = dir.join(format!(".{id}.json.{}", std::process::id()));
    let text =
        serde_json::to_string_pretty(profile).map_err(|e| ProfileError::Io(e.to_string()))?;
    let result = (|| {
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        std::fs::rename(&tmp, &path)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    Ok(result?)
}

pub fn delete_in(dir: &Path, id: &str) -> Result<(), ProfileError> {
    if !valid_id(id) {
        return Err(ProfileError::InvalidId);
    }
    match std::fs::remove_file(dir.join(format!("{id}.json"))) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

pub fn list<R: Runtime>(app: &AppHandle<R>) -> Result<Vec<serde_json::Value>, ProfileError> {
    Ok(list_in(&dir(app)?))
}

pub fn save<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
    profile: &serde_json::Value,
) -> Result<(), ProfileError> {
    save_in(&dir(app)?, id, profile)
}

pub fn delete<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<(), ProfileError> {
    delete_in(&dir(app)?, id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("wortlaut-profiles-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn saves_lists_and_deletes() {
        let dir = temp("roundtrip");
        save_in(&dir, "b-1", &json!({"name": "Onboarding"})).unwrap();
        std::fs::write(dir.join("standard.json"), r#"{"name": "Standard"}"#).unwrap();
        let list = list_in(&dir);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0]["id"], STANDARD_ID, "standard comes first");
        assert_eq!(list[1]["name"], "Onboarding");
        delete_in(&dir, "b-1").unwrap();
        delete_in(&dir, "b-1").unwrap();
        delete_in(&dir, STANDARD_ID).unwrap();
        assert!(list_in(&dir).is_empty());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn refuses_bad_ids_and_the_standard_profile() {
        let dir = temp("refuse");
        for id in ["", "../x", "A", "a/b", "a.b"] {
            assert_eq!(
                save_in(&dir, id, &json!({})),
                Err(ProfileError::InvalidId),
                "{id}"
            );
        }
        assert_eq!(
            save_in(&dir, STANDARD_ID, &json!({"name": "Standard"})),
            Err(ProfileError::Protected)
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn skips_broken_files() {
        let dir = temp("broken");
        std::fs::write(dir.join("kaputt.json"), "{ nein").unwrap();
        std::fs::write(dir.join("Großbuchstaben.json"), "{}").unwrap();
        std::fs::write(dir.join("liste.json"), "[1, 2]").unwrap();
        save_in(&dir, "gut", &json!({"name": "Gut"})).unwrap();
        let list = list_in(&dir);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["id"], "gut");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
