import {expect,test,type Page} from "@playwright/test";
import {mock} from "./helpers/v1-ipc";

const calls=(page:Page,command:string)=>page.evaluate(command=>(window as any).__OWNER__.__CALLS__.filter((row:any)=>row.command===command),command);
async function setup(page:Page){
 await mock(page);
 await page.context().addInitScript(()=>{
  const w=window as any,owner=w.__OWNER__,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any={})=>{
   if(command==="live_text_supported")return true;
   if(command==="live_text_open"||command==="live_text_layout"){owner.__CALLS__.push({command,args});return {state:"ready"};}
   if(command==="take_text_capture"){const id=owner.__TEXT_CAPTURE__??null;owner.__TEXT_CAPTURE__=null;return id;}
   if(command==="preview_captured_text"){
    owner.__CALLS__.push({command,args});owner.__TEXT_CAPTURE__=args.id;
    window.open("?library","text-library","popup,width=1180,height=780");return;
   }
   if(command==="capture_image"&&w.__CANCEL_TEXT__){owner.__CALLS__.push({command,args});throw{code:"cancelled",message:"Selection cancelled."};}
   if(command==="library_image"&&owner.__DRAFTS__?.[args.id]){
    owner.__CALLS__.push({command,args});return owner.__DRAFTS__[args.id];
   }
   return invoke(command,args);
  };
 });
}
for(const event of ["fershot-menu-action","fershot-global-action"]){
test(`Copy Text via ${event} selects an area and opens that Local image with Live Text instead of Edit or FTP`,async({page})=>{
 await setup(page);await page.goto("/?editor");
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((r:any)=>r.args.event===event)).toBe(true);
 await page.evaluate(()=>(window as any).__AUTO_UPLOAD__=true);
 const popup=page.waitForEvent("popup");
 await page.evaluate(event=>(window as any).__EMIT__(event,"ocr-capture"),event);
 const library=await popup;
 await expect(library.getByRole("tab",{name:/Local/})).toHaveAttribute("data-state","active");
 await expect(library.getByRole("option",{selected:true})).toHaveCount(1);
 await expect(library.getByRole("button",{name:"Live Text",exact:true})).toHaveAttribute("aria-pressed","true");
 await expect.poll(()=>calls(page,"live_text_open")).toHaveLength(1);
 expect((await calls(page,"capture_image"))[0].args).toEqual({mode:"area",background:true});
 expect(await calls(page,"show_editor")).toHaveLength(0);
 expect(await calls(page,"ftp_enqueue")).toHaveLength(0);
 const id=(await calls(page,"preview_captured_text"))[0].args.id;
 expect((await calls(page,"library_image")).some((r:any)=>r.args.id===id)).toBe(true);
 await expect(page.getByTestId("advanced-workbench-stage")).toHaveCount(0);
});
}
test("cancelled text capture creates no Library handoff and recording blocks text capture",async({page})=>{
 await setup(page);await page.goto("/?editor");
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((r:any)=>r.args.event==="fershot-menu-action")).toBe(true);
 await page.evaluate(()=>{const w=window as any;w.__CANCEL_TEXT__=true;w.__EMIT__("fershot-menu-action","ocr-capture");});
 await expect(page.getByRole("button",{name:"Copy image",exact:true})).toBeDisabled();
 await expect.poll(()=>calls(page,"capture_image")).toHaveLength(1);
 await page.evaluate(()=>{const w=window as any;w.__CANCEL_TEXT__=false;w.__EMIT__("fershot-recording-state",{phase:"recording",elapsedMs:1});w.__EMIT__("fershot-menu-action","ocr-capture");});
 expect(await calls(page,"preview_captured_text")).toHaveLength(0);
 expect(await calls(page,"capture_image")).toHaveLength(1);
 expect(await calls(page,"local_cache_save_draft")).toHaveLength(0);
});
test("Copy Text can be assigned in Hotkeys",async({page})=>{
 await setup(page);await page.goto("/?preferences&tab=hotkeys");
 await page.getByRole("button",{name:"Record shortcut for Copy Text",exact:true}).click();
 await page.keyboard.press("Meta+Shift+t");
 await expect.poll(()=>calls(page,"configure_shortcuts")).toHaveLength(1);
 expect((await calls(page,"configure_shortcuts"))[0].args.bindings["ocr-capture"]).toBe("Super+Shift+KeyT");
});

for(const event of ["focus","visibilitychange"])test(`retained Library drains pending Copy Text on ${event} without another capture`,async({page})=>{
 await setup(page);await page.goto("/?library");
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((r:any)=>r.args.event==="fershot-text-captured")).toBe(true);
 await expect(page.getByRole("button",{name:"Live Text",exact:true})).toBeVisible();
 await expect(page.getByRole("option",{name:/frozen.png/})).toBeVisible();
 const ftpReads=(await calls(page,"ftp_list")).length;
 await page.evaluate(event=>{const w=window as any;w.__OWNER__.__TEXT_CAPTURE__="local-2";Object.defineProperty(document,"hidden",{configurable:true,get:()=>false});if(event==="focus")window.dispatchEvent(new Event("focus"));else document.dispatchEvent(new Event("visibilitychange"));},event);
 await expect(page.getByRole("tab",{name:/Local/})).toHaveAttribute("data-state","active");
 await expect(page.getByRole("option",{name:/Notes.png/})).toHaveAttribute("aria-selected","true");
 await expect(page.getByRole("button",{name:"Live Text",exact:true})).toHaveAttribute("aria-pressed","true");
 await expect.poll(()=>calls(page,"live_text_open")).toHaveLength(1);
 expect(await calls(page,"capture_image")).toHaveLength(0);
 if(event==="focus")expect(await calls(page,"ftp_list")).toHaveLength(ftpReads);
 await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
 await expect.poll(()=>calls(page,"live_text_open")).toHaveLength(1);
});
