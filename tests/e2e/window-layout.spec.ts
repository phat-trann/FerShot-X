import {expect,test,type Page} from "@playwright/test";
import {mock} from "./helpers/v1-ipc";
async function calls(page:Page,command:string){return page.evaluate(c=>(window as any).__CALLS__.filter((x:any)=>x.command===c),command);}
async function unified(page:Page){
 await mock(page);await page.addInitScript(()=>{(window as any).__LAYOUT__={mode:"unified",view:"library",settingsTab:null,revision:1};});
 await page.goto("/?editor");await expect(page.getByRole("tab",{name:"Library",exact:true})).toHaveAttribute("data-state","active");
}
async function openLocal(page:Page){await page.getByRole("tab",{name:/^Local/}).click();await page.getByRole("option").filter({hasText:"Design.png"}).dblclick();await expect(page.getByRole("tab",{name:"Edit",exact:true})).toHaveAttribute("data-state","active");await expect(page.locator(".konvajs-content")).toBeVisible();}

test("separate mode keeps the original renderer and does not mount a second library",async({page})=>{
 await mock(page);await page.goto("/?editor");await expect(page.getByLabel("All image tools")).toBeVisible();await expect(page.getByRole("tablist",{name:"Workspace views"})).toHaveCount(0);await expect(page.locator(".library-window")).toHaveCount(0);
});
test("unified Local opens in the same retained editor and tabs keep its document and canvas",async({page})=>{
 await unified(page);const popups:Page[]=[];page.on("popup",popup=>popups.push(popup));await openLocal(page);
 await page.locator(".konvajs-content").evaluate(node=>node.setAttribute("data-retained","yes"));
 await page.getByRole("tab",{name:"Library",exact:true}).click();await expect(page.locator(".konvajs-content")).toBeHidden();
 await page.getByRole("tab",{name:"Edit",exact:true}).click();await expect(page.locator('.konvajs-content[data-retained="yes"]')).toBeVisible();await expect(page.locator(".document-title")).toHaveText("Design.png");
 expect(popups).toHaveLength(0);await expect(page.locator(".window-titlebar")).toHaveCount(1);await expect(page.locator(".library-opening-overlay")).toHaveCount(0);
});
test("Library keyboard Copy cannot invoke the hidden editor output",async({page})=>{
 await unified(page);await openLocal(page);await page.getByRole("tab",{name:"Library",exact:true}).click();await page.getByRole("tab",{name:/^FTP/}).click();await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected","true");
 await page.keyboard.press("Meta+c");await expect.poll(()=>calls(page,"copy_text")).toHaveLength(1);expect(await calls(page,"copy_image")).toHaveLength(0);expect(await calls(page,"hide_workspace")).toHaveLength(0);
});
test("Settings is a focused panel, routes Updates and blocks editor keyboard actions",async({page})=>{
 await unified(page);await openLocal(page);await page.getByRole("button",{name:"Settings",exact:true}).click();const panel=page.getByRole("dialog",{name:"Settings",exact:true});await expect(panel).toBeVisible();
 await page.keyboard.press("Meta+s");await page.evaluate(()=>(window as any).__EMIT__("fershot-menu-action","image-upload"));expect(await calls(page,"ftp_enqueue")).toHaveLength(0);await expect(panel).toBeVisible();
 await page.evaluate(()=>{const w=window as any;w.__LAYOUT__={...w.__LAYOUT__,settingsTab:"updates",revision:w.__LAYOUT__.revision+1};w.__EMIT__("fershot-window-layout",w.__LAYOUT__);});
 await expect(panel.getByRole("tab",{name:"Updates",exact:true})).toHaveAttribute("data-state","active");await page.keyboard.press("Escape");await expect(panel).toBeHidden();expect(await calls(page,"copy_image")).toHaveLength(0);await expect(page.locator(".document-title")).toHaveText("Design.png");
});
test("switching back to separate keeps the current document and failures keep the current mode",async({page})=>{
 await unified(page);await openLocal(page);await page.getByRole("button",{name:"Settings",exact:true}).click();
 await page.evaluate(()=>{(window as any).__FAIL_LAYOUT__=true;});await page.getByRole("combobox",{name:"Window layout",exact:true}).selectOption("separate");await expect(page.getByRole("dialog").locator(".preferences-error")).toBeVisible();await expect(page.getByRole("combobox",{name:"Window layout",exact:true})).toHaveValue("unified");
 await page.evaluate(()=>{(window as any).__FAIL_LAYOUT__=false;});await page.getByRole("combobox",{name:"Window layout",exact:true}).selectOption("separate");await expect(page.locator(".application-shell")).toHaveAttribute("data-layout","separate");await expect(page.getByRole("dialog")).toHaveCount(0);await expect(page.locator(".document-title")).toHaveText("Design.png");await expect(page.locator(".konvajs-content")).toBeVisible();
});
test("capture from Library selects Edit without changing the unified frame",async({page})=>{
 await unified(page);await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some(x=>x.args.event==="fershot-menu-action")).toBe(true);await expect(page.locator(".editor-unified-bar")).toBeAttached();const before=await page.locator(".application-shell").boundingBox();await page.evaluate(()=>(window as any).__EMIT__("fershot-menu-action","capture-area"));
 await expect.poll(()=>calls(page,"capture_image")).toHaveLength(1);await expect.poll(()=>calls(page,"present_editor")).toHaveLength(1);await expect(page.getByRole("tab",{name:"Edit",exact:true})).toHaveAttribute("data-state","active");await expect(page.locator(".document-title")).toContainText("Capture-");expect(await calls(page,"fit_editor_window")).toHaveLength(0);expect(await page.locator(".application-shell").boundingBox()).toEqual(before);
});
test("delayed initial layout reads cannot override a newer destination event",async({page})=>{
 await mock(page);await page.addInitScript(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==="read_window_layout")return new Promise(resolve=>{w.__RELEASE_LAYOUT__=()=>resolve({mode:"separate",view:"library",settingsTab:null,revision:0});});return invoke(command,args);};});await page.goto("/?editor");
 await expect.poll(()=>page.evaluate(()=>!!(window as any).__RELEASE_LAYOUT__)).toBe(true);await page.evaluate(()=>{const w=window as any;w.__EMIT__("fershot-window-layout",{mode:"unified",view:"library",settingsTab:null,revision:2});w.__RELEASE_LAYOUT__();});await expect(page.locator(".application-shell")).toHaveAttribute("data-layout","unified");await expect(page.getByRole("tab",{name:"Library",exact:true})).toHaveAttribute("data-state","active");
});

test("tray capture dismisses Settings after flushing and opens the captured document",async({page})=>{
 await unified(page);await openLocal(page);await page.getByRole("button",{name:"Settings",exact:true}).click();await expect(page.getByRole("dialog")).toBeVisible();
 await page.evaluate(()=>(window as any).__EMIT__("fershot-menu-action","capture-area"));await expect.poll(()=>calls(page,"capture_image")).toHaveLength(1);await expect(page.getByRole("dialog")).toHaveCount(0);await expect(page.locator(".document-title")).toContainText("Capture-");
});

test("unified Copy Text shows Local Live Text and releases its overlay when Edit is selected",async({page})=>{
 await mock(page);await page.addInitScript(()=>{const w=window as any;w.__LAYOUT__={mode:"unified",view:"edit",settingsTab:null,revision:1};const invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==="live_text_supported")return true;if(command==="live_text_open"||command==="live_text_layout"){w.__CALLS__.push({command,args});return {state:"ready"};}return invoke(command,args);};});
 await page.goto("/?editor");await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some(x=>x.args.event==="fershot-menu-action")).toBe(true);await page.evaluate(()=>(window as any).__EMIT__("fershot-menu-action","ocr-capture"));await expect(page.getByRole("tab",{name:"Library",exact:true})).toHaveAttribute("data-state","active");await expect(page.getByRole("tab",{name:/^Local/})).toHaveAttribute("data-state","active");await expect(page.getByRole("button",{name:"Live Text",exact:true})).toHaveAttribute("aria-pressed","true");await expect.poll(()=>calls(page,"live_text_open")).toHaveLength(1);
 const requestId=(await calls(page,"live_text_open"))[0].args.request.requestId;await page.getByRole("tab",{name:"Edit",exact:true}).click();await expect.poll(async()=>(await calls(page,"live_text_close")).filter(x=>x.args.requestId===requestId).length).toBe(1);expect(await calls(page,"present_editor")).toHaveLength(0);
});
test("annotations and undo history survive view and layout changes",async({page})=>{
 await unified(page);await page.evaluate(()=>{const w=window as any,c=document.createElement("canvas");c.width=400;c.height=240;c.getContext("2d")!.fillRect(0,0,400,240);const pngBase64=c.toDataURL("image/png").split(",")[1];w.__DRAFTS__={"local-1":{name:"Design.png",image:{width:400,height:240,pngBase64,byteSize:atob(pngBase64).length}}};});await openLocal(page);
 await page.getByRole("button",{name:"rectangle tool",exact:true}).click();const box=(await page.getByTestId("advanced-workbench-stage").boundingBox())!;await page.mouse.move(box.x+30,box.y+30);await page.mouse.down();await page.mouse.move(box.x+140,box.y+120);await page.mouse.up();await expect(page.getByLabel("Advanced item count")).toHaveText("1 items");
 await page.getByRole("tab",{name:"Library",exact:true}).click();await page.getByRole("tab",{name:"Edit",exact:true}).click();await page.getByRole("button",{name:"Undo",exact:true}).click();await expect(page.getByLabel("Advanced item count")).toHaveText("0 items");await page.getByRole("button",{name:"Redo",exact:true}).click();await expect(page.getByLabel("Advanced item count")).toHaveText("1 items");
 await page.getByRole("button",{name:"Settings",exact:true}).click();await page.getByRole("combobox",{name:"Window layout",exact:true}).selectOption("separate");await expect(page.locator(".application-shell")).toHaveAttribute("data-layout","separate");await page.getByRole("button",{name:"Undo",exact:true}).click();await expect(page.getByLabel("Advanced item count")).toHaveText("0 items");
});

test("native close dismisses only the unified Settings panel",async({page})=>{
 await unified(page);await openLocal(page);await page.getByRole("button",{name:"Settings",exact:true}).click();await expect(page.getByRole("dialog")).toBeVisible();await page.evaluate(()=>(window as any).__EMIT__("fershot-settings-close-requested"));await expect(page.getByRole("dialog")).toHaveCount(0);await expect(page.locator(".document-title")).toHaveText("Design.png");expect(await calls(page,"hide_workspace")).toHaveLength(0);
});
test("unified chrome and Settings use contained layouts at a compact window size",async({page})=>{
 await unified(page);await page.setViewportSize({width:900,height:650});await expect(page.locator(".library-window")).toBeVisible();const box=(await page.locator(".library-window").boundingBox())!,header=(await page.locator(".application-shell-header").boundingBox())!;expect(box.y).toBeCloseTo(header.y+header.height,0);expect(box.y+box.height).toBeCloseTo(650,0);await page.screenshot({path:"artifacts/qa/2.0-unified-library.png"});
 await page.getByRole("button",{name:"Settings",exact:true}).first().click();await expect(page.getByRole("dialog")).toBeVisible();await expect(page.getByRole("combobox",{name:"Window layout",exact:true})).toHaveValue("unified");await page.screenshot({path:"artifacts/qa/2.0-unified-settings.png"});
});

test("unified video preview pins explicitly, opens without a popup and pauses on tab changes",async({page})=>{
 await unified(page);await page.evaluate(async()=>{
  const w=window as any,c=document.createElement("canvas");c.width=320;c.height=180;c.getContext("2d")!.fillRect(0,0,320,180);
  const stream=c.captureStream(10),chunks:BlobPart[]=[],recorder=new MediaRecorder(stream,{mimeType:"video/webm;codecs=vp8"});recorder.ondataavailable=event=>chunks.push(event.data);
  const done=new Promise<string>(resolve=>{recorder.onstop=()=>{stream.getTracks().forEach(track=>track.stop());resolve(URL.createObjectURL(new Blob(chunks,{type:"video/webm"})));};});recorder.start();await new Promise(resolve=>setTimeout(resolve,250));recorder.stop();
  const clip={id:"video-generated-1",name:"Generated.mp4",width:320,height:180,durationMs:2000,byteSize:1200,createdAt:Date.now(),mediaPath:await done,poster:"",hasAudio:false};
  w.__VIDEOS__=[clip];w.__VIDEO_DOCS__={[clip.id]:{clip,draft:{schemaVersion:1,startMs:0,endMs:2000,muted:false,cursorVisible:false,cursorSize:24,clickHighlight:false,highlights:[]},pointer:[]}};w.__EMIT__("fershot-library-updated","video");
 });
 await page.getByRole("tab",{name:/^Local/}).click();const row=page.getByRole("option").filter({hasText:"Generated.mp4"});await row.click();await expect(page.locator(".library-video-preview video")).toBeVisible();expect((await calls(page,"recording_document"))[0].args.preview).toBe(true);
 await page.getByRole("button",{name:"Play preview",exact:true}).click();await expect(page.getByRole("button",{name:"Pause preview",exact:true})).toBeVisible();await page.getByRole("tab",{name:"Edit",exact:true}).click();await page.getByRole("tab",{name:"Library",exact:true}).click();await expect(page.getByRole("button",{name:"Play preview",exact:true})).toBeVisible();
 const popups:Page[]=[];page.on("popup",popup=>popups.push(popup));await row.dblclick();await expect(page.getByRole("main",{name:"Video editor"})).toBeVisible();await expect(page.getByRole("button",{name:"Play video",exact:true})).toBeEnabled();await page.getByRole("button",{name:"Play video",exact:true}).click();await expect(page.getByRole("button",{name:"Pause video",exact:true})).toBeVisible();await page.getByRole("tab",{name:"Library",exact:true}).click();await page.getByRole("tab",{name:"Edit",exact:true}).click();await expect(page.getByRole("button",{name:"Play video",exact:true})).toBeVisible();expect(popups).toHaveLength(0);
});

test("unified captures open at actual size or exact Fit and mark Fit and 100% at their exact slider positions",async({page})=>{
 await unified(page);await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some(x=>x.args.event==="fershot-menu-action")).toBe(true);
 await page.evaluate(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__CAPTURE_SIZE__={width:400,height:240};w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==="capture_image"){w.__CALLS__.push({command,args});const {width,height}=w.__CAPTURE_SIZE__,canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;canvas.getContext("2d")!.fillRect(0,0,width,height);const pngBase64=canvas.toDataURL("image/png").split(",")[1];return {width,height,pngBase64,byteSize:atob(pngBase64).length};}return invoke(command,args);};});
 let index=0;
 for(const size of [{width:400,height:240},{width:1200,height:400},{width:400,height:1800}]){
  index++;await page.evaluate(size=>{const w=window as any;w.__CAPTURE_SIZE__=size;w.__EMIT__("fershot-menu-action","capture-area");},size);await expect.poll(()=>calls(page,"present_editor")).toHaveLength(index);
  const expected=await page.locator(".stage").evaluate((node,size)=>{const box=node.getBoundingClientRect(),style=getComputedStyle(node);return Math.min(1,(box.width-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight))/size.width,(box.height-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom))/size.height);},size);
  await expect(page.getByLabel("Zoom percentage",{exact:true})).toHaveText(`${Math.round(expected*100)}%`);expect(await page.locator(".stage").evaluate(node=>node.scrollWidth<=node.clientWidth+1&&node.scrollHeight<=node.clientHeight+1)).toBe(true);
  await page.getByRole("button",{name:"Zoom controls",exact:true}).click();const panel=page.getByRole("region",{name:"Zoom controls",exact:true}),fit=panel.getByRole("button",{name:"Fit",exact:true}),actual=panel.getByRole("button",{name:"Actual size (100%)",exact:true});const a=(await fit.boundingBox())!,b=(await actual.boundingBox())!,track=(await panel.getByRole("slider",{name:"Image zoom"}).boundingBox())!;
  // Each marker is centred exactly on its value along the 1–800% range (16px thumb inset 8px at both ends): Fit above, 100% below.
  const at=(percent:number)=>track.x+8+(percent-1)/799*(track.width-16);
  expect(Math.abs(a.x+a.width/2-at(expected*100))).toBeLessThan(1.5);expect(Math.abs(b.x+b.width/2-at(100))).toBeLessThan(1.5);
  const line=track.y+track.height/2;expect(a.y+a.height).toBeLessThanOrEqual(line);expect(b.y).toBeGreaterThanOrEqual(line);
  await actual.click();await expect(page.getByLabel("Zoom percentage",{exact:true})).toHaveText("100%");await expect(panel).toHaveCount(0);
  await page.getByRole("button",{name:"Zoom controls",exact:true}).click();await fit.click();await expect(page.getByLabel("Zoom percentage",{exact:true})).toHaveText(`${Math.round(expected*100)}%`);
 }
 expect(await calls(page,"fit_editor_window")).toHaveLength(0);
});
test("returning to an empty Edit tab reopens the last closed image, but closing in place stays empty",async({page})=>{
 await unified(page);await openLocal(page);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-editor-closed"));
 await expect(page.getByTestId("advanced-workbench-stage")).toHaveCount(0);
 await page.waitForTimeout(300);expect(await calls(page,"edit_library_image")).toHaveLength(1);
 await page.getByRole("tab",{name:"Library",exact:true}).click();await page.getByRole("tab",{name:"Edit",exact:true}).click();
 await expect.poll(async()=>(await calls(page,"edit_library_image")).length).toBe(2);
 expect((await calls(page,"edit_library_image"))[1].args).toMatchObject({kind:"local",id:"local-1"});
 await expect(page.getByTestId("advanced-workbench-stage")).toBeVisible();await expect(page.locator(".document-title")).toHaveText("Design.png");
});
test("an inactive Library defers refreshes until its tab returns and has no sidebar footer",async({page})=>{
 await unified(page);await expect(page.locator(".library-sidebar>footer")).toHaveCount(0);
 await page.getByRole("tab",{name:/^Local/}).click();await expect(page.locator(".library-sidebar>footer")).toHaveCount(0);
 const bar=await page.getByRole("group",{name:"Selected images"}).boundingBox(),meta=await page.locator(".library-metadata").boundingBox();expect(bar!.height).toBe(meta!.height);expect(Math.round(bar!.y+bar!.height)).toBe(Math.round(meta!.y+meta!.height));
 await openLocal(page);const before=(await calls(page,"local_cache_list")).length;
 for(let i=0;i<3;i++)await page.evaluate(()=>(window as any).__EMIT__("fershot-library-updated","local"));
 await page.waitForTimeout(300);expect((await calls(page,"local_cache_list")).length).toBe(before);
 await page.getByRole("tab",{name:"Library",exact:true}).click();
 await expect.poll(async()=>(await calls(page,"local_cache_list")).length).toBe(before+1);
});
test("only the zoom action matching the current zoom is highlighted",async({page})=>{
 await unified(page);await openLocal(page);await page.getByRole("button",{name:"Zoom controls"}).click();
 const fit=page.getByRole("button",{name:"Fit",exact:true}),actual=page.getByRole("button",{name:"Actual size (100%)",exact:true});
 await page.getByRole("slider",{name:"Image zoom"}).focus();await page.keyboard.press("End");
 await expect(actual).toHaveAttribute("aria-pressed","false");await expect(fit).toHaveAttribute("aria-pressed","false");
 await expect(fit).not.toHaveCSS("background-color","rgb(37, 126, 254)");await expect(actual).not.toHaveCSS("background-color","rgb(37, 126, 254)");
 await actual.click();await page.getByRole("button",{name:"Zoom controls"}).click();
 await expect(actual).toHaveAttribute("aria-pressed","true");await expect(actual).toHaveCSS("background-color","rgb(37, 126, 254)");
});
test("unified view tabs and Settings share the single title row",async({page})=>{
 await unified(page);const bar=page.locator(".window-titlebar");await expect(bar.getByRole("tablist",{name:"Workspace views"})).toBeVisible();
 await expect(bar.getByRole("button",{name:"Settings",exact:true})).toBeVisible();await expect(bar).toHaveCSS("height","30px");
 await expect(bar.locator(".app-window-title")).toHaveText("FerShot X");
});
test("Settings reports ready only after its panel content renders",async({page})=>{
 await unified(page);await page.waitForTimeout(200);const before=(await calls(page,"content_ready")).length;
 await page.getByRole("button",{name:"Settings",exact:true}).click();await expect(page.getByRole("dialog",{name:"Settings",exact:true}).getByRole("tab",{name:"General"})).toBeVisible();
 // Development StrictMode may repeat the mount effect; native reveals once per request.
 await expect.poll(async()=>(await calls(page,"content_ready")).length).toBeGreaterThan(before);
});
test("the separate Settings window reports ready after rendering its requested tab",async({page})=>{
 await mock(page);await page.goto("/?preferences&tab=updates");await expect(page.getByRole("tab",{name:"Updates"})).toHaveAttribute("data-state","active");
 await expect.poll(async()=>(await calls(page,"content_ready")).length).toBeGreaterThanOrEqual(1);
});
test("a capture from the Library tab is already on Edit when native shows the window",async({page})=>{
 await unified(page);await page.addInitScript(()=>{});await page.evaluate(()=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAB_AT_SHOW__=[];
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==="show_editor"||command==="present_editor")w.__TAB_AT_SHOW__.push(document.getElementById("workspace-edit-tab")?.getAttribute("data-state"));return invoke(command,args);};
 });
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((call:any)=>call.args.event==="fershot-global-action")).toBe(true);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-global-action","capture-area"));
 await expect.poll(()=>page.evaluate(()=>(window as any).__TAB_AT_SHOW__)).toEqual(["active"]);
 await expect(page.getByTestId("advanced-workbench-stage")).toBeVisible();
});
test("content readiness is reported after each unified view change is committed",async({page})=>{
 await unified(page);const before=(await calls(page,"content_ready")).length;
 await page.getByRole("tab",{name:"Edit",exact:true}).click();
 await expect.poll(async()=>(await calls(page,"content_ready")).length).toBeGreaterThan(before);
});
test("an image deleted from Local after closing is not reopened",async({page})=>{
 await unified(page);await openLocal(page);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-editor-closed"));await expect(page.getByTestId("advanced-workbench-stage")).toHaveCount(0);
 await page.evaluate(()=>{const w=window as any;w.__LOCAL__=w.__LOCAL__.filter((entry:any)=>entry.id!=="local-1");});
 await page.getByRole("tab",{name:"Library",exact:true}).click();await page.getByRole("tab",{name:"Edit",exact:true}).click();
 await expect.poll(async()=>(await calls(page,"local_cache_list")).length).toBeGreaterThan(0);await page.waitForTimeout(300);
 expect(await calls(page,"edit_library_image")).toHaveLength(1);await expect(page.getByTestId("advanced-workbench-stage")).toHaveCount(0);
});
test("returning to an empty Edit tab reopens a closed video as a video",async({page})=>{
 await unified(page);await page.evaluate(()=>{const w=window as any,clip={id:"video-generated-2",name:"Clip.mp4",width:320,height:180,durationMs:2000,byteSize:1200,createdAt:Date.now(),mediaPath:URL.createObjectURL(new Blob([new Uint8Array(16)],{type:"video/webm"})),poster:"",hasAudio:false};
  w.__VIDEOS__=[clip];w.__VIDEO_DOCS__={[clip.id]:{clip,draft:{schemaVersion:1,startMs:0,endMs:2000,muted:false,cursorVisible:false,cursorSize:24,clickHighlight:false,highlights:[]},pointer:[]}};w.__EMIT__("fershot-library-updated","video");});
 await page.getByRole("tab",{name:/^Local/}).click();await page.getByRole("option").filter({hasText:"Clip.mp4"}).dblclick();await expect(page.getByRole("main",{name:"Video editor"})).toBeVisible();
 await page.evaluate(()=>(window as any).__EMIT__("fershot-editor-closed"));await expect(page.getByRole("main",{name:"Video editor"})).toHaveCount(0);
 await page.getByRole("tab",{name:"Library",exact:true}).click();await page.getByRole("tab",{name:"Edit",exact:true}).click();
 await expect.poll(async()=>(await calls(page,"recording_edit")).length).toBe(2);expect(await calls(page,"edit_library_image")).toHaveLength(0);
 await expect(page.getByRole("main",{name:"Video editor"})).toBeVisible();
});
test("a window shown by native reports a fresh paint so it becomes opaque",async({page})=>{
 await unified(page);await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((call:any)=>call.args.event==="fershot-window-shown")).toBe(true);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-window-shown"));
 await expect.poll(async()=>(await calls(page,"window_painted")).length).toBe(1);
});
test("choosing a zoom action does not leave the Zoom hint showing",async({page})=>{
 await unified(page);await openLocal(page);
 await page.getByRole("button",{name:"Zoom controls"}).click();await page.getByRole("button",{name:"Actual size (100%)",exact:true}).click();
 await expect(page.getByRole("region",{name:"Zoom controls"})).toHaveCount(0);await page.mouse.move(400,400);
 await expect(page.getByRole("tooltip")).toHaveCount(0);
 await page.getByRole("button",{name:"Zoom controls"}).click();await page.keyboard.press("Escape");await page.mouse.move(400,420);
 await expect(page.getByRole("tooltip")).toHaveCount(0);
});
test("Quit saves the open draft before telling native it may exit",async({page})=>{
 await unified(page);await openLocal(page);await page.keyboard.press("r");const stage=(await page.getByTestId("advanced-workbench-stage").boundingBox())!;
 await page.mouse.move(stage.x+stage.width/2-30,stage.y+stage.height/2-20);await page.mouse.down();await page.mouse.move(stage.x+stage.width/2+30,stage.y+stage.height/2+20,{steps:4});await page.mouse.up();
 const before=(await calls(page,"local_cache_save_draft")).length;
 await expect.poll(async()=>(await calls(page,"plugin:event|listen")).some((call:any)=>call.args.event==="fershot-before-quit")).toBe(true);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-before-quit"));
 await expect.poll(async()=>(await calls(page,"quit_ready")).length).toBe(1);
 const order=await page.evaluate(()=>(window as any).__CALLS__.map((call:any)=>call.command).filter((c:string)=>c==="local_cache_save_draft"||c==="quit_ready"));
 expect((await calls(page,"local_cache_save_draft")).length).toBeGreaterThan(before);expect(order.lastIndexOf("local_cache_save_draft")).toBeLessThan(order.indexOf("quit_ready"));
});
