import type {LogArea} from "./diagnostics";
export type DiagnosticStage = "renderer_ipc"|"live_text_analysis"|"live_text_layout"|"image_decode"|"storage_read"|"storage_write"|"ftp_transfer"|"ftp_preview"|"ftp_delete"|"video_render"|"recording_draft"|"settings_read"|"settings_write"|"update_check"|"update_download"|"update_install"|"update_restart"|"window_geometry"|"window_show"|"window_focus"|"window_restore"|"capture_dispatch"|"native_dispatch"|"action_ignored"|"present_pending";
/** Fixed command names only; no payload, message, URL, file name or credential inspection. */
export function diagnosticContext(command:string):{area:LogArea;stage:DiagnosticStage}{
 if(command.startsWith("updater_")||command.includes("update"))return {area:"app",stage:command.includes("restart")?"update_restart":command.includes("download")?"update_download":command.includes("install")?"update_install":"update_check"};
 if(command==="read_window_layout"||command==="set_window_layout")return {area:"settings",stage:command==="read_window_layout"?"settings_read":"settings_write"};
 if(command==="select_window_view"||command==="close_settings_panel")return {area:"app",stage:"window_show"};
 if(command.startsWith("live_text_"))return {area:"image",stage:command==="live_text_layout"?"live_text_layout":"live_text_analysis"};
 if(command==="present_editor")return {area:"image",stage:"window_show"};
 if(command==="fit_editor_window")return {area:"image",stage:"window_geometry"};
 if(command.startsWith("show_")||command.includes("preferences_window")||command==="hide_workspace")return {area:"app",stage:"window_show"};
 if(command.startsWith("capture_")||command==="start_recording"||command==="stop_recording")return {area:"capture",stage:"capture_dispatch"};
 if(command.startsWith("ftp_"))return {area:"ftp",stage:command.includes("preview")?"ftp_preview":command.includes("delete")?"ftp_delete":command==="ftp_start"?"ftp_transfer":command.includes("save")||command.includes("enqueue")||command.includes("remove")?"storage_write":"storage_read"};
 if(command.includes("preferences")||command.includes("settings")||command.includes("shortcut")||command.includes("destination")||command.includes("login")||command==="read_capture_upload_mode"||command==="set_menu_bar_icon")return {area:"settings",stage:/^(save|set|update|choose|configure|apply)_/.test(command)?"settings_write":"settings_read"};
 if(command.startsWith("copy_")||command.includes("clipboard"))return {area:"clipboard",stage:"native_dispatch"};
 if(command.startsWith("local_cache_"))return {area:"image",stage:/(store|save|remove)/.test(command)?"storage_write":"storage_read"};
 if(command.startsWith("recording_")||command.includes("recording_"))return {area:"capture",stage:command.includes("draft")?"recording_draft":command==="recording_save"||command==="recording_copy"?"video_render":"storage_read"};
 if(command==="save_image")return {area:"export",stage:"storage_write"};
 if(command==="editor_image_decode"||command==="library_image"||command==="library_thumbnail")return {area:"image",stage:"image_decode"};
 return {area:command==="app_info"||command==="renderer_error"||command==="unhandled_rejection"?"app":"image",stage:"native_dispatch"};
}
