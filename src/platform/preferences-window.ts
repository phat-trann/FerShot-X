import {isTauri} from "@tauri-apps/api/core";
import {invoke} from "./ipc";
import {openBrowserSettings,readWindowLayout} from "./window-layout";

export async function openPreferencesWindow(tab?: "general" | "hotkeys" | "uploading" | "advanced" | "cli" | "updates"): Promise<void> {
  if (isTauri()) { await invoke("open_preferences_window", tab ? { tab } : {}); return; }
  if((await readWindowLayout()).mode==="unified"){openBrowserSettings(tab);return;}
  const popup = window.open(`?preferences${tab ? `&tab=${tab}` : ""}`, "fershot-preferences", "popup,width=760,height=700");
  if (!popup) throw new Error("Allow the Settings window to open, then retry.");
  popup.focus();
}
export async function listenPreferencesChanged(handler: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen("fershot-preferences-updated", handler);
}
/** Tell native the requested content (Settings or a view) has rendered, so a window opened from the menu bar is revealed with content. */
export async function reportContentReady():Promise<void>{if(isTauri())await invoke("content_ready");}
/** Native showed this window transparently: report once a fresh frame has been painted so it becomes opaque. */
export async function listenWindowShown():Promise<()=>void>{
 if(!isTauri())return()=>{};
 const {listen}=await import("@tauri-apps/api/event");
 return listen("fershot-window-shown",()=>{requestAnimationFrame(()=>requestAnimationFrame(()=>{void invoke("window_painted").catch(()=>{});}));});
}
