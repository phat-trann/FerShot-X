//! Hides the stale frame WebKit keeps for a hidden window. A window being revealed is made fully
//! transparent, shown, and made opaque once its renderer has painted a fresh frame (bounded fallback).
use crate::imaging::NativeError;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

const FALLBACK: std::time::Duration = std::time::Duration::from_millis(300);
static PENDING: Mutex<Vec<(String, u64)>> = Mutex::new(Vec::new());
static SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn set_alpha(window: &tauri::WebviewWindow, alpha: f64) {
    #[cfg(target_os = "macos")]
    {
        let handle = window.clone();
        // Queued on the main thread before the following show, so the window never appears opaque first.
        let _ = window.run_on_main_thread(move || {
            if let Ok(pointer) = handle.ns_window() {
                // Tauri owns this NSWindow; it is borrowed only for this main-thread call.
                if let Some(native) = unsafe { pointer.cast::<objc2_app_kit::NSWindow>().as_ref() } { native.setAlphaValue(alpha); }
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (window, alpha);
}

/// Take the pending entry for `label` (matching `token` when given). Returns true when it was pending.
fn take(label: &str, token: Option<u64>) -> bool {
    let Ok(mut pending) = PENDING.lock() else { return false };
    let before = pending.len();
    pending.retain(|(owner, id)| !(owner == label && token.is_none_or(|token| token == *id)));
    pending.len() != before
}

/// Call before showing a window that is currently hidden; pair with `shown` after it is shown.
pub fn mask(window: &tauri::WebviewWindow) -> Option<u64> {
    if window.is_visible().unwrap_or(true) { return None; }
    let token = SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::AcqRel) + 1;
    let label = window.label().to_owned();
    if let Ok(mut pending) = PENDING.lock() { pending.retain(|(owner, _)| owner != &label); pending.push((label, token)); }
    set_alpha(window, 0.0);
    Some(token)
}

/// The window is on screen (still transparent): ask its renderer for a fresh frame, with a fallback.
pub fn shown(window: &tauri::WebviewWindow, token: Option<u64>) {
    let Some(token) = token else { return };
    let _ = window.emit_to(window.label(), "fershot-window-shown", ());
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    std::thread::spawn(move || {
        std::thread::sleep(FALLBACK);
        if take(&label, Some(token)) && let Some(window) = app.get_webview_window(&label) { set_alpha(&window, 1.0); }
    });
}

/// A failed show must never leave a transparent window behind.
pub fn cancel(window: &tauri::WebviewWindow, token: Option<u64>) {
    if token.is_some() && take(window.label(), token) { set_alpha(window, 1.0); }
}

#[tauri::command]
pub fn window_painted(window: tauri::WebviewWindow) -> Result<(), NativeError> {
    if !matches!(window.label(), "main" | "library" | "preferences") { return Err(NativeError::new("forbidden_window", "Unknown window.")); }
    if take(window.label(), None) { set_alpha(&window, 1.0); }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test] fn a_paint_or_the_fallback_unmasks_once_and_only_its_own_window() {
        super::PENDING.lock().unwrap().clear();
        super::PENDING.lock().unwrap().push(("main".into(), 3));
        assert!(!super::take("library", None));
        assert!(!super::take("main", Some(2)), "a stale fallback must not touch a newer reveal");
        assert!(super::take("main", None));
        assert!(!super::take("main", Some(3)), "the fallback has nothing left after the paint");
    }
}
