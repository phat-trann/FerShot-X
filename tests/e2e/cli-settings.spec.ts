import {test,expect,type Page} from "@playwright/test";
import {mock} from "./helpers/v1-ipc";
const calls=(page:Page,command:string)=>page.evaluate(command=>(window as any).__CALLS__.filter((call:any)=>call.command===command),command);
async function settings(page:Page,onPath=true){
 await mock(page);await page.addInitScript(onPath=>{
  const w=window as any,invoke=w.__TAURI_INTERNALS__.invoke;w.__CLI__={enabled:false,binaryPath:"/Applications/FerShot X.app/Contents/MacOS/FerShot X",commandPath:"/Users/me/.local/bin/fershot",installed:false,onPath};
  w.__TAURI_INTERNALS__.invoke=async(command:string,args:any)=>{
   if(command==="read_cli_access"){w.__CALLS__.push({command,args});return {...w.__CLI__};}
   if(command==="set_cli_access"){w.__CALLS__.push({command,args});w.__CLI__.enabled=args.enabled;return {...w.__CLI__};}
   if(command==="install_cli_command"){w.__CALLS__.push({command,args});w.__CLI__.installed=true;return {...w.__CLI__};}
   return invoke(command,args);};
 },onPath);await page.setViewportSize({width:532,height:637});await page.goto("/?preferences&tab=cli");
}
test("CLI tab turns command-line uploads on and installs the fershot command",async({page})=>{
 await settings(page);const pane=page.getByRole("tabpanel",{name:"CLI"});
 await expect(page.getByRole("tab",{name:"CLI"})).toHaveAttribute("data-state","active");
 const allow=pane.getByRole("checkbox",{name:"Allow command-line uploads"});await expect(allow).not.toBeChecked();
 await expect(pane.locator("pre").first()).toContainText('"/Applications/FerShot X.app/Contents/MacOS/FerShot X" upload screenshot.png');
 await allow.click();await expect(allow).toBeChecked();expect((await calls(page,"set_cli_access"))[0].args).toEqual({enabled:true});
 await pane.getByRole("button",{name:"Install Command"}).click();await expect(pane.locator(".cli-note code")).toHaveText("/Users/me/.local/bin/fershot");
 await expect(pane.locator("pre").first()).toHaveText("fershot upload screenshot.png");await expect(pane.getByRole("button",{name:"Reinstall Command"})).toBeVisible();
 await expect(pane.getByText("fershot upload <file>",{exact:false})).toBeVisible();
 await expect(pane.getByText("claude mcp add fershot -- /Users/me/.local/bin/fershot mcp")).toBeVisible();await expect(pane.getByText("fershot capture --area --upload --copy")).toBeVisible();
 await page.screenshot({path:"artifacts/review-2.0/cli-settings.png",fullPage:true});
});
test("a command folder missing from PATH is explained",async({page})=>{
 await settings(page,false);const pane=page.getByRole("tabpanel",{name:"CLI"});await pane.getByRole("button",{name:"Install Command"}).click();
 await expect(pane.getByText("Add ~/.local/bin to your PATH",{exact:false})).toBeVisible();
});
