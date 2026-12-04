use crate::imaging::{NativeError, NativeJobs};
use std::collections::BTreeMap;
use std::sync::{Mutex, atomic::{AtomicBool, Ordering}};
use tauri::{Manager, menu::{Menu, IconMenuItem, PredefinedMenuItem, Submenu}, tray::TrayIconBuilder};

const ID: &str = "fershot-menu-bar";
#[derive(Default)]
pub struct MenuBarState { recording:Mutex<Option<IconMenuItem<tauri::Wry>>>,recording_area:Mutex<Option<IconMenuItem<tauri::Wry>>>,shortcuts:Mutex<BTreeMap<String,(String,IconMenuItem<tauri::Wry>)>>, startup: Mutex<Option<IconMenuItem<tauri::Wry>>>, capture_upload:Mutex<Option<IconMenuItem<tauri::Wry>>>, repeat: Mutex<Option<IconMenuItem<tauri::Wry>>>, repeat_available: AtomicBool }
pub const CAPTURE_ITEMS: &[(&str, &str)] = &[
    ("capture-fullscreen", "Capture Screen"), ("capture-area", "Capture Area"), ("capture-scrolling", "Scrolling Capture"), ("ocr-capture", "Copy Text"),
];
pub const MORE_ITEMS: &[(&str, &str)] = &[
    ("capture-repeat-region", "Repeat Area Capture"), ("capture-active-window", "Capture Active Window"), ("capture-window", "Capture Any Window"),
];
pub fn update_startup_check(app: &tauri::AppHandle, enabled: bool) {
    if let Some(state) = app.try_state::<MenuBarState>() {
        if let Ok(item) = state.startup.lock() { if let Some(item) = item.as_ref() { let _ = item.set_text(startup_title(enabled)); } }
    }
}
pub fn startup_title(enabled:bool)->&'static str{if enabled{"Launch at Startup  ✓"}else{"Launch at Startup"}}
pub fn capture_upload_title(enabled:bool)->&'static str{if enabled{"Upload Captures Immediately  ✓"}else{"Upload Captures Immediately"}}
pub fn update_capture_upload(app:&tauri::AppHandle,enabled:bool){if let Some(state)=app.try_state::<MenuBarState>(){if let Ok(item)=state.capture_upload.lock(){if let Some(item)=item.as_ref(){let _=item.set_text(capture_upload_title(enabled));}}}}
pub fn update_repeat_availability(app: &tauri::AppHandle, available: bool) {
    if let Some(state)=app.try_state::<MenuBarState>() {
        state.repeat_available.store(available,Ordering::Relaxed);
        if let Ok(item)=state.repeat.lock(){if let Some(item)=item.as_ref(){let _=item.set_enabled(available&&!crate::recording::active(app));}}
    }
}
/// Screen captures after a visible countdown in the menu bar title (for menus and tooltips).
const TIMED_ITEMS:&[(&str,&str)]=&[("capture-timed-3","Capture Screen in 3 Seconds"),("capture-timed-5","Capture Screen in 5 Seconds"),("capture-timed-10","Capture Screen in 10 Seconds")];
static COUNTDOWN:std::sync::atomic::AtomicBool=std::sync::atomic::AtomicBool::new(false);
/// Count down in the menu bar, then capture the screen as the menu does. One countdown at a time.
pub fn start_timed_capture(app:&tauri::AppHandle,seconds:u64){
    if COUNTDOWN.swap(true,Ordering::AcqRel){return}
    let app=app.clone();
    std::thread::spawn(move||{
        let tray=app.tray_by_id(ID);
        for remaining in (1..=seconds).rev(){if let Some(tray)=&tray{let _=tray.set_title(Some(remaining.to_string()));}std::thread::sleep(std::time::Duration::from_secs(1));}
        if let Some(tray)=&tray{let _=tray.set_title(None::<&str>);}
        COUNTDOWN.store(false,Ordering::Release);
        crate::shortcuts::dispatch_action(&app,"capture-fullscreen",true);
    });
}
fn lucide_icon(name:&str)->tauri::image::Image<'static>{let bytes:&[u8]=match name{
 "monitor-play"=>include_bytes!("../icons/menu/monitor-play.png"),"monitor-stop"=>include_bytes!("../icons/menu/monitor-stop.png"),
 "cloud-sync"=>include_bytes!("../icons/menu/cloud-sync.png"),"monitor-cog"=>include_bytes!("../icons/menu/monitor-cog.png"),"square-library"=>include_bytes!("../icons/menu/square-library.png"),"monitor"=>include_bytes!("../icons/menu/monitor.png"),"scan-square"=>include_bytes!("../icons/menu/scan-square.png"),"scan-text"=>include_bytes!("../icons/menu/scan-text.png"),"gallery-vertical"=>include_bytes!("../icons/menu/gallery-vertical.png"),"app-window-mac"=>include_bytes!("../icons/menu/app-window-mac.png"),"folder-open"=>include_bytes!("../icons/menu/folder-open.png"),"clipboard-list"=>include_bytes!("../icons/menu/clipboard-list.png"),"cog"=>include_bytes!("../icons/menu/cog.png"),"circle-power"=>include_bytes!("../icons/menu/circle-power.png"),"cloud-upload"=>include_bytes!("../icons/menu/cloud-upload.png"),_=>include_bytes!("../icons/menu/ellipsis.png")};let image=image::load_from_memory(bytes).expect("Bundled Lucide icon").to_rgba8();let(w,h)=image.dimensions();tauri::image::Image::new_owned(image.into_raw(),w,h)}
fn icon_for(id:&str)->&str{match id{"upload-clipboard"=>"cloud-upload","capture-timed-3"|"capture-timed-5"|"capture-timed-10"=>"monitor","check-updates"=>"cloud-sync","launch-startup"=>"monitor-cog","show-workspace"=>"square-library","record-screen"=>"monitor-play","record-area"|"record-stop"=>"monitor-stop","capture-fullscreen"=>"monitor","ocr-capture"=>"scan-text","capture-area"|"capture-repeat-region"=>"scan-square","capture-scrolling"=>"gallery-vertical","capture-active-window"|"capture-window"=>"app-window-mac","open-file"=>"folder-open","open-clipboard"=>"clipboard-list","capture-instant-upload"=>"cloud-upload",_=>"ellipsis"}}
fn recording_item_enabled(id:&str,active:bool,repeat_available:bool)->bool{if id=="record-stop"{active}else if id=="capture-repeat-region"{!active&&repeat_available}else{!active}}
pub fn update_recording(app:&tauri::AppHandle,phase:&str,_elapsed_ms:u64){
 let active=matches!(phase,"starting"|"recording"|"stopping");
 if let Some(state)=app.try_state::<MenuBarState>(){let items=state.shortcuts.lock().map(|items|items.iter().map(|(id,(_,item))|(id.clone(),item.clone())).collect::<Vec<_>>()).unwrap_or_default();let repeat=state.repeat_available.load(Ordering::Relaxed);for(id,item)in items{if crate::recording::capture_action(&id)||id=="record-stop"{let _=item.set_enabled(recording_item_enabled(&id,active,repeat));}}}
}
pub fn update_shortcuts(app:&tauri::AppHandle){
 let bindings=crate::shortcuts::menu_bindings(app);
 if let Some(state)=app.try_state::<MenuBarState>(){if let Ok(items)=state.shortcuts.lock(){for(id,(title,item))in items.iter(){let _=item.set_text(title);let _=item.set_accelerator(bindings.get(id).and_then(|value|value.as_deref()));}}}
}
pub fn build(app: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::new(app)?;
    let bindings=crate::shortcuts::menu_bindings(app);
    let item = |id:&str,title:&str| -> tauri::Result<IconMenuItem<tauri::Wry>> {let entry=IconMenuItem::with_id(app,id,title,true,Some(lucide_icon(icon_for(id))),bindings.get(id).and_then(|v|v.as_deref()))?;
      if id=="show-workspace"||id=="ocr-capture"||id.starts_with("capture-")||id.starts_with("record-"){if let Ok(mut items)=app.state::<MenuBarState>().shortcuts.lock(){items.insert(id.into(),(title.into(),entry.clone()));}}Ok(entry)};
    menu.append(&item("show-workspace", "Library")?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    for (id,title) in CAPTURE_ITEMS { menu.append(&item(*id,*title)?)?; }
    let recording=item("record-screen","Record Screen")?;menu.append(&recording)?;if let Ok(mut saved)=app.state::<MenuBarState>().recording.lock(){*saved=Some(recording);}
    let area_recording=item("record-area","Record Area")?;menu.append(&area_recording)?;if let Ok(mut saved)=app.state::<MenuBarState>().recording_area.lock(){*saved=Some(area_recording);}
    menu.append(&item("record-stop","Stop Recording")?)?;
    let more=Submenu::new(app,"More",true)?;more.set_icon(Some(lucide_icon("ellipsis")))?;
    for (id,title) in MORE_ITEMS {
        let entry=item(*id,*title)?;
        if *id=="capture-repeat-region" {
            let state=app.state::<MenuBarState>();entry.set_enabled(state.repeat_available.load(Ordering::Relaxed))?;
            if let Ok(mut saved)=state.repeat.lock(){*saved=Some(entry.clone());}
        }
        more.append(&entry)?;
    }
    more.append(&PredefinedMenuItem::separator(app)?)?;
    more.append(&item("open-file", "Open File…")?)?;
    more.append(&item("open-clipboard", "Load From Clipboard")?)?;
    more.append(&item("upload-clipboard", "Upload Clipboard Image")?)?;
    more.append(&PredefinedMenuItem::separator(app)?)?;
    for (id,title) in TIMED_ITEMS { more.append(&item(id,title)?)?; }
    menu.append(&more)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    let instant_enabled=crate::capture_upload::read(app).unwrap_or(false);
    let instant=IconMenuItem::with_id(app,"capture-instant-upload",capture_upload_title(instant_enabled),true,Some(lucide_icon("cloud-upload")),None::<&str>)?;
    menu.append(&instant)?;if let Ok(mut saved)=app.state::<MenuBarState>().capture_upload.lock(){*saved=Some(instant);}
    if let Ok(login) = fershot_application_services::login_state(app) {
        if login.supported {
            let startup = IconMenuItem::with_id(app,"launch-startup",startup_title(login.enabled),true,Some(lucide_icon("monitor-cog")),None::<&str>)?;
            menu.append(&startup)?;
            if let Ok(mut saved) = app.state::<MenuBarState>().startup.lock() { *saved = Some(startup); }
        }
    }
    menu.append(&item("check-updates","Check for Updates…")?)?;
    menu.append(&IconMenuItem::with_id(app,"open-preferences","Settings…",true,Some(lucide_icon("cog")),Some("CmdOrCtrl+,"))?)?;
    menu.append(&IconMenuItem::with_id(app,"quit-app","Quit",true,Some(lucide_icon("circle-power")),Some("CmdOrCtrl+Q"))?)?;
    let phase=if crate::recording::active(app){"recording"}else{"idle"};update_recording(app,phase,0);
    Ok(menu)
}
#[tauri::command]
pub async fn set_menu_bar_icon(enabled: bool, window: tauri::WebviewWindow, app: tauri::AppHandle,
    jobs: tauri::State<'_, NativeJobs>) -> Result<(), NativeError> {
    crate::preferences_window::validate_label(window.label())?;
    let _guard = jobs.acquire()?;
    let error = |reason: tauri::Error| NativeError::new("menu_bar_failed", reason.to_string());
    if let Some(icon) = app.tray_by_id(ID) { return icon.set_visible(enabled).map_err(error); }
    if !enabled { return Ok(()); }
    let menu=build(&app).map_err(error)?;
    let pixels=image::load_from_memory(include_bytes!("../icons/tray.png")).expect("Bundled uploader tray symbol").to_rgba8();let(w,h)=pixels.dimensions();let icon=tauri::image::Image::new_owned(pixels.into_raw(),w,h);
    TrayIconBuilder::with_id(ID).icon(icon).icon_as_template(true).show_menu_on_left_click(true)
        .tooltip("FerShot X").menu(&menu).build(&app).map_err(error)?;
    Ok(())
}
#[cfg(test)]
mod tests {
    #[test] fn quick_menu_contains_only_implemented_capture_routes() {
        assert_eq!(super::CAPTURE_ITEMS.iter().map(|x|x.0).collect::<Vec<_>>(),vec!["capture-fullscreen","capture-area","capture-scrolling","ocr-capture"]);
        assert_eq!(super::MORE_ITEMS.iter().map(|x|x.0).collect::<Vec<_>>(),vec!["capture-repeat-region","capture-active-window","capture-window"]);
        assert!(super::CAPTURE_ITEMS.contains(&("ocr-capture","Copy Text")));
        assert_eq!(super::icon_for("ocr-capture"), "scan-text");
        let icon = super::lucide_icon("scan-text"); assert_eq!((icon.width(), icon.height()), (18, 18));
        assert!(icon.rgba().chunks_exact(4).any(|pixel| pixel[3] > 0));
        assert!(icon.rgba().chunks_exact(4).filter(|pixel| pixel[3] > 0).all(|pixel| pixel[..3] == [255, 255, 255]));
        for (id,_) in super::CAPTURE_ITEMS.iter().chain(super::MORE_ITEMS.iter()) { assert!(!id.contains("qr") && !id.contains("license")); }
    }
    #[test] fn capture_upload_menu_item_has_cloud_upload_icon_and_toggled_titles() {
        assert_eq!(super::icon_for("record-screen"),"monitor-play");assert_eq!(super::icon_for("record-area"),"monitor-stop");assert_eq!(super::icon_for("capture-instant-upload"), "cloud-upload");
        assert_eq!(super::icon_for("check-updates"), "cloud-sync");
        assert_eq!(super::icon_for("launch-startup"), "monitor-cog");
        assert_eq!(super::startup_title(true), "Launch at Startup  ✓");
        assert_eq!(super::startup_title(false), "Launch at Startup");
        assert_eq!(super::capture_upload_title(true), "Upload Captures Immediately  ✓");
        assert_eq!(super::capture_upload_title(false), "Upload Captures Immediately");
    }
}

#[cfg(test)]mod recording_guard_tests{
 #[test]fn recording_disables_all_capture_entries_and_restores_repeat_availability(){for id in ["capture-fullscreen","capture-area","capture-scrolling","capture-active-window","capture-window","capture-repeat-region","record-screen","record-area"]{assert!(!super::recording_item_enabled(id,true,true));assert!(super::recording_item_enabled(id,false,true));}assert!(!super::recording_item_enabled("capture-repeat-region",false,false));assert!(super::recording_item_enabled("record-stop",true,false));assert!(!super::recording_item_enabled("record-stop",false,true));}
}
