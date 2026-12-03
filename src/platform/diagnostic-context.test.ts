import {describe,it,expect} from "vitest";
import {diagnosticContext} from "./diagnostic-context";
describe("application diagnostic coverage",()=>{
 it.each([
 ["present_editor","image","window_show"],
 ["read_window_layout","settings","settings_read"],["set_window_layout","settings","settings_write"],
 ["select_window_view","app","window_show"],["close_settings_panel","app","window_show"],
 ["local_cache_save_draft","image","storage_write"],["local_cache_read","image","storage_read"],
 ["ftp_start","ftp","ftp_transfer"],["ftp_delete_remote","ftp","ftp_delete"],["ftp_video_preview","ftp","ftp_preview"],
 ["recording_save_draft","capture","recording_draft"],["recording_save","capture","video_render"],
 ["save_application_preferences","settings","settings_write"],["load_saved_shortcuts","settings","settings_read"],
 ["capture_image","capture","capture_dispatch"],["library_image","image","image_decode"],
 ["updater_download","app","update_download"],["updater_install","app","update_install"],["updater_restart","app","update_restart"],
 ])("classifies %s",(command,area,stage)=>expect(diagnosticContext(command)).toEqual({area,stage}));
 it("does not reflect unknown operation text into the selected context",()=>{
  expect(JSON.stringify(diagnosticContext("password=private/path"))).not.toMatch(/password|private|path/);
 });
});
