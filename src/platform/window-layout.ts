import {isTauri} from "@tauri-apps/api/core";
import {invoke} from "./ipc";
export type WindowMode="separate"|"unified";
export type WindowView="library"|"edit";
export type SettingsTab="general"|"hotkeys"|"uploading"|"advanced"|"cli"|"updates";
export interface WindowLayout {mode:WindowMode;view:WindowView;settingsTab:SettingsTab|null;revision:number}
export const DEFAULT_WINDOW_LAYOUT:WindowLayout={mode:"separate",view:"library",settingsTab:null,revision:0};
let browserState={...DEFAULT_WINDOW_LAYOUT};
function browserChange(patch:Partial<WindowLayout>){browserState={...browserState,...patch,revision:browserState.revision+1};window.dispatchEvent(new CustomEvent("fershot-window-layout",{detail:browserState}));return browserState;}
export async function readWindowLayout():Promise<WindowLayout>{return isTauri()?invoke("read_window_layout"):browserState;}
export async function setWindowLayout(mode:WindowMode):Promise<WindowLayout>{return isTauri()?invoke("set_window_layout",{mode}):browserChange({mode,settingsTab:mode==="unified"?"general":null});}
export async function selectWindowView(view:WindowView):Promise<void>{if(isTauri())await invoke("select_window_view",{view});else browserChange({view,settingsTab:null});}
export async function closeSettingsPanel():Promise<void>{if(isTauri())await invoke("close_settings_panel");else browserChange({settingsTab:null});}
export function openBrowserSettings(tab:SettingsTab="general"){browserChange({settingsTab:tab});}
export async function listenWindowLayout(handler:(state:WindowLayout)=>void):Promise<()=>void>{
 if(isTauri()){const {listen}=await import("@tauri-apps/api/event");return listen<WindowLayout>("fershot-window-layout",event=>handler(event.payload));}
 const receive=(event:Event)=>handler((event as CustomEvent<WindowLayout>).detail);window.addEventListener("fershot-window-layout",receive);return()=>window.removeEventListener("fershot-window-layout",receive);
}
export function validWindowLayout(value:unknown):value is WindowLayout{
 if(!value||typeof value!=="object")return false;const v=value as WindowLayout;
 return ["separate","unified"].includes(v.mode)&&["library","edit"].includes(v.view)&&Number.isSafeInteger(v.revision)&&v.revision>=0&&(v.settingsTab===null||["general","hotkeys","uploading","advanced","cli","updates"].includes(v.settingsTab));
}
