import {useEffect,useRef,useState} from "react";
import {SquareTerminal} from "lucide-react";
import {Button} from "../../components/ui/button";
import {CheckboxField} from "../../components/ui/field";
import {StatusMessage} from "../../components/ui/status";
import {installCliCommand,readCliAccess,setCliAccess,type CliStatus} from "../../platform/cli";
import "./CliSettings.css";

const AI_INSTRUCTION="To share an image (for example a test screenshot), run `fershot upload <file>`. It uploads PNG/JPEG files to FTP and prints one public URL per file; exit code 0 means every file uploaded. Add --copy to also copy the URLs.";

/** Settings → CLI: one switch, one install action and a short guide for scripts and AI agents. */
export function CliSettings(){
 const [status,setStatus]=useState<CliStatus|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const live=useRef(true);
 useEffect(()=>{live.current=true;void readCliAccess().then(value=>{if(live.current)setStatus(value);}).catch(reason=>{if(live.current)setError(reason instanceof Error?reason.message:"Command-line settings are unavailable.");});return()=>{live.current=false;};},[]);
 async function run(operation:()=>Promise<CliStatus>){if(busy)return;setBusy(true);setError("");try{const next=await operation();if(live.current)setStatus(next);}catch(reason){if(live.current)setError(reason instanceof Error?reason.message:"Command-line settings could not be changed.");}finally{if(live.current)setBusy(false);}}
 const command=status?.installed?"fershot":status?`"${status.binaryPath}"`:"fershot";
 return <div className="cli-settings">
  <fieldset aria-label="Command-line uploads" disabled={!status||busy}><h3 className="preference-section-title">Command-line uploads</h3>
   <CheckboxField checked={status?.enabled??false} onCheckedChange={enabled=>void run(()=>setCliAccess(enabled))} aria-label="Allow command-line uploads" label="Allow command-line uploads"/>
   <div className="preference-row"><span>Command</span><div className="cli-command-row">
    <Button icon={SquareTerminal} variant="outline" onClick={()=>void run(installCliCommand)}>{status?.installed?"Reinstall Command":"Install Command"}</Button>
   </div></div>
   {status?.installed&&<p className="preference-help cli-note">Installed at <code>{status.commandPath}</code>{status.onPath?".":". Add ~/.local/bin to your PATH, or use that full path."}</p>}
   <StatusMessage tone="error" className="preference-help">{error}</StatusMessage>
  </fieldset>
  <section aria-label="How to use" className="cli-guide"><h3 className="preference-section-title">How to use</h3>
   <p>FerShot X opens in the background if needed. Uploads use your Uploading settings and appear in Library → FTP.</p>
   <pre><code>{`${command} upload screenshot.png`}</code></pre>
   <p>Prints the public URL. Several files print one URL per line; add <code>--json</code> for results with errors.</p>
   <pre><code>{`${command} upload --json a.png b.jpg`}</code></pre>
   <p>PNG or JPEG, up to 50 files of 20 MiB each. Exit code 0 means every file uploaded. Add <code>--copy</code> to copy the URLs.</p>
   <pre><code>{`${command} capture --area --upload --copy`}</code></pre>
   <p>Lets you select an area (or <code>--window</code>, <code>--screen</code>) and prints the PNG path, or its URL with <code>--upload</code>. <code>--output shot.png</code> saves a copy.</p>
  </section>
  <section aria-label="Use with AI" className="cli-guide"><h3 className="preference-section-title">Use with AI</h3>
   <p>Add this to your AI agent's instructions (for example CLAUDE.md):</p>
   <pre><code>{AI_INSTRUCTION}</code></pre>
   <p>Or connect it as an MCP server (tools <code>upload_images</code> and <code>capture_screenshot</code>). For Claude Code:</p>
   <pre><code>{`claude mcp add fershot -- ${status?.installed?status.commandPath:command} mcp`}</code></pre>
  </section>
 </div>;
}
