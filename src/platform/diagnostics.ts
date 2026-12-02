import operations from "./diagnostic-operations.json";
import { invoke, isTauri } from "@tauri-apps/api/core";
import {diagnosticContext,type DiagnosticStage} from "./diagnostic-context";
export type LogArea = "app" | "capture" | "image" | "clipboard" | "export" | "settings" | "ftp";
export type LogEvent = "started" | "completed" | "queued" | "failed" | "cancelled" | "recovered" | "unhandled";
export type LogCode = "window_failed" | "forbidden_window" | "unsupported" | "worker_failed" | "invalid_shortcut" | "shortcut_conflict" | "shortcut_cleanup" | "none" | "busy" | "permission_denied" | "cancelled" | "invalid_input" | "capture_failed" | "clipboard_failed" | "settings_failed" | "ftp_failed" | "ftp_credentials" | "ftp_authentication" | "ftp_connection" | "ftp_timeout" | "ftp_tls" | "auto_scroll_failed" | "scroll_permission_denied" | "scroll_coordinates_missing" | "scroll_target_unavailable" | "scroll_no_movement" | "display_changed" | "native_crash" | "native_panic" | "live_text_failed" | "recording_failed" | "other";
export interface LogEntry { id: number; timestamp: number; version?: string; area: LogArea; event: LogEvent; code: LogCode }
export interface DiagnosticReport { app: string; version: string; buildId?: string; platform: string; entries: readonly LogEntry[] }
const CODES: readonly string[] = ["window_failed","forbidden_window","unsupported","worker_failed","invalid_shortcut","shortcut_conflict","shortcut_cleanup","none", "busy", "permission_denied", "cancelled", "invalid_input", "capture_failed", "clipboard_failed", "settings_failed", "ftp_failed", "ftp_credentials", "ftp_authentication", "ftp_connection", "ftp_timeout", "ftp_tls", "auto_scroll_failed", "scroll_permission_denied", "scroll_coordinates_missing", "scroll_target_unavailable", "scroll_no_movement", "display_changed", "native_crash", "native_panic", "live_text_failed", "recording_failed", "other"];
const lastErrors=new Map<string,number>();
/** Only enum metadata crosses the log boundary: never error.message, args, paths or image bytes. */
export function recordDiagnostic(area: LogArea, event: LogEvent, code: unknown = "none",technical?:{operation:string;durationMs?:number;stage?:DiagnosticStage}): void {
  if (!isTauri() || (event !== "failed" && event !== "unhandled") || code === "cancelled") return;
  const safe: LogCode = typeof code === "string" && CODES.includes(code) ? code as LogCode : "other";

  const details=technical?{operation:operations.includes(technical.operation)?technical.operation:"unknown",stage:technical.stage??"renderer_ipc",...(Number.isFinite(technical.durationMs)?{durationMs:Math.max(0,Math.min(600000,Math.round(technical.durationMs!)))}:{})}:{};
  const key=`${technical?.operation??area}:${technical?.stage??"renderer_ipc"}:${safe}`;const time=performance.now();if(time-(lastErrors.get(key)??-Infinity)<1000)return;lastErrors.set(key,time);if(lastErrors.size>256)lastErrors.delete(lastErrors.keys().next().value!);
  void Promise.resolve().then(() => invoke("record_diagnostic", { input: { area, event, code: safe,...details } })).catch(() => {});
}
export function logNativeOperation(command: string, failed: boolean, code?: unknown,durationMs?:number): void {
  const {area,stage}=diagnosticContext(command);
  if (failed) recordDiagnostic(area, code === "cancelled" ? "cancelled" : "failed", code,{operation:command,durationMs,stage});
  else if (!command.startsWith("load_") && !command.startsWith("read_") && !command.startsWith("get_") && !command.startsWith("pending_") && command !== "repeat_area_available") recordDiagnostic(area, "completed");
}
async function call<T>(command: string): Promise<T> {
  if (!isTauri()) throw new Error("Diagnostic logs are available in the desktop app.");
  try { return await invoke<T>(command); } catch { throw new Error("Local logs are unavailable. Retry or clear the log history."); }
}
export const readDiagnostics = () => call<DiagnosticReport>("read_diagnostics");
export const clearDiagnostics = () => call<void>("clear_diagnostics");
export const exportDiagnostics = () => call<boolean>("export_diagnostics");
export async function listenDiagnostics(handler: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import("@tauri-apps/api/event"); return listen("fershot-diagnostics-updated", handler);
}

export interface LogPreferences { retentionDays: number }
export const readLogPreferences = () => call<LogPreferences>("read_log_preferences");
export const openLogsFolder = () => call<void>("open_logs_folder");
export async function saveLogPreferences(retentionDays: number): Promise<LogPreferences> {
 if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 90) throw new Error("Choose between 1 and 90 days.");
 try { return await invoke<LogPreferences>("save_log_preferences", {retentionDays}); } catch { throw new Error("Log retention could not be saved. Please retry."); }
}

/** Install process-wide renderer error reporting once at startup. */
export function installIpcDiagnostics():void {
 if(!isTauri())return;
 const unhandled=(event:Event)=>recordDiagnostic("app","unhandled","other",{operation:event.type==="error"?"renderer_error":"unhandled_rejection"});
 window.addEventListener("error",unhandled);window.addEventListener("unhandledrejection",unhandled);
}
