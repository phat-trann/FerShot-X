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
