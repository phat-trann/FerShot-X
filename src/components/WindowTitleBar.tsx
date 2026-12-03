import {useContext,type ReactNode} from "react";
import {WindowChromeContext} from "../window-context";
import { APP_VERSION } from "../app-info";
import { AppWindowTitle } from "./AppWindowTitle";
import "./WindowTitleBar.css";

/** Draggable title row. `center`/`actions` let the unified window put its view tabs and Settings in the same row. */
export function WindowTitleBar({section,center,actions}:{section:"Edit"|"Library"|"Settings";center?:ReactNode;actions?:ReactNode}){
 if(!useContext(WindowChromeContext))return null;
 const unified=center!==undefined;
 return <div className="window-titlebar editor-window-drag" data-tauri-drag-region="true" data-unified={unified||undefined} aria-label={`Move ${section} window`} title="FerShot X"><AppWindowTitle section={unified?undefined:section}/>{unified&&<div className="window-titlebar-center">{center}</div>}{actions&&<div className="window-titlebar-actions">{actions}</div>}<span className="window-titlebar-meta" aria-label="App version">v{APP_VERSION}</span></div>;
}
