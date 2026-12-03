import {createContext,useContext} from "react";
import type {WindowLayout,WindowMode} from "./platform/window-layout";
/** A retained pane may keep its draft mounted while another pane owns keyboard input. */
export const WindowActivityContext=createContext(true);
export const WindowChromeContext=createContext(true);
export const WindowLayoutContext=createContext<{state:WindowLayout;setMode:(mode:WindowMode)=>Promise<void>}|null>(null);
export const useWindowActive=()=>useContext(WindowActivityContext);
