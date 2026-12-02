import {beforeEach,describe,it,expect,vi} from "vitest";
const api=vi.hoisted(()=>({invoke:vi.fn().mockResolvedValue(undefined)}));
vi.mock("@tauri-apps/api/core",()=>({invoke:api.invoke,isTauri:()=>true}));
import {invoke as invokeApp} from "./ipc";
import {recordDiagnostic,logNativeOperation} from "./diagnostics";
let clock=0;beforeEach(()=>{api.invoke.mockClear();clock+=2000;vi.spyOn(performance,"now").mockReturnValue(clock);});
describe("technical diagnostic privacy boundary",()=>{
 it("retains scroll operation, exact allowed code and bounded duration",async()=>{logNativeOperation("capture_scroll_image",true,"scroll_no_movement",124.6);await Promise.resolve();expect(api.invoke).toHaveBeenCalledWith("record_diagnostic",{input:{area:"capture",event:"failed",code:"scroll_no_movement",operation:"capture_scroll_image",stage:"capture_dispatch",durationMs:125}});});
 it("retains explicit Library handoff operations",async()=>{for(const operation of ["take_editor_image","fit_editor_window","show_editor","listen_editor_image","editor_image_decode"])recordDiagnostic("image","failed","other",{operation,durationMs:1});await Promise.resolve();expect(api.invoke.mock.calls.map(row=>row[1].input.operation)).toEqual(["take_editor_image","fit_editor_window","show_editor","listen_editor_image","editor_image_decode"]);});
 it("never forwards arbitrary code or operation text into logs",async()=>{recordDiagnostic("image","failed","password=secret",{operation:"https://private.invalid/secret.png",durationMs:99999999});await Promise.resolve();const input=api.invoke.mock.calls[0][1].input;expect(input).toMatchObject({code:"other",operation:"unknown",durationMs:600000});expect(JSON.stringify(input)).not.toMatch(/secret|private|https/);});
 it("ignores successful and cancelled operations",async()=>{recordDiagnostic("capture","completed");recordDiagnostic("capture","failed","cancelled");await Promise.resolve();expect(api.invoke).not.toHaveBeenCalled();});
});

it("preserves window failures and separate native stages without logging messages",async()=>{
 logNativeOperation("fit_editor_window",true,"window_failed",12);
 recordDiagnostic("image","failed","window_failed",{operation:"show_editor",stage:"window_geometry",durationMs:1});
 recordDiagnostic("image","failed","window_failed",{operation:"show_editor",stage:"window_focus",durationMs:2});
 await Promise.resolve();expect(api.invoke.mock.calls.map(row=>row[1].input.stage)).toEqual(["window_geometry","window_geometry","window_focus"]);
 expect(api.invoke.mock.calls.every(row=>row[1].input.code==="window_failed")).toBe(true);
});

it("IPC logging preserves the original failure without forwarding arguments or messages",async()=>{
 const error={code:"window_failed",message:"password=secret",path:"/private/data"};
 api.invoke.mockRejectedValueOnce(error);
 await expect(invokeApp("show_editor",{requestId:"private-token"})).rejects.toBe(error);
 await Promise.resolve();
 const rows=api.invoke.mock.calls.filter(row=>row[0]==="record_diagnostic");
 expect(rows).toHaveLength(1);expect(rows[0][1].input).toMatchObject({area:"app",stage:"window_show",code:"window_failed",operation:"show_editor"});
 expect(JSON.stringify(rows)).not.toMatch(/secret|private|password|token/);
});
