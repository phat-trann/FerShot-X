import "./Workspace.css";
import "./styles/design-system.css";
import "./styles/macos.css";
import {useWindowAppearance} from "./use-window-appearance";
import WindowShell from "./WindowShell";
export default function App(){useWindowAppearance();return <WindowShell/>;}
