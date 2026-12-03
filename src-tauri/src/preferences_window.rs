use crate::imaging::NativeError;
use tauri::{Emitter, Manager};

pub const LABEL: &str = "preferences";
pub fn validate_label(label: &str) -> Result<(), NativeError> {
    if matches!(label, "main" | LABEL) { Ok(()) }
    else { Err(NativeError::new("forbidden_window", "Preferences are only available in the workspace or Settings window.")) }
}
pub fn changed(app: &tauri::AppHandle) { let _ = app.emit_to("main", "fershot-preferences-updated", ()); }
/// Settings are revealed only once their content has rendered, so a menu-bar "Settings…" or
/// "Check for Updates" never shows an empty window first. A bounded fallback still reveals it.
static PENDING_REVEAL:std::sync::Mutex<Option<(&'static str,u64)>>=std::sync::Mutex::new(None);
static REVEAL_SEQUENCE:std::sync::atomic::AtomicU64=std::sync::atomic::AtomicU64::new(0);
const REVEAL_FALLBACK:std::time::Duration=std::time::Duration::from_millis(1000);
fn take_pending(label:&str,token:Option<u64>)->bool{let Ok(mut pending)=PENDING_REVEAL.lock()else{return false};match *pending{Some((owner,id))if owner==label&&token.is_none_or(|token|token==id)=>{*pending=None;true}_=>false}}
pub(crate) fn reveal_when_ready(app:&tauri::AppHandle,label:&'static str){
    let token=REVEAL_SEQUENCE.fetch_add(1,std::sync::atomic::Ordering::AcqRel)+1;
    if let Ok(mut pending)=PENDING_REVEAL.lock(){*pending=Some((label,token));}
    let app=app.clone();
    std::thread::spawn(move||{std::thread::sleep(REVEAL_FALLBACK);if take_pending(label,Some(token))&&let Some(window)=app.get_webview_window(label){let _=crate::lifecycle::bring_to_front(&window);}});
}
/// Called by a renderer once its requested content (Settings, or a Library/Edit view) is committed.
#[tauri::command]
pub fn content_ready(window: tauri::WebviewWindow) -> Result<(), NativeError> {
    let label=window.label();if !matches!(label,"main"|LABEL){return Err(NativeError::new("forbidden_window","This operation belongs to Settings."));}
    if take_pending(label,None){crate::lifecycle::bring_to_front(&window).map_err(|e|NativeError::new("preferences_window_failed",e.to_string()))?;}
    Ok(())
}
pub fn open(app: &tauri::AppHandle) -> Result<(), NativeError> {
    open_tab(app, None)
}
pub(crate) fn open_tab(app: &tauri::AppHandle, tab: Option<&str>) -> Result<(), NativeError> {
    crate::lifecycle::preserve_settings_activation();
    let tab=tab.filter(|tab|matches!(*tab,"general"|"hotkeys"|"uploading"|"advanced"|"cli"|"updates"));
    if crate::window_layout::unified(app) { return crate::window_layout::open_settings(app, tab); }
    let failure = |e: tauri::Error| NativeError::new("preferences_window_failed", e.to_string());
    let on_top=app.get_webview_window("main").is_some_and(|window|window.is_always_on_top().unwrap_or(false));
    if let Some(window) = app.get_webview_window(LABEL) {
        window.set_always_on_top(on_top).map_err(failure)?;
        if let Some(tab)=tab { let _=window.emit("fershot-preferences-tab",tab); }
        return crate::lifecycle::bring_to_front(&window).map_err(failure);
    }
    let url=format!("index.html?preferences{}",tab.map(|t|format!("&tab={t}")).unwrap_or_default());
    let builder=tauri::WebviewWindowBuilder::new(app, LABEL, tauri::WebviewUrl::App(url.into()))
        .title("FerShot X — Settings").inner_size(532.0, 637.0).visible(false)
        .resizable(false).maximizable(false).minimizable(false).always_on_top(on_top);
    #[cfg(target_os="macos")]
    let builder=builder.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true);
    let window=builder.build().map_err(failure)?;
    crate::lifecycle::apply_material(&window);
    // A new webview has nothing to paint yet: show it when the renderer reports Settings ready.
    reveal_when_ready(app, LABEL);
    Ok(())
}
#[tauri::command]
pub async fn open_preferences_window(tab: Option<String>, window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<(), NativeError> {
    crate::library_window::validate_reader(window.label())?; open_tab(&app,tab.as_deref())
}
#[cfg(test)]
mod reveal_tests {
    #[test] fn a_ready_signal_or_the_fallback_reveals_once_and_never_for_another_window() {
        *super::PENDING_REVEAL.lock().unwrap()=Some(("main",7));
        assert!(!super::take_pending("preferences",None));
        assert!(!super::take_pending("main",Some(6)), "a stale fallback must not reveal a newer request");
        assert!(super::take_pending("main",None));
        assert!(!super::take_pending("main",Some(7)), "the fallback must not reveal again after the ready signal");
    }
}
#[cfg(test)]
mod tests {
    #[test] fn settings_scope_does_not_grant_image_or_secondary_window_privileges() {
        assert!(super::validate_label("preferences").is_ok()); assert!(super::validate_label("main").is_ok());
        for label in ["pin-1", "print-1", "preferences-old", ""] { assert!(super::validate_label(label).is_err()); }
        assert!(crate::imaging::validate_window_label("preferences").is_err());
    }
}
