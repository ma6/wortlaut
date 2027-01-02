mod audio;
mod clip;
mod diarize;
mod document;
mod menu;
mod migrate;
mod textimport;
mod models;
mod names;
mod opened;
mod profiles;
mod remote;
mod secrets;
mod transcribe;
mod update;
mod ytdlp;

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const SETTINGS_WINDOW: &str = "settings";
const ABOUT_WINDOW: &str = "about";

/// Sections of the settings window, see routes/settings/+page.svelte.
const SETTINGS_SECTIONS: [&str; 6] = ["profiles", "languages", "models", "connections", "appearance", "updates"];

/// Opens the settings window, or focuses it if it is already open; with
/// `section`, at that section.
#[tauri::command]
fn open_settings(
    app: AppHandle,
    title: Option<String>,
    section: Option<String>,
) -> Result<(), String> {
    show_settings(&app, title.as_deref(), section.as_deref()).map_err(|e| e.to_string())
}

fn show_settings(app: &AppHandle, title: Option<&str>, section: Option<&str>) -> tauri::Result<()> {
    use tauri::Emitter;
    let section = section.filter(|s| SETTINGS_SECTIONS.contains(s));
    if let Some(window) = app.get_webview_window(SETTINGS_WINDOW) {
        if let Some(section) = section {
            window.emit_to(SETTINGS_WINDOW, "settings://section", section)?;
        }
        window.show()?;
        window.set_focus()?;
        return Ok(());
    }
    let url = match section {
        Some(section) => format!("settings?section={section}"),
        None => "settings".into(),
    };
    let window = WebviewWindowBuilder::new(app, SETTINGS_WINDOW, WebviewUrl::App(url.into()))
        .title(title.unwrap_or("Settings"))
        .inner_size(760.0, 560.0)
        .min_inner_size(620.0, 420.0)
        .resizable(true)
        .minimizable(false)
        .maximizable(false);
    // The page says what it is; the title stays set for the Window menu
    // and VoiceOver.
    #[cfg(target_os = "macos")]
    let window = window.hidden_title(true);
    window.build()?;
    Ok(())
}

/// Opens the About window with version and licences, or focuses it.
/// Rebuilds the native menu in the chosen UI language (#43), keeping the
/// check marks of the View menu.
#[tauri::command]
fn set_menu_language(app: AppHandle, lang: String) -> Result<(), String> {
    let checked: Vec<(&str, bool)> = menu::CHECK_IDS
        .iter()
        .filter_map(|id| {
            let item = app.menu()?.get(*id)?;
            Some((*id, item.as_check_menuitem()?.is_checked().ok()?))
        })
        .collect();
    let menu = menu::build(&app, menu::Lang::parse(&lang)).map_err(|e| e.to_string())?;
    for (id, on) in checked {
        if let Some(item) = menu.get(id).and_then(|i| i.as_check_menuitem().cloned()) {
            let _ = item.set_checked(on);
        }
    }
    app.set_menu(menu).map_err(|e| e.to_string())?;
    Ok(())
}

/// The recording of a transcript for playback (#25): `source` (a file name
/// from the front matter) next to the .md, or a path chosen before. The file
/// is allowed for the asset protocol; None if it does not exist.
#[tauri::command]
async fn find_recording(
    app: AppHandle,
    md_path: PathBuf,
    source: Option<String>,
    chosen: Option<PathBuf>,
) -> Option<String> {
    let found = recording_candidate(&md_path, source.as_deref(), chosen)?;
    app.asset_protocol_scope().allow_file(&found).ok()?;
    Some(found.to_string_lossy().into_owned())
}

/// A chosen path if it exists, else the file named `source` next to the .md.
/// Only the file name of `source` counts, so it cannot point elsewhere. For
/// a link (#19) it is the audio kept next to the .md under the same name.
fn recording_candidate(
    md_path: &Path,
    source: Option<&str>,
    chosen: Option<PathBuf>,
) -> Option<PathBuf> {
    chosen.filter(|p| p.is_file()).or_else(|| {
        let source = source?;
        if source.starts_with("http://") || source.starts_with("https://") {
            let stem = md_path.file_stem()?.to_str()?;
            let dir = md_path.parent()?;
            return audio::SUPPORTED_EXTENSIONS
                .iter()
                .map(|ext| dir.join(format!("{stem}.{ext}")))
                .find(|p| p.is_file());
        }
        let name = Path::new(source).file_name()?;
        // An imported transcript (#18) names its text file, not a recording.
        let ext = Path::new(name).extension()?.to_str()?.to_ascii_lowercase();
        if !audio::SUPPORTED_EXTENSIONS.contains(&ext.as_str()) {
            return None;
        }
        Some(md_path.parent()?.join(name)).filter(|p| p.is_file())
    })
}

/// Runs file, process or keychain work on the blocking pool, so the main
/// thread keeps drawing the window (#86). With `panic = "abort"` the task
/// cannot fail to join, so there is no error to pass on.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .expect("blocking task ends unless the app aborts")
}

/// The text of a transcript made elsewhere (#18); .docx is unpacked.
#[tauri::command]
async fn read_transcript_source(path: std::path::PathBuf) -> Result<String, textimport::TextImportError> {
    tauri::async_runtime::spawn_blocking(move || textimport::read(&path))
        .await
        .unwrap_or_else(|e| Err(textimport::TextImportError::Unreadable(e.to_string())))
}

/// Whether yt-dlp is there, and which version (#19).
#[tauri::command]
async fn ytdlp_status(app: AppHandle) -> Result<ytdlp::ToolStatus, ytdlp::LinkError> {
    blocking(move || ytdlp::status(&app)).await
}

/// Downloads or updates yt-dlp, checked against the release's checksums.
#[tauri::command]
async fn ytdlp_install(app: AppHandle) -> Result<ytdlp::ToolStatus, ytdlp::LinkError> {
    ytdlp::install(&app).await
}

#[tauri::command]
async fn ytdlp_remove(app: AppHandle) -> Result<(), ytdlp::LinkError> {
    ytdlp::remove(&app)
}

/// Downloads the audio of a video link. Emits `link://progress`.
#[tauri::command]
async fn fetch_link(app: AppHandle, url: String) -> Result<ytdlp::Fetched, ytdlp::LinkError> {
    ytdlp::fetch(&app, url).await
}

#[tauri::command]
fn cancel_link(app: AppHandle) {
    ytdlp::cancel(&app);
}

#[tauri::command]
async fn discard_link(app: AppHandle, path: PathBuf) -> Result<(), ytdlp::LinkError> {
    ytdlp::discard(&app, &path)
}

/// Keeps the downloaded audio next to the transcript ("Keep audio").
#[tauri::command]
async fn keep_link_audio(downloaded: PathBuf, md_path: PathBuf) -> Result<String, ytdlp::LinkError> {
    blocking(move || ytdlp::keep(&downloaded, &md_path).map(|p| p.to_string_lossy().into_owned())).await
}

/// Keeps a check mark in the View menu in step with its setting (#41, #42).
#[tauri::command]
fn set_menu_checked(app: AppHandle, id: String, checked: bool) {
    if !menu::CHECK_IDS.contains(&id.as_str()) {
        return;
    }
    if let Some(item) = app
        .menu()
        .and_then(|menu| menu.get(id.as_str()))
        .and_then(|item| item.as_check_menuitem().cloned())
    {
        let _ = item.set_checked(checked);
    }
}

/// Saves a passage of the recording as a clip (#103).
#[tauri::command]
async fn save_clip(
    app: AppHandle,
    recording: PathBuf,
    start: f64,
    end: f64,
    video: bool,
    output: PathBuf,
) -> Result<(), clip::ClipError> {
    clip::save(&app, recording, start, end, video, output).await
}

/// Video clips need VideoToolbox (#103).
#[tauri::command]
fn clip_video_supported() -> bool {
    clip::video_supported()
}

/// Puts plain text on the clipboard (#99). A menu command is no user
/// gesture, so the web view's clipboard would refuse it.
#[tauri::command]
fn copy_text(text: String) -> Result<(), String> {
    arboard::Clipboard::new()
        .and_then(|mut clipboard| clipboard.set_text(text))
        .map_err(|e| e.to_string())
}

/// The find bar opened or closed (#96): ⌘G and ⇧⌘G change hands.
#[tauri::command]
fn set_find_open(app: AppHandle, open: bool) {
    menu::set_find_open(&app, open);
}

#[tauri::command]
fn open_about(app: AppHandle, title: Option<String>) -> Result<(), String> {
    show_about(&app, title.as_deref()).map_err(|e| e.to_string())
}

fn show_about(app: &AppHandle, title: Option<&str>) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(ABOUT_WINDOW) {
        window.show()?;
        window.set_focus()?;
        return Ok(());
    }
    let window = WebviewWindowBuilder::new(app, ABOUT_WINDOW, WebviewUrl::App("about".into()))
        .title(title.unwrap_or("About Wortlaut"))
        // Compact at first; the page fits the height to its content and
        // grows the window while a licence text is shown (#44).
        .inner_size(560.0, 420.0)
        .min_inner_size(420.0, 300.0)
        .resizable(true)
        .minimizable(false)
        .maximizable(false);
    // The page says what it is; the title stays set for the Window menu
    // and VoiceOver.
    #[cfg(target_os = "macos")]
    let window = window.hidden_title(true);
    window.build()?;
    Ok(())
}

/// The app's own licence ("license") or the third-party notices ("notices"),
/// read from the bundle; during development from the repository.
#[tauri::command]
async fn licence_text(app: AppHandle, kind: String) -> Result<String, String> {
    let name = match kind.as_str() {
        "license" => "LICENSE",
        "notices" => "THIRD_PARTY_NOTICES.md",
        _ => return Err("unknown licence text".into()),
    };
    let bundled = app
        .path()
        .resolve(name, tauri::path::BaseDirectory::Resource)
        .ok()
        .filter(|p| p.is_file());
    let path = bundled.unwrap_or_else(|| {
        std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join(name)
    });
    blocking(move || std::fs::read_to_string(&path).map_err(|e| e.to_string())).await
}

/// Inspects a recording: duration, audio tracks, recording date.
#[tauri::command]
async fn probe_file(
    app: AppHandle,
    path: std::path::PathBuf,
) -> Result<audio::ProbeResult, audio::ImportError> {
    audio::probe(&app, &path).await
}

/// Converts the chosen audio track to 16 kHz mono WAV. Emits `import://progress`.
#[tauri::command]
async fn prepare_audio(
    app: AppHandle,
    source: audio::Source,
) -> Result<audio::PreparedAudio, audio::ImportError> {
    audio::prepare(&app, &source).await
}

#[tauri::command]
fn cancel_import(app: AppHandle) {
    audio::cancel(&app);
}

/// Deletes a converted WAV from the app cache once it is no longer needed.
#[tauri::command]
async fn discard_audio(app: AppHandle, path: std::path::PathBuf) -> Result<(), audio::ImportError> {
    audio::discard(&app, &path)
}

/// Transcribes a prepared WAV. Emits `transcribe://progress`.
#[tauri::command]
async fn transcribe(
    app: AppHandle,
    wav_path: std::path::PathBuf,
    options: transcribe::Options,
) -> Result<transcribe::Transcript, transcribe::TranscribeError> {
    transcribe::transcribe(&app, wav_path, options).await
}

/// Detects the spoken language from samples spread over the recording.
#[tauri::command]
async fn detect_language(
    app: AppHandle,
    wav_path: std::path::PathBuf,
    model: String,
    allowed: Vec<String>,
) -> Result<transcribe::Detection, transcribe::TranscribeError> {
    transcribe::detect_language(&app, wav_path, model, allowed).await
}

/// Transcribes regions of one language each (#27). Emits `transcribe://progress`.
#[tauri::command]
async fn transcribe_regions(
    app: AppHandle,
    wav_path: std::path::PathBuf,
    regions: Vec<transcribe::Region>,
    model: String,
) -> Result<transcribe::Transcript, transcribe::TranscribeError> {
    transcribe::transcribe_regions(&app, wav_path, regions, model).await
}

/// Detects the language of some stretches together, e.g. one person (#27).
#[tauri::command]
async fn detect_language_in(
    app: AppHandle,
    wav_path: std::path::PathBuf,
    ranges: Vec<(f64, f64)>,
    model: String,
    allowed: Vec<String>,
) -> Result<transcribe::Detection, transcribe::TranscribeError> {
    transcribe::detect_language_in(&app, wav_path, ranges, model, allowed).await
}

/// Detects the language of each stretch on its own (#60).
#[tauri::command]
async fn detect_languages_in(
    app: AppHandle,
    wav_path: std::path::PathBuf,
    stretches: Vec<Vec<(f64, f64)>>,
    model: String,
    allowed: Vec<String>,
    progress: Option<(f64, f64)>,
) -> Result<Vec<transcribe::Detection>, transcribe::TranscribeError> {
    let progress = progress.unwrap_or((0.0, 1.0));
    transcribe::detect_languages_in(&app, wav_path, stretches, model, allowed, progress).await
}

/// All language codes whisper can recognise.
#[tauri::command]
fn whisper_languages() -> Vec<&'static str> {
    transcribe::whisper_languages()
}

/// Separates speakers in a prepared WAV. Emits `diarize://progress`.
#[tauri::command]
async fn diarize(
    app: AppHandle,
    wav_path: std::path::PathBuf,
    speakers: Option<u32>,
) -> Result<diarize::Diarization, diarize::DiarizeError> {
    diarize::diarize(&app, wav_path, speakers).await
}

#[tauri::command]
fn cancel_diarization(app: AppHandle) {
    diarize::cancel(&app);
}

#[tauri::command]
async fn list_profiles(app: AppHandle) -> Result<Vec<serde_json::Value>, profiles::ProfileError> {
    profiles::list(&app)
}

#[tauri::command]
async fn save_profile(
    app: AppHandle,
    id: String,
    profile: serde_json::Value,
) -> Result<(), profiles::ProfileError> {
    profiles::save(&app, &id, &profile)
}

#[tauri::command]
async fn delete_profile(app: AppHandle, id: String) -> Result<(), profiles::ProfileError> {
    profiles::delete(&app, &id)
}

/// People, organisations and places in the texts (#12). Emits `names://progress`.
#[tauri::command]
async fn find_entities(
    app: AppHandle,
    texts: Vec<String>,
) -> Result<Vec<names::Entity>, names::NamesError> {
    names::find_entities(&app, texts).await
}

/// Assigns the transcribed words to speakers and builds turns.
#[tauri::command]
fn merge_transcript(
    transcript: transcribe::Transcript,
    diarization: Option<diarize::Diarization>,
) -> diarize::Merged {
    diarize::merge(&transcript, diarization.as_ref())
}

/// Saves a transcript atomically; returns the SHA-256 of the written file.
#[tauri::command]
async fn write_transcript(
    path: std::path::PathBuf,
    content: String,
    expected_hash: Option<String>,
) -> Result<String, document::DocumentError> {
    blocking(move || document::write_transcript(&path, &content, expected_hash.as_deref())).await
}

/// Which of these files exist already, to ask before replacing them (#15).
#[tauri::command]
async fn files_exist(paths: Vec<PathBuf>) -> Vec<bool> {
    paths.iter().map(|p| p.exists()).collect()
}

/// Saves an export of a transcript: .srt, .vtt or .txt (#15).
#[tauri::command]
async fn write_export(path: PathBuf, content: String) -> Result<(), document::DocumentError> {
    blocking(move || document::write_export(&path, &content)).await
}

#[tauri::command]
async fn read_transcript(path: std::path::PathBuf) -> Result<document::Loaded, document::DocumentError> {
    blocking(move || document::read_transcript(&path)).await
}

/// Watches the transcript open in the editor; replaces an earlier watch.
#[tauri::command]
fn watch_transcript(
    app: AppHandle,
    path: std::path::PathBuf,
) -> Result<(), document::DocumentError> {
    document::watch(&app, &path)
}

#[tauri::command]
fn unwatch_transcript(app: AppHandle, path: std::path::PathBuf) {
    document::unwatch(&app, &path);
}

#[tauri::command]
async fn save_interim(app: AppHandle, id: String, json: String) -> Result<(), document::DocumentError> {
    document::save_interim(&app, &id, &json)
}

#[tauri::command]
async fn discard_interim(app: AppHandle, id: String) -> Result<(), document::DocumentError> {
    document::discard_interim(&app, &id)
}

/// A short WAV of one speaker, sent as raw bytes.
#[tauri::command]
async fn speaker_sample(
    app: AppHandle,
    wav_path: std::path::PathBuf,
    start: f64,
    end: f64,
) -> Result<tauri::ipc::Response, document::DocumentError> {
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        document::speaker_sample(&app, &wav_path, start, end)
    })
    .await
    .map_err(|e| document::DocumentError::Io(e.to_string()))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
fn cancel_transcription(app: AppHandle) {
    transcribe::cancel(&app);
}

#[tauri::command]
async fn list_models(app: AppHandle) -> Result<Vec<models::ModelInfo>, models::ModelError> {
    models::list(&app)
}

/// Downloads (or resumes) a model. Emits `models://progress`.
#[tauri::command]
async fn download_model(app: AppHandle, id: String) -> Result<(), models::ModelError> {
    models::download(&app, &id).await
}

#[tauri::command]
fn cancel_model_download(app: AppHandle, id: String) {
    models::cancel(&app, &id);
}

#[tauri::command]
async fn delete_model(app: AppHandle, id: String) -> Result<(), models::ModelError> {
    blocking(move || models::delete(&app, &id)).await
}

/// The operating system's language (BCP 47), e.g. "de-DE". The webview's
/// navigator.language follows the app bundle's localizations instead.
#[tauri::command]
fn system_locale() -> String {
    sys_locale_lang()
}

/// Stores the token of an export target (#75–#77); an empty token removes it.
#[tauri::command]
async fn secret_set(account: String, token: String) -> Result<(), secrets::SecretError> {
    secrets::set(&account, &token)
}

#[tauri::command]
async fn secret_exists(account: String) -> Result<bool, secrets::SecretError> {
    secrets::exists(&account)
}

#[tauri::command]
async fn secret_delete(account: String) -> Result<(), secrets::SecretError> {
    secrets::delete(&account)
}

fn notion_token(connection: &str) -> Result<String, remote::RemoteError> {
    Ok(secrets::get(&format!("notion:{connection}"))?)
}

/// The integration and workspace behind a Notion connection's token (#75).
#[tauri::command]
async fn notion_check(
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
) -> Result<remote::notion::Workspace, remote::RemoteError> {
    state.reset();
    remote::notion::check(remote::notion::API, &notion_token(&connection)?, &state).await
}

#[tauri::command]
async fn notion_databases(
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
) -> Result<Vec<remote::notion::Database>, remote::RemoteError> {
    state.reset();
    remote::notion::databases(remote::notion::API, &notion_token(&connection)?, &state).await
}

#[tauri::command]
async fn notion_pages(
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
) -> Result<Vec<remote::notion::Page>, remote::RemoteError> {
    state.reset();
    remote::notion::pages(remote::notion::API, &notion_token(&connection)?, &state).await
}

#[tauri::command]
async fn notion_columns(
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
    id: String,
) -> Result<Vec<remote::notion::Column>, remote::RemoteError> {
    state.reset();
    remote::notion::columns(remote::notion::API, &notion_token(&connection)?, &id, &state).await
}

/// A database for transcripts under a page shared with the integration.
#[tauri::command]
async fn notion_create_database(
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
    parent: String,
    title: String,
    properties: serde_json::Value,
) -> Result<remote::notion::Created, remote::RemoteError> {
    state.reset();
    let token = notion_token(&connection)?;
    remote::notion::create_database(remote::notion::API, &token, &parent, &title, &properties, &state).await
}

/// Creates a page in a Notion database. Emits `remote://progress`.
#[tauri::command]
async fn notion_send(
    app: AppHandle,
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
    data_source: String,
    properties: serde_json::Value,
    parts: Vec<String>,
) -> Result<remote::notion::Sent, remote::RemoteError> {
    state.reset();
    let token = notion_token(&connection)?;
    remote::notion::send(Some(&app), remote::notion::API, &token, &data_source, &properties, &parts, &state).await
}

fn confluence_token(connection: &str) -> Result<String, remote::RemoteError> {
    Ok(secrets::get(&format!("confluence:{connection}"))?)
}

/// The account behind a Confluence connection (#76, #77).
#[tauri::command]
async fn confluence_check(
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
    site: remote::confluence::Site,
) -> Result<remote::confluence::Me, remote::RemoteError> {
    state.reset();
    remote::confluence::check(&site, &confluence_token(&connection)?, &state).await
}

#[tauri::command]
async fn confluence_spaces(
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
    site: remote::confluence::Site,
) -> Result<Vec<remote::confluence::Space>, remote::RemoteError> {
    state.reset();
    remote::confluence::spaces(&site, &confluence_token(&connection)?, &state).await
}

#[tauri::command]
async fn confluence_pages(
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
    site: remote::confluence::Site,
    space: String,
    query: String,
) -> Result<Vec<remote::confluence::Page>, remote::RemoteError> {
    state.reset();
    remote::confluence::pages(&site, &confluence_token(&connection)?, &space, &query, &state).await
}

/// Creates a Confluence page in storage format. Emits `remote://progress`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn confluence_send(
    app: AppHandle,
    state: tauri::State<'_, remote::RemoteState>,
    connection: String,
    site: remote::confluence::Site,
    space_key: String,
    space_id: String,
    parent: Option<String>,
    title: String,
    storage: String,
    labels: Vec<String>,
) -> Result<remote::confluence::Sent, remote::RemoteError> {
    state.reset();
    let token = confluence_token(&connection)?;
    let page = remote::confluence::NewPage {
        space_key: &space_key,
        space_id: &space_id,
        parent: parent.as_deref().filter(|p| !p.is_empty()),
        title: &title,
        storage: &storage,
        labels: &labels,
    };
    remote::confluence::send(Some(&app), &site, &token, page, &state).await
}

#[tauri::command]
fn cancel_remote(state: tauri::State<'_, remote::RemoteState>) {
    state.cancel();
}

/// File extensions the open dialog and drag & drop accept.
#[tauri::command]
fn supported_extensions() -> Vec<&'static str> {
    audio::SUPPORTED_EXTENSIONS.to_vec()
}

/// Set when the exit is the restart after an update; Tauri restarts after
/// the `Exit` event, so that one must run to its end.
static RESTARTING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Closing the window, ⌘Q and the restart after an update (#92). The
/// Whisper model goes before `exit`, or ggml aborts in its static cleanup.
/// A speaker separation cannot be stopped, and the libraries' cleanup under
/// it makes ONNX throw; after a short wait the process ends without that
/// cleanup. Its result would be thrown away anyway.
fn exit_cleanly(app: &AppHandle) {
    transcribe::release(app);
    if diarize::wait_idle(app, std::time::Duration::from_secs(2))
        || RESTARTING.load(std::sync::atomic::Ordering::Relaxed)
    {
        return;
    }
    eprintln!("speaker separation still running at exit, ending without cleanup");
    app.cleanup_before_exit();
    #[cfg(unix)]
    // SAFETY: ends the process at once; nothing runs afterwards.
    unsafe {
        libc::_exit(0)
    };
    #[cfg(not(unix))]
    std::process::exit(0);
}

/// The main window, from the config (#50) with the macOS sidebar material.
/// Also used again when a file arrives after it was closed (#83).
pub(crate) fn create_main_window(app: &AppHandle) -> tauri::Result<tauri::WebviewWindow> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .expect("tauri.conf.json declares the main window")
        .clone();
    let window = WebviewWindowBuilder::from_config(app, &config)?.build()?;
    #[cfg(target_os = "macos")]
    {
        use window_vibrancy::{NSVisualEffectMaterial, apply_vibrancy};
        apply_vibrancy(&window, NSVisualEffectMaterial::Sidebar, None, None)
            .expect("vibrancy is supported on every macOS version Tauri runs on");
    }
    Ok(window)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(audio::ImportState::default())
        .manage(models::ModelState::default())
        .manage(transcribe::TranscribeState::default())
        .manage(diarize::DiarizeState::default())
        .manage(document::WatchState::default())
        .manage(names::NamesState::default())
        .manage(ytdlp::LinkState::default())
        .manage(remote::RemoteState::default())
        .manage(opened::OpenedFiles::default())
        .manage(update::Prepared::default())
        .setup(|app| {
            // Folders of the old identifier move first (#50), so the main
            // window, created here and not from the config, reads the moved
            // settings.
            migrate::run(app.handle());
            create_main_window(app.handle())?;
            // Files sent during launch wait for this window (#83); Windows
            // and Linux pass them from the file manager as arguments.
            let opened = app.state::<opened::OpenedFiles>();
            opened.started();
            opened::open(app.handle(), opened::paths_from_args(std::env::args().skip(1)));

            // whisper.cpp logs a lot to stderr; keep it quiet.
            whisper_rs::install_logging_hooks();
            // Converted audio from an earlier session is never reused.
            audio::clear_cache(app.handle());
            ytdlp::clear_cache(app.handle());

            // The menu, like the UI, follows the system language (#30).
            let lang = sys_locale_lang();
            app.set_menu(menu::build(app.handle(), menu::Lang::parse(&lang))?)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            use tauri::Emitter;
            if event.id() == menu::SETTINGS_ID {
                // The frontend owns the translated window title; ask it to open
                // the window so the title matches the UI language.
                if app.emit("menu://open-settings", ()).is_err() {
                    let _ = show_settings(app, None, None);
                }
            } else if event.id() == menu::OPEN_ID {
                let _ = app.emit_to("main", "menu://open", ());
            } else if event.id() == menu::NEW_RECORDING_ID {
                let _ = app.emit_to("main", "menu://new-recording", ());
            } else if event.id() == menu::IMPORT_TRANSCRIPT_ID {
                let _ = app.emit_to("main", "menu://import-transcript", ());
            } else if let Some(action) = event.id().as_ref().strip_prefix("zoom:") {
                let _ = app.emit_to("main", "menu://zoom", action);
            } else if event.id() == menu::DETAILS_ID {
                let _ = app.emit_to("main", "menu://details", ());
            } else if let Some(action) = event.id().as_ref().strip_prefix("playback:") {
                let _ = app.emit_to("main", "menu://playback", action);
            } else if let Some(action) = event.id().as_ref().strip_prefix("review:") {
                let _ = app.emit_to("main", "menu://review", action);
            } else if let Some(kind) = event.id().as_ref().strip_prefix("quote:") {
                let _ = app.emit_to("main", "menu://quote", kind);
            } else if let Some(action) = event.id().as_ref().strip_prefix("find:") {
                let _ = app.emit_to("main", "menu://find", action);
            } else if let Some(action) = event.id().as_ref().strip_prefix("annotate:") {
                let _ = app.emit_to("main", "menu://annotate", action);
            } else if event.id() == menu::RETRANSCRIBE_ID {
                let _ = app.emit_to("main", "menu://retranscribe", ());
            } else if event.id() == menu::SOURCE_ID {
                let _ = app.emit_to("main", "menu://source", ());
            } else if event.id() == menu::ABOUT_ID {
                if app.emit_to("main", "menu://open-about", ()).is_err() {
                    let _ = show_about(app, None);
                }
            } else if event.id() == menu::PSEUDONYMISE_ID {
                let _ = app.emit_to("main", "menu://pseudonymise", ());
            } else if event.id() == menu::EXPORT_ID {
                let _ = app.emit_to("main", "menu://export", ());
            } else if event.id() == menu::CLIP_ID {
                let _ = app.emit_to("main", "menu://clip", ());
            } else if event.id() == menu::SEND_ID {
                let _ = app.emit_to("main", "menu://send", ());
            } else if event.id() == menu::CLOSE_ID || event.id() == menu::CLOSE_WINDOW_ID {
                // The window in front. ⌘W closes only the transcript in the
                // main window (#95): without that window the app ends.
                let windows = app.webview_windows();
                if let Some(window) = windows.values().find(|w| w.is_focused().unwrap_or(false)) {
                    if event.id() == menu::CLOSE_ID && window.label() == "main" {
                        let _ = app.emit_to("main", "menu://close", ());
                    } else {
                        let _ = window.close();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_settings,
            set_menu_checked,
            set_menu_language,
            set_find_open,
            copy_text,
            save_clip,
            clip_video_supported,
            find_recording,
            ytdlp_status,
            ytdlp_install,
            ytdlp_remove,
            fetch_link,
            cancel_link,
            discard_link,
            keep_link_audio,
            open_about,
            licence_text,
            probe_file,
            prepare_audio,
            cancel_import,
            discard_audio,
            transcribe,
            cancel_transcription,
            diarize,
            cancel_diarization,
            find_entities,
            list_profiles,
            save_profile,
            delete_profile,
            merge_transcript,
            write_transcript,
            write_export,
            files_exist,
            read_transcript,
            watch_transcript,
            unwatch_transcript,
            save_interim,
            discard_interim,
            speaker_sample,
            detect_language,
            detect_language_in,
            detect_languages_in,
            transcribe_regions,
            whisper_languages,
            supported_extensions,
            read_transcript_source,
            system_locale,
            list_models,
            download_model,
            cancel_model_download,
            delete_model,
            secret_set,
            secret_exists,
            secret_delete,
            notion_check,
            notion_databases,
            notion_columns,
            notion_pages,
            notion_create_database,
            notion_send,
            confluence_check,
            confluence_spaces,
            confluence_pages,
            confluence_send,
            cancel_remote,
            opened::take_opened_files,
            update::update_prepare,
            update::update_discard
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            tauri::RunEvent::ExitRequested { code: Some(tauri::RESTART_EXIT_CODE), .. } => {
                RESTARTING.store(true, std::sync::atomic::Ordering::Relaxed);
            }
            tauri::RunEvent::Exit => {
                // First: exit_cleanly may end the process at once.
                update::install_prepared(app);
                exit_cleanly(app);
            }
            // Finder "Open With", a double click and the Dock icon (#83).
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => opened::open(app, opened::paths_of(&urls)),
            _ => {}
        });
}

fn sys_locale_lang() -> String {
    sys_locale::get_locale().unwrap_or_else(|| "en".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_recording_next_to_the_transcript() {
        let dir = std::env::temp_dir().join(format!("tt-rec-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let md = dir.join("interview.md");
        let audio = dir.join("interview.m4a");
        std::fs::write(&audio, b"x").unwrap();
        assert_eq!(
            recording_candidate(&md, Some("interview.m4a"), None),
            Some(audio.clone())
        );
        // Only the file name counts.
        assert_eq!(
            recording_candidate(&md, Some("/elsewhere/interview.m4a"), None),
            Some(audio.clone())
        );
        assert_eq!(recording_candidate(&md, Some("missing.m4a"), None), None);
        assert_eq!(
            recording_candidate(&md, None, Some(audio.clone())),
            Some(audio.clone())
        );
        assert_eq!(
            recording_candidate(&md, None, Some(dir.join("gone.wav"))),
            None
        );
        // A link: the audio kept under the transcript's name (#19).
        assert_eq!(
            recording_candidate(&md, Some("https://youtu.be/x"), None),
            Some(audio.clone())
        );
        // An imported transcript names its text file, which is no recording (#18).
        std::fs::write(dir.join("meet.txt"), b"Anna: Hallo").unwrap();
        assert_eq!(recording_candidate(&md, Some("meet.txt"), None), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
