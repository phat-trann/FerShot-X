import {test,expect,type Page} from "@playwright/test";
import {mock} from "./helpers/v1-ipc";
async function setup(page:Page,local=false){
 await mock(page);await page.addInitScript(()=>{const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{const value=await invoke(command,args);if(command==="library_image"){const c=document.createElement("canvas");c.width=1200;c.height=800;const x=c.getContext("2d")!;x.fillStyle="#257efe";x.fillRect(0,0,1200,800);const pngBase64=c.toDataURL().split(",")[1];return {...value,image:{width:1200,height:800,pngBase64,byteSize:atob(pngBase64).length}};}return value;};});await page.goto("/");if(local)await page.getByRole("tab",{name:/Local/}).click();await expect(page.locator(".library-image-preview img")).toBeVisible();
}
const geometry=(page:Page)=>page.locator(".library-image-preview img").evaluate((image:HTMLImageElement)=>{const box=image.getBoundingClientRect();return {x:box.x,y:box.y,width:box.width,height:box.height,scale:box.width/1200};});
const reads=(page:Page)=>page.evaluate(()=>(window as any).__CALLS__.filter((r:any)=>r.command==="library_image").length);
for(const local of [false,true])test(`Library ${local?"Local":"FTP"} preview wheel zoom preserves the pointer anchor and touchpad pans`,async({page})=>{
 await setup(page,local);const before=await geometry(page),anchor={x:Math.round(before.x+before.width*.7),y:Math.round(before.y+before.height*.6)},readCount=await reads(page);const source=await page.locator(".library-image-preview img").getAttribute("src");await page.mouse.move(anchor.x,anchor.y);await page.mouse.wheel(0,-120);
 await expect.poll(async()=>(await geometry(page)).scale).toBeGreaterThan(before.scale);const zoomed=await geometry(page);expect((anchor.x-zoomed.x)/zoomed.scale).toBeCloseTo((anchor.x-before.x)/before.scale,1);expect((anchor.y-zoomed.y)/zoomed.scale).toBeCloseTo((anchor.y-before.y)/before.scale,1);
 await page.locator(".library-image-preview").evaluate((host,p)=>host.dispatchEvent(new WheelEvent("wheel",{deltaX:35,deltaY:40,deltaMode:0,clientX:p.x,clientY:p.y,bubbles:true,cancelable:true})),anchor);await expect.poll(async()=>(await geometry(page)).x).toBeCloseTo(zoomed.x-35,1);const panned=await geometry(page);expect(panned.scale).toBeCloseTo(zoomed.scale,5);expect(panned.y).toBeCloseTo(zoomed.y-40,1);
 await page.mouse.move(10,100);await page.mouse.wheel(0,-120);expect((await geometry(page)).scale).toBeCloseTo(panned.scale,5);expect(await reads(page)).toBe(readCount);expect(await page.locator(".library-image-preview img").getAttribute("src")).toBe(source);
 await page.locator(".library-image-preview").focus();await page.keyboard.press("0");await expect.poll(async()=>(await geometry(page)).scale).toBeCloseTo(before.scale,5);expect((await geometry(page)).x).toBeCloseTo(before.x,1);
});
test("Library pinch zoom anchors at the pointer, clamps scale and resets on image changes",async({page})=>{
 await setup(page,true);const before=await geometry(page),anchor={x:Math.round(before.x+before.width*.4),y:Math.round(before.y+before.height*.45)};await page.mouse.move(anchor.x,anchor.y);
 await page.locator(".library-image-preview").evaluate((host,p)=>host.dispatchEvent(new WheelEvent("wheel",{deltaY:-30,ctrlKey:true,clientX:p.x,clientY:p.y,bubbles:true,cancelable:true})),anchor);await expect.poll(async()=>(await geometry(page)).scale).toBeGreaterThan(before.scale);let after=await geometry(page);expect((anchor.x-after.x)/after.scale).toBeCloseTo((anchor.x-before.x)/before.scale,1);expect((anchor.y-after.y)/after.scale).toBeCloseTo((anchor.y-before.y)/before.scale,1);
 const pinchStart=after;await page.locator(".library-image-preview").evaluate((host,p)=>{for(const [type,scale]of [["gesturestart",1],["gesturechange",1.4],["gestureend",1.4]]as const){const e=new Event(type,{bubbles:true,cancelable:true});Object.assign(e,{scale,clientX:p.x,clientY:p.y});host.dispatchEvent(e);}},anchor);await expect.poll(async()=>(await geometry(page)).scale).toBeCloseTo(pinchStart.scale*1.4,5);after=await geometry(page);expect((anchor.x-after.x)/after.scale).toBeCloseTo((anchor.x-before.x)/before.scale,1);
 await page.locator(".library-image-preview").evaluate((host,p)=>{for(let i=0;i<100;i++)host.dispatchEvent(new WheelEvent("wheel",{deltaY:-240,ctrlKey:true,clientX:p.x,clientY:p.y,bubbles:true,cancelable:true}));},anchor);await expect.poll(async()=>(await geometry(page)).scale).toBeCloseTo(8,5);
 await page.getByRole("option").nth(1).click();await expect(page.locator(".library-image-preview img")).toBeVisible();await expect.poll(async()=>(await geometry(page)).scale).toBeCloseTo(before.scale,5);expect((await geometry(page)).x).toBeCloseTo(before.x,1);
});
const viewport=(page:Page)=>page.locator(".library-image-preview").evaluate(host=>{const box=host.getBoundingClientRect();return {x:box.x,y:box.y,width:box.width,height:box.height};});
test("pinching from an empty corner never sends the image out of view, and drag or 0 recover it",async({page})=>{
 await setup(page,true);const host=page.locator(".library-image-preview"),view=await viewport(page),fit=await geometry(page);
 // Anchor in the viewport corner, outside the image itself.
 const corner={x:Math.round(view.x+view.width-3),y:Math.round(view.y+view.height-3)};
 await host.evaluate((node,p)=>{for(const [type,scale]of [["gesturestart",1],["gesturechange",6],["gestureend",6]]as const){const e=new Event(type,{bubbles:true,cancelable:true});Object.assign(e,{scale,clientX:p.x,clientY:p.y});node.dispatchEvent(e);}},corner);
 await expect.poll(async()=>(await geometry(page)).scale).toBeGreaterThan(fit.scale*5);
 const zoomed=await geometry(page);
 // A zoomed image always covers the viewport: no edge is pulled inside it.
 expect(zoomed.x).toBeLessThanOrEqual(view.x+.5);expect(zoomed.y).toBeLessThanOrEqual(view.y+.5);
 expect(zoomed.x+zoomed.width).toBeGreaterThanOrEqual(view.x+view.width-.5);expect(zoomed.y+zoomed.height).toBeGreaterThanOrEqual(view.y+view.height-.5);
 await expect(host).toHaveAttribute("data-pannable","true");
 // Mouse drag pans within the same bounds.
 const centre={x:view.x+view.width/2,y:view.y+view.height/2};await page.mouse.move(centre.x,centre.y);await page.mouse.down();await page.mouse.move(centre.x+120,centre.y+80,{steps:4});await page.mouse.up();
 const dragged=await geometry(page);expect(dragged.x).toBeCloseTo(Math.min(view.x,zoomed.x+120),0);expect(dragged.y).toBeCloseTo(Math.min(view.y,zoomed.y+80),0);
 // Zooming far out keeps the image centred instead of drifting.
 await host.evaluate((node,p)=>{for(let i=0;i<40;i++)node.dispatchEvent(new WheelEvent("wheel",{deltaY:240,ctrlKey:true,clientX:p.x,clientY:p.y,bubbles:true,cancelable:true}));},corner);
 await expect.poll(async()=>(await geometry(page)).width).toBeLessThan(view.width);const small=await geometry(page);expect(small.x+small.width/2).toBeCloseTo(view.x+view.width/2,0);expect(small.y+small.height/2).toBeCloseTo(view.y+view.height/2,0);
 await host.focus();await page.keyboard.press("0");await expect.poll(async()=>(await geometry(page)).scale).toBeCloseTo(fit.scale,5);expect((await geometry(page)).x).toBeCloseTo(fit.x,1);
});
