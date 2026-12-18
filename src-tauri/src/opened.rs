//! Files the system hands to Wortlaut (#83): Finder "Open With", a double
//! click when Wortlaut is the default app, files dropped on the Dock icon,
//! and on Windows and Linux files given at launch.
//!
//! macOS can send them before the main window listens, for example when a
//! double click starts the app. They wait here until the frontend takes them
//! (`take_opened_files`); from then on they go straight to the window as
//! `app://open-files`.

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Url};

pub const EVENT: &str = "app://open-files";

#[derive(Default)]
struct Queue {
    paths: Vec<PathBuf>,
    /// The main window listens for `EVENT`.
    ready: bool,
    /// `setup` has run and made the main window. macOS can send files
    /// before that, during launch; a window made then would clash with it.
    started: bool,
}

#[derive(Default)]
pub struct OpenedFiles(Mutex<Queue>);

impl OpenedFiles {
    /// Keeps the paths if nobody listens yet; otherwise hands them back to send now.
    fn offer(&self, paths: Vec<PathBuf>) -> Option<Vec<PathBuf>> {
        let mut queue = self.0.lock().expect("the queue lock is never poisoned");
        if queue.ready {
            Some(paths)
        } else {
            queue.paths.extend(paths);
            None
        }
    }

    /// Everything that waited; from now on paths are sent right away.
    fn take(&self) -> Vec<PathBuf> {
        let mut queue = self.0.lock().expect("the queue lock is never poisoned");
        queue.ready = true;
        std::mem::take(&mut queue.paths)
    }

    /// A new main window has to ask again before it gets anything.
    fn reset(&self) {
        self.0.lock().expect("the queue lock is never poisoned").ready = false;
    }

    /// Called at the end of `setup`, once the main window exists.
    pub fn started(&self) {
        self.0.lock().expect("the queue lock is never poisoned").started = true;
    }

    fn is_started(&self) -> bool {
        self.0.lock().expect("the queue lock is never poisoned").started
    }
}

/// Local files only; other URLs (links into the app) are not ours.
pub fn paths_of(urls: &[Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter(|url| url.scheme() == "file")
        .filter_map(|url| url.to_file_path().ok())
        .collect()
}

/// Files given on the command line at launch (Windows, Linux).
pub fn paths_from_args(args: impl Iterator<Item = String>) -> Vec<PathBuf> {
    args.map(PathBuf::from).filter(|path| path.is_file()).collect()
}

/// Opens the files in the main window, creating it if it was closed.
pub fn open(app: &AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    let state = app.state::<OpenedFiles>();
    if !state.is_started() {
        // Still launching: the window `setup` makes takes them.
        state.offer(paths);
        return;
    }
    let window = match app.get_webview_window("main") {
        Some(window) => window,
        None => {
            state.reset();
            match crate::create_main_window(app) {
                Ok(window) => window,
                Err(error) => {
                    eprintln!("main window for opened files: {error}");
                    return;
                }
            }
        }
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    if let Some(paths) = state.offer(paths) {
        let _ = window.emit_to("main", EVENT, paths);
    }
}

/// The main window listens now; returns what waited until then.
#[tauri::command]
pub async fn take_opened_files(state: tauri::State<'_, OpenedFiles>) -> Result<Vec<PathBuf>, ()> {
    Ok(state.take())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_local_files_only() {
        let urls = [
            Url::parse("file:///Users/a/Interview%201.md").unwrap(),
            Url::parse("https://example.com/x.md").unwrap(),
            Url::parse("wortlaut://open").unwrap(),
        ];
        assert_eq!(paths_of(&urls), vec![PathBuf::from("/Users/a/Interview 1.md")]);
    }

    #[test]
    fn holds_files_until_the_window_asks() {
        let queue = OpenedFiles::default();
        assert_eq!(queue.offer(vec!["/a.md".into()]), None);
        assert_eq!(queue.offer(vec!["/b.md".into()]), None);
        assert_eq!(queue.take(), vec![PathBuf::from("/a.md"), PathBuf::from("/b.md")]);
        assert_eq!(queue.offer(vec!["/c.md".into()]), Some(vec![PathBuf::from("/c.md")]));
        assert!(queue.take().is_empty());
    }

    #[test]
    fn holds_files_that_come_during_launch() {
        let queue = OpenedFiles::default();
        assert!(!queue.is_started());
        assert_eq!(queue.offer(vec!["/a.md".into()]), None);
        queue.started();
        assert!(queue.is_started());
        assert_eq!(queue.take(), vec![PathBuf::from("/a.md")]);
    }

    #[test]
    fn collects_again_for_a_new_window() {
        let queue = OpenedFiles::default();
        queue.take();
        queue.reset();
        assert_eq!(queue.offer(vec!["/a.md".into()]), None);
        assert_eq!(queue.take(), vec![PathBuf::from("/a.md")]);
    }

    #[test]
    fn takes_existing_files_from_the_arguments() {
        let file = std::env::temp_dir().join(format!("wortlaut-arg-{}.md", std::process::id()));
        std::fs::write(&file, "x").unwrap();
        let args = [file.to_string_lossy().into_owned(), "--flag".into(), "/does/not/exist.md".into()];
        assert_eq!(paths_from_args(args.into_iter()), vec![file.clone()]);
        std::fs::remove_file(file).unwrap();
    }
}
