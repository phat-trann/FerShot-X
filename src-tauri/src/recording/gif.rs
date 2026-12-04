//! Animated GIF output. Frames are sampled from the already edited MP4 (render.rs owns all
//! composition) with AVAssetImageGenerator and written by ImageIO; no bundled encoder.
use crate::imaging::NativeError;

/// Frames per second sampled into the GIF.
pub const GIF_FPS:u64=10;
/// Longest accepted GIF duration after trimming.
pub const GIF_MAX_DURATION_MS:u64=60_000;
/// Longest output side in pixels; smaller recordings are never upscaled.
pub const GIF_MAX_SIDE:u32=720;
const FRAME_MS:u64=1000/GIF_FPS;

#[derive(Debug,Clone,PartialEq)]
pub struct GifPlan{pub times_ms:Vec<u64>,pub width:u32,pub height:u32,pub delay_s:f64}

pub fn too_long()->NativeError{NativeError::new("gif_too_long","Trim the recording to 60 seconds or less to save a GIF.")}
pub fn failed()->NativeError{NativeError::new("gif_failed","The GIF could not be created. The original is retained.")}

/// Sample times (one frame every 100 ms from 0, each shown for 0.1 s) and the output size for a
/// trimmed duration and source size.
pub fn plan(duration_ms:u64,width:u32,height:u32)->Result<GifPlan,NativeError>{
 if duration_ms>GIF_MAX_DURATION_MS{return Err(too_long())}
 if duration_ms==0||width==0||height==0{return Err(failed())}
 let count=duration_ms.div_ceil(FRAME_MS);
 let scale=(GIF_MAX_SIDE as f64/width.max(height)as f64).min(1.);
 let side=|value:u32|((value as f64*scale).round()as u32).clamp(1,GIF_MAX_SIDE);
 Ok(GifPlan{times_ms:(0..count).map(|index|index*FRAME_MS).collect(),width:side(width),height:side(height),delay_s:FRAME_MS as f64/1000.})
}

/// "Recording-1.mp4" becomes "Recording-1.gif".
pub fn file_name(video_name:&str)->String{
 let stem=std::path::Path::new(video_name).file_stem().and_then(|stem|stem.to_str()).filter(|stem|!stem.is_empty()).unwrap_or("Recording");
 format!("{stem}.gif")
}

#[cfg(target_os="macos")]
pub use native::write;

#[cfg(target_os="macos")]
mod native{
 use super::{GifPlan,failed};
 use crate::imaging::NativeError;
 use std::{collections::BTreeMap,ffi::c_void,path::Path,sync::mpsc,time::Duration};
 use objc2::{msg_send,rc::Retained,runtime::{AnyClass,AnyObject,Bool}};
 use objc2_foundation::{NSArray,NSError,NSSize,NSString,NSURL,NSValue};
 use objc2_core_media::CMTime;
 use block2::RcBlock;
 use core_foundation::{base::{CFType,TCFType},dictionary::{CFDictionary,CFDictionaryRef},number::CFNumber,string::{CFString,CFStringRef},url::{CFURL,CFURLRef}};
 use core_graphics::image::CGImage;
 use foreign_types::ForeignType;

 #[link(name="ImageIO",kind="framework")]unsafe extern "C"{
  static kCGImagePropertyGIFDictionary:CFStringRef;
  static kCGImagePropertyGIFLoopCount:CFStringRef;
  static kCGImagePropertyGIFDelayTime:CFStringRef;
  fn CGImageDestinationCreateWithURL(url:CFURLRef,kind:CFStringRef,count:usize,options:CFDictionaryRef)->*mut c_void;
  fn CGImageDestinationSetProperties(destination:*mut c_void,properties:CFDictionaryRef);
  fn CGImageDestinationAddImage(destination:*mut c_void,image:*const c_void,properties:CFDictionaryRef);
  fn CGImageDestinationFinalize(destination:*mut c_void)->bool;
 }
 #[link(name="CoreFoundation",kind="framework")]unsafe extern "C"{fn CFRetain(value:*const c_void)->*const c_void;fn CFRelease(value:*const c_void);}

 fn gif_properties(key:CFStringRef,value:CFNumber)->CFDictionary<CFString,CFType>{
  let (outer,inner)=unsafe{(CFString::wrap_under_get_rule(kCGImagePropertyGIFDictionary),CFString::wrap_under_get_rule(key))};
  let inner=CFDictionary::from_CFType_pairs(&[(inner,value.as_CFType())]);
  CFDictionary::from_CFType_pairs(&[(outer,inner.as_CFType())])
 }

 /// ImageIO GIF destination for exactly `count` frames, looping forever.
 pub struct GifWriter{destination:*mut c_void,remaining:usize,frame:CFDictionary<CFString,CFType>,path:std::path::PathBuf}
 impl GifWriter{
  pub fn create(path:&Path,count:usize,delay_s:f64)->Result<Self,NativeError>{
   if count==0{return Err(failed())}
   let url=CFURL::from_path(path,false).ok_or_else(failed)?;let kind=CFString::from_static_string("com.compuserve.gif");
   let destination=unsafe{CGImageDestinationCreateWithURL(url.as_concrete_TypeRef(),kind.as_concrete_TypeRef(),count,std::ptr::null())};
   if destination.is_null(){return Err(failed())}
   let writer=Self{destination,remaining:count,frame:gif_properties(unsafe{kCGImagePropertyGIFDelayTime},CFNumber::from(delay_s)),path:path.to_path_buf()};
   // Loop count 0 means the animation repeats forever.
   let file=gif_properties(unsafe{kCGImagePropertyGIFLoopCount},CFNumber::from(0i32));
   unsafe{CGImageDestinationSetProperties(writer.destination,file.as_concrete_TypeRef())};
   Ok(writer)
  }
  pub fn add(&mut self,image:&CGImage)->Result<(),NativeError>{
   if self.remaining==0||image.width()==0||image.height()==0{return Err(failed())}
   unsafe{CGImageDestinationAddImage(self.destination,image.as_ptr().cast(),self.frame.as_concrete_TypeRef())};self.remaining-=1;Ok(())
  }
  pub fn finish(self)->Result<(),NativeError>{
   if self.remaining!=0||!unsafe{CGImageDestinationFinalize(self.destination)}{return Err(failed())}
   // ImageIO labels its output "GIF87a" even though it writes the GIF89a loop and frame-delay
   // extensions; relabel the header so strict decoders honor the animation.
   use std::io::{Read,Seek,SeekFrom,Write};
   let mut file=std::fs::OpenOptions::new().read(true).write(true).open(&self.path).map_err(|_|failed())?;let mut header=[0u8;6];file.read_exact(&mut header).map_err(|_|failed())?;
   match &header{b"GIF89a"=>Ok(()),b"GIF87a"=>{file.seek(SeekFrom::Start(3)).map_err(|_|failed())?;file.write_all(b"89a").map_err(|_|failed())?;file.sync_all().map_err(|_|failed())},_=>Err(failed())}
  }
 }
 impl Drop for GifWriter{fn drop(&mut self){unsafe{CFRelease(self.destination)}}}

 // CGImage is immutable; retained in the generator callback and handed over once.
 struct Frame(CGImage);unsafe impl Send for Frame{}

 /// Samples `plan.times_ms` from `source` and writes an infinitely looping GIF to `output`.
 pub fn write(source:&Path,plan:&GifPlan,output:&Path)->Result<(),NativeError>{
  objc2::exception::catch(||objc2::rc::autoreleasepool(|_|write_inner(source,plan,output))).unwrap_or_else(|_|Err(failed()))
 }
 fn write_inner(source:&Path,plan:&GifPlan,output:&Path)->Result<(),NativeError>{unsafe{
  let class=|name:&std::ffi::CStr|AnyClass::get(name).ok_or_else(failed);
  let url=NSURL::fileURLWithPath(&NSString::from_str(source.to_str().ok_or_else(failed)?));
  let asset:Retained<AnyObject>=msg_send![class(c"AVURLAsset")?,URLAssetWithURL:&*url,options:std::ptr::null::<AnyObject>()];
  let generator:Retained<AnyObject>=msg_send![class(c"AVAssetImageGenerator")?,assetImageGeneratorWithAsset:&*asset];
  let _:()=msg_send![&*generator,setAppliesPreferredTrackTransform:Bool::YES];
  let _:()=msg_send![&*generator,setMaximumSize:NSSize::new(plan.width as f64,plan.height as f64)];
  // Exact frames keep the 10 fps cadence even when keyframes are sparse.
  let zero=CMTime::new(0,1000);let _:()=msg_send![&*generator,setRequestedTimeToleranceBefore:zero];let _:()=msg_send![&*generator,setRequestedTimeToleranceAfter:zero];
  let index=plan.times_ms.iter().enumerate().map(|(i,t)|(*t,i)).collect::<BTreeMap<_,_>>();
  let values=plan.times_ms.iter().map(|t|{let value:Retained<NSValue>=msg_send![class(c"NSValue")?,valueWithCMTime:CMTime::new(*t as i64,1000)];Ok(value)}).collect::<Result<Vec<_>,NativeError>>()?;
  let times=NSArray::from_slice(&values.iter().map(|v|&**v).collect::<Vec<_>>());
  let mut writer=GifWriter::create(output,plan.times_ms.len(),plan.delay_s)?;
  let(tx,rx)=mpsc::channel::<(usize,Result<Frame,()>)>();
  let block=RcBlock::new(move|requested:CMTime,image:*mut c_void,_actual:CMTime,result:isize,error:*mut NSError|{
   let ms=(requested.seconds()*1000.).round().max(0.)as u64;let Some(position)=index.get(&ms).copied()else{return};
   let frame=if result==0&&error.is_null()&&!image.is_null(){CFRetain(image);Ok(Frame(CGImage::from_ptr(image.cast())))}else{Err(())};
   let _=tx.send((position,frame));
  });
  let _:()=msg_send![&*generator,generateCGImagesAsynchronouslyForTimes:&*times,completionHandler:&*block];
  // Frames normally arrive in request order; buffer only out-of-order ones so memory stays bounded.
  let mut pending=BTreeMap::new();let mut next=0;
  let outcome=(||{while next<plan.times_ms.len(){
   let(position,frame)=rx.recv_timeout(Duration::from_secs(20)).map_err(|_|failed())?;let frame=frame.map_err(|_|failed())?;pending.insert(position,frame);
   while let Some(frame)=pending.remove(&next){writer.add(&frame.0)?;next+=1;}
  }Ok(())})();
  if let Err(error)=outcome{let _:()=msg_send![&*generator,cancelAllCGImageGeneration];return Err(error)}
  writer.finish()
 }}

 #[cfg(test)]mod tests{
  use super::*;
  use crate::recording::model::*;
  use core_graphics::{color_space::CGColorSpace,context::CGContext,geometry::{CGRect,CGPoint,CGSize}};
  #[link(name="ImageIO",kind="framework")]unsafe extern "C"{fn CGImageSourceCreateWithURL(url:CFURLRef,options:CFDictionaryRef)->*mut c_void;fn CGImageSourceGetCount(source:*mut c_void)->usize;}
  pub fn frame_count(path:&Path)->usize{unsafe{let url=CFURL::from_path(path,false).unwrap();let source=CGImageSourceCreateWithURL(url.as_concrete_TypeRef(),std::ptr::null());assert!(!source.is_null());let count=CGImageSourceGetCount(source);CFRelease(source);count}}
  fn solid(r:f64,g:f64,b:f64)->CGImage{let space=CGColorSpace::create_device_rgb();let context=CGContext::create_bitmap_context(None,32,20,8,32*4,&space,core_graphics::base::kCGImageAlphaPremultipliedLast|core_graphics::base::kCGBitmapByteOrder32Big);context.set_rgb_fill_color(r,g,b,1.);context.fill_rect(CGRect::new(&CGPoint::new(0.,0.),&CGSize::new(32.,20.)));context.create_image().unwrap()}
  /// Generated pixels only; never touches a display, clipboard or the user's Library.
  #[test]fn synthetic_frames_encode_a_looping_gif(){
   let folder=tempfile::tempdir().unwrap();let path=folder.path().join("frames.gif");
   let mut writer=GifWriter::create(&path,3,0.1).unwrap();for image in [solid(1.,0.,0.),solid(0.,1.,0.),solid(0.,0.,1.)]{writer.add(&image).unwrap();}assert!(writer.add(&solid(1.,1.,1.)).is_err(),"extra frames are refused");writer.finish().unwrap();
   let bytes=std::fs::read(&path).unwrap();assert!(bytes.starts_with(b"GIF89a"));assert!(bytes.windows(11).any(|w|w==b"NETSCAPE2.0"),"infinite loop extension must be present");assert_eq!(frame_count(&path),3);
   let incomplete=GifWriter::create(&folder.path().join("short.gif"),2,0.1).unwrap();assert!(incomplete.finish().is_err(),"missing frames must not report success");
  }
  /// Uses the generated solid-color MP4 fixture from render.rs and the real trim export path.
  #[test]fn trimmed_generated_video_becomes_a_ten_fps_gif(){objc2::rc::autoreleasepool(|_|{
   let folder=tempfile::tempdir().unwrap();let original=folder.path().join("original.mp4");unsafe{crate::recording::render::tests::fixture(&original)};
   let(w,h,duration)=crate::recording::render::describe(&original).unwrap();let mut draft=VideoDraft::new(duration);draft.start_ms=500;draft.end_ms=1500;draft.cursor_visible=false;draft.click_highlight=false;
   let doc=VideoDocument{clip:Clip{id:"gif".into(),name:"gif.mp4".into(),width:w,height:h,duration_ms:duration,byte_size:std::fs::metadata(&original).unwrap().len(),created_at:0,media_path:original.to_str().unwrap().into(),poster:String::new(),has_audio:Some(false)},draft,pointer:vec![]};
   let edited=crate::recording::render::export(&doc,folder.path()).unwrap();let(ew,eh,length)=crate::recording::render::describe(&edited).unwrap();
   let plan=super::super::plan(length.min(1000),ew,eh).unwrap();assert_eq!(plan.times_ms.len(),10);assert_eq!((plan.width,plan.height),(160,100));
   let output=folder.path().join("out.gif");write(&edited,&plan,&output).unwrap();let bytes=std::fs::read(&output).unwrap();assert!(bytes.starts_with(b"GIF89a"));assert_eq!(frame_count(&output),10);
  });}
 }
}

#[cfg(test)]mod tests{
 use super::*;
 #[test]fn plan_samples_ten_frames_per_second_from_zero(){let p=plan(1000,1920,1080).unwrap();assert_eq!(p.times_ms,(0..10).map(|i|i*100).collect::<Vec<_>>());assert_eq!(p.delay_s,0.1);let p=plan(1050,1920,1080).unwrap();assert_eq!(p.times_ms.len(),11);assert_eq!(*p.times_ms.last().unwrap(),1000);assert_eq!(plan(100,10,10).unwrap().times_ms,vec![0]);assert_eq!(plan(60_000,10,10).unwrap().times_ms.len(),600);}
 #[test]fn plan_scales_longest_side_to_720_without_upscaling(){let p=plan(1000,1920,1080).unwrap();assert_eq!((p.width,p.height),(720,405));let p=plan(1000,1080,1920).unwrap();assert_eq!((p.width,p.height),(405,720));assert_eq!({let p=plan(1000,640,360).unwrap();(p.width,p.height)},(640,360));let p=plan(1000,4000,2);assert_eq!({let p=p.unwrap();(p.width,p.height)},(720,1));}
 #[test]fn plan_refuses_long_or_empty_input(){let error=plan(60_001,640,360).unwrap_err();assert_eq!(error.code,"gif_too_long");assert_eq!(error.message,"Trim the recording to 60 seconds or less to save a GIF.");assert!(plan(0,640,360).is_err());assert!(plan(1000,0,360).is_err());}
 #[test]fn default_name_replaces_the_video_extension(){assert_eq!(file_name("Recording-2026-01-02-030405.mp4"),"Recording-2026-01-02-030405.gif");assert_eq!(file_name("clip"),"clip.gif");assert_eq!(file_name(""),"Recording.gif");}
}
