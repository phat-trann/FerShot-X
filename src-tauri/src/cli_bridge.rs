//! Command-line uploads for scripts and AI agents: `fershot upload <images…>` asks the running app to upload
//! them through the normal FTP queue and prints their public URLs. The socket lives in the app's private
//! data folder with owner-only permissions, and requests are refused unless the user enabled
//! "Allow command-line uploads" in Settings → CLI. Request/response bodies are never logged.
use crate::{application_preferences::{self, Document}, imaging::NativeError};
use serde::{Deserialize, Serialize};
use std::{io::{BufRead, BufReader, Read, Write}, os::unix::{fs::{FileTypeExt, PermissionsExt}, net::{UnixListener, UnixStream}}, path::{Path, PathBuf}, sync::atomic::{AtomicBool, Ordering}};
use tauri::Manager;

const IDENTIFIER: &str = "dev.fershot.x";
const SOCKET: &str = "cli.sock";
const MAX_REQUEST: u64 = 256 * 1024;
const MAX_FILES: usize = 50;
static ENABLED: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Saved { version: u8, enabled: bool }
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Request { command: String, paths: Vec<String> }
#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct FileResult { path: String, #[serde(skip_serializing_if = "Option::is_none")] url: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] error: Option<String> }
#[derive(Serialize, Deserialize, Debug, PartialEq)]
struct Response { #[serde(skip_serializing_if = "Option::is_none")] results: Option<Vec<FileResult>>, #[serde(skip_serializing_if = "Option::is_none")] error: Option<String> }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CliStatus { enabled: bool, binary_path: String, command_path: String, installed: bool, on_path: bool }

fn fail(message: &str) -> NativeError { NativeError::new("settings_failed", message) }
fn home() -> Option<PathBuf> { std::env::var_os("HOME").map(PathBuf::from).filter(|home| home.is_absolute()) }
/// Same folder as Tauri's app_config_dir on macOS, computed without a running app for the client.
fn socket_path(home: &Path) -> PathBuf { home.join("Library/Application Support").join(IDENTIFIER).join(SOCKET) }
fn command_path(home: &Path) -> PathBuf { home.join(".local/bin/fershot") }

fn load(dir: &Path) -> bool {
    application_preferences::read_document(dir, Document::CliAccess).ok().flatten()
        .and_then(|raw| serde_json::from_slice::<Saved>(&raw).ok()).is_some_and(|saved| saved.version == 1 && saved.enabled)
}

/// Start listening for the lifetime of the app. Requests are checked against the setting each time.
pub fn start(app: &tauri::AppHandle) {
    let Ok(dir) = app.path().app_config_dir() else { return };
    ENABLED.store(load(&dir), Ordering::Release);
    let path = dir.join(SOCKET);
    // Replace only a stale socket we created; never follow or delete any other kind of file.
    if let Ok(meta) = std::fs::symlink_metadata(&path) { if meta.file_type().is_socket() { let _ = std::fs::remove_file(&path); } else { return; } }
    let Ok(listener) = UnixListener::bind(&path) else { return };
    let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    let app = app.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let app = app.clone();
            std::thread::spawn(move || serve(&app, stream));
        }
    });
}

fn serve(app: &tauri::AppHandle, stream: UnixStream) {
    let mut line = String::new();
    let read = BufReader::new((&stream).take(MAX_REQUEST)).read_line(&mut line);
    let response = match read { Ok(_) => respond(&line, ENABLED.load(Ordering::Acquire), |path| crate::ftp::upload_now(app, path).map_err(|error| error.message)), Err(_) => refusal("The request could not be read.") };
    let mut writer = &stream;
    if let Ok(mut body) = serde_json::to_vec(&response) { body.push(b'\n'); let _ = writer.write_all(&body); }
}
fn refusal(message: &str) -> Response { Response { results: None, error: Some(message.into()) } }
fn respond(line: &str, enabled: bool, mut upload: impl FnMut(PathBuf) -> Result<String, String>) -> Response {
    if !enabled { return refusal("Command-line uploads are off. Turn on Settings → CLI → Allow command-line uploads in FerShot X."); }
    let Ok(request) = serde_json::from_str::<Request>(line.trim()) else { return refusal("Invalid request."); };
    if request.command != "upload" { return refusal("Unknown command."); }
    if request.paths.is_empty() || request.paths.len() > MAX_FILES { return refusal("Upload between 1 and 50 images at a time."); }
    let results = request.paths.into_iter().map(|raw| {
        let path = PathBuf::from(&raw);
        let outcome = if path.is_absolute() { upload(path) } else { Err("Use an absolute file path.".into()) };
        match outcome { Ok(url) => FileResult { path: raw, url: Some(url), error: None }, Err(error) => FileResult { path: raw, url: None, error: Some(error) } }
    }).collect();
    Response { results: Some(results), error: None }
}

fn status(app: &tauri::AppHandle) -> Result<CliStatus, NativeError> {
    let home = home().ok_or_else(|| fail("Your home folder is unavailable."))?;
    let binary = std::env::current_exe().map_err(|_| fail("The app location is unavailable."))?;
    let command = command_path(&home);
    let installed = std::fs::read_link(&command).is_ok_and(|target| target == binary);
    let bin_dir = home.join(".local/bin");
    let on_path = std::env::var_os("PATH").is_some_and(|value| std::env::split_paths(&value).any(|entry| entry == bin_dir));
    let _ = app;
    Ok(CliStatus { enabled: ENABLED.load(Ordering::Acquire), binary_path: binary.to_string_lossy().into_owned(), command_path: command.to_string_lossy().into_owned(), installed, on_path })
}
#[tauri::command]
pub fn read_cli_access(window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<CliStatus, NativeError> {
    crate::preferences_window::validate_label(window.label())?; status(&app)
}
#[tauri::command]
pub fn set_cli_access(enabled: bool, window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<CliStatus, NativeError> {
    crate::preferences_window::validate_label(window.label())?;
    let dir = app.path().app_config_dir().map_err(|_| fail("Settings folder is unavailable."))?;
    let raw = serde_json::to_vec(&Saved { version: 1, enabled }).map_err(|_| fail("CLI setting could not be saved."))?;
    application_preferences::write_document(&dir, Document::CliAccess, &raw)?;
    ENABLED.store(enabled, Ordering::Release);
    status(&app)
}
/// Link ~/.local/bin/fershot to this app binary. Never replaces a regular file the user put there.
#[tauri::command]
pub fn install_cli_command(window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<CliStatus, NativeError> {
    crate::preferences_window::validate_label(window.label())?;
    let home = home().ok_or_else(|| fail("Your home folder is unavailable."))?;
    let binary = std::env::current_exe().map_err(|_| fail("The app location is unavailable."))?;
    let command = command_path(&home);
    std::fs::create_dir_all(command.parent().ok_or_else(|| fail("Invalid command folder."))?).map_err(|_| fail("~/.local/bin could not be created."))?;
    match std::fs::symlink_metadata(&command) {
        Ok(meta) if meta.file_type().is_symlink() => { std::fs::remove_file(&command).map_err(|_| fail("The old fershot link could not be replaced."))?; }
        Ok(_) => return Err(fail("~/.local/bin/fershot already exists and is not a link. Rename or remove it first.")),
        Err(_) => {}
    }
    std::os::unix::fs::symlink(&binary, &command).map_err(|_| fail("The fershot command could not be installed."))?;
    status(&app)
}

const HELP: &str = "Usage: fershot upload [--json] <image>...\n\nUploads PNG or JPEG images (up to 50, 20 MiB each) to your FerShot X FTP server and prints one public URL per image.\nFerShot X must be running with Settings → CLI → Allow command-line uploads turned on.\n\n  --json   print [{\"path\",\"url\"|\"error\"}] instead of plain URLs\n\nExit status: 0 all uploaded, 1 some failed, 2 usage error, 3 app unavailable or uploads off.\n";

/// Command-line entry. Returns an exit code when this process was started as a CLI, otherwise None.
pub fn cli_main() -> Option<i32> {
    let mut args = std::env::args();
    let program = args.next().unwrap_or_default();
    let rest: Vec<String> = args.collect();
    let as_command = Path::new(&program).file_name().is_some_and(|name| name == "fershot");
    let first = rest.first().map(String::as_str);
    if !as_command && !matches!(first, Some("upload" | "help" | "--help" | "-h")) { return None; }
    Some(run_cli(&rest))
}
fn run_cli(args: &[String]) -> i32 {
    match args.first().map(String::as_str) {
        Some("upload") => {}
        Some("help" | "--help" | "-h") | None => { print!("{HELP}"); return if args.is_empty() { 2 } else { 0 }; }
        Some(_) => { eprint!("{HELP}"); return 2; }
    }
    let json = args.iter().skip(1).any(|arg| arg == "--json");
    let files: Vec<&String> = args.iter().skip(1).filter(|arg| arg.as_str() != "--json").collect();
    if files.is_empty() { eprint!("{HELP}"); return 2; }
    let cwd = std::env::current_dir().unwrap_or_default();
    let mut paths = Vec::new();
    for file in &files {
        let path = cwd.join(file);
        match std::fs::canonicalize(&path) { Ok(real) => paths.push(real.to_string_lossy().into_owned()), Err(_) => { eprintln!("fershot: {file}: file not found"); return 2; } }
    }
    let Some(home) = home() else { eprintln!("fershot: HOME is not set"); return 3; };
    let response = match exchange(&socket_path(&home), &Request { command: "upload".into(), paths }) {
        Ok(response) => response,
        Err(_) => { eprintln!("fershot: FerShot X is not running. Start it, then turn on Settings → CLI → Allow command-line uploads."); return 3; }
    };
    if let Some(error) = response.error { eprintln!("fershot: {error}"); return 3; }
    let results = response.results.unwrap_or_default();
    if json { println!("{}", serde_json::to_string(&results).unwrap_or_else(|_| "[]".into())); }
    else { for result in &results { match (&result.url, &result.error) { (Some(url), _) => println!("{url}"), (_, error) => eprintln!("fershot: {}: {}", result.path, error.as_deref().unwrap_or("upload failed")) } } }
    if results.iter().all(|result| result.url.is_some()) { 0 } else { 1 }
}
fn exchange(socket: &Path, request: &Request) -> std::io::Result<Response> {
    let mut stream = UnixStream::connect(socket)?;
    let mut body = serde_json::to_vec(request)?; body.push(b'\n');
    stream.write_all(&body)?;
    let mut line = String::new();
    BufReader::new(stream.take(16 * 1024 * 1024)).read_line(&mut line)?;
    Ok(serde_json::from_str(&line)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn requests_are_refused_unless_enabled_and_well_formed() {
        let never = |_: PathBuf| -> Result<String, String> { panic!("must not upload") };
        assert!(respond(r#"{"command":"upload","paths":["/tmp/a.png"]}"#, false, never).error.unwrap().contains("off"));
        assert_eq!(respond("not json", true, never).error.as_deref(), Some("Invalid request."));
        assert_eq!(respond(r#"{"command":"delete","paths":["/a"]}"#, true, never).error.as_deref(), Some("Unknown command."));
        assert!(respond(r#"{"command":"upload","paths":[]}"#, true, never).error.is_some());
        let many = serde_json::to_string(&Request { command: "upload".into(), paths: vec!["/a.png".into(); 51] }).unwrap();
        assert!(respond(&many, true, never).error.is_some());
        assert!(respond(r#"{"command":"upload","paths":["/a"],"extra":1}"#, true, never).error.is_some());
    }
    #[test] fn each_file_reports_its_url_or_error_and_relative_paths_are_rejected() {
        let response = respond(r#"{"command":"upload","paths":["/ok.png","/bad.png","relative.png"]}"#, true, |path| if path.ends_with("ok.png") { Ok("https://cdn.example/s/a.png".into()) } else { Err("Choose PNG or JPEG images.".into()) });
        let results = response.results.unwrap();
        assert_eq!(results[0], FileResult { path: "/ok.png".into(), url: Some("https://cdn.example/s/a.png".into()), error: None });
        assert_eq!(results[1].error.as_deref(), Some("Choose PNG or JPEG images."));
        assert_eq!(results[2].error.as_deref(), Some("Use an absolute file path."));
    }
    #[test] fn client_and_app_agree_on_the_socket_location() {
        assert_eq!(socket_path(Path::new("/Users/me")), PathBuf::from("/Users/me/Library/Application Support/dev.fershot.x/cli.sock"));
        assert_eq!(command_path(Path::new("/Users/me")), PathBuf::from("/Users/me/.local/bin/fershot"));
    }
    #[test] fn a_round_trip_over_a_real_local_socket() {
        let dir = tempfile::tempdir().unwrap(); let path = dir.path().join("cli.sock");
        let listener = UnixListener::bind(&path).unwrap();
        let server = std::thread::spawn(move || { let (stream, _) = listener.accept().unwrap(); let mut line = String::new(); BufReader::new(&stream).read_line(&mut line).unwrap();
            let response = respond(&line, true, |_| Ok("https://cdn.example/x.png".into())); let mut writer = &stream; writer.write_all(&[serde_json::to_vec(&response).unwrap(), b"\n".to_vec()].concat()).unwrap(); });
        let response = exchange(&path, &Request { command: "upload".into(), paths: vec!["/x.png".into()] }).unwrap();
        server.join().unwrap();
        assert_eq!(response.results.unwrap()[0].url.as_deref(), Some("https://cdn.example/x.png"));
    }
}
