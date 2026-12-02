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
