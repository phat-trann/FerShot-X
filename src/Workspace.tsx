import {useWindowActive,WindowLayoutContext} from "./window-context";
import {useContext} from "react";
type LastClosed={kind:"image"|"video";id:string};
import { flushSync } from "react-dom";
import {lazy,Suspense} from "react";
import type {VideoDocument} from "./features/recording/model";
import type {VideoActions} from "./features/recording/VideoWorkspace";
import {takeVideoOpen,releaseRecordingEditor,readRecording,startRecording,failVideoOpen,listenRecording,readRecordingStatus,enqueueVideo,listRecordings,openRecording} from "./platform/recording";
import {listLocalCache} from "./platform/local-cache";
import {LoadingState} from "./components/ui/content-state";
const VideoWorkspace=lazy(()=>import("./features/recording/VideoWorkspace"));
import { RefreshCw } from "lucide-react";
import { Input } from "./components/ui/input";
import {StatusMessage} from "./components/ui/status";
import { readCaptureUploadMode } from "./platform/native";
import { EditorAddImage } from "./components/EditorAddImage";
import { createPointerColor } from "./components/pointer-color";
import { EditorToolbarProvider,EditorToolStrip,EditorTool } from "./components/EditorToolbarLayout";
import { EditorImageStatus } from "./components/EditorImageStatus";
import { WindowTitleBar } from "./components/WindowTitleBar";
import { mapItem } from "./features/editor/konva/model";
import {captureScrollResult,scrollPartialMessage} from "./platform/native";
import {Copy,Save,CloudUpload,Undo2,X} from "lucide-react";
import { fitEditorWindow, presentEditor } from "./platform/library";
import { takeEditorImage,showEditor,listenLibrary,previewCapturedText,editLibraryImage } from "./platform/library";
import { Button } from "./components/ui/button";
import { FtpFailurePanel } from "./features/ftp-failure/FtpFailurePanel";
import { useLocalHistory } from "./Workspace.local-cache";
import { recordDiagnostic } from "./platform/diagnostics";
import { useEffect, useRef, useState } from "react";
import { DEFAULT_SETTINGS, type AppSettings } from "./contracts/settings";
import { listenPreferencesChanged } from "./platform/preferences-window";
import { DEFAULT_APP_PREFERENCES, type FerShotAppPreferences } from "./features/app-preferences";
import { readApplicationPreferences, setWorkspaceOnTop, setMenuBarIcon, supportsNativeOutput, copyText } from "./platform/native";
import { readLoginState, notifyCaptureCompleted } from "./platform/native";
import type { Annotation } from "./contracts/editor";
import { withWorkspaceAnnotations } from "./platform/annotations";
import type { AdvancedEditorItem } from "./features/editor/advanced-workbench";
import { WorkspaceEditor } from "./Workspace.editor";
import type { CaptureMode, ImageDocument } from "./contracts/media";
import { importImage } from "./platform/import-image";
import { captureImageWithScale, copyImage, importClipboardImage, NativeOperationError,  readAppInfo, rasterizeDocument, saveImage, transformImage, readRepeatAreaAvailable, captureRepeatArea, type ProcessOptions } from "./platform/native";
import { WorkspaceDirectTools } from "./Workspace.direct-tools";
import { useWorkspaceFtp } from "./Workspace.ftp";
import { enqueueFtpUpload, startFtpUpload, copyUploadUrl } from "./platform/ftp";
import { withOutputPreferences } from "./platform/output-preferences";
import { captureActiveWindow } from "./platform/native";
import { hideWorkspace } from "./platform/native";
import { WorkspaceDocumentOpen } from "./Workspace.document-open";
import { openRequestedDocument } from "./platform/native";
import { listenGlobalActions, listenWorkspaceMenu } from "./platform/native";
import { openImageDialog } from "./platform/native";
import type { PixelEffectRequest } from "./features/effects-panel";
import { applyImageEffect } from "./platform/native";

import "./Workspace.css";

const EMPTY_ADVANCED_ITEMS: readonly AdvancedEditorItem[] = Object.freeze([]);
const EMPTY_ANNOTATIONS: readonly Annotation[] = Object.freeze([]);

export default function Workspace() {
  const viewActive=useWindowActive();const viewActiveRef=useRef(viewActive);viewActiveRef.current=viewActive;
  const [videoDocument,setVideoDocument]=useState<{document:VideoDocument;requestId?:string;presentation:string;lease:string;queuedUpload?:{id:string;url:string};initialError?:string}|null>(null);
  const videoLease=useRef<string|null>(null);
  function releaseVideo(){const lease=videoLease.current;videoLease.current=null;if(lease)void releaseRecordingEditor(lease).catch(()=>{});}
  const videoActions=useRef<VideoActions|null>(null);
  const recordingBusy=useRef(false);
  useEffect(()=>{let live=true,changed=false;let off:(()=>void)|undefined;const receive=(value:Awaited<ReturnType<typeof readRecordingStatus>>)=>{if(!live)return;recordingBusy.current=["starting","recording","stopping"].includes(value.phase);if(value.phase==="failed"||value.phase==="idle")window.dispatchEvent(new Event("fershot-editor-presented"));};void listenRecording(value=>{changed=true;receive(value);}).then(dispose=>{if(live){off=dispose;void readRecordingStatus().then(value=>{if(!changed)receive(value);}).catch(()=>{});}else dispose();}).catch(()=>{});return()=>{live=false;off?.();};},[]);



  const automaticUploads=useRef(new Map<string,ImageDocument>());
  const capturedPreviewIds = useRef(new Set<string>());
  const [images, setImages] = useState<ImageDocument[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [, setCapturing] = useState(false);
  const [error, setError] = useState("");
  const [, setRuntimeLabel] = useState("Local workspace");
  const [dragging, setDragging] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(() => ({ ...DEFAULT_SETTINGS }));
  const [applicationPreferences, setApplicationPreferences] = useState<Readonly<FerShotAppPreferences>>(DEFAULT_APP_PREFERENCES);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [preferenceNotice, setPreferenceNotice] = useState("");
  const [notice, setNotice] = useState("");
  const [partialScroll,setPartialScroll]=useState<{id:string;message:string}|null>(null);

  const [editing, setEditing] = useState(true);
  const ftpQueue = useWorkspaceFtp();
  const localHistory = useLocalHistory();
  const [lastUploadId, setLastUploadId] = useState<string | null>(null);
  const lastUpload = ftpQueue.items.find(item => item.id === lastUploadId);
  const scrollActive=false;
  const sessionRevision = useRef(0);
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [transformMode, setTransformMode] = useState<"crop" | "resize" | null>(null);
  const globalAction = useRef<(action: unknown, fromMenu?: boolean) => void>(() => {});
  const [, setCapturePreviewId] = useState<string | null>(null);
  const [hasRepeatArea, setHasRepeatArea] = useState(false);
  const sourceRevisions = useRef(new Map<string, number>());
  const captureScales = useRef(new Map<string, number>());
  const originalById = useRef(new Map<string, string>());
  const [annotationsById, setAnnotationsById] = useState<ReadonlyMap<string, readonly Annotation[]>>(() => new Map());
  const [advancedById, setAdvancedById] = useState<ReadonlyMap<string, readonly AdvancedEditorItem[]>>(() => new Map());
  const [pointerColor]=useState(createPointerColor);
  const [displayZoom,setDisplayZoom]=useState(1);
  const [fitZoom,setFitZoom]=useState(1);
  const [imageToInsert,setImageToInsert]=useState<{id:string;src:string;width:number;height:number;target:string}|undefined>();
  const picker = useRef<HTMLInputElement>(null);
  const liveImages = useRef<ImageDocument[]>([]);
  const durableImages=useRef(new Set<string>()),retainedImages=useRef(new Set<string>()),closeAfterOperation=useRef(false);
  const busyRef = useRef(false);
  const preferenceRefreshPending = useRef(false);
  const reloadPreferences = useRef<() => void>(() => {});
  const mounted = useRef(true);
  const image = images.find((item) => item.id === selectedId);
  const annotations = image ? annotationsById.get(image.id) ?? EMPTY_ANNOTATIONS : EMPTY_ANNOTATIONS;
  const advancedItems = image ? advancedById.get(image.id) ?? EMPTY_ADVANCED_ITEMS : EMPTY_ADVANCED_ITEMS;
  useEffect(()=>{if(!image)return;const timer=window.setTimeout(()=>{void localHistory.remember(image,{schemaVersion:1,width:image.width,height:image.height,annotations,advanced:advancedItems}).catch(()=>{});},300);return()=>window.clearTimeout(timer);},[image,annotations,advancedItems,localHistory.remember]);
  const preserveDraftRef=useRef<()=>Promise<unknown>>(()=>Promise.resolve());
  useEffect(()=>{const prepare=(event:Event)=>{const promises=(event as CustomEvent<Promise<unknown>[]>).detail;if(busyRef.current||automaticUploads.current.size){promises.push(Promise.reject(new Error("Finish the active operation before updating.")));return;}promises.push(preserveDraftRef.current());};window.addEventListener("fershot-before-update",prepare);return()=>window.removeEventListener("fershot-before-update",prepare);},[]);
  preserveDraftRef.current=preserveCurrentDraft;
  const originalId = image ? originalById.current.get(image.id) : undefined;
  const originalImage = originalId ? images.find(item => item.id === originalId) : undefined;
  const withEdits = <T,>(source: ImageDocument, basic: readonly Annotation[], use: (document: ImageDocument) => Promise<T>) => withWorkspaceAnnotations(source, basic, advancedById.get(source.id) ?? EMPTY_ADVANCED_ITEMS, use);


  useEffect(() => { setTransformMode(null); setLastUploadId(null); setNotice(value=>value.startsWith("Upload queued")?"":value); }, [image?.id]);
  useEffect(()=>{if(lastUpload?.status==="success")setNotice(value=>value.startsWith("Upload queued")?"":value);},[lastUpload?.status]);

  useEffect(() => {
    for (const item of ftpQueue.items) if (item.status === "success"&&!item.remotePath.endsWith(".mp4")) void localHistory.forget(item.sourceId,item.sourceRevision).catch(()=>{});
  }, [ftpQueue.items, localHistory.forget]);

  const pendingPresentation=useRef<{id:string;requestId?:string;width:number;height:number;prepared:boolean;dispatched:boolean;watchdog?:ReturnType<typeof setTimeout>;stallReported?:boolean}|null>(null);
  function clearPresentation(){const pending=pendingPresentation.current;if(pending?.watchdog!==undefined)clearTimeout(pending.watchdog);pendingPresentation.current=null;}
  /** A capture whose Edit never appeared: log which step it was still waiting for (no content). */
  function reportStalledPresentation(){
    const pending=pendingPresentation.current,timing=presentationTiming.current;if(!pending||pending.stallReported||timing?.id!==pending.id)return;pending.stallReported=true;
    const stage=!pending.prepared?"image_decode":"window_show";
    recordDiagnostic("image","failed","window_failed",{operation:"capture_present_stalled",durationMs:Math.round(performance.now()-timing.returned),stage});
  }
  useEffect(()=>{const start=()=>{reportStalledPresentation();clearPresentation();};window.addEventListener("fershot-capture-starting",start);return()=>{window.removeEventListener("fershot-capture-starting",start);clearPresentation();};},[]);
  /** Capture-to-Edit phase timestamps; only a slow presentation (no content) is logged. */
  const presentationTiming=useRef<{id:string;returned:number;prepared:number}|null>(null);
  function reportSlowPresentation(id:string){
    const timing=presentationTiming.current;if(!timing||timing.id!==id)return;presentationTiming.current=null;
    const shown=performance.now(),total=shown-timing.returned;
    if(total<1500)return;
    const phases=[["image_decode",timing.prepared-timing.returned],["window_show",shown-timing.prepared]] as const;
    const slowest=phases.reduce((a,b)=>b[1]>a[1]?b:a);
    recordDiagnostic("image","failed","other",{operation:"capture_present",durationMs:Math.round(total),stage:slowest[0]});
  }
  function presentDocument(id:string,part:"prepared"|"painted"){
    const pending=pendingPresentation.current;
    if(part!=="prepared"||!mounted.current||closeAfterOperation.current||pending?.id!==id||pending.dispatched)return;
    pending.prepared=true;pending.dispatched=true;
    if(presentationTiming.current?.id===id)presentationTiming.current.prepared=performance.now();
    const revision=sessionRevision.current;
    void presentEditor(pending.width,pending.height,pending.requestId).then(()=>{
      if(pendingPresentation.current?.id===id)clearPresentation();reportSlowPresentation(id);
    }).catch(()=>{
      if(pendingPresentation.current?.id===id)clearPresentation();
      if(mounted.current&&sessionRevision.current===revision)setError("Edit could not be opened. Retry from Library; the image is retained.");
    });
  }
  function retireUnusedImages(){
    const retired=liveImages.current.filter(document=>!retainedImages.current.has(document.id)&&durableImages.current.has(document.id));
    if(!retired.length)return;const ids=new Set(retired.map(document=>document.id));
    for(const document of retired){URL.revokeObjectURL(document.src);durableImages.current.delete(document.id);localHistory.release(document);captureScales.current.delete(document.id);capturedPreviewIds.current.delete(document.id);sourceRevisions.current.delete(document.id);originalById.current.delete(document.id);}
    liveImages.current=liveImages.current.filter(document=>!ids.has(document.id));setImages([...liveImages.current]);
    setAnnotationsById(previous=>new Map([...previous].filter(([id])=>!ids.has(id))));setAdvancedById(previous=>new Map([...previous].filter(([id])=>!ids.has(id))));
  }
  function addDocument(next: ImageDocument, select = true) {
    if (!mounted.current) { captureScales.current.delete(next.id); URL.revokeObjectURL(next.src); return; }
    const original=liveImages.current.find(document=>(document.localId??document.id)===(next.localId??next.id));
    const wanted=new Set([next.id,...(original?[originalById.current.get(original.id)??original.id]:[])]);
    const retained=liveImages.current.filter(document=>wanted.has(document.id)||!durableImages.current.has(document.id));
    const weight=(document:ImageDocument)=>{
      const embedded=(advancedById.get(document.id)??document.draft?.advanced??[]).reduce((sum,item)=>sum+(item.itemKind==="image"?item.src.length*2:0),0);
      return document.byteSize+document.width*document.height*4+embedded;
    };
    const residentBytes=retained.reduce((sum,document)=>sum+weight(document),0);
    if(retained.length>=32||residentBytes+weight(next)>256*1024*1024){URL.revokeObjectURL(next.src);throw new RangeError("Finish saving the current documents before opening another image.");}
    retainedImages.current=wanted;retireUnusedImages();releaseVideo();setVideoDocument(null);
    sessionRevision.current++;
    clearPresentation();
    if(presentationTiming.current?.id!==next.id)presentationTiming.current=null;
    pendingPresentation.current={id:next.id,requestId:next.libraryRequestId,width:next.width,height:next.height,prepared:false,dispatched:false};
    if(presentationTiming.current?.id===next.id)pendingPresentation.current.watchdog=setTimeout(reportStalledPresentation,5000);
    setEditing(true);
    liveImages.current = [...liveImages.current, next];
    setImages([...liveImages.current]);
    localHistory.activate(next);
    if(next.draft){setAnnotationsById(previous=>new Map(previous).set(next.id,next.draft!.annotations));setAdvancedById(previous=>new Map(previous).set(next.id,next.draft!.advanced));}
    const initialRevision=sourceRevisions.current.get(next.id);
    void localHistory.remember(next).then(()=>{if(sourceRevisions.current.get(next.id)===initialRevision)durableImages.current.add(next.id);retireUnusedImages();}).catch(()=>{});
    if (select) { setSelectedId(next.id); setZoom(null); }
  }

  useEffect(() => {
    for (const job of ftpQueue.items) {
      const captured = automaticUploads.current.get(job.id);
      if (!captured) continue;
      const discard = () => {
        capturedPreviewIds.current.delete(captured.id);
        captureScales.current.delete(captured.id);
        localHistory.release(captured);
        URL.revokeObjectURL(captured.src);
      };
      if (job.status === "success") {
        automaticUploads.current.delete(job.id);
        discard();
      } else if (job.status === "failed" && !busyRef.current) {
        automaticUploads.current.delete(job.id);
        void operate(async () => {
          const message = "Automatic FTP upload failed. Retry the queued upload from Library.";
          try {
            await preserveCurrentDraft();
            addDocument(captured);
            setError(message);
          } catch {
            // The original capture was saved to Local before it entered the FTP queue.
            discard();
            setError(`${message} The current edit was kept open.`);
          }
        });
      }
    }
  }, [ftpQueue.items, busy]);

  function addDerivedDocument(next: ImageDocument, parentId: string, preserveScale = true) {
    const originalId = originalById.current.get(parentId) ?? parentId;
    const scale = captureScales.current.get(parentId);
    if (preserveScale && scale !== undefined) captureScales.current.set(next.id, scale);
    if (capturedPreviewIds.current.has(parentId)) capturedPreviewIds.current.add(next.id);
    next={...next,localId:liveImages.current.find(item=>item.id===parentId)?.localId??parentId};
    addDocument(next);
    if (liveImages.current.some(document => document.id === next.id)) originalById.current.set(next.id, originalId);
  }

  function restoreOriginal() {
    if (busyRef.current || scrollActive || !image) return;
    const id = originalById.current.get(image.id);
    if (!id || !liveImages.current.some(document => document.id === id)) {
      setNotice("The source image is no longer retained in this session."); return;
    }
    setSelectedId(id); setZoom(null); const original=liveImages.current.find(source=>source.id===id);if(original){localHistory.activate(original);void fitEditorWindow(original.width,original.height);}
    setNotice("Returned to the retained source; the derived image and all edit histories remain in the library.");
  }

  useEffect(() => {
    const unexpected = (event:Event) => recordDiagnostic("app", "unhandled", "other",{operation:event.type==="error"?"renderer_error":"unhandled_rejection"});
    window.addEventListener("error", unexpected); window.addEventListener("unhandledrejection", unexpected);
    return () => { window.removeEventListener("error", unexpected); window.removeEventListener("unhandledrejection", unexpected); };
  }, []);

  async function preserveCurrentDraft(){
    await videoActions.current?.flush();
    if(!image)return;
    const revision=sourceRevisions.current.get(image.id);
    await localHistory.remember(image,{schemaVersion:1,width:image.width,height:image.height,annotations,advanced:advancedItems});
    if(sourceRevisions.current.get(image.id)===revision)durableImages.current.add(image.id);
  }

  async function operate(operation: () => Promise<void>,replace=false) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError(""); setNotice("");
    try { if(replace)await preserveCurrentDraft();await operation(); }
    catch (reason) {
      if (!(reason instanceof NativeOperationError)) recordDiagnostic("image", "failed", "other");
      if (reason instanceof NativeOperationError && reason.code === "cancelled") setNotice("Capture cancelled.");
      else setError(reason instanceof Error ? reason.message : "The image operation failed.");
    } finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  }

  function openClipboard() {
    void operate(async () => { addDocument(await importClipboardImage()); setNotice("Clipboard image opened."); },true);
  }

  async function finishCapture(capture: { image: ImageDocument; displayScale: number | null },instant=false) {
    const captured = capture.image;
    capturedPreviewIds.current.add(captured.id);
    if (capture.displayScale !== null) captureScales.current.set(captured.id, capture.displayScale);
    if(instant){
      let queued:string|undefined;
      try{
        localHistory.activate(captured);await localHistory.remember(captured);
        const item=await withOutputPreferences(captured,settings,capture.displayScale,output=>enqueueFtpUpload(captured.localId??captured.id,output));queued=item.id;
        automaticUploads.current.set(item.id,captured);
        try{await copyUploadUrl(item.url);}catch{recordDiagnostic("clipboard","failed","clipboard_failed",{operation:"copy_text"});}
        await startFtpUpload(item.id);await ftpQueue.refresh();
      }catch(error){if(queued)automaticUploads.current.delete(queued);addDocument(captured,true);throw error;}
      return;
    }
    // Commit the fresh canvas even when WebKit has suspended foreground painting.
    const returned=performance.now();presentationTiming.current={id:captured.id,returned,prepared:returned};
    flushSync(() => addDocument(captured, true));
    if (!mounted.current) return;
    setCapturePreviewId(null); setEditing(true);  
    setNotice("Capture ready to edit. Press ⌘S to upload.");
    await notifyCapture("opened");
  }

  async function notifyCapture(action: "opened" | "copied" | "saved") {
    if (!mounted.current || !applicationPreferences.showSystemNotifications || !supportsNativeOutput()) return;
    try { await notifyCaptureCompleted(action); }
    catch { if (mounted.current) setPreferenceNotice("Capture completed; its notification could not be submitted."); }
  }
  async function captureUploadMode(){try{return await readCaptureUploadMode();}catch(error){await showEditor();throw error;}}
  /** Edit is hidden during capture; reveal it so a real failure is never silent. Cancellation stays quiet. */
  async function revealCaptureFailure(reason:unknown):Promise<never>{
    if(!(reason instanceof NativeOperationError&&reason.code==="cancelled"))await showEditor().catch(()=>{});
    throw reason;
  }
  function capture(mode: CaptureMode) {
    void operate(async () => {
      setCapturing(true);
      try {
        const instant=await captureUploadMode();await finishCapture(await captureImageWithScale(mode,instant),instant);
        if (mode === "area") {
          const available = await readRepeatAreaAvailable().catch(() => false);
          if (mounted.current) { setHasRepeatArea(available); if(!instant)setNotice(available ? "Area opened in editor. Repeat Region uses this selection." : "Area opened in editor. macOS did not provide repeat coordinates; select again to update Repeat Region."); }
        }
      } catch (reason) { await revealCaptureFailure(reason); } finally {
        if (mounted.current) setCapturing(false);
      }
    },true);
  }

  /** Log a capture action this window dropped, so "pressed but nothing happened" can be explained. */
  function ignoredAction(action:unknown,code:"busy"|"recording_failed"|"forbidden_window"|"invalid_input"){
    if(typeof action==="string"&&(action.startsWith("capture-")||action==="ocr-capture"||action==="record-screen"||action==="record-area"))recordDiagnostic("capture","failed",code,{operation:"global_shortcut",stage:"action_ignored"});
  }
  globalAction.current = (action, fromMenu = false) => {
    if(typeof action==="string"&&["image-copy","image-save","image-upload"].includes(action)&&!viewActiveRef.current)return;
    if(fromMenu&&document.querySelector('.settings-sheet[data-state="open"]')){window.dispatchEvent(new CustomEvent("fershot-settings-action",{detail:()=>globalAction.current(action,fromMenu)}));return;}
    if(recordingBusy.current&&typeof action==="string"&&(action.startsWith("capture-")||action==="ocr-capture"||action==="record-screen"||action==="record-area")){ignoredAction(action,"recording_failed");return;}
    if(action==="record-screen"||action==="record-area"){if(busyRef.current||scrollActive)return;void operate(async()=>{recordingBusy.current=true;window.dispatchEvent(new Event("fershot-capture-starting"));try{await startRecording(action==="record-area"?"area":"fullscreen");}catch(error){recordingBusy.current=false;window.dispatchEvent(new Event("fershot-editor-presented"));throw error;}},true);return;}
    if(videoDocument&&videoActions.current&&typeof action==="string"&&["image-copy","image-save","image-upload"].includes(action)){if(action==="image-copy")videoActions.current.copy();else if(action==="image-save")videoActions.current.save();else videoActions.current.upload();return;}

    if(action==="capture-upload-setting-failed"){setError("Automatic upload mode could not be saved. Please retry from the tray menu.");return;}
    if (action === "startup-failed") { setError("Launch at Startup could not be changed. Check Settings and retry."); return; }
    const focused = document.activeElement;
    if (busyRef.current || scrollActive) { ignoredAction(action,"busy"); return; }
    if (document.querySelector('[aria-modal="true"]:not([data-state="closed"])')) { ignoredAction(action,"forbidden_window"); return; }
    if (!fromMenu && document.hasFocus() && focused instanceof HTMLElement && (focused.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(focused.tagName))) { ignoredAction(action,"invalid_input"); return; }
    if (action === "capture-fullscreen") capture("fullscreen");
    else if(action==="ocr-capture"){
      void operate(async()=>{
        clearPresentation();
        const captured=(await captureImageWithScale("area",true)).image;
        try{
          localHistory.activate(captured);
          await localHistory.remember(captured);
          await previewCapturedText(captured.id);
          setHasRepeatArea(await readRepeatAreaAvailable().catch(()=>false));
        } finally {
          localHistory.release(captured);
          URL.revokeObjectURL(captured.src);
        }
      },true);
    }
    else if (action === "capture-area") capture("area");
    else if (action === "capture-window") capture("window");
    else if (action === "capture-active-window") captureActive();
    else if (action === "capture-repeat-region") repeatArea();
    else if (action === "capture-scrolling") scrollCapture();
    else if (action === "show-workspace") { window.focus(); setNotice("Workspace focused."); }

    else if (fromMenu && action === "open-file") { void operate(async () => { const opened = await openImageDialog(); if (opened) addDocument(opened); },true); }
    else if (fromMenu && action === "open-clipboard") openClipboard();
    else if (fromMenu && action === "image-copy") copy();
    else if (fromMenu && action === "image-save") save();
    else if (fromMenu && action === "image-upload") upload();
  };

  function scrollCapture(){void operate(async()=>{try{const instant=await captureUploadMode();const result=await captureScrollResult(instant);await finishCapture({image:result.image,displayScale:null},instant&&!result.partial);if(result.partial)setPartialScroll({id:result.image.id,message:scrollPartialMessage(result)});}catch(error){if(!(error instanceof NativeOperationError&&error.code==="cancelled"))await showEditor();throw error;}},true);}

  function repeatArea() {
    if (busyRef.current || scrollActive || !hasRepeatArea) return;
    void operate(async () => {
      setCapturing(true);
      try { const instant=await captureUploadMode();await finishCapture(await captureRepeatArea(instant),instant); }
      catch (reason) { if (reason instanceof NativeOperationError && ["display_changed", "repeat_unavailable"].includes(reason.code)) setHasRepeatArea(false); void readRepeatAreaAvailable().catch(() => {}); await revealCaptureFailure(reason); }
      finally { if (mounted.current) setCapturing(false); }
    },true);
  }

  function captureActive() {
    void operate(async () => {
      setCapturing(true);
      try { const instant=await captureUploadMode();await finishCapture(await captureActiveWindow(instant),instant); }
      catch (reason) { await revealCaptureFailure(reason); }
      finally { if (mounted.current) setCapturing(false); }
    },true);
  }


  useEffect(() => {
    let active = true; let unlisten: (() => void) | undefined;
    void listenGlobalActions(action => { if (active) globalAction.current(action); }).then(dispose => {
      if (active) unlisten = dispose; else dispose();
    }).catch(() => { if (active) setNotice("Global shortcut events are unavailable in this window."); });
    return () => { active = false; unlisten?.(); };
  }, []);

  useEffect(() => {
    let active = true; let unlisten: (() => void) | undefined;
    void listenWorkspaceMenu(action => { if (active) globalAction.current(action, true); }).then(dispose => {
      if (active) unlisten = dispose; else dispose();
    }).catch(() => { if (active) setNotice("Native menu events are unavailable in this window."); });
    return () => { active = false; unlisten?.(); };
  }, []);

  useEffect(() => { if (!settings.showPreview) setCapturePreviewId(null); }, [settings.showPreview]);

  function transform(options: ProcessOptions) {
    if (!image) return;
    void operate(async () => {const next=await transformImage(image,options);const crop=options.crop??{x:0,y:0,width:image.width,height:image.height};const sx=next.width/crop.width,sy=next.height/crop.height;const map=(p:{x:number;y:number})=>({x:Math.max(0,Math.min(next.width,(p.x-crop.x)*sx)),y:Math.max(0,Math.min(next.height,(p.y-crop.y)*sy))});const all=[...annotations.map(a=>({id:a.id,itemKind:"contract" as const,annotation:a})),...advancedItems].map(item=>mapItem(item,map,Math.sqrt(sx*sy)));next.draft={schemaVersion:1,width:next.width,height:next.height,annotations:[],advanced:all};addDerivedDocument(next,image.id,!!options.crop);setNotice("Draft updated; editable elements preserved.");});
  }

  function updateAdvanced(id: string, items: readonly AdvancedEditorItem[]) {
    if (!liveImages.current.some(document => document.id === id)) return;
    const current=liveImages.current.find(document=>document.id===id);if(current)localHistory.markEdited(current);
    sessionRevision.current++;
    durableImages.current.delete(id);
    sourceRevisions.current.set(id, (sourceRevisions.current.get(id) ?? 0) + 1);
    setAdvancedById(previous => new Map(previous).set(id, items));
  }

  function applyEffect(effect: PixelEffectRequest) {
    if (!image) return;
    void operate(async () => {
      const next=await applyImageEffect(image,effect);next.draft={schemaVersion:1,width:next.width,height:next.height,annotations,advanced:advancedItems};addDerivedDocument(next,image.id);
      setNotice("Effect image created; original and edit history preserved.");
    });
  }

  const incomingPending = useRef(true);
  const [incomingRevision,setIncomingRevision] = useState(0);
  useEffect(()=>{let live=true;let off:(()=>void)|undefined;const request=()=>{if(live){incomingPending.current=true;setIncomingRevision(n=>n+1);}};Promise.all([listenLibrary("fershot-editor-image",request),listenLibrary("fershot-video-open",request)]).then(disposers=>{const fn=()=>disposers.forEach(dispose=>dispose());if(live){off=fn;request();}else fn();}).catch(()=>{if(live){recordDiagnostic("image","failed","other",{operation:"listen_editor_image"});setError("Library events are unavailable. Restart the app and retry.");}});return()=>{live=false;off?.();};},[]);
  useEffect(()=>{if(busy||busyRef.current||!preferencesReady||!incomingPending.current)return;incomingPending.current=false;void operate(async()=>{for(let count=0;count<4;count++){const incoming=await takeEditorImage();if(incoming){capturedPreviewIds.current.add(incoming.id);addDocument(incoming);setNotice("Library image ready to edit. Original preserved.");}const lease=crypto.randomUUID();const movie=await takeVideoOpen(lease);if(movie){let presented=false;try{const document=await readRecording(movie.id);let queuedUpload:{id:string;url:string}|undefined;let initialError:string|undefined;
        if(movie.uploadImmediately){try{queuedUpload=await enqueueVideo(movie.id,document.draft);await startFtpUpload(queuedUpload.id);try{await copyText(queuedUpload.url);}catch{setError("Video upload started. Copy its link from Library.");}continue;}catch(error){initialError=error instanceof Error?error.message:"Video upload failed. Retry from Edit.";}}
        clearPresentation();setSelectedId(null);retainedImages.current.clear();retireUnusedImages();releaseVideo();videoLease.current=lease;presented=true;setVideoDocument({document,lease,requestId:movie.requestId,presentation:crypto.randomUUID(),queuedUpload,initialError});}catch(error){if(movie.requestId)await failVideoOpen(movie.requestId);throw error;}finally{if(!presented)void releaseRecordingEditor(lease).catch(()=>{});}}if(!incoming&&!movie)break;}},true);},[busy,preferencesReady,incomingRevision]);

  async function hideCompletedCapture(id: string) {
    if (capturedPreviewIds.current.has(id)) await hideWorkspace();
  }

  function copy() {
    if (!image) return;
    void operate(async () => { await withEdits(image, annotations, async rendered => {
      await withOutputPreferences(rendered, settings, captureScales.current.get(image.id), copyImage);
      await preserveCurrentDraft();
    }); setNotice("Image copied to clipboard."); await hideWorkspace(); });
  }

  function save() {
    if (!image) return;
    void operate(async () => { const saved = await withEdits(image, annotations, async rendered => {
      const saved = await withOutputPreferences(rendered, settings, captureScales.current.get(image.id), output => saveImage(output, settings.saveFormat, settings.jpegQuality));
      if (saved) await preserveCurrentDraft();
      return saved;
    }); setNotice(saved ? "Image saved." : "Save cancelled."); if (saved) await hideCompletedCapture(image.id); });
  }

  function upload() {
    if (!image || busyRef.current || scrollActive || document.querySelector('[aria-modal="true"]')) return;
    const sourceId = image.localId??image.id;
    void operate(async () => {
      await preserveCurrentDraft();
      const item = await withEdits(image, annotations, rendered => withOutputPreferences(rendered, settings, captureScales.current.get(sourceId), output => enqueueFtpUpload(sourceId, output)));
      if (mounted.current) setLastUploadId(item.id);
      await ftpQueue.refresh();
      // URL ownership is committed before any connection. A copy failure must not discard the upload.
      try { await copyUploadUrl(item.url); } catch { if (mounted.current) setError("The upload was queued, but its URL could not be copied. Copy it from Library."); }
      try { await startFtpUpload(item.id); await hideCompletedCapture(image.id); }
      finally { await ftpQueue.refresh(); }
    });
  }
  function insertImage(action:string){if(!image||busyRef.current)return;const target=image.id;void operate(async()=>{if(advancedItems.length+annotations.length>=1024)throw new Error("Remove an element before adding another image.");let added:ImageDocument|null=null;try{if(action==="open-file")added=await openImageDialog();else if(action==="capture-fullscreen"||action==="capture-area"||action==="capture-window"){const mode=action==="capture-fullscreen"?"fullscreen":action==="capture-area"?"area":"window";added=(await captureImageWithScale(mode)).image;if(mode==="area")setHasRepeatArea(await readRepeatAreaAvailable().catch(()=>false));}if(!added)return;const png=await rasterizeDocument(added);if(png.length>12*1024*1024)throw new Error("This image is too large to insert. Resize it first.");if(JSON.stringify(advancedItems).length+png.length>31*1024*1024)throw new Error("This draft has too many image layers. Remove a layer first.");setImageToInsert({id:crypto.randomUUID(),src:`data:image/png;base64,${png}`,width:added.width,height:added.height,target});}finally{if(added)URL.revokeObjectURL(added.src);await showEditor();}});}
  const outputActions=useRef({copy,save,canEscape:true});outputActions.current={copy,save,canEscape:!transformMode&&!effectsOpen};
  useEffect(()=>{const keydown=(event:KeyboardEvent)=>{const escape=event.key==="Escape";if(!viewActiveRef.current||event.defaultPrevented||event.altKey||event.repeat||busyRef.current||document.querySelector('[aria-modal="true"],.editor-add-menu,.editor-size-popover,.editor-tool-overflow[open]'))return;if(!escape&&!(event.metaKey||event.ctrlKey))return;const target=event.target as HTMLElement|null;if(target?.closest("input,textarea,select,[contenteditable=true]"))return;const key=event.key.toLowerCase();if(escape){if(!outputActions.current.canEscape)return;event.preventDefault();outputActions.current.copy();}else if(key==="c"){event.preventDefault();outputActions.current.copy();}else if(key==="s"&&event.shiftKey){event.preventDefault();outputActions.current.save();}};document.addEventListener("keydown",keydown);return()=>document.removeEventListener("keydown",keydown);},[]);
  const uploadAction = useRef(upload); uploadAction.current = upload;
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (!viewActiveRef.current||document.querySelector('[aria-modal="true"]'))return;
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s" || event.shiftKey || event.altKey || event.isComposing) return;
      event.preventDefault(); if (!event.repeat) {if(videoActions.current)videoActions.current.upload();else uploadAction.current();}
    };
    window.addEventListener("keydown", keydown);
  return () => window.removeEventListener("keydown", keydown);
  }, []);

  useEffect(() => {
    let live = true; let dispose: (() => void) | undefined; let sequence = 0;
    const reload = () => {
      if (busyRef.current) { preferenceRefreshPending.current = true; return; }
      preferenceRefreshPending.current = false; const token = ++sequence;
      void readApplicationPreferences().then(async loaded => {
        let value = { ...loaded };
        try { const login = await readLoginState(); value = { ...value, launchAtLogin: login.enabled }; } catch { /* Other preferences remain usable. */ }
        if (live && token === sequence) { setApplicationPreferences(value); setSettings({ ...value.baseSettings }); setPreferenceNotice(""); }
      }).catch(() => { if (live) setPreferenceNotice("Updated preferences could not be loaded. Reopen Settings and retry."); });
    };
    reloadPreferences.current = reload;
    void listenPreferencesChanged(reload).then(off => { if (live) dispose = off; else off(); }).catch(() => {});
    return () => { live = false; dispose?.(); };
  }, []);
  useEffect(() => { if (!busy && preferenceRefreshPending.current) reloadPreferences.current(); }, [busy]);

  useEffect(() => {
    let active = true;
    void readApplicationPreferences().then(async loaded => {
      if (!active) return;
      setApplicationPreferences(loaded); setSettings({ ...loaded.baseSettings });
      if (supportsNativeOutput()) {
        try { await setWorkspaceOnTop(loaded.keepEditorAlwaysOnTop); }
        catch { if (active) setPreferenceNotice("Preferences loaded; window-on-top could not be applied."); }
        if (active) {
          try { await setMenuBarIcon(loaded.showInMenuBar); }
          catch { if (active) setPreferenceNotice("Preferences loaded; menu bar icon could not be applied."); }
        }
        if (active) {
          try {
            const login = await readLoginState();
            if (active) { setApplicationPreferences(previous => ({ ...previous, launchAtLogin: login.enabled })); }
          } catch { if (active) setPreferenceNotice("Preferences loaded; launch-at-login state is unavailable."); }
        }
      }
    })
      .catch(() => { if (active) setPreferenceNotice("Saved preferences could not be loaded. Defaults are active."); })
      .finally(() => { if (active) setPreferencesReady(true); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void readAppInfo().then((info) => {
      if (active && info) setRuntimeLabel(`v${info.version} · ${info.platform}`);
    }).catch(() => { if (active) setRuntimeLabel("Desktop connection unavailable"); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; liveImages.current.forEach((item) => URL.revokeObjectURL(item.src));automaticUploads.current.forEach(image=>URL.revokeObjectURL(image.src));automaticUploads.current.clear(); };
  }, []);

  useEffect(()=>{const keydown=(event:KeyboardEvent)=>{if(!viewActiveRef.current||event.key!=="Tab"||event.shiftKey||event.metaKey||event.ctrlKey||event.altKey||!image||event.repeat)return;const target=event.target as HTMLElement|null;if(target?.closest("input,textarea,select,button,summary,[contenteditable=true],[aria-modal=true]"))return;event.preventDefault();void copyText(pointerColor.getSnapshot()).then(()=>setNotice(`Copied ${pointerColor.getSnapshot()}`)).catch(()=>setError("Color could not be copied."));};window.addEventListener("keydown",keydown);return()=>window.removeEventListener("keydown",keydown);},[image,pointerColor]);

  async function openFiles(files: File[]) {
    if (!files.length || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(""); setNotice("");
    try {
      await preserveCurrentDraft();
      for (const file of files) {
        if (!mounted.current) break;
        const next = await importImage(file);
        addDocument(next);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to open this image.");
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(false);
      if (picker.current) picker.current.value = "";
    }
  }


  const closeDocument=useRef(()=>{});closeDocument.current=()=>{
    clearPresentation();
    if(busyRef.current){closeAfterOperation.current=true;return;}
    closeAfterOperation.current=false;
    const revision=sessionRevision.current;busyRef.current=true;setBusy(true);
    const closing:LastClosed|null=videoDocument?{kind:"video",id:videoDocument.document.clip.id}:image?{kind:"image",id:image.localId??image.id}:null;
    void (async()=>{try{await preserveCurrentDraft();if(!mounted.current||sessionRevision.current!==revision)return;lastClosedLocal.current=closing;releaseVideo();setVideoDocument(null);setSelectedId(null);retainedImages.current.clear();retireUnusedImages();}catch{if(mounted.current&&sessionRevision.current===revision){setError("Draft could not be saved. Edit remains open; retry saving before closing.");await showEditor().catch(()=>{});}}finally{busyRef.current=false;closeAfterOperation.current=false;if(mounted.current)setBusy(false);}})();
  };
  useEffect(()=>{if(!busy&&closeAfterOperation.current)closeDocument.current();},[busy]);
  // Single window: returning to an empty Edit tab reopens the last closed image (with its saved Local draft) or
  // video, through the same native paths as opening it from Library. Only a return from another pane triggers
  // it, so closing while Edit stays visible keeps Edit empty. Anything deleted meanwhile is not reopened.
  const lastClosedLocal=useRef<LastClosed|null>(null);
  const unifiedWindow=useContext(WindowLayoutContext)?.state.mode==="unified";
  const reopenOnReturn=useRef(false),wasActive=useRef(viewActive);
  useEffect(()=>{if(viewActive&&!wasActive.current)reopenOnReturn.current=true;if(!viewActive)reopenOnReturn.current=false;wasActive.current=viewActive;},[viewActive]);
  useEffect(()=>{
    const last=lastClosedLocal.current;
    if(!reopenOnReturn.current||!unifiedWindow||!viewActive||busy)return;
    reopenOnReturn.current=false;
    if(image||videoDocument||!last)return;
    lastClosedLocal.current=null;
    void (async()=>{
      if(last.kind==="video"){if((await listRecordings()).some(clip=>clip.id===last.id))await openRecording(last.id);}
      else if((await listLocalCache()).some(entry=>entry.id===last.id))await editLibraryImage("local",last.id);
    })().catch(()=>{/* Unavailable: stay empty, as before. */});
  },[unifiedWindow,viewActive,busy,image,videoDocument]);
  useEffect(()=>{let live=true;let off:(()=>void)|undefined;void listenLibrary("fershot-editor-closed",()=>closeDocument.current()).then(dispose=>{if(live)off=dispose;else dispose();});return()=>{live=false;off?.();};},[]);

  if(videoDocument)return <Suspense fallback={<LoadingState>Opening video editor</LoadingState>}><VideoWorkspace key={videoDocument.presentation} document={videoDocument.document} requestId={videoDocument.requestId} initialUpload={videoDocument.queuedUpload} initialError={videoDocument.initialError} onComplete={()=>{if(videoLease.current===videoDocument.lease){releaseVideo();setVideoDocument(null);}}} onActions={actions=>{videoActions.current=actions;}}/></Suspense>;
  return (
    <EditorToolbarProvider><div className="workspace editor-window">
      <main className="main-panel" inert={false}>
        <WorkspaceDocumentOpen busy={busy || scrollActive || !preferencesReady} run={operate} onOpen={async id => {
          await preserveCurrentDraft();addDocument(await openRequestedDocument(id)); setNotice("Image opened from the desktop.");
        }} />

        <WindowTitleBar section="Edit"/>
        <header className="editor-chrome" aria-label="Editor tools">
          <div className="editor-unified-bar" role="toolbar" aria-label="All image tools">
            <EditorToolStrip>
             <EditorTool order={0} label="Add Image" hint={false}><EditorAddImage disabled={!image||busy||!preferencesReady} onAdd={insertImage}/></EditorTool>
             <EditorTool order={1} label="Copy Image" shortcut="Esc / ⌘C"><Button variant="ghost" size="icon" disabled={!image||busy} aria-label="Copy image" title="Copy Image" onClick={copy}><Copy/></Button></EditorTool>
             <EditorTool order={2} label="Save Image" shortcut="⌘⇧S"><Button variant="ghost" size="icon" disabled={!image||busy} aria-label="Save image…" title="Save Image" onClick={save}><Save/></Button></EditorTool>
             <EditorTool order={3} label="Upload" shortcut="⌘S"><Button variant="ghost" size="icon" disabled={!image||busy} aria-label="Upload ⌘S" title="Upload (⌘S)" onClick={upload}><CloudUpload/></Button></EditorTool>
             <div id="editor-annotation-tools"/>
             {originalId&&<EditorTool order={41} label="Return To Source Image"><Button variant="ghost" size="icon" disabled={busy||!originalImage} aria-label="Return to source image" title="Return To Source Image" onClick={restoreOriginal}><Undo2/></Button></EditorTool>}
            </EditorToolStrip>
            <EditorImageStatus image={image} colorSource={pointerColor} zoom={displayZoom} fitZoom={fitZoom} busy={busy} onZoom={setZoom} onFit={()=>{window.dispatchEvent(new Event("fershot-editor-fit"));setZoom(fitZoom);}} onResize={(width,height)=>transform({resize:{width,height}})}/>
            <span className="document-title sr-only">{image?.name}</span>
          </div>
          <div id="editor-element-options"/><div id="editor-tool-options"/>
          {(transformMode||effectsOpen)&&<p className="editor-draft-hint">Enter to apply · Esc to cancel</p>}
          <p className="sr-only" role="status">{notice||preferenceNotice}</p>
        </header>
        {ftpQueue.error && <div className="error-banner" role="alert">{ftpQueue.error}<Button icon={RefreshCw} variant="ghost" size="sm" onClick={() => { void ftpQueue.refresh(); }}>Refresh FTP</Button></div>}
        {lastUpload && lastUpload.status !== "success" && <section className="ftp-upload-banner" data-tone={lastUpload.status==="failed"?"error":"warning"} aria-label="FTP upload status"><strong>{lastUpload.status === "failed" ? "Upload failed" : "Predicted URL"}</strong><output>{lastUpload.url}</output><span>File may not be available yet</span><Button icon={Copy} variant="ghost" size="sm" disabled={busy} onClick={() => { void ftpQueue.copy(lastUpload.url); }}>Copy URL</Button></section>}
        {lastUpload?.status === "failed" && <FtpFailurePanel code={lastUpload.errorCode ?? null} message={lastUpload.error ?? ""} busy={busy || ftpQueue.pending}
          onRetry={() => { void ftpQueue.retry(lastUpload.id); }} />}
        {localHistory.error&&<div className="error-banner" role="alert">{localHistory.error}</div>}
        {error && <div className="error-banner" role="alert">{error}<Button variant="ghost" size="sm" onClick={() => setError("")} aria-label="Dismiss error"><X/></Button></div>}
        {partialScroll&&partialScroll.id===image?.id&&<div className="scroll-capture-notice"><StatusMessage tone="warning">{partialScroll.message}</StatusMessage><Button variant="ghost" size="icon" aria-label="Dismiss partial capture notice" onClick={()=>setPartialScroll(null)}><X size={14}/></Button></div>}
        <div className="workspace-body">
        <section className={`stage ${dragging ? "dragging" : ""} ${image ? "has-image" : ""}`} aria-label="Image workspace" aria-busy={busy}
          onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
          onDrop={(event) => { event.preventDefault(); setDragging(false); void openFiles(Array.from(event.dataTransfer.files)); }}>
          {image&&<div className="image-stage">
            {(transformMode||effectsOpen)&&<WorkspaceDirectTools key={image.id} image={image} annotations={annotations} advanced={advancedItems} mode={transformMode??"effects"} busy={busy} zoom={zoom} onTransform={transform} onEffect={applyEffect} onCancel={()=>{setTransformMode(null);setEffectsOpen(false);}}/>}
            <div hidden={!!transformMode||effectsOpen}>
              <WorkspaceEditor onPrepared={id=>presentDocument(id,"prepared")} onReady={id=>presentDocument(id,"painted")} onLoadError={()=>{if(!closeAfterOperation.current&&pendingPresentation.current?.id===image.id){clearPresentation();void showEditor(image.libraryRequestId);}recordDiagnostic("image","failed","invalid_input",{operation:"editor_image_decode"});setError("Image preview could not be loaded. Reopen the image from Library; the original is retained.");}} imageToInsert={imageToInsert?.target===image.id?imageToInsert:undefined} onImageInserted={()=>setImageToInsert(undefined)} onFitChange={setFitZoom} image={image} annotations={annotations} advancedItems={advancedItems} active={editing} busy={busy} zoom={zoom} onPixelSample={pointerColor.set} onZoomReport={setDisplayZoom} onZoomChange={setZoom} onAdvancedChange={updateAdvanced} onSelectDrawing={()=>{setTransformMode(null);setEffectsOpen(false);setEditing(true);}}/>
            </div>
          </div>}
        </section>
        </div>
      </main>
      <Input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={(event) => { void openFiles(Array.from(event.target.files ?? [])); }} />
    </div></EditorToolbarProvider>
  );
}
