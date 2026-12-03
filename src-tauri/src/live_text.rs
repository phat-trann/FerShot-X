//! Bounded Library-only bridge to public VisionKit Live Text (macOS 13+).
use crate::imaging::NativeError;
use serde::{Deserialize,Serialize};
use std::ffi::CString;
static DECODING:std::sync::atomic::AtomicBool=std::sync::atomic::AtomicBool::new(false);
struct DecodePermit;
impl Drop for DecodePermit{fn drop(&mut self){DECODING.store(false,std::sync::atomic::Ordering::Release);}}
fn reserve_decode()->Result<DecodePermit,NativeError>{
 DECODING.compare_exchange(false,true,std::sync::atomic::Ordering::AcqRel,std::sync::atomic::Ordering::Acquire).map_err(|_|NativeError::new("busy","Live Text is preparing another image. Try again."))?;Ok(DecodePermit)
}
#[derive(Clone,Copy,Deserialize)]#[serde(deny_unknown_fields)]pub struct Frame{pub x:f64,pub y:f64,pub width:f64,pub height:f64}
impl Frame{fn validate(self)->Result<Self,NativeError>{if ![self.x,self.y,self.width,self.height].iter().all(|v|v.is_finite())||self.x<0.||self.y<0.||self.width<1.||self.height<1.||self.x+self.width>32768.||self.y+self.height>32768.{return Err(invalid())}Ok(self)}}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]pub struct OpenRequest{request_id:String,png_base64:String,frame:Frame}
#[derive(Deserialize)]#[serde(rename_all="camelCase",deny_unknown_fields)]pub struct LayoutRequest{request_id:String,frame:Frame,visible:bool}
#[derive(Serialize)]pub struct Status{state:&'static str}
fn invalid()->NativeError{NativeError::new("invalid_input","Live Text image or viewport is invalid.")}
fn failed()->NativeError{NativeError::new("live_text_failed","Live Text could not start. Try again.")}
fn request_id(id:&str)->Result<CString,NativeError>{if !crate::recording::model::valid_id(id){return Err(invalid())}CString::new(id).map_err(|_|invalid())}
fn image_bytes(text:&str)->Result<Vec<u8>,NativeError>{use base64::Engine;if text.len()>32*1024*1024{return Err(NativeError::new("live_text_limit","Use a smaller image for Live Text."))}let bytes=base64::engine::general_purpose::STANDARD.decode(text).map_err(|_|invalid())?;if bytes.len()<24||&bytes[..8]!=b"\x89PNG\r\n\x1a\n"{return Err(invalid())}let w=u32::from_be_bytes(bytes[16..20].try_into().unwrap());let h=u32::from_be_bytes(bytes[20..24].try_into().unwrap());if w==0||h==0||w>16384||h>16384||w as u64*h as u64>32*1024*1024{return Err(NativeError::new("live_text_limit","Live Text supports images up to 32 megapixels."))}let mut reader=image::ImageReader::with_format(std::io::Cursor::new(&bytes),image::ImageFormat::Png);let mut limits=image::Limits::default();limits.max_image_width=Some(16384);limits.max_image_height=Some(16384);limits.max_alloc=Some(128*1024*1024);reader.limits(limits);reader.decode().map_err(|_|invalid())?;Ok(bytes)}
fn status(value:i32)->Result<Status,NativeError>{Ok(Status{state:match value{0=>"inactive",1=>"analyzing",2=>"ready",3=>"empty",-1=>return Err(NativeError::new("unsupported_live_text","Live Text requires a supported Mac with macOS 13 or later.")),-3=>return Err(NativeError::new("busy","Live Text is finishing another image. Try again.")),_=>return Err(failed())}})}
#[cfg(target_os="macos")]unsafe extern "C"{
 fn fershot_live_text_supported()->i32;
 fn fershot_live_text_open(view:*mut std::ffi::c_void,id:*const std::ffi::c_char,bytes:*const u8,count:usize,x:f64,y:f64,width:f64,height:f64)->i32;
 fn fershot_live_text_layout(view:*mut std::ffi::c_void,id:*const std::ffi::c_char,x:f64,y:f64,width:f64,height:f64,visible:i32)->i32;
 fn fershot_live_text_close(view:*mut std::ffi::c_void,id:*const std::ffi::c_char);
}
#[cfg(target_os="macos")]
fn dispatch(window:tauri::WebviewWindow,action:impl FnOnce(*mut std::ffi::c_void)->i32+Send+'static)->Result<i32,NativeError>{let(tx,rx)=std::sync::mpsc::channel();window.with_webview(move|view|{let _=tx.send(action(view.inner()));}).map_err(|_|failed())?;rx.recv_timeout(std::time::Duration::from_secs(5)).map_err(|_|failed())}
#[tauri::command]pub async fn live_text_supported(window:tauri::WebviewWindow)->Result<bool,NativeError>{crate::library_window::require_library_window(&window)?;#[cfg(target_os="macos")]{tauri::async_runtime::spawn_blocking(move||dispatch(window,|_|unsafe{fershot_live_text_supported()}).map(|v|v==1)).await.map_err(|_|failed())?}#[cfg(not(target_os="macos"))]{Ok(false)}}
#[tauri::command]pub async fn live_text_open(request:OpenRequest,window:tauri::WebviewWindow)->Result<Status,NativeError>{crate::library_window::require_library_window(&window)?;let id=request_id(&request.request_id)?;let frame=request.frame.validate()?;let permit=reserve_decode()?;tauri::async_runtime::spawn_blocking(move||{let _permit=permit;let bytes=image_bytes(&request.png_base64)?;#[cfg(target_os="macos")]{status(dispatch(window,move|view|unsafe{fershot_live_text_open(view,id.as_ptr(),bytes.as_ptr(),bytes.len(),frame.x,frame.y,frame.width,frame.height)})?)}#[cfg(not(target_os="macos"))]{let _=(id,frame,bytes);status(-1)}}).await.map_err(|_|failed())?}
#[tauri::command]pub async fn live_text_layout(request:LayoutRequest,window:tauri::WebviewWindow)->Result<Status,NativeError>{crate::library_window::require_library_window(&window)?;let id=request_id(&request.request_id)?;let f=request.frame.validate()?;tauri::async_runtime::spawn_blocking(move||{#[cfg(target_os="macos")]{status(dispatch(window,move|view|unsafe{fershot_live_text_layout(view,id.as_ptr(),f.x,f.y,f.width,f.height,request.visible as i32)})?)}#[cfg(not(target_os="macos"))]{let _=(id,f);status(-1)}}).await.map_err(|_|failed())?}
#[tauri::command]pub async fn live_text_close(request_id:String,window:tauri::WebviewWindow)->Result<(),NativeError>{crate::library_window::validate_reader(window.label())?;let id=self::request_id(&request_id)?;tauri::async_runtime::spawn_blocking(move||{#[cfg(target_os="macos")]{dispatch(window,move|view|{unsafe{fershot_live_text_close(view,id.as_ptr())};0})?;}#[cfg(not(target_os="macos"))]{let _=id;}Ok(())}).await.map_err(|_|failed())?}
#[cfg(test)]mod tests{use super::*;
 #[test]fn image_validation_permit_is_exclusive_and_releases_after_unwind(){
  let permit=reserve_decode().unwrap();assert!(reserve_decode().is_err());drop(permit);
  let result=std::panic::catch_unwind(||{let _permit=reserve_decode().unwrap();panic!("generated decode unwind");});assert!(result.is_err());drop(reserve_decode().unwrap());
 }
 #[cfg(target_os="macos")]#[test]fn public_swift_bridge_exports_link_without_opening_native_ui(){let symbols=std::hint::black_box([fershot_live_text_supported as *const()as usize,fershot_live_text_open as *const()as usize,fershot_live_text_layout as *const()as usize,fershot_live_text_close as *const()as usize]);assert!(symbols.iter().all(|symbol|*symbol!=0));}

 #[test]fn live_text_viewports_and_request_ids_are_bounded(){assert!(Frame{x:20.,y:100.,width:800.,height:600.}.validate().is_ok());for f in [Frame{x:-1.,y:0.,width:1.,height:1.},Frame{x:0.,y:0.,width:f64::NAN,height:100.},Frame{x:32000.,y:0.,width:800.,height:600.}]{assert!(f.validate().is_err());}assert!(request_id("request-123").is_ok());assert!(request_id("../other").is_err());assert!(request_id("").is_err());}
 #[test]fn live_text_accepts_only_bounded_decodable_pngs(){use base64::Engine;let mut bytes=std::io::Cursor::new(Vec::new());image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(4,4,image::Rgba([255,255,255,255]))).write_to(&mut bytes,image::ImageFormat::Png).unwrap();let png=bytes.into_inner();assert!(image_bytes(&base64::engine::general_purpose::STANDARD.encode(&png)).is_ok());let mut huge=png.clone();huge[16..20].copy_from_slice(&16384u32.to_be_bytes());huge[20..24].copy_from_slice(&16384u32.to_be_bytes());assert!(image_bytes(&base64::engine::general_purpose::STANDARD.encode(huge)).is_err());assert!(image_bytes("https://example.invalid/image.png").is_err());assert!(image_bytes(&base64::engine::general_purpose::STANDARD.encode(&png[..24])).is_err());}
 #[test]fn native_statuses_do_not_expose_text_or_payloads(){for(value,state)in[(0,"inactive"),(1,"analyzing"),(2,"ready"),(3,"empty")]{assert_eq!(status(value).unwrap().state,state);}for value in [-1,-2,-3]{assert!(status(value).is_err());}}
}
