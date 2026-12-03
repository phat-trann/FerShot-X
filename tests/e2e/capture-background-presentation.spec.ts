import {test,expect,type Page} from "@playwright/test";
import {mock} from "./helpers/v1-ipc";

// Reproduces a hidden/background WKWebView: the Edit page is not focused, frames never run and the
// short presentation timers are throttled. A capture shortcut must still capture and present Edit.
async function stallBackgroundPage(page:Page){
 await page.addInitScript(()=>{
  const w=window as any;
  Object.defineProperty(document,"hasFocus",{value:()=>false});
  w.requestAnimationFrame=()=>0;
  const original=w.setTimeout.bind(w);
  w.setTimeout=(fn:TimerHandler,delay?:number,...rest:unknown[])=>delay===100||delay===250?0:original(fn,delay,...rest);
 });
}
const calls=(page:Page,command:string)=>page.evaluate(command=>(window as any).__CALLS__.filter((call:any)=>call.command===command),command);

test("first capture shortcut in an unfocused, throttled Edit page captures and presents immediately",async({page})=>{
 await mock(page);await stallBackgroundPage(page);await page.goto("/?editor");
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((call:any)=>call.args.event==="fershot-global-action")).toBe(true);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-global-action","capture-area"));
 await expect.poll(async()=>(await calls(page,"capture_image")).length).toBe(1);
 await expect.poll(async()=>(await calls(page,"show_editor")).length).toBe(1);
 await expect(page.getByTestId("advanced-workbench-stage")).toBeVisible();
});

test("a failed capture reveals Edit with its error instead of failing silently",async({page})=>{
 await mock(page);await page.addInitScript(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==="capture_image"){w.__CALLS__.push({command,args});throw {code:"busy",message:"Another image operation is still running."};}return invoke(command,args);};
 });await page.goto("/?editor");
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((call:any)=>call.args.event==="fershot-global-action")).toBe(true);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-global-action","capture-area"));
 await expect.poll(async()=>(await calls(page,"show_editor")).length).toBe(1);
 await expect(page.getByText("Another image operation is still running.")).toBeVisible();
});

test("a cancelled capture stays quiet",async({page})=>{
 await mock(page);await page.addInitScript(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==="capture_image"){w.__CALLS__.push({command,args});throw {code:"cancelled",message:"Capture cancelled."};}return invoke(command,args);};
 });await page.goto("/?editor");
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((call:any)=>call.args.event==="fershot-global-action")).toBe(true);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-global-action","capture-area"));
 await expect.poll(async()=>(await calls(page,"capture_image")).length).toBe(1);
 await page.waitForTimeout(300);
 expect(await calls(page,"show_editor")).toHaveLength(0);
});

const diagnostics=(page:Page,operation:string)=>page.evaluate(operation=>(window as any).__CALLS__.filter((call:any)=>call.command==="record_diagnostic"&&call.args.input.operation===operation).map((call:any)=>call.args.input),operation);

test("a capture shortcut dropped while another capture runs is logged with its reason",async({page})=>{
 await mock(page);await page.addInitScript(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==="capture_image"){w.__CALLS__.push({command,args});await new Promise(resolve=>{w.__RELEASE_CAPTURE__=resolve;});}return invoke(command,args);};
 });await page.goto("/?editor");
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((call:any)=>call.args.event==="fershot-global-action")).toBe(true);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-global-action","capture-area"));
 await expect.poll(async()=>(await calls(page,"capture_image")).length).toBe(1);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-global-action","capture-fullscreen"));
 await expect.poll(()=>diagnostics(page,"global_shortcut")).toEqual([expect.objectContaining({code:"busy",stage:"action_ignored",event:"failed"})]);
 await page.evaluate(()=>(window as any).__RELEASE_CAPTURE__());
});

test("an Edit presentation that never finished is reported with the step it was waiting for",async({page})=>{
 await mock(page);await page.addInitScript(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==="present_editor"){w.__CALLS__.push({command,args});return new Promise(()=>{});}return invoke(command,args);};
 });await page.goto("/?editor");
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((call:any)=>call.args.event==="fershot-global-action")).toBe(true);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-global-action","capture-area"));
 await expect.poll(async()=>(await calls(page,"present_editor")).length).toBe(1);
 expect(await calls(page,"show_editor")).toHaveLength(0);
 // The renderer now waits on one native size/show transaction, not separate geometry IPC.
 // The next capture start reports that transaction even if throttled timers never ran.
 await page.evaluate(()=>(window as any).__EMIT__("fershot-global-action","capture-area"));
 await expect.poll(()=>diagnostics(page,"capture_present_stalled")).toEqual([expect.objectContaining({code:"window_failed",stage:"window_show"})]);
});
