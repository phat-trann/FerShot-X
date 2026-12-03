import {isTauri} from "@tauri-apps/api/core";
import {invoke} from "./ipc";
export interface CliStatus { enabled: boolean; binaryPath: string; commandPath: string; installed: boolean; onPath: boolean }
const BROWSER: CliStatus = { enabled: false, binaryPath: "/Applications/FerShot X.app/Contents/MacOS/FerShot X", commandPath: "~/.local/bin/fershot", installed: false, onPath: false };
async function call(command: string, args?: Record<string, unknown>): Promise<CliStatus> {
  if (!isTauri()) return { ...BROWSER };
  try { return await invoke<CliStatus>(command, args); }
  catch (error) { throw new Error(typeof error === "object" && error && "message" in error ? String((error as {message:unknown}).message) : "Command-line settings are unavailable."); }
}
export const readCliAccess = () => call("read_cli_access");
export const setCliAccess = (enabled: boolean) => call("set_cli_access", { enabled });
export const installCliCommand = () => call("install_cli_command");
