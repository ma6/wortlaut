// Moves the app's folders from the old identifier `me.ma6.wortlaut` to the
// current one (#50), so models (several GB), profiles and settings stay.
// Runs in `setup`, before the main window and its settings store exist.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};

/// The identifier up to 0.1.x.
pub const OLD_IDENTIFIER: &str = "me.ma6.wortlaut";

/// What happened to one folder.
#[derive(Debug, PartialEq)]
pub enum Outcome {
    Moved,
    /// The new folder exists already; the old one is left alone.
    Kept,
    /// Nothing to move.
    NoOldFolder,
}

/// Moves app data and cache; a failure is logged and the app starts anyway.
pub fn run<R: Runtime>(app: &AppHandle<R>) {
    let paths = app.path();
    for dir in [paths.app_data_dir(), paths.app_cache_dir()]
        .into_iter()
        .flatten()
    {
        if let Some(old) = old_folder(&dir)
            && let Err(e) = move_folder(&old, &dir)
        {
            eprintln!("could not move {} to {}: {e}", old.display(), dir.display());
        }
    }
}

/// The same folder under the old identifier.
pub fn old_folder(new: &Path) -> Option<PathBuf> {
    let parent = new.parent()?;
    let old = parent.join(OLD_IDENTIFIER);
    (old != new).then_some(old)
}

pub fn move_folder(old: &Path, new: &Path) -> std::io::Result<Outcome> {
    if !old.is_dir() {
        return Ok(Outcome::NoOldFolder);
    }
    if new.exists() {
        return Ok(Outcome::Kept);
    }
    if let Some(parent) = new.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::rename(old, new)?;
    Ok(Outcome::Moved)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("wortlaut-migrate-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn old_folder_sits_next_to_the_new_one() {
        let new = Path::new("/x/Application Support/com.martin-gude.wortlaut");
        assert_eq!(
            old_folder(new),
            Some(PathBuf::from("/x/Application Support/me.ma6.wortlaut"))
        );
        assert_eq!(old_folder(Path::new("/x/me.ma6.wortlaut")), None);
    }

    #[test]
    fn moves_models_and_settings() {
        let root = scratch("move");
        let old = root.join(OLD_IDENTIFIER);
        std::fs::create_dir_all(old.join("models")).unwrap();
        std::fs::write(old.join("settings.json"), "{}").unwrap();
        let new = root.join("com.martin-gude.wortlaut");

        assert_eq!(move_folder(&old, &new).unwrap(), Outcome::Moved);
        assert!(new.join("models").is_dir());
        assert!(new.join("settings.json").is_file());
        assert!(!old.exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn leaves_an_existing_new_folder_alone() {
        let root = scratch("keep");
        let old = root.join(OLD_IDENTIFIER);
        let new = root.join("com.martin-gude.wortlaut");
        std::fs::create_dir_all(&old).unwrap();
        std::fs::create_dir_all(&new).unwrap();
        assert_eq!(move_folder(&old, &new).unwrap(), Outcome::Kept);
        assert!(old.exists());
        assert_eq!(
            move_folder(&root.join("missing"), &new).unwrap(),
            Outcome::NoOldFolder
        );
        std::fs::remove_dir_all(root).unwrap();
    }
}
