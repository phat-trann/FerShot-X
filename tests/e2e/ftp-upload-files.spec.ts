import {test,expect,type Page} from "@playwright/test";
import {mock} from "./helpers/v1-ipc";
const calls=(page:Page,command:string)=>page.evaluate(command=>(window as any).__CALLS__.filter((call:any)=>call.command===command),command);
async function library(page:Page,summary:unknown){
 await mock(page);await page.addInitScript(summary=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{if(command==="ftp_upload_files"){w.__CALLS__.push({command,args});const s=summary as any;if(s)for(let i=0;i<s.queued;i++)w.__FTP__.unshift({id:`${900+i}-1`,sourceId:`file-${i}`,name:`Photo-${i}.png`,remotePath:`/images/photo-${i}.png`,url:`https://example.invalid/images/photo-${i}.png`,status:"pending",createdAt:Date.now(),updatedAt:Date.now()});return summary;}return invoke(command,args);};
 },summary);await page.goto("/");
}
test("Upload Images to FTP queues the chosen files and shows them in the FTP tab",async({page})=>{
 await library(page,{selected:3,queued:3,skipped:0});await page.getByRole("tab",{name:/^Local/}).click();
 await page.getByRole("button",{name:"Upload images to FTP",exact:true}).click();
 await expect.poll(async()=>(await calls(page,"ftp_upload_files")).length).toBe(1);
 await expect(page.getByRole("tab",{name:/^FTP/})).toHaveAttribute("data-state","active");
 await expect(page.getByRole("option").filter({hasText:"Photo-0.png"})).toBeVisible();await expect(page.getByRole("option")).toHaveCount(4);
 await expect(page.getByRole("alert")).toHaveCount(0);
});
test("skipped files are reported while the others stay queued",async({page})=>{
 await library(page,{selected:4,queued:2,skipped:2});await page.getByRole("button",{name:"Upload images to FTP",exact:true}).click();
 await expect(page.getByText("2 of 4 files could not be uploaded. Choose PNG or JPEG images up to 20 MiB.")).toBeVisible();
 await expect(page.getByRole("option")).toHaveCount(3);
});
test("cancelling the file dialog changes nothing",async({page})=>{
 await library(page,null);await page.getByRole("tab",{name:/^Local/}).click();await page.getByRole("button",{name:"Upload images to FTP",exact:true}).click();
 await expect.poll(async()=>(await calls(page,"ftp_upload_files")).length).toBe(1);
 await expect(page.getByRole("tab",{name:/^Local/})).toHaveAttribute("data-state","active");await expect(page.getByRole("alert")).toHaveCount(0);
});
test("the upload action shares the source tab row",async({page})=>{
 await library(page,null);const tabs=(await page.getByRole("tablist",{name:"Library source"}).boundingBox())!,button=(await page.getByRole("button",{name:"Upload images to FTP",exact:true}).boundingBox())!;
 expect(Math.abs((button.y+button.height/2)-(tabs.y+tabs.height/2))).toBeLessThan(2);expect(button.x).toBeGreaterThan(tabs.x+tabs.width);
 await page.screenshot({path:"artifacts/review-2.0/upload-files.png"});
});
test("FTP rows mark command-line uploads with a colored terminal icon and leave others unmarked",async({page})=>{
 await mock(page);await page.addInitScript(()=>{const w=window as any,now=Date.now();
  w.__FTP__=[{id:"901-1",sourceId:"cli-abc",name:"test-shot.png",remotePath:"/s/2612/test-shot.png",url:"https://example.invalid/s/test-shot.png",status:"success",createdAt:now,updatedAt:now},
   {id:"902-1",sourceId:"local-1",name:"Capture.png",remotePath:"/s/2612/capture.png",url:"https://example.invalid/s/capture.png",status:"success",createdAt:now-1000,updatedAt:now-1000}];});
 await page.setViewportSize({width:900,height:620});await page.goto("/");
 const cli=page.getByRole("option").filter({hasText:"test-shot.png"}),normal=page.getByRole("option").filter({hasText:"Capture.png"});
 await expect(cli.locator(".library-cli-mark")).toHaveAttribute("title",/command line/);await expect(cli).toContainText("Uploaded from the command line");const size=async(icon:any)=>icon.evaluate((node:Element)=>{const box=node.getBoundingClientRect();return [box.width,box.height];});expect(await size(cli.locator(".library-cli-mark svg"))).toEqual(await size(normal.locator("svg").last()));await expect(normal.locator(".library-cli-mark")).toHaveCount(0);
 await expect(cli).toHaveAttribute("aria-current","true");await expect(cli.locator(".library-cli-mark")).toHaveCSS("background-color","rgba(0, 0, 0, 0)");await expect(cli.locator(".library-cli-mark svg")).toHaveCSS("color","rgb(37, 126, 254)");
 await page.screenshot({path:"artifacts/review-2.0/cli-badge.png",clip:{x:0,y:30,width:240,height:200}});await normal.click();await expect(cli.locator(".library-cli-mark svg")).toHaveCSS("color","rgb(37, 126, 254)");await page.screenshot({path:"artifacts/review-2.0/cli-badge-unselected.png",clip:{x:0,y:30,width:240,height:200}});
});
test("a running upload shows its live percentage in the row and the preview footer",async({page})=>{
 await mock(page);await page.addInitScript(()=>{const w=window as any,now=Date.now();w.__FTP__=[{id:"903-1",sourceId:"local-1",name:"Big.png",remotePath:"/s/big.png",url:"https://example.invalid/s/big.png",status:"uploading",createdAt:now,updatedAt:now}];});
 await page.goto("/");const row=page.getByRole("option").filter({hasText:"Big.png"});await expect(row.locator(".status-badge")).toHaveText("uploading");
 await expect.poll(async()=>page.evaluate(()=>(window as any).__CALLS__.some((call:any)=>call.command==="plugin:event|listen"&&call.args.event==="fershot-ftp-progress"))).toBe(true);
 await page.evaluate(()=>(window as any).__EMIT__("fershot-ftp-progress",{id:"903-1",percent:42}));
 await expect(row.locator(".status-badge")).toHaveText("uploading 42%");await expect(page.locator(".library-metadata .status-badge")).toHaveText("uploading 42%");
 await page.evaluate(()=>(window as any).__EMIT__("fershot-ftp-progress",{id:"903-1",percent:250}));await expect(row.locator(".status-badge")).toHaveText("uploading 42%");
});
