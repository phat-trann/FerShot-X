import {test,expect} from "@playwright/test";
import {mock} from "./helpers/v1-ipc";

test("an older successful upload must not hide a newer Local draft",async({page})=>{
 await mock(page);
 await page.addInitScript(()=>{
  const w=window as any;
  w.__LOCAL__[0].sourceRevision="1-2-3-4";
  w.__FTP__[0].sourceId=w.__LOCAL__[0].id;
  w.__FTP__[0].sourceRevision="1-2-2-3";
  w.__FTP__[0].status="success";
 });
 await page.goto("/");await page.getByRole("tab",{name:/Local/}).click();
 await expect(page.getByRole("option").filter({hasText:"Design.png"})).toHaveCount(1);
});

test("only the exact uploaded snapshot is hidden; legacy uploads preserve Local",async({page})=>{
 await mock(page);await page.addInitScript(()=>{
  const w=window as any;w.__LOCAL__[0].sourceRevision="1-2-3-4";
  w.__FTP__[0].sourceId=w.__LOCAL__[0].id;w.__FTP__[0].sourceRevision="1-2-3-4";w.__FTP__[0].status="success";
 });
 await page.goto("/");await page.getByRole("tab",{name:/Local/}).click();
 await expect(page.getByRole("option").filter({hasText:"Design.png"})).toHaveCount(0);
 await page.evaluate(()=>{const w=window as any;delete w.__FTP__[0].sourceRevision;w.__EMIT__("fershot-ftp-updated");});
 await expect(page.getByRole("option").filter({hasText:"Design.png"})).toHaveCount(1);
});

test("a recreated Local snapshot refreshes preview even when its numeric counter resets",async({page})=>{
 await mock(page);await page.addInitScript(()=>{const w=window as any;w.__LOCAL__[0].revision=1;w.__LOCAL__[0].sourceRevision="1-2-3-4";});
 await page.goto("/");await page.getByRole("tab",{name:/Local/}).click();await expect(page.locator(".library-image-preview img")).toBeVisible();
 const count=()=>page.evaluate(()=>(window as any).__CALLS__.filter((call:any)=>call.command==="library_image"&&call.args.id==="local-1").length);
 const before=await count();await page.evaluate(()=>{const w=window as any;w.__LOCAL__[0].sourceRevision="1-3-4-1";w.__EMIT__("fershot-library-updated","local");});
 await expect.poll(count).toBe(before+1);
});

test("update preparation waits for the current video draft before proceeding",async({page})=>{
 await mock(page);await page.goto("/?editor");
 await expect.poll(()=>page.evaluate(()=>(window as any).__CALLS__.some((call:any)=>call.command==="plugin:event|listen"&&call.args.event==="fershot-video-open"))).toBe(true);
 await page.evaluate(()=>{
  const w=window as any,canvas=document.createElement("canvas");canvas.width=160;canvas.height=90;
  const clip={id:"video-risk",name:"Generated.mp4",width:160,height:90,durationMs:1000,byteSize:24,createdAt:Date.now(),mediaPath:URL.createObjectURL(new Blob([],{type:"video/mp4"})),poster:canvas.toDataURL(),hasAudio:true};
  const draft={schemaVersion:1,startMs:0,endMs:1000,muted:false,cursorVisible:false,cursorSize:24,clickHighlight:false,highlights:[]};
  w.__VIDEO_DOCS__={[clip.id]:{clip,draft,pointer:[]}};w.__VIDEO_INBOX__=[{id:clip.id}];w.__EMIT__("fershot-video-open");
 });
 await expect(page.getByRole("main",{name:"Video editor"})).toBeVisible();
 const flush=await page.evaluate(async()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;let complete!:(value:unknown)=>void;
  w.__TAURI_INTERNALS__.invoke=(command:string,args:unknown)=>command==="recording_save_draft"?new Promise(resolve=>{complete=()=>resolve(invoke(command,args));w.__FINISH_DRAFT__=complete;}):invoke(command,args);
  (document.querySelector('[aria-label="Mute video"]') as HTMLButtonElement).click();
  await new Promise<void>(resolve=>queueMicrotask(resolve));
  const pending:Promise<unknown>[]=[];window.dispatchEvent(new CustomEvent("fershot-before-update",{detail:pending}));
  w.__UPDATE_READY__=false;w.__UPDATE_FLUSH__=Promise.all(pending).then(()=>{w.__UPDATE_READY__=true;});
  await new Promise<void>(resolve=>setTimeout(resolve,0));return {waiting:typeof w.__FINISH_DRAFT__==="function",ready:w.__UPDATE_READY__};
 });
 expect(flush).toEqual({waiting:true,ready:false});
 await page.evaluate(async()=>{const w=window as any;w.__FINISH_DRAFT__();await w.__UPDATE_FLUSH__;});
 expect(await page.evaluate(()=>(window as any).__VIDEO_DOCS__["video-risk"].draft.muted)).toBe(true);
});
