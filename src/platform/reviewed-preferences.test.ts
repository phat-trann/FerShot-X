import { describe, expect, it } from "vitest";
import { parseSettingsJson } from "../features/settings-codec";
import { DEFAULT_APP_PREFERENCES_SIDECAR, parseAppPreferencesJson, serializeAppPreferencesJson } from "../features/app-preferences-codec";

describe("preference sidecars remain compatible with root consumers", () => {
  it("valid app settings survive sidecar and existing root settings parser", () => {
    const input = { ...DEFAULT_APP_PREFERENCES_SIDECAR, baseSettings: { saveFormat: "jpeg" as const, jpegQuality: 73, downscaleRetina: true, showPreview: false } };
    const decoded = parseAppPreferencesJson(serializeAppPreferencesJson(input));
    expect(parseSettingsJson(JSON.stringify({ version: 1, settings: decoded.baseSettings }))).toEqual(input.baseSettings);
    expect(decoded.baseSettings).not.toBe(input.baseSettings);
  });

  it.each([0, 50.5])("sidecar rejects quality %s that the root/native schema rejects", quality => {
    const preferences = { ...DEFAULT_APP_PREFERENCES_SIDECAR, baseSettings: { ...DEFAULT_APP_PREFERENCES_SIDECAR.baseSettings, jpegQuality: quality } };
    expect(() => parseSettingsJson(JSON.stringify({ version: 1, settings: preferences.baseSettings }))).toThrow();
    expect(() => serializeAppPreferencesJson(preferences)).toThrow();
  });


});
