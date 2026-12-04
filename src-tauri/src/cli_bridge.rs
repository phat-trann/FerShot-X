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
struct Request { command: String, #[serde(default)] paths: Vec<String>, #[serde(default, skip_serializing_if = "Option::is_none")] mode: Option<String>, #[serde(default)] upload: bool }
#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct FileResult { path: String, #[serde(skip_serializing_if = "Option::is_none")] url: Option<String>, #[serde(skip_serializing_if = "Option::is_none")] error: Option<String> }
#[derive(Serialize, Deserialize, Debug, PartialEq)]
struct Response { #[serde(skip_serializing_if = "Option::is_none")] results: Option<Vec<FileResult>>, #[serde(skip_serializing_if = "Option::is_none")] error: Option<String> }
/// Bridge operations, injectable for tests.
trait Bridge { fn upload(&mut self, path: PathBuf) -> Result<String, String>; fn capture(&mut self, mode: &str) -> Result<PathBuf, String>; }
struct AppBridge<'a>(&'a tauri::AppHandle);
impl Bridge for AppBridge<'_> {
    fn upload(&mut self, path: PathBuf) -> Result<String, String> { crate::ftp::upload_now(self.0, path).map_err(|error| error.message) }
    fn capture(&mut self, mode: &str) -> Result<PathBuf, String> { capture_to_cache(self.0, mode).map_err(|error| error.message) }
}
const MAX_CACHED_CAPTURES: usize = 50;
/// Capture like the menu does (app windows hidden, display under the pointer for Screen) into the app's
/// private cache folder, keeping only the newest captures. The CLI copies it out if asked.
fn capture_to_cache(app: &tauri::AppHandle, mode: &str) -> Result<PathBuf, NativeError> {
    use fershot_capture_core::CaptureMode;
    let jobs = app.state::<crate::imaging::NativeJobs>();
    let guard = tauri::async_runtime::block_on(jobs.acquire_soon(std::time::Duration::from_secs(3)))?;
    crate::recording::ensure_idle(app)?;
    let mode = match mode { "screen" => CaptureMode::Region(crate::display_capture::under_pointer()?.rect), "area" => CaptureMode::Area, "window" => CaptureMode::Window, _ => return Err(fail("Use --area, --screen or --window.")) };
    let visible: Vec<_> = ["main", "library", "preferences"].into_iter().filter_map(|label| app.get_webview_window(label)).filter(|window| window.is_visible().unwrap_or(false)).collect();
    for window in &visible { let _ = window.hide(); }
    if !visible.is_empty() { std::thread::sleep(std::time::Duration::from_millis(150)); }
    let captured = fershot_capture_core::capture(mode);
    for window in &visible { let _ = window.show(); }
    drop(guard);
    let captured = captured.map_err(|error| match error { fershot_capture_core::CaptureError::Cancelled => NativeError::new("cancelled", "Capture cancelled."), fershot_capture_core::CaptureError::PermissionDenied => NativeError::new("permission_denied", "Allow Screen Recording for FerShot X in System Settings."), _ => fail("Capture failed.") })?;
    let bytes = captured.read().map_err(|_| fail("Captured pixels could not be read."))?;
    let dir = app.path().app_cache_dir().map_err(|_| fail("Cache folder is unavailable."))?.join("cli-captures");
    std::fs::create_dir_all(&dir).map_err(|_| fail("Cache folder is unavailable."))?;
    let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|time| time.as_millis()).unwrap_or_default();
    let path = dir.join(format!("capture-{stamp}.png"));
    std::fs::write(&path, bytes).map_err(|_| fail("The capture could not be saved."))?;
    let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    let mut files: Vec<_> = std::fs::read_dir(&dir).map(|entries| entries.flatten().map(|entry| entry.path()).filter(|path| path.extension().is_some_and(|ext| ext == "png")).collect()).unwrap_or_default();
    files.sort();
    if files.len() > MAX_CACHED_CAPTURES { for old in &files[..files.len() - MAX_CACHED_CAPTURES] { let _ = std::fs::remove_file(old); } }
    Ok(path)
}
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
    let response = match read { Ok(_) => respond(&line, ENABLED.load(Ordering::Acquire), &mut AppBridge(app)), Err(_) => refusal("The request could not be read.") };
    let mut writer = &stream;
    if let Ok(mut body) = serde_json::to_vec(&response) { body.push(b'\n'); let _ = writer.write_all(&body); }
}
fn refusal(message: &str) -> Response { Response { results: None, error: Some(message.into()) } }
fn respond(line: &str, enabled: bool, bridge: &mut impl Bridge) -> Response {
    if !enabled { return refusal("Command-line uploads are off. Turn on Settings → CLI → Allow command-line uploads in FerShot X."); }
    let Ok(request) = serde_json::from_str::<Request>(line.trim()) else { return refusal("Invalid request."); };
    if request.command == "capture" {
        let mode = request.mode.as_deref().unwrap_or("area");
        let path = match bridge.capture(mode) { Ok(path) => path, Err(error) => return refusal(&error) };
        let shown = path.to_string_lossy().into_owned();
        let result = if request.upload { match bridge.upload(path) { Ok(url) => FileResult { path: shown, url: Some(url), error: None }, Err(error) => FileResult { path: shown, url: None, error: Some(error) } } } else { FileResult { path: shown, url: None, error: None } };
        return Response { results: Some(vec![result]), error: None };
    }
    if request.command != "upload" { return refusal("Unknown command."); }
    if request.paths.is_empty() || request.paths.len() > MAX_FILES { return refusal("Upload between 1 and 50 images at a time."); }
    let results = request.paths.into_iter().map(|raw| {
        let path = PathBuf::from(&raw);
        let outcome = if path.is_absolute() { bridge.upload(path) } else { Err("Use an absolute file path.".into()) };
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

const HELP: &str = "Usage:\n  fershot upload [--json] [--copy] <image>...\n  fershot capture [--area|--screen|--window] [--upload] [--output <file.png>] [--json] [--copy]\n  fershot mcp\n\nupload   Uploads PNG or JPEG images (up to 50, 20 MiB each) to your FerShot X FTP server and prints one public URL per image.\ncapture  Takes a screenshot (you select the area or window) and prints its PNG path; --upload prints its URL instead.\nmcp      Runs an MCP server on stdin/stdout with the upload_images and capture_screenshot tools.\n\n  --json    print [{\"path\",\"url\"|\"error\"}] instead of plain lines\n  --copy    also copy the printed URLs (or path) to the clipboard\n  --output  copy the capture to this file\n\nFerShot X is started if needed; Settings → CLI → Allow command-line uploads must be on.\nExit status: 0 success, 1 some files failed, 2 usage error, 3 app unavailable, uploads off or capture failed.\n";

/// Command-line entry. Returns an exit code when this process was started as a CLI, otherwise None.
pub fn cli_main() -> Option<i32> {
    let mut args = std::env::args();
    let program = args.next().unwrap_or_default();
    let rest: Vec<String> = args.collect();
    let as_command = Path::new(&program).file_name().is_some_and(|name| name == "fershot");
    let first = rest.first().map(String::as_str);
    if !as_command && !matches!(first, Some("upload" | "capture" | "mcp" | "help" | "--help" | "-h")) { return None; }
    Some(run_cli(&rest))
}
fn run_cli(args: &[String]) -> i32 {
    let command = args.first().map(String::as_str);
    match command {
        Some("upload" | "capture") => {}
        Some("mcp") => return crate::cli_bridge::mcp::serve(),
        Some("help" | "--help" | "-h") | None => { print!("{HELP}"); return if args.is_empty() { 2 } else { 0 }; }
        Some(_) => { eprint!("{HELP}"); return 2; }
    }
    let flags: Vec<&str> = args.iter().skip(1).map(String::as_str).collect();
    let json = flags.contains(&"--json");
    let copy = flags.contains(&"--copy");
    let request = if command == Some("capture") {
        let mode = if flags.contains(&"--screen") { "screen" } else if flags.contains(&"--window") { "window" } else { "area" };
        Request { command: "capture".into(), paths: vec![], mode: Some(mode.into()), upload: flags.contains(&"--upload") }
    } else {
        let files: Vec<&&str> = flags.iter().filter(|arg| !arg.starts_with("--")).collect();
        if files.is_empty() { eprint!("{HELP}"); return 2; }
        let cwd = std::env::current_dir().unwrap_or_default();
        let mut paths = Vec::new();
        for file in files { match std::fs::canonicalize(cwd.join(file)) { Ok(real) => paths.push(real.to_string_lossy().into_owned()), Err(_) => { eprintln!("fershot: {file}: file not found"); return 2; } } }
        Request { command: "upload".into(), paths, mode: None, upload: false }
    };
    let output = flags.iter().position(|arg| *arg == "--output").and_then(|index| flags.get(index + 1)).map(|path| std::env::current_dir().unwrap_or_default().join(path));
    let response = match send(&request) { Ok(response) => response, Err(message) => { eprintln!("fershot: {message}"); return 3; } };
    if let Some(error) = response.error { eprintln!("fershot: {error}"); return 3; }
    let mut results = response.results.unwrap_or_default();
    if let (Some(output), Some(result)) = (output, results.first_mut()) {
        if std::fs::copy(&result.path, &output).is_err() { eprintln!("fershot: could not write {}", output.display()); return 3; }
        result.path = output.to_string_lossy().into_owned();
    }
    let lines: Vec<String> = results.iter().filter_map(|result| result.url.clone().or_else(|| (request.command == "capture" && result.error.is_none()).then(|| result.path.clone()))).collect();
    if json { println!("{}", serde_json::to_string(&results).unwrap_or_else(|_| "[]".into())); }
    else { for line in &lines { println!("{line}"); } for result in &results { if let Some(error) = &result.error { eprintln!("fershot: {}: {}", result.path, error); } } }
    if copy && !lines.is_empty() { copy_to_clipboard(&lines.join("\n")); }
    if results.iter().all(|result| result.error.is_none()) { 0 } else { 1 }
}
fn copy_to_clipboard(text: &str) {
    if let Ok(mut child) = std::process::Command::new("/usr/bin/pbcopy").stdin(std::process::Stdio::piped()).spawn() {
        if let Some(mut stdin) = child.stdin.take() { let _ = stdin.write_all(text.as_bytes()); }
        let _ = child.wait();
    }
}
/// Connect to the running app, starting it in the background if needed (up to 15 s).
fn send(request: &Request) -> Result<Response, String> {
    let home = home().ok_or("HOME is not set")?;
    let socket = socket_path(&home);
    if let Ok(response) = exchange(&socket, request) { return Ok(response); }
    let _ = std::process::Command::new("/usr/bin/open").args(["-g", "-b", IDENTIFIER]).status();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
    while std::time::Instant::now() < deadline {
        std::thread::sleep(std::time::Duration::from_millis(300));
        if let Ok(response) = exchange(&socket, request) { return Ok(response); }
    }
    Err("FerShot X could not be reached. Open it, then turn on Settings → CLI → Allow command-line uploads.".into())
}
fn exchange(socket: &Path, request: &Request) -> std::io::Result<Response> {
    let mut stream = UnixStream::connect(socket)?;
    let mut body = serde_json::to_vec(request)?; body.push(b'\n');
    stream.write_all(&body)?;
    let mut line = String::new();
    BufReader::new(stream.take(16 * 1024 * 1024)).read_line(&mut line)?;
    Ok(serde_json::from_str(&line)?)
}

/// Minimal MCP (Model Context Protocol) server over stdio: newline-delimited JSON-RPC 2.0.
pub(crate) mod mcp {
    use super::{send, Request};
    use serde_json::{json, Value};
    use std::io::{BufRead, Write};
    const PROTOCOL: &str = "2025-06-18";
    fn tools() -> Value {
        json!([
            {"name":"upload_images","description":"Upload local PNG or JPEG files (absolute paths, up to 50, 20 MiB each) to the user's FTP server with FerShot X and return their public URLs.",
             "inputSchema":{"type":"object","properties":{"paths":{"type":"array","items":{"type":"string"},"minItems":1,"maxItems":50,"description":"Absolute file paths"}},"required":["paths"]}},
            {"name":"capture_screenshot","description":"Ask the user to take a screenshot with FerShot X (they select the area or window) and return the PNG path, or its public URL when upload is true.",
             "inputSchema":{"type":"object","properties":{"mode":{"type":"string","enum":["area","window","screen"],"default":"area"},"upload":{"type":"boolean","default":false}}}}
        ])
    }
    /// Handle one JSON-RPC message; `None` for notifications.
    pub(super) fn handle(message: &Value, call: &mut impl FnMut(Request) -> Result<super::Response, String>) -> Option<Value> {
        let id = message.get("id").cloned()?;
        let method = message.get("method").and_then(Value::as_str).unwrap_or_default();
        let result = match method {
            "initialize" => Ok(json!({"protocolVersion": message.pointer("/params/protocolVersion").and_then(Value::as_str).unwrap_or(PROTOCOL), "capabilities": {"tools": {}}, "serverInfo": {"name": "fershot", "version": env!("CARGO_PKG_VERSION")}})),
            "ping" => Ok(json!({})),
            "tools/list" => Ok(json!({"tools": tools()})),
            "tools/call" => Ok(call_tool(message.get("params").cloned().unwrap_or(Value::Null), call)),
            _ => Err(json!({"code": -32601, "message": "Method not found"})),
        };
        Some(match result { Ok(result) => json!({"jsonrpc": "2.0", "id": id, "result": result}), Err(error) => json!({"jsonrpc": "2.0", "id": id, "error": error}) })
    }
    fn call_tool(params: Value, call: &mut impl FnMut(Request) -> Result<super::Response, String>) -> Value {
        let arguments = params.get("arguments").cloned().unwrap_or(Value::Null);
        let request = match params.get("name").and_then(Value::as_str) {
            Some("upload_images") => {
                let paths: Vec<String> = arguments.get("paths").and_then(Value::as_array).map(|items| items.iter().filter_map(Value::as_str).map(str::to_owned).collect()).unwrap_or_default();
                Request { command: "upload".into(), paths, mode: None, upload: false }
            }
            Some("capture_screenshot") => Request { command: "capture".into(), paths: vec![], mode: Some(arguments.get("mode").and_then(Value::as_str).unwrap_or("area").to_owned()), upload: arguments.get("upload").and_then(Value::as_bool).unwrap_or(false) },
            _ => return json!({"content": [{"type": "text", "text": "Unknown tool."}], "isError": true}),
        };
        match call(request) {
            Err(message) => json!({"content": [{"type": "text", "text": message}], "isError": true}),
            Ok(response) if response.error.is_some() => json!({"content": [{"type": "text", "text": response.error.unwrap_or_default()}], "isError": true}),
            Ok(response) => {
                let results = response.results.unwrap_or_default();
                let text = results.iter().map(|result| match (&result.url, &result.error) { (Some(url), _) => url.clone(), (_, Some(error)) => format!("{}: {}", result.path, error), _ => result.path.clone() }).collect::<Vec<_>>().join("\n");
                json!({"content": [{"type": "text", "text": text}], "structuredContent": {"results": results}, "isError": results.iter().any(|result| result.error.is_some())})
            }
        }
    }
    pub fn serve() -> i32 {
        let stdin = std::io::stdin(); let mut stdout = std::io::stdout();
        let mut call = |request: Request| send(&request);
        for line in stdin.lock().lines() {
            let Ok(line) = line else { break };
            if line.trim().is_empty() { continue; }
            let reply = match serde_json::from_str::<Value>(&line) { Ok(message) => handle(&message, &mut call), Err(_) => Some(json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": "Parse error"}})) };
            if let Some(reply) = reply && writeln!(stdout, "{reply}").and_then(|_| stdout.flush()).is_err() { break; }
        }
        0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Default)] struct Fake { forbid: bool, captured: Vec<String> }
    impl Bridge for Fake {
        fn upload(&mut self, path: PathBuf) -> Result<String, String> { assert!(!self.forbid, "must not upload"); if path.ends_with("ok.png") || path.ends_with("capture.png") { Ok("https://cdn.example/s/a.png".into()) } else { Err("Choose PNG or JPEG images.".into()) } }
        fn capture(&mut self, mode: &str) -> Result<PathBuf, String> { assert!(!self.forbid, "must not capture"); self.captured.push(mode.into()); if mode == "bad" { Err("Use --area, --screen or --window.".into()) } else { Ok(PathBuf::from("/cache/capture.png")) } }
    }
    #[test] fn capture_returns_the_path_or_uploads_it_and_reports_errors() {
        let mut bridge = Fake::default();
        let plain = respond(r#"{"command":"capture","mode":"window"}"#, true, &mut bridge).results.unwrap();
        assert_eq!(plain[0], FileResult { path: "/cache/capture.png".into(), url: None, error: None });
        let uploaded = respond(r#"{"command":"capture","upload":true}"#, true, &mut bridge).results.unwrap();
        assert_eq!(uploaded[0].url.as_deref(), Some("https://cdn.example/s/a.png"));
        assert_eq!(bridge.captured, vec!["window".to_string(), "area".to_string()]);
        assert_eq!(respond(r#"{"command":"capture","mode":"bad"}"#, true, &mut bridge).error.as_deref(), Some("Use --area, --screen or --window."));
    }
    #[test] fn mcp_lists_tools_and_maps_calls_to_bridge_requests() {
        use serde_json::json;
        let mut seen = Vec::new();
        let mut call = |request: Request| { seen.push(request.command.clone()); Ok(Response { results: Some(vec![FileResult { path: "/a.png".into(), url: Some("https://cdn.example/a.png".into()), error: None }]), error: None }) };
        let init = mcp::handle(&json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}), &mut call).unwrap();
        assert_eq!(init["result"]["serverInfo"]["name"], "fershot"); assert!(init["result"]["capabilities"]["tools"].is_object());
        assert!(mcp::handle(&json!({"jsonrpc":"2.0","method":"notifications/initialized"}), &mut call).is_none());
        let list = mcp::handle(&json!({"jsonrpc":"2.0","id":2,"method":"tools/list"}), &mut call).unwrap();
        let names: Vec<_> = list["result"]["tools"].as_array().unwrap().iter().map(|tool| tool["name"].as_str().unwrap().to_owned()).collect();
        assert_eq!(names, ["upload_images", "capture_screenshot"]);
        let upload = mcp::handle(&json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"upload_images","arguments":{"paths":["/a.png"]}}}), &mut call).unwrap();
        assert_eq!(upload["result"]["content"][0]["text"], "https://cdn.example/a.png"); assert_eq!(upload["result"]["isError"], false);
        let _ = mcp::handle(&json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"capture_screenshot","arguments":{"upload":true}}}), &mut call).unwrap();
        let unknown = mcp::handle(&json!({"jsonrpc":"2.0","id":5,"method":"resources/list"}), &mut call).unwrap();
        drop(call);
        assert_eq!(seen, ["upload", "capture"]);
        assert_eq!(unknown["error"]["code"], -32601);
        let failed = mcp::handle(&json!({"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"upload_images","arguments":{"paths":["/a.png"]}}}), &mut |_: Request| Err("FerShot X could not be reached.".to_string())).unwrap();
        assert_eq!(failed["result"]["isError"], true);
    }
    #[test] fn requests_are_refused_unless_enabled_and_well_formed() {
        let mut never = Fake { forbid: true, ..Fake::default() };
        assert!(respond(r#"{"command":"upload","paths":["/tmp/a.png"]}"#, false, &mut never).error.unwrap().contains("off"));
        assert_eq!(respond("not json", true, &mut never).error.as_deref(), Some("Invalid request."));
        assert_eq!(respond(r#"{"command":"delete","paths":["/a"]}"#, true, &mut never).error.as_deref(), Some("Unknown command."));
        assert!(respond(r#"{"command":"upload","paths":[]}"#, true, &mut never).error.is_some());
        let many = serde_json::to_string(&Request { command: "upload".into(), paths: vec!["/a.png".into(); 51], mode: None, upload: false }).unwrap();
        assert!(respond(&many, true, &mut never).error.is_some());
        assert!(respond(r#"{"command":"upload","paths":["/a"],"extra":1}"#, true, &mut never).error.is_some());
    }
    #[test] fn each_file_reports_its_url_or_error_and_relative_paths_are_rejected() {
        let response = respond(r#"{"command":"upload","paths":["/ok.png","/bad.png","relative.png"]}"#, true, &mut Fake::default());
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
            let response = respond(&line, true, &mut Fake::default()); let mut writer = &stream; writer.write_all(&[serde_json::to_vec(&response).unwrap(), b"\n".to_vec()].concat()).unwrap(); });
        let response = exchange(&path, &Request { command: "upload".into(), paths: vec!["/ok.png".into()], mode: None, upload: false }).unwrap();
        server.join().unwrap();
        assert_eq!(response.results.unwrap()[0].url.as_deref(), Some("https://cdn.example/s/a.png"));
    }
}
