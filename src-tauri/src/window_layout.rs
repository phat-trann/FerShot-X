//! Retained-window routing. Only the layout mode is persisted; UI destinations are session state.
use crate::{application_preferences::{self, Document}, imaging::NativeError};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{Emitter, Manager};

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode { #[default] Separate, Unified }
#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum View { #[default] Library, Edit }
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot { pub mode: Mode, pub view: View, pub settings_tab: Option<String>, pub revision: u64,
    #[serde(skip)] pub editor_geometry: Option<(u32,u32,bool)>,
    #[serde(skip)] initialized: bool,
}
#[derive(Default)]
pub struct LayoutStore(Mutex<Snapshot>);
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Saved { version: u8, mode: Mode }
fn failure() -> NativeError { NativeError::new("settings_failed", "Window layout could not be changed. Retry from Settings.") }
fn snapshot(app: &tauri::AppHandle) -> Result<Snapshot, NativeError> {
    app.state::<LayoutStore>().0.lock().map(|state| state.clone()).map_err(|_| failure())
}
pub fn unified(app: &tauri::AppHandle) -> bool { snapshot(app).is_ok_and(|state| state.mode == Mode::Unified) }
pub fn host(mode:Mode,view:View)->&'static str { match(mode,view){(Mode::Separate,View::Library)=>"library",_=>"main"} }
pub fn library_host(app: &tauri::AppHandle) -> &'static str { host(if unified(app){Mode::Unified}else{Mode::Separate},View::Library) }
pub fn library_allowed(mode:Mode,label:&str)->bool { label=="library"||(mode==Mode::Unified&&label=="main") }
pub fn remember_editor_geometry(app:&tauri::AppHandle,width:u32,height:u32,video:bool)->Result<(),NativeError>{
    let store=app.state::<LayoutStore>();let mut state=store.0.lock().map_err(|_|failure())?;state.editor_geometry=Some((width,height,video));Ok(())
}
fn owns_editor(state:&Snapshot)->bool { state.settings_tab.is_none()&&(state.mode==Mode::Separate||state.view==View::Edit) }
pub fn editor_active(app:&tauri::AppHandle)->bool { snapshot(app).is_ok_and(|state|owns_editor(&state)) }
pub fn settings_open(app: &tauri::AppHandle) -> bool { snapshot(app).is_ok_and(|state| state.settings_tab.is_some()) }
fn publish(app: &tauri::AppHandle, state: &Snapshot) {
    for label in ["main", "library", "preferences"] { let _ = app.emit_to(label, "fershot-window-layout", state); }
}
fn change(app: &tauri::AppHandle, update: impl FnOnce(&mut Snapshot)) -> Result<Snapshot, NativeError> {
    let state = { let store = app.state::<LayoutStore>(); let mut state = store.0.lock().map_err(|_| failure())?;
        update(&mut state); state.revision += 1; state.clone() };
    publish(app, &state); Ok(state)
}
/// Returns whether the view actually changed (and was published).
pub fn select(app: &tauri::AppHandle, view: View) -> Result<bool, NativeError> {
    let current=snapshot(app)?;if current.view==view{return Ok(false);}
    // A tray destination may change behind Settings; never discard unflushed fields.
    change(app, |state| { state.view = view; })?; Ok(true)
}
pub fn dismiss_settings(app: &tauri::AppHandle) -> Result<(), NativeError> {
    change(app, |state| state.settings_tab = None)?; Ok(())
}
pub fn open_settings(app: &tauri::AppHandle, tab: Option<&str>) -> Result<(), NativeError> {
    let window = app.get_webview_window("main").ok_or_else(failure)?;
    // Open the panel first; a hidden window is revealed only after Settings has rendered.
    let tab=tab.unwrap_or("general");
    change(app, |state| state.settings_tab = Some(tab.to_owned()))?;
    let _=app.emit_to("main","fershot-preferences-tab",tab);
    if window.is_visible().unwrap_or(false){window.set_focus().map_err(|_|failure())?;}else{crate::preferences_window::reveal_when_ready(app,"main");}
    Ok(())
}
fn initialize(state:&mut Snapshot,read:impl FnOnce()->Result<Mode,NativeError>)->Result<bool,NativeError>{
    if state.initialized{return Ok(false);}
    let mode=read()?;state.mode=mode;state.initialized=true;state.revision+=1;Ok(true)
}
pub fn restore(app: &tauri::AppHandle) -> Result<(), NativeError> {
    // Configured webviews can request their route during setup. Initialize under
    // the same lock on either path so an early read never freezes the default mode.
    let state = {
        let store=app.state::<LayoutStore>();let mut state=store.0.lock().map_err(|_|failure())?;
        let initialized=initialize(&mut state,||{
            let dir = app.path().app_config_dir().map_err(|_| failure())?;
            match application_preferences::read_document(&dir, Document::WindowLayout)? {
                Some(raw) => { let saved: Saved = serde_json::from_slice(&raw).map_err(|_| failure())?;
                    if saved.version != 1 { return Err(failure()); } Ok(saved.mode) },
                None => Ok(Mode::Separate),
            }
        })?;
        if !initialized{return Ok(());}state.clone()
    };
    publish(app,&state);Ok(())
}
#[tauri::command]
pub fn read_window_layout(window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<Snapshot, NativeError> {
    if !matches!(window.label(), "main" | "library" | "preferences") { return Err(failure()); }
    restore(&app)?;snapshot(&app)
}
#[tauri::command]
pub fn select_window_view(view: View, window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<(), NativeError> {
    crate::imaging::validate_window_label(window.label())?;
    if !unified(&app) { return Err(failure()); }
    select(&app, view).map(|_|())
}
#[tauri::command]
pub fn close_settings_panel(window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<(), NativeError> {
    crate::imaging::validate_window_label(window.label())?; dismiss_settings(&app)
}
#[tauri::command]
pub fn set_window_layout(mode: Mode, window: tauri::WebviewWindow, app: tauri::AppHandle, jobs: tauri::State<'_, crate::imaging::NativeJobs>) -> Result<Snapshot, NativeError> {
    crate::preferences_window::validate_label(window.label())?;
    let _guard = jobs.acquire()?;
    if crate::recording::active(&app) { return Err(NativeError::new("busy", "Stop recording before changing the window layout.")); }
    let before = snapshot(&app)?;
    if before.mode == mode { return Ok(before); }
    let dir = app.path().app_config_dir().map_err(|_| failure())?;
    // Persist before switching. A failed write must never move or hide the user's windows.
    let raw = serde_json::to_vec(&Saved { version: 1, mode }).map_err(|_| failure())?;
    application_preferences::write_document(&dir, Document::WindowLayout, &raw)?;
    let next = change(&app, |state| { state.mode = mode; state.settings_tab = if mode == Mode::Unified { Some("general".into()) } else { None }; })?;
    let result = (|| {
        if mode == Mode::Unified {
            if let Some(preferences) = app.get_webview_window("preferences") { preferences.hide().map_err(|_| failure())?; }
            if let Some(library) = app.get_webview_window("library") { library.hide().map_err(|_| failure())?; }
            let main = app.get_webview_window("main").ok_or_else(failure)?;
            crate::lifecycle::bring_to_front(&main).map_err(|_| failure())?;
        } else {
            if before.view==View::Edit {
                if let (Some((width,height,video)),Some(main))=(before.editor_geometry,app.get_webview_window("main")) {
                    if let Err(error)=crate::library_window::fit_editor_window(width,height,Some(video),main){if error.code!="window_failed"{return Err(error);}}
                }
            }
            crate::library_window::show(&app, if before.view == View::Edit { "main" } else { "library" })?;
            crate::preferences_window::open_tab(&app, Some("general"))?;
        }
        Ok::<_, NativeError>(())
    })();
    if let Err(error) = result {
        let rollback = serde_json::to_vec(&Saved { version: 1, mode: before.mode }).map_err(|_| failure())?;
        application_preferences::write_document(&dir, Document::WindowLayout, &rollback)?;
        change(&app, |state| { state.mode = before.mode; state.view = before.view; state.settings_tab = before.settings_tab.clone(); })?;
        if before.mode == Mode::Separate { let _ = crate::library_window::show(&app, if before.view == View::Edit { "main" } else { "library" }); let _ = crate::preferences_window::open_tab(&app, Some("general")); }
        return Err(error);
    }
    Ok(next)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn routing_and_library_scope_follow_the_mode_without_granting_capture_to_library() {
        assert_eq!(host(Mode::Separate,View::Library),"library");
        assert_eq!(host(Mode::Separate,View::Edit),"main");
        for view in [View::Library,View::Edit]{assert_eq!(host(Mode::Unified,view),"main");}
        assert!(!library_allowed(Mode::Separate,"main"));assert!(library_allowed(Mode::Unified,"main"));
        for mode in [Mode::Separate,Mode::Unified]{assert!(library_allowed(mode,"library"));for label in ["preferences","pin-1",""]{assert!(!library_allowed(mode,label));}}
        assert!(crate::imaging::validate_window_label("library").is_err());
    }
    #[test] fn persistence_is_independent_of_media_and_application_settings() {
        let dir=tempfile::tempdir().unwrap();let settings=dir.path().join("fershot-application-preferences.json");
        std::fs::write(&settings,b"generated existing preferences").unwrap();
        for mode in [Mode::Unified,Mode::Separate]{
            let bytes=serde_json::to_vec(&Saved{version:1,mode}).unwrap();
            application_preferences::write_document(dir.path(),Document::WindowLayout,&bytes).unwrap();
            let read=application_preferences::read_document(dir.path(),Document::WindowLayout).unwrap().unwrap();
            assert_eq!(serde_json::from_slice::<Saved>(&read).unwrap().mode,mode);
            assert_eq!(std::fs::read(&settings).unwrap(),b"generated existing preferences");
        }
        let value=serde_json::to_value(Snapshot{editor_geometry:Some((600,400,false)),..Snapshot::default()}).unwrap();
        assert!(value.get("editor_geometry").is_none());assert!(value.get("editorGeometry").is_none());
    }
    #[test] fn only_the_editor_view_owns_output_accelerators_and_document_close() {
        let mut state=Snapshot::default();assert!(owns_editor(&state));
        state.mode=Mode::Unified;assert!(!owns_editor(&state));
        state.view=View::Edit;assert!(owns_editor(&state));
        state.settings_tab=Some("general".into());assert!(!owns_editor(&state));
    }
    #[test] fn early_route_read_and_setup_share_one_retryable_initialization() {
        let mut state=Snapshot::default();assert!(initialize(&mut state,||Err(failure())).is_err());
        assert!(!state.initialized);assert_eq!(state.revision,0);
        assert!(initialize(&mut state,||Ok(Mode::Unified)).unwrap());assert_eq!(state.mode,Mode::Unified);
        state.mode=Mode::Separate;state.view=View::Edit;
        assert!(!initialize(&mut state,||panic!("setup must not reload after the first route read")).unwrap());
        assert_eq!(state.mode,Mode::Separate);assert_eq!(state.view,View::Edit);assert_eq!(state.revision,1);
    }
    #[test] fn saved_layout_is_versioned_and_rejects_unknown_modes() {
        let saved: Saved = serde_json::from_str(r#"{"version":1,"mode":"unified"}"#).unwrap();
        assert_eq!(saved.mode, Mode::Unified);
        assert!(serde_json::from_str::<Saved>(r#"{"version":1,"mode":"tabs","password":"private"}"#).is_err());
        assert_eq!(Snapshot::default().mode, Mode::Separate);
        assert_eq!(serde_json::to_value(Saved { version: 1, mode: Mode::Separate }).unwrap(), serde_json::json!({"version":1,"mode":"separate"}));
    }
}
