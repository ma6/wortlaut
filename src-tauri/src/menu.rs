//! Native application menu, localized for the UI languages (de, en).
//!
//! macOS gets the usual app menu (About, Settings … ⌘,, Services, Hide, Quit)
//! and a File menu with Open and New Transcript. Windows and Linux put Settings
//! and Quit into the File menu instead, so the menu follows each platform's
//! convention.

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Runtime};

pub const SETTINGS_ID: &str = "settings";
pub const OPEN_ID: &str = "open";
pub const NEW_RECORDING_ID: &str = "new-recording";
/// A transcript made elsewhere: Google Meet, Zoom, Teams, text (#18).
pub const IMPORT_TRANSCRIPT_ID: &str = "import-transcript";
pub const PSEUDONYMISE_ID: &str = "pseudonymise";
/// Subtitles and text from the open transcript (#15).
pub const EXPORT_ID: &str = "export";
/// A passage of the recording as a clip (#103).
pub const CLIP_ID: &str = "clip";
/// Sending the open transcript to a target in Notion (#75); the dialog asks which.
pub const SEND_ID: &str = "send";
/// ⌘W closes the transcript in the main window, other windows as a whole (#95).
pub const CLOSE_ID: &str = "close";
pub const CLOSE_WINDOW_ID: &str = "close-window";
/// Our own About window: the standard panel cannot show the licence texts.
pub const ABOUT_ID: &str = "about";
/// Zoom of the transcript view (#39); the id after the prefix is the action.
pub const ZOOM_IN_ID: &str = "zoom:in";
pub const ZOOM_OUT_ID: &str = "zoom:out";
pub const ZOOM_RESET_ID: &str = "zoom:reset";
/// Shows or hides the details sidebar next to the transcript (#41).
pub const DETAILS_ID: &str = "details";
/// Playback of the recording (#25); the id after the prefix is the action.
pub const PLAY_TOGGLE_ID: &str = "playback:toggle";
pub const PLAY_BACK_ID: &str = "playback:back";
pub const PLAY_FORWARD_ID: &str = "playback:forward";
pub const PLAY_HERE_ID: &str = "playback:here";
/// Speed of playback (#97).
pub const PLAY_FASTER_ID: &str = "playback:faster";
pub const PLAY_SLOWER_ID: &str = "playback:slower";
pub const PLAY_NORMAL_ID: &str = "playback:normal";
/// Reviewing uncertain words (#58); the id after the prefix is the action.
pub const REVIEW_TOGGLE_ID: &str = "review:toggle";
pub const REVIEW_NEXT_ID: &str = "review:next";
pub const REVIEW_PREVIOUS_ID: &str = "review:previous";
pub const REVIEW_KEEP_ID: &str = "review:accept";
pub const REVIEW_LISTEN_ID: &str = "review:listen";
/// Transcribes the turns at the cursor again in another language (#60).
pub const RETRANSCRIBE_ID: &str = "retranscribe";
/// Transcription marks (#71) and work notes (#72), sent as `menu://annotate`.
pub const INSERT_MARK_ID: &str = "annotate:mark";
pub const ADD_NOTE_ID: &str = "annotate:note";
pub const ASSIGN_SPEAKER_ID: &str = "annotate:speaker";
pub const ASSIGN_PREVIOUS_ID: &str = "annotate:speaker-previous";
pub const ASSIGN_NEXT_ID: &str = "annotate:speaker-next";
/// The selection as a quote with its source (#99), sent as `menu://quote`.
pub const QUOTE_ID: &str = "quote:plain";
pub const QUOTE_PSEUDONYMISED_ID: &str = "quote:pseudonymised";
/// Find and replace (#96), sent as `menu://find`.
pub const FIND_ID: &str = "find:open";
pub const FIND_REPLACE_ID: &str = "find:replace";
pub const FIND_NEXT_ID: &str = "find:next";
pub const FIND_PREVIOUS_ID: &str = "find:previous";
/// ⌘G and ⇧⌘G belong to the search while its bar is open, otherwise to the
/// review (#96). Kept here so a menu built again keeps the right owner.
static FIND_OPEN: AtomicBool = AtomicBool::new(false);
const NEXT_KEY: &str = "CmdOrCtrl+G";
const PREVIOUS_KEY: &str = "Shift+CmdOrCtrl+G";
/// Shows the transcript text as Markdown source (#42).
pub const SOURCE_ID: &str = "source";
/// Menu items whose check mark the main window keeps in step.
pub const CHECK_IDS: [&str; 2] = [DETAILS_ID, SOURCE_ID];

/// Supported UI languages. Anything else falls back to English.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lang {
    De,
    En,
}

impl Lang {
    pub fn parse(code: &str) -> Self {
        if code.to_ascii_lowercase().starts_with("de") {
            Lang::De
        } else {
            Lang::En
        }
    }
}

/// All menu labels for one language. Some labels are only used on one
/// platform (e.g. `services` on macOS, `file` elsewhere).
#[allow(dead_code)]
pub struct Labels {
    pub about: &'static str,
    pub settings: &'static str,
    pub open: &'static str,
    pub new_recording: &'static str,
    pub import_transcript: &'static str,
    pub pseudonymise: &'static str,
    pub export: &'static str,
    pub send: &'static str,
    pub clip: &'static str,
    pub services: &'static str,
    pub hide: &'static str,
    pub hide_others: &'static str,
    pub show_all: &'static str,
    pub quit: &'static str,
    pub file: &'static str,
    pub edit: &'static str,
    pub undo: &'static str,
    pub redo: &'static str,
    pub cut: &'static str,
    pub copy: &'static str,
    pub paste: &'static str,
    pub copy_quote: &'static str,
    pub copy_quote_pseudonymised: &'static str,
    pub select_all: &'static str,
    pub find_menu: &'static str,
    pub find: &'static str,
    pub find_replace: &'static str,
    pub find_next: &'static str,
    pub find_previous: &'static str,
    pub review: &'static str,
    pub review_next: &'static str,
    pub review_previous: &'static str,
    pub review_keep: &'static str,
    pub review_listen: &'static str,
    pub retranscribe: &'static str,
    pub insert_mark: &'static str,
    pub add_note: &'static str,
    pub assign_speaker: &'static str,
    pub assign_previous: &'static str,
    pub assign_next: &'static str,
    pub view: &'static str,
    pub zoom_in: &'static str,
    pub zoom_out: &'static str,
    pub actual_size: &'static str,
    pub show_details: &'static str,
    pub show_source: &'static str,
    pub playback: &'static str,
    pub play_toggle: &'static str,
    pub play_back: &'static str,
    pub play_forward: &'static str,
    pub play_here: &'static str,
    pub play_faster: &'static str,
    pub play_slower: &'static str,
    pub play_normal: &'static str,
    pub window: &'static str,
    pub minimize: &'static str,
    pub zoom: &'static str,
    pub close: &'static str,
    pub close_window: &'static str,
}

/// The app's name. It is the same in every language and never translated.
macro_rules! app_name {
    () => {
        "Wortlaut"
    };
}
pub const APP_NAME: &str = app_name!();

pub fn labels(lang: Lang) -> Labels {
    match lang {
        Lang::De => Labels {
            about: concat!("Über ", app_name!()),
            settings: "Einstellungen\u{202f}…",
            open: "Öffnen\u{202f}…",
            new_recording: "Neues Transkript",
            import_transcript: "Transkript importieren\u{202f}…",
            pseudonymise: "Pseudonymisierte Fassung speichern\u{202f}…",
            export: "Exportieren\u{202f}…",
            send: "Senden an\u{202f}…",
            clip: "Clip speichern\u{202f}…",
            services: "Dienste",
            hide: concat!(app_name!(), " ausblenden"),
            hide_others: "Andere ausblenden",
            show_all: "Alle einblenden",
            quit: concat!(app_name!(), " beenden"),
            file: "Datei",
            edit: "Bearbeiten",
            undo: "Widerrufen",
            redo: "Wiederholen",
            cut: "Ausschneiden",
            copy: "Kopieren",
            paste: "Einsetzen",
            copy_quote: "Als Zitat kopieren",
            copy_quote_pseudonymised: "Als pseudonymisiertes Zitat kopieren",
            select_all: "Alles auswählen",
            find_menu: "Suchen",
            find: "Suchen\u{202f}…",
            find_replace: "Suchen und ersetzen\u{202f}…",
            find_next: "Weitersuchen",
            find_previous: "Rückwärts suchen",
            review: "Unsichere Stellen überarbeiten",
            review_next: "Nächste unsichere Stelle",
            review_previous: "Vorherige unsichere Stelle",
            review_keep: "Wort behalten",
            review_listen: "Unsichere Stelle anhören",
            retranscribe: "Stelle neu transkribieren\u{202f}…",
            insert_mark: "Marke einfügen\u{202f}…",
            add_note: "Notiz hinzufügen\u{202f}…",
            assign_speaker: "Person zuweisen\u{202f}…",
            assign_previous: "Person davor zuweisen",
            assign_next: "Person danach zuweisen",
            view: "Darstellung",
            zoom_in: "Vergrößern",
            zoom_out: "Verkleinern",
            actual_size: "Originalgröße",
            show_details: "Details einblenden",
            show_source: "Quelltext anzeigen",
            playback: "Wiedergabe",
            play_toggle: "Abspielen/Anhalten",
            play_back: "5 Sekunden zurück",
            play_forward: "5 Sekunden vor",
            play_here: "Ab Zeitstempel abspielen",
            play_faster: "Schneller",
            play_slower: "Langsamer",
            play_normal: "Normales Tempo",
            window: "Fenster",
            minimize: "Im Dock ablegen",
            zoom: "Zoomen",
            close: "Schließen",
            close_window: "Fenster schließen",
        },
        Lang::En => Labels {
            about: concat!("About ", app_name!()),
            settings: "Settings…",
            open: "Open…",
            new_recording: "New Transcript",
            import_transcript: "Import Transcript…",
            pseudonymise: "Save Pseudonymised Version…",
            export: "Export…",
            send: "Send To…",
            clip: "Save Clip…",
            services: "Services",
            hide: concat!("Hide ", app_name!()),
            hide_others: "Hide Others",
            show_all: "Show All",
            quit: concat!("Quit ", app_name!()),
            file: "File",
            edit: "Edit",
            undo: "Undo",
            redo: "Redo",
            cut: "Cut",
            copy: "Copy",
            paste: "Paste",
            copy_quote: "Copy as Quote",
            copy_quote_pseudonymised: "Copy as Pseudonymised Quote",
            select_all: "Select All",
            find_menu: "Find",
            find: "Find…",
            find_replace: "Find and Replace…",
            find_next: "Find Next",
            find_previous: "Find Previous",
            review: "Review Uncertain Words",
            review_next: "Next Uncertain Word",
            review_previous: "Previous Uncertain Word",
            review_keep: "Keep Word",
            review_listen: "Listen to Uncertain Word",
            retranscribe: "Transcribe Passage Again…",
            insert_mark: "Insert Mark…",
            add_note: "Add Note…",
            assign_speaker: "Assign Speaker…",
            assign_previous: "Assign to Previous Speaker",
            assign_next: "Assign to Next Speaker",
            view: "View",
            zoom_in: "Zoom In",
            zoom_out: "Zoom Out",
            actual_size: "Actual Size",
            show_details: "Show Details",
            show_source: "Show Source",
            playback: "Playback",
            play_toggle: "Play/Pause",
            play_back: "Back 5 Seconds",
            play_forward: "Forward 5 Seconds",
            play_here: "Play from Timestamp",
            play_faster: "Faster",
            play_slower: "Slower",
            play_normal: "Normal Speed",
            window: "Window",
            minimize: "Minimise",
            zoom: "Zoom",
            close: "Close",
            close_window: "Close Window",
        },
    }
}

/// Which item gets a shortcut: the search's ones or the review's (#96).
fn keys(find_open: bool, for_find: bool, key: &'static str) -> Option<&'static str> {
    (find_open == for_find).then_some(key)
}

/// Gives ⌘G and ⇧⌘G to the search (open) or back to the review (#96).
pub fn set_find_open<R: Runtime>(app: &AppHandle<R>, open: bool) {
    FIND_OPEN.store(open, Ordering::Relaxed);
    let Some(menu) = app.menu() else { return };
    for (id, for_find, key) in [
        (FIND_NEXT_ID, true, NEXT_KEY),
        (FIND_PREVIOUS_ID, true, PREVIOUS_KEY),
        (REVIEW_NEXT_ID, false, NEXT_KEY),
        (REVIEW_PREVIOUS_ID, false, PREVIOUS_KEY),
    ] {
        if let Some(item) = menu.get(id).and_then(|i| i.as_menuitem().cloned()) {
            let _ = item.set_accelerator(keys(open, for_find, key));
        }
    }
}

pub fn build<R: Runtime>(app: &AppHandle<R>, lang: Lang) -> tauri::Result<Menu<R>> {
    let l = labels(lang);
    let find_open = FIND_OPEN.load(Ordering::Relaxed);
    let find = Submenu::with_items(
        app,
        l.find_menu,
        true,
        &[
            &MenuItem::with_id(app, FIND_ID, l.find, true, Some("CmdOrCtrl+F"))?,
            &MenuItem::with_id(app, FIND_REPLACE_ID, l.find_replace, true, Some("Alt+CmdOrCtrl+F"))?,
            &MenuItem::with_id(app, FIND_NEXT_ID, l.find_next, true, keys(find_open, true, NEXT_KEY))?,
            &MenuItem::with_id(app, FIND_PREVIOUS_ID, l.find_previous, true, keys(find_open, true, PREVIOUS_KEY))?,
        ],
    )?;
    let settings = MenuItem::with_id(app, SETTINGS_ID, l.settings, true, Some("CmdOrCtrl+,"))?;
    let open = MenuItem::with_id(app, OPEN_ID, l.open, true, Some("CmdOrCtrl+O"))?;
    let new_recording = MenuItem::with_id(
        app,
        NEW_RECORDING_ID,
        l.new_recording,
        true,
        Some("CmdOrCtrl+N"),
    )?;
    let import_transcript = MenuItem::with_id(
        app,
        IMPORT_TRANSCRIPT_ID,
        l.import_transcript,
        true,
        Some("Shift+CmdOrCtrl+I"),
    )?;

    let pseudonymise = MenuItem::with_id(app, PSEUDONYMISE_ID, l.pseudonymise, true, None::<&str>)?;
    let export = MenuItem::with_id(app, EXPORT_ID, l.export, true, Some("Shift+CmdOrCtrl+E"))?;
    let send = MenuItem::with_id(app, SEND_ID, l.send, true, None::<&str>)?;
    let clip = MenuItem::with_id(app, CLIP_ID, l.clip, true, None::<&str>)?;
    let close = MenuItem::with_id(app, CLOSE_ID, l.close, true, Some("CmdOrCtrl+W"))?;
    let about = MenuItem::with_id(app, ABOUT_ID, l.about, true, None::<&str>)?;

    let edit = Submenu::with_items(
        app,
        l.edit,
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(l.undo))?,
            &PredefinedMenuItem::redo(app, Some(l.redo))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some(l.cut))?,
            &PredefinedMenuItem::copy(app, Some(l.copy))?,
            &MenuItem::with_id(app, QUOTE_ID, l.copy_quote, true, Some("Shift+CmdOrCtrl+C"))?,
            &MenuItem::with_id(app, QUOTE_PSEUDONYMISED_ID, l.copy_quote_pseudonymised, true, Some("Alt+Shift+CmdOrCtrl+C"))?,
            &PredefinedMenuItem::paste(app, Some(l.paste))?,
            &PredefinedMenuItem::select_all(app, Some(l.select_all))?,
            &PredefinedMenuItem::separator(app)?,
            &find,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, REVIEW_TOGGLE_ID, l.review, true, Some("Shift+CmdOrCtrl+U"))?,
            &MenuItem::with_id(app, REVIEW_NEXT_ID, l.review_next, true, keys(find_open, false, NEXT_KEY))?,
            &MenuItem::with_id(app, REVIEW_PREVIOUS_ID, l.review_previous, true, keys(find_open, false, PREVIOUS_KEY))?,
            &MenuItem::with_id(app, REVIEW_KEEP_ID, l.review_keep, true, Some("CmdOrCtrl+Enter"))?,
            &MenuItem::with_id(app, REVIEW_LISTEN_ID, l.review_listen, true, Some("Alt+CmdOrCtrl+L"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, RETRANSCRIBE_ID, l.retranscribe, true, Some("Shift+CmdOrCtrl+R"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, ASSIGN_SPEAKER_ID, l.assign_speaker, true, Some("Shift+CmdOrCtrl+P"))?,
            &MenuItem::with_id(app, ASSIGN_PREVIOUS_ID, l.assign_previous, true, Some("Alt+CmdOrCtrl+Up"))?,
            &MenuItem::with_id(app, ASSIGN_NEXT_ID, l.assign_next, true, Some("Alt+CmdOrCtrl+Down"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, INSERT_MARK_ID, l.insert_mark, true, Some("Shift+CmdOrCtrl+M"))?,
            &MenuItem::with_id(app, ADD_NOTE_ID, l.add_note, true, Some("Shift+CmdOrCtrl+K"))?,
        ],
    )?;

    // ⌘= is what US keyboards type for ⌘+; the main window also catches ⌘+
    // itself, because on German keyboards "=" needs Shift.
    let view = Submenu::with_items(
        app,
        l.view,
        true,
        &[
            &MenuItem::with_id(app, ZOOM_IN_ID, l.zoom_in, true, Some("CmdOrCtrl+="))?,
            &MenuItem::with_id(app, ZOOM_OUT_ID, l.zoom_out, true, Some("CmdOrCtrl+-"))?,
            &MenuItem::with_id(app, ZOOM_RESET_ID, l.actual_size, true, Some("CmdOrCtrl+0"))?,
            &PredefinedMenuItem::separator(app)?,
            // Check marks follow the settings, see `set_menu_checked`.
            &CheckMenuItem::with_id(app, SOURCE_ID, l.show_source, true, false, Some("CmdOrCtrl+/"))?,
            // No shortcut: ⌘⌥I opens the Web Inspector in development builds.
            &CheckMenuItem::with_id(app, DETAILS_ID, l.show_details, true, true, None::<&str>)?,
        ],
    )?;

    let playback = Submenu::with_items(
        app,
        l.playback,
        true,
        &[
            &MenuItem::with_id(app, PLAY_TOGGLE_ID, l.play_toggle, true, Some("Alt+CmdOrCtrl+P"))?,
            &MenuItem::with_id(app, PLAY_HERE_ID, l.play_here, true, Some("Alt+CmdOrCtrl+Enter"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, PLAY_BACK_ID, l.play_back, true, Some("Alt+CmdOrCtrl+Left"))?,
            &MenuItem::with_id(app, PLAY_FORWARD_ID, l.play_forward, true, Some("Alt+CmdOrCtrl+Right"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, PLAY_FASTER_ID, l.play_faster, true, Some("Alt+CmdOrCtrl+."))?,
            &MenuItem::with_id(app, PLAY_SLOWER_ID, l.play_slower, true, Some("Alt+CmdOrCtrl+,"))?,
            &MenuItem::with_id(app, PLAY_NORMAL_ID, l.play_normal, true, Some("Alt+CmdOrCtrl+0"))?,
        ],
    )?;

    let window = Submenu::with_items(
        app,
        l.window,
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some(l.minimize))?,
            &PredefinedMenuItem::maximize(app, Some(l.zoom))?,
            &PredefinedMenuItem::separator(app)?,
            // Not the predefined item: that one is fixed to ⌘W (#95).
            &MenuItem::with_id(app, CLOSE_WINDOW_ID, l.close_window, true, Some("Shift+CmdOrCtrl+W"))?,
        ],
    )?;

    #[cfg(target_os = "macos")]
    let file = Submenu::with_items(
        app,
        l.file,
        true,
        &[
            &new_recording,
            &open,
            &import_transcript,
            &PredefinedMenuItem::separator(app)?,
            &close,
            &PredefinedMenuItem::separator(app)?,
            &pseudonymise,
            &export,
            &clip,
            &send,
        ],
    )?;

    #[cfg(target_os = "macos")]
    let first = Submenu::with_items(
        app,
        APP_NAME,
        true,
        &[
            &about,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some(l.services))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some(l.hide))?,
            &PredefinedMenuItem::hide_others(app, Some(l.hide_others))?,
            &PredefinedMenuItem::show_all(app, Some(l.show_all))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some(l.quit))?,
        ],
    )?;

    #[cfg(not(target_os = "macos"))]
    let first = Submenu::with_items(
        app,
        l.file,
        true,
        &[
            &new_recording,
            &open,
            &import_transcript,
            &PredefinedMenuItem::separator(app)?,
            &close,
            &PredefinedMenuItem::separator(app)?,
            &pseudonymise,
            &export,
            &clip,
            &send,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &about,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some(l.quit))?,
        ],
    )?;

    #[cfg(target_os = "macos")]
    return Menu::with_items(app, &[&first, &file, &edit, &view, &playback, &window]);

    #[cfg(not(target_os = "macos"))]
    Menu::with_items(app, &[&first, &edit, &view, &playback, &window])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_language_codes() {
        assert_eq!(Lang::parse("de"), Lang::De);
        assert_eq!(Lang::parse("de-AT"), Lang::De);
        assert_eq!(Lang::parse("DE"), Lang::De);
        assert_eq!(Lang::parse("en-GB"), Lang::En);
        assert_eq!(Lang::parse("fr"), Lang::En);
    }

    #[test]
    fn app_menu_names_the_app() {
        for lang in [Lang::De, Lang::En] {
            let l = labels(lang);
            for label in [l.about, l.hide, l.quit] {
                assert!(label.contains(APP_NAME), "{label}");
            }
        }
        assert_eq!(labels(Lang::De).quit, "Wortlaut beenden");
        assert_eq!(labels(Lang::En).about, "About Wortlaut");
    }

    #[test]
    fn zoom_ids_carry_the_action() {
        for (id, action) in [
            (ZOOM_IN_ID, "in"),
            (ZOOM_OUT_ID, "out"),
            (ZOOM_RESET_ID, "reset"),
        ] {
            assert_eq!(id.strip_prefix("zoom:"), Some(action));
        }
        assert_eq!(labels(Lang::De).actual_size, "Originalgröße");
        assert_eq!(labels(Lang::De).show_details, "Details einblenden");
        assert_eq!(labels(Lang::En).show_source, "Show Source");
        assert!(CHECK_IDS.contains(&DETAILS_ID) && CHECK_IDS.contains(&SOURCE_ID));
    }

    #[test]
    fn closing_a_file_and_the_window_are_two_items() {
        assert_ne!(CLOSE_ID, CLOSE_WINDOW_ID);
        assert_eq!(labels(Lang::De).close, "Schließen");
        assert_eq!(labels(Lang::En).close_window, "Close Window");
    }

    #[test]
    fn playback_ids_carry_the_action() {
        for (id, action) in [
            (PLAY_TOGGLE_ID, "toggle"),
            (PLAY_BACK_ID, "back"),
            (PLAY_FORWARD_ID, "forward"),
            (PLAY_HERE_ID, "here"),
            (PLAY_FASTER_ID, "faster"),
            (PLAY_SLOWER_ID, "slower"),
            (PLAY_NORMAL_ID, "normal"),
        ] {
            assert_eq!(id.strip_prefix("playback:"), Some(action));
        }
        assert_eq!(labels(Lang::De).playback, "Wiedergabe");
        // Also on the Mac, the German menu is called "Datei" today (#53).
        assert_eq!(labels(Lang::De).file, "Datei");
    }

    #[test]
    fn review_ids_carry_the_action() {
        for (id, action) in [
            (REVIEW_TOGGLE_ID, "toggle"),
            (REVIEW_NEXT_ID, "next"),
            (REVIEW_PREVIOUS_ID, "previous"),
            (REVIEW_KEEP_ID, "accept"),
            (REVIEW_LISTEN_ID, "listen"),
        ] {
            assert_eq!(id.strip_prefix("review:"), Some(action));
        }
        assert_eq!(labels(Lang::De).review, "Unsichere Stellen überarbeiten");
    }

    #[test]
    fn find_and_review_share_cmd_g_one_at_a_time() {
        for (id, action) in [
            (FIND_ID, "open"),
            (FIND_REPLACE_ID, "replace"),
            (FIND_NEXT_ID, "next"),
            (FIND_PREVIOUS_ID, "previous"),
        ] {
            assert_eq!(id.strip_prefix("find:"), Some(action));
        }
        for open in [false, true] {
            assert_eq!(keys(open, true, NEXT_KEY).is_some(), open);
            assert_eq!(keys(open, false, NEXT_KEY).is_some(), !open);
        }
        assert_eq!(labels(Lang::En).find_replace, "Find and Replace…");
        assert_eq!(QUOTE_ID.strip_prefix("quote:"), Some("plain"));
        assert_eq!(QUOTE_PSEUDONYMISED_ID.strip_prefix("quote:"), Some("pseudonymised"));
    }

    #[test]
    fn settings_label_ends_with_ellipsis() {
        // An ellipsis signals that a further step follows (Dessau writing rule).
        for lang in [Lang::De, Lang::En] {
            let l = labels(lang);
            for label in [l.clip, l.find, l.find_replace, l.settings, l.open, l.import_transcript, l.pseudonymise, l.export, l.send, l.retranscribe, l.insert_mark, l.add_note, l.assign_speaker] {
                assert!(label.ends_with('…'), "{label}");
                // Narrow no-break space, never a plain one (#54).
                assert!(!label.ends_with(" …"), "{label}");
            }
            // No dialog follows: it shows the start page (#52).
            assert!(!l.new_recording.ends_with('…'));
        }
    }
}
