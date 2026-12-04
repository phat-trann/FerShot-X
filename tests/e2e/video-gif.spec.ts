import {test,expect,type Page} from "@playwright/test";
import {mock} from "./helpers/v1-ipc";

// Injected IPC only: the GIF command is never executed natively and no file dialog opens.
async function setup(page:Page){
 await mock(page);
 await page.addInitScript(()=>{const w=window as any;w.__VIDEO_INBOX__=[];w.__VIDEOS__=[];w.__VIDEO_DOCS__={};});
 await page.goto("/?editor");
 // Generated canvas pixels only, never a display or microphone.
 const source=await page.evaluate(async()=>{const c=document.createElement("canvas");c.width=640;c.height=360;const x=c.getContext("2d")!;x.fillStyle="#2563eb";x.fillRect(0,0,640,360);const stream=c.captureStream(10);const chunks:BlobPart[]=[];const recorder=new MediaRecorder(stream,{mimeType:"video/webm;codecs=vp8"});recorder.ondataavailable=e=>chunks.push(e.data);const done=new Promise<string>(resolve=>{recorder.onstop=()=>{stream.getTracks().forEach(track=>track.stop());resolve(URL.createObjectURL(new Blob(chunks,{type:"video/webm"})));};});recorder.start();const timer=setInterval(()=>{x.fillStyle="#fff";x.fillRect(10,10,40,40);},50);await new Promise(r=>setTimeout(r,600));clearInterval(timer);recorder.stop();return done;});
 await page.evaluate(source=>{const w=window as any;const clip={id:"video-100-1",name:"Recording.mp4",width:640,height:360,durationMs:10000,byteSize:12000,createdAt:Date.now(),mediaPath:source,poster:""};const draft={schemaVersion:1,startMs:0,endMs:10000,muted:false,cursorVisible:true,cursorSize:24,clickHighlight:true,highlights:[]};w.__VIDEOS__=[clip];w.__VIDEO_DOCS__[clip.id]={clip,draft,pointer:[]};},source);
 await page.evaluate(()=>{const w=window as any;w.__VIDEO_INBOX__.push({id:"video-100-1"});w.__EMIT__("fershot-video-open");});
 await expect(page.getByRole("main",{name:"Video editor"})).toBeVisible();
}
const calls=(page:Page,command:string)=>page.evaluate(command=>(window as any).__CALLS__.filter((row:any)=>row.command===command),command);
const gif=(page:Page)=>page.getByRole("button",{name:"Save video as GIF",exact:true});

test("Save as GIF sits with the output actions and sends the current draft",async({page})=>{
 await setup(page);await expect(gif(page)).toBeEnabled();
 const order=await page.locator(".editor-output-tool").evaluateAll(nodes=>nodes.map(node=>node.querySelector("button")?.getAttribute("aria-label")));
 expect(order).toEqual(["Add image","Copy video","Save video","Save video as GIF","Upload video"]);
 await gif(page).hover();await expect(page.getByRole("tooltip")).toContainText("Save as GIF");
 await page.getByRole("slider",{name:"Video trim start",exact:true}).press("Shift+ArrowRight");await page.getByRole("slider",{name:"Video trim end",exact:true}).press("Shift+ArrowLeft");
 await gif(page).click();await expect.poll(()=>calls(page,"recording_save_gif")).toHaveLength(1);
 const request=(await calls(page,"recording_save_gif"))[0].args.request;
 expect(request.id).toBe("video-100-1");expect(request.draft).toMatchObject({startMs:1000,endMs:9000});expect(request.draft.timeline.layers.some((l:any)=>l.kind==="video")).toBe(true);
 await expect.poll(()=>calls(page,"hide_workspace")).toHaveLength(1);
 expect(await calls(page,"recording_save")).toHaveLength(0);
});

test("a rejected GIF save keeps Edit open and shows the native message",async({page})=>{
 await setup(page);await page.evaluate(()=>(window as any).__FAIL_GIF__=true);
 await gif(page).click();await expect(page.getByRole("alert")).toContainText("Trim the recording to 60 seconds or less to save a GIF.");
 expect(await calls(page,"hide_workspace")).toHaveLength(0);await expect(gif(page)).toBeEnabled();
});

test("cancelling the GIF destination keeps Edit open without an error",async({page})=>{
 await setup(page);await page.evaluate(()=>(window as any).__CANCEL_SAVE__=true);
 await gif(page).click();await expect.poll(()=>calls(page,"recording_save_gif")).toHaveLength(1);
 await expect(gif(page)).toBeEnabled();expect(await calls(page,"hide_workspace")).toHaveLength(0);await expect(page.getByRole("alert")).toHaveCount(0);
});
