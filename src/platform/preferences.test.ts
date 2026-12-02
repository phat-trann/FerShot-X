import { afterEach, beforeEach, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({ desktop: false, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => runtime.desktop, invoke: runtime.invoke }));
import { readPreferences } from "./native";
import { DEFAULT_SETTINGS } from "../contracts/settings";
beforeEach(() => { runtime.desktop = false; runtime.invoke.mockReset(); });
afterEach(() => vi.restoreAllMocks());
it("returns independent browser defaults without native IO", async () => {
  const first = await readPreferences(); first.jpegQuality = 1;
  expect((await readPreferences()).jpegQuality).toBe(90);
  expect(runtime.invoke).not.toHaveBeenCalled();
});
it("validates stored native settings", async () => {
  runtime.desktop = true; runtime.invoke.mockResolvedValue({ ...DEFAULT_SETTINGS, jpegQuality: 73 });
  expect((await readPreferences()).jpegQuality).toBe(73);
  expect(runtime.invoke).toHaveBeenLastCalledWith("load_preferences", {});
});
it("rejects corrupt native settings", async () => {
  runtime.desktop = true; runtime.invoke.mockResolvedValue({ ...DEFAULT_SETTINGS, jpegQuality: 0 });
  await expect(readPreferences()).rejects.toThrow("invalid settings");
});
