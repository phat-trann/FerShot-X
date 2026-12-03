use crate::imaging::{ImagePayload,NativeError};
use serde::{Deserialize,Serialize};
use std::{collections::VecDeque,sync::Mutex};
use tauri::{Manager,Emitter};
pub const LABEL:&str="library";
#[derive(Default)]pub struct EditorInbox(pub Mutex<VecDeque<LibraryImage>>);
#[derive(Default)]pub struct TextCaptureInbox(pub Mutex<Option<String>>);

fn reveal_text_capture<E>(show:impl FnOnce()->Result<(),E>,notify:impl FnOnce())->Result<(),E>{show()?;notify();Ok(())}

#[tauri::command]
pub async fn preview_captured_text(id:String,window:tauri::WebviewWindow,app:tauri::AppHandle)->Result<(),NativeError>{
 crate::imaging::validate_window_label(window.label())?;
 tauri::async_runtime::spawn_blocking(move||{
  crate::local_cache::library_snapshot(&app,&id)?;
  *app.state::<TextCaptureInbox>().0.lock().map_err(|_|NativeError::new("busy","Library is busy."))?=Some(id);
  // Wake the retained WebKit window before delivering its selection/analysis request.
  // Leave the inbox intact if showing fails so a later Library open can recover it.
  reveal_text_capture(||show(&app,LABEL),||{let _=app.emit_to(crate::window_layout::library_host(&app),"fershot-text-captured",());})
 }).await.map_err(|_|NativeError::new("worker_failed","Opening Library stopped."))?
}
#[tauri::command]
pub fn take_text_capture(window:tauri::WebviewWindow,app:tauri::AppHandle)->Result<Option<String>,NativeError>{
 require_library_window(&window)?;
 if window.label()!=crate::window_layout::library_host(&app){return Ok(None)}
 Ok(app.state::<TextCaptureInbox>().0.lock().map_err(|_|NativeError::new("busy","Library is busy."))?.take())
}
#[derive(Clone,Copy,Deserialize)]#[serde(rename_all="lowercase")]pub enum Kind{Local,Ftp}
#[derive(Serialize)]#[serde(rename_all="camelCase")]pub struct LibraryImage{pub name:String,pub image:ImagePayload,pub local_id:Option<String>,pub draft:Option<serde_json::Value>,#[serde(skip_serializing_if="Option::is_none")]pub request_id:Option<String>}
pub fn validate_reader(label:&str)->Result<(),NativeError>{if matches!(label,"main"|"library"){Ok(())}else{Err(NativeError::new("forbidden_window","This operation belongs to Edit or Library."))}}
pub fn require_library(label:&str)->Result<(),NativeError>{if label==LABEL{Ok(())}else{Err(NativeError::new("forbidden_window","This operation belongs to Library."))}}
pub fn require_library_window(window:&tauri::WebviewWindow)->Result<(),NativeError>{
 let mode=if crate::window_layout::unified(window.app_handle()){crate::window_layout::Mode::Unified}else{crate::window_layout::Mode::Separate};
 if crate::window_layout::library_allowed(mode,window.label()){Ok(())}else{require_library(window.label())}
}
pub fn emit_library<T:Serialize+Clone>(app:&tauri::AppHandle,event:&str,payload:T){
 for label in ["library","main"]{let _=app.emit_to(label,event,payload.clone());}
}
pub fn show(app:&tauri::AppHandle,label:&str)->Result<(),NativeError>{show_with_placement(app,label,true)}
fn show_with_placement(app:&tauri::AppHandle,label:&str,place:bool)->Result<(),NativeError>{
 let view=if label==LABEL{crate::window_layout::View::Library}else{crate::window_layout::View::Edit};
 let changed=crate::window_layout::select(app,view)?;
 let unified=crate::window_layout::unified(app);
 let label=if unified{"main"}else{label};
 // Native-initiated Library while the unified window is hidden: reveal it once the renderer has committed
 // the Library tab, so it never flashes the previous Edit view. Edit is pre-switched by its renderer.
 if unified&&changed&&view==crate::window_layout::View::Library&&let Some(main)=app.get_webview_window("main")&&!main.is_visible().unwrap_or(false){crate::preferences_window::reveal_when_ready(app,"main");return Ok(());}
 let w=if label==LABEL{crate::lifecycle::ensure_library(app).ok()}else{app.get_webview_window(label)}.ok_or_else(||NativeError::new("window_failed","The requested window is unavailable."))?;let other=if label=="main"{Some("library")}else if label=="library"{Some("main")}else{None};let previous=other.and_then(|label|app.get_webview_window(label)).filter(|window|window.is_visible().unwrap_or(false));if let Some(ref window)=previous{window.hide().map_err(|_|NativeError::new("window_failed","The other view could not be hidden."))?;}let result=if place||crate::window_layout::unified(app){crate::lifecycle::bring_to_front(&w)}else{let mask=crate::window_mask::mask(&w);let shown=w.unminimize().and_then(|_|w.show()).and_then(|_|w.set_focus());if shown.is_ok(){crate::window_mask::shown(&w,mask);}else{crate::window_mask::cancel(&w,mask);}shown};if result.is_err(){let _=w.hide();if let Some(window)=previous{let _=window.show();}}result.map_err(|_|NativeError::new("window_failed","The window could not be shown."))}
#[tauri::command]pub fn show_editor(request_id:Option<String>,window:tauri::WebviewWindow,app:tauri::AppHandle)->Result<(),NativeError>{crate::imaging::validate_window_label(window.label())?;let result=show(&app,"main");if let Some(id)=request_id.filter(|id|valid_request_id(id)){emit_library(&app,"fershot-editor-open-result",serde_json::json!({"requestId":id,"success":result.is_ok()}));}result}
// Keep sizing and showing in native code so hidden WebKit never gates an IPC reply on a paint.
fn finish_editor_presentation(fit:Result<(),NativeError>,show:impl FnOnce()->Result<(),NativeError>)->Result<(),NativeError>{
 if let Err(error)=fit{if error.code!="window_failed"{return Err(error);}}show()
}
#[tauri::command]
pub fn present_editor(width:u32,height:u32,request_id:Option<String>,window:tauri::WebviewWindow,app:tauri::AppHandle)->Result<(),NativeError>{
 crate::imaging::validate_window_label(window.label())?;
 let result=finish_editor_presentation(fit_editor_window(width,height,None,window.clone()),||show_with_placement(&app,"main",false));
 if let Some(id)=request_id.filter(|id|valid_request_id(id)){emit_library(&app,"fershot-editor-open-result",serde_json::json!({"requestId":id,"success":result.is_ok()}));}
 result
}
fn valid_request_id(id:&str)->bool{!id.is_empty()&&id.len()<=64&&id.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-')}
fn read(app:&tauri::AppHandle,kind:Kind,id:&str)->Result<LibraryImage,NativeError>{let(name,image,local_id,draft)=match kind{Kind::Local=>{let(name,image,draft)=crate::local_cache::library_snapshot(app,id)?;(name,image,Some(id.to_owned()),draft)},Kind::Ftp=>{let(name,image)=crate::ftp::library_image(app,id)?;(name,image,None,None)}};Ok(LibraryImage{name,image,local_id,draft,request_id:None})}
#[tauri::command]pub async fn library_image(kind:Kind,id:String,window:tauri::WebviewWindow,app:tauri::AppHandle)->Result<LibraryImage,NativeError>{require_library_window(&window)?;tauri::async_runtime::spawn_blocking(move||read(&app,kind,&id)).await.map_err(|_|NativeError::new("worker_failed","Library loading stopped."))?}
#[tauri::command]pub async fn library_thumbnail(kind:Kind,id:String,window:tauri::WebviewWindow,app:tauri::AppHandle)->Result<ImagePayload,NativeError>{
 require_library_window(&window)?;tauri::async_runtime::spawn_blocking(move||match kind{Kind::Ftp=>crate::ftp::thumbnail(&app,&id),Kind::Local=>crate::local_cache::library_thumbnail(&app,&id)}).await.map_err(|_|NativeError::new("worker_failed","Thumbnail loading stopped."))?
}
#[tauri::command]pub async fn edit_library_image(kind:Kind,id:String,request_id:Option<String>,window:tauri::WebviewWindow,app:tauri::AppHandle)->Result<(),NativeError>{
 require_library_window(&window)?;if request_id.as_deref().is_some_and(|id|!valid_request_id(id)){return Err(NativeError::new("invalid_input","Invalid Edit request."))}tauri::async_runtime::spawn_blocking(move||{let mut image=read(&app,kind,&id)?;image.request_id=request_id;{let inbox=app.state::<EditorInbox>();let mut queue=inbox.0.lock().map_err(|_|NativeError::new("busy","Editor inbox unavailable."))?;if queue.len()>=4{return Err(NativeError::new("busy","Finish opening the pending images first."))}queue.push_back(image);}let _=app.emit_to("main","fershot-editor-image",());Ok(())}).await.map_err(|_|NativeError::new("worker_failed","Opening Edit stopped."))?
}
#[tauri::command]pub fn take_editor_image(window:tauri::WebviewWindow,app:tauri::AppHandle)->Result<Option<LibraryImage>,NativeError>{crate::imaging::validate_window_label(window.label())?;let state=app.state::<EditorInbox>();let mut queue=state.0.lock().map_err(|_|NativeError::new("busy","Editor inbox unavailable."))?;Ok(queue.pop_front())}
#[cfg(test)]mod tests{#[test]fn library_does_not_receive_capture_or_settings_privileges(){assert!(super::validate_reader("library").is_ok());assert!(super::require_library("main").is_err());assert!(super::validate_reader("preferences").is_err());assert!(crate::imaging::validate_window_label("library").is_err());assert!(super::validate_reader("pin-1").is_err());}}

pub fn editor_size(image:(u32,u32),available:(f64,f64))->(f64,f64){
 let chrome=110.;let max_w=(available.0*0.8).min(((available.1*0.8-chrome).max(1.))*16./9.);let wanted=(image.0 as f64+48.).max(image.1 as f64*16./9.+48.).max(480.);let width=wanted.min(max_w).max(1.);(width,width*9./16.+chrome)
}
#[tauri::command]pub fn fit_editor_window(width:u32,height:u32,video:Option<bool>,window:tauri::WebviewWindow)->Result<(),NativeError>{
 crate::imaging::validate_window_label(window.label())?;if width==0||height==0||width>16384||height>16384{return Err(NativeError::new("invalid_input","Invalid image dimensions."))}
 crate::window_layout::remember_editor_geometry(window.app_handle(),width,height,video.unwrap_or(false))?;
 if crate::window_layout::unified(window.app_handle()){return Ok(())}
 let result=(|| {
 // Resolve the user's active display, not the hidden editor's stale monitor.
 let monitor=crate::lifecycle::active_monitor(&window).map_err(|_|NativeError::new("window_failed","Move the pointer onto the display where Edit should open."))?;
 let area=monitor.work_area();let scale=monitor.scale_factor();
 if window.is_maximized().unwrap_or(false){window.unmaximize().map_err(|_|NativeError::new("window_failed","Edit could not restore its window size."))?;}
 let(w,h)=if video.unwrap_or(false){(area.size.width as f64/scale*0.8,area.size.height as f64/scale*0.8)}else{editor_size((width,height),(area.size.width as f64/scale,area.size.height as f64/scale))};
 let size=((w*scale).round()as u32,(h*scale).round()as u32);
 // Move onto the target display before sizing, so mixed-DPI constraints use it.
 let(x,y)=crate::lifecycle::center_in_work_area((area.position.x,area.position.y),(area.size.width,area.size.height),size);
 window.set_position(tauri::PhysicalPosition::new(x,y)).map_err(|_|NativeError::new("window_failed","Edit could not be moved to the active display."))?;
 window.set_size(tauri::PhysicalSize::new(size.0,size.1)).map_err(|_|NativeError::new("window_failed","Edit could not be sized."))?;
 let actual=window.outer_size().map_err(|_|NativeError::new("window_failed","Edit size could not be read."))?;
 let(x,y)=crate::lifecycle::center_in_work_area((area.position.x,area.position.y),(area.size.width,area.size.height),(actual.width,actual.height));
 window.set_position(tauri::PhysicalPosition::new(x,y)).map_err(|_|NativeError::new("window_failed","Edit could not be positioned on the active display."))?;
 Ok(())
 })();
 if result.is_err(){crate::diagnostics::technical(window.app_handle(),"fit_editor_window",crate::diagnostics::Stage::WindowGeometry,0);}
 result
}

#[cfg(test)]mod geometry_tests{#[test]fn editor_is_sixteen_nine_and_bounded_by_eighty_percent(){for image in [(120,60),(4000,6000),(6000,4000)]{let(w,h)=super::editor_size(image,(1440.,900.));assert!((w/(h-110.)-16./9.).abs()<0.0001);assert!(w<=1152.&&h<=720.);}let(small,_)=super::editor_size((120,60),(1440.,900.));let(large,_)=super::editor_size((6000,4000),(1440.,900.));assert!(small<large);}}

// Library receives a narrowly scoped clipboard command, never Edit's image commands.
#[tauri::command]
pub async fn copy_library_images(images:Vec<String>,window:tauri::WebviewWindow,app:tauri::AppHandle,jobs:tauri::State<'_,crate::imaging::NativeJobs>)->Result<(),NativeError>{
 require_library_window(&window)?;
 if images.is_empty()||images.len()>32||images.iter().map(String::len).sum::<usize>()>64*1024*1024{return Err(NativeError::new("clipboard_limit","Select fewer images to copy."))}
 let guard=jobs.acquire()?;
 tauri::async_runtime::spawn_blocking(move||{let _guard=guard;
  #[cfg(target_os="macos")]
  {
   use std::{fs,io::Write,time::{SystemTime,UNIX_EPOCH}};
   use fershot_image_core::ExportFormat;
   let fail=||NativeError::new("clipboard_failed","Images could not be copied. Please retry.");
   let root=app.path().app_cache_dir().map_err(|_|fail())?.join("library-clipboard-v1");
   fs::create_dir_all(&root).map_err(|_|fail())?;
   let stamp=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_|fail())?.as_nanos();
   let folder=root.join(format!("{stamp}"));fs::create_dir(&folder).map_err(|_|fail())?;
   let result=(||{
    let mut paths=Vec::new();let mut total=0usize;
    for(index,image)in images.iter().enumerate(){let png=crate::imaging::decode_input(image)?.encode(ExportFormat::Png).map_err(|_|fail())?;total+=png.len();if total>64*1024*1024{return Err(NativeError::new("clipboard_limit","Selected images are too large to copy together."))}let path=folder.join(format!("Image-{:02}.png",index+1));let mut file=fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|_|fail())?;file.write_all(&png).map_err(|_|fail())?;paths.push(path);}
    let mut clipboard=arboard::Clipboard::new().map_err(|_|fail())?;
    clipboard.set().file_list(&paths).map_err(|_|fail())
   })();
   if result.is_err(){let _=fs::remove_dir_all(&folder);}else if let Ok(entries)=fs::read_dir(&root){for entry in entries.flatten(){if entry.path()!=folder&&entry.file_type().map(|kind|kind.is_dir()).unwrap_or(false){let _=fs::remove_dir_all(entry.path());}}}
   result
  }
  #[cfg(not(target_os="macos"))]
  {let _=(images,app);Err(NativeError::new("unsupported","Image file-list copy currently requires macOS."))}
 }).await.map_err(|_|NativeError::new("worker_failed","Copying images stopped unexpectedly."))?
}

#[cfg(test)]mod text_capture_delivery_tests{
 use super::*;
 #[test]fn show_precedes_notification(){let steps=std::cell::RefCell::new(Vec::new());reveal_text_capture(||{steps.borrow_mut().push("show");Ok::<_,()>(())},||steps.borrow_mut().push("notify")).unwrap();assert_eq!(*steps.borrow(),vec!["show","notify"]);}
 #[test]fn failed_show_does_not_signal_an_unrevealed_window(){let notified=std::cell::Cell::new(false);assert!(reveal_text_capture(||Err::<(),_>(()),||notified.set(true)).is_err());assert!(!notified.get());}
}

#[cfg(test)]mod atomic_editor_tests{
 use super::*;
 #[test]fn recoverable_geometry_still_presents_but_invalid_input_does_not(){let shown=std::cell::Cell::new(false);finish_editor_presentation(Err(NativeError::new("window_failed","synthetic")),||{shown.set(true);Ok(())}).unwrap();assert!(shown.get());shown.set(false);assert!(finish_editor_presentation(Err(NativeError::new("invalid_input","synthetic")),||{shown.set(true);Ok(())}).is_err());assert!(!shown.get());}
 #[test]fn presentation_errors_are_returned_to_the_caller(){assert_eq!(finish_editor_presentation(Ok(()),||Err(NativeError::new("window_failed","synthetic"))).unwrap_err().code,"window_failed");}
}
