import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Settings2, SquareLibrary, SquarePen, X } from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { invoke } from "./platform/ipc";
import { WindowActivityContext, WindowChromeContext, WindowLayoutContext } from "./window-context";
import {
  DEFAULT_WINDOW_LAYOUT, readWindowLayout, listenWindowLayout, setWindowLayout,
  selectWindowView, closeSettingsPanel, validWindowLayout,
  type WindowLayout, type WindowMode, type WindowView,
} from "./platform/window-layout";
import { openPreferencesWindow, reportContentReady, listenWindowShown } from "./platform/preferences-window";
import { flushSettings } from "./use-settings-autosave";
import { Button } from "./components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs";
import { Dialog, DialogContent, DialogTitle } from "./components/ui/dialog";
import { LoadingState } from "./components/ui/content-state";
import { WindowTitleBar } from "./components/WindowTitleBar";
import { StatusMessage } from "./components/ui/status";
import { UpdaterHost } from "./features/updater/Updater";
import "./WindowShell.css";

const LibraryWindow = lazy(() => import("./LibraryWindow"));
const Workspace = lazy(() => import("./Workspace"));
const PreferencesWindow = lazy(() => import("./PreferencesWindow"));
const loading = <div className="window-loading"><LoadingState>Loading view</LoadingState></div>;

export default function WindowShell() {
  const route = new URLSearchParams(window.location.search);
  const main = route.has("editor"), preferences = route.has("preferences");
  const [state, setState] = useState<WindowLayout>(DEFAULT_WINDOW_LAYOUT);
  const [error, setError] = useState("");
  const unified = state.mode === "unified";
  const activeEdit = !unified || state.view === "edit";
  const sheet = unified && state.settingsTab !== null;

  // Subscribe before reading: an old startup reply must not undo a newer tray destination.
  const apply = useCallback((next: unknown) => {
    if (validWindowLayout(next)) setState(old => next.revision >= old.revision ? next : old);
  }, []);
  useEffect(() => {
    let live = true;
    let off: (() => void) | undefined;
    void listenWindowLayout(value => { if (live) apply(value); }).then(async dispose => {
      if (!live) { dispose(); return; }
      off = dispose;
      const loaded = await readWindowLayout();
      if (live) apply(loaded);
    }).catch(() => {
      if (live) setError("Window layout is unavailable. Reopen the app to retry.");
    });
    return () => { live = false; off?.(); };
  }, [apply]);

  const changing = useRef(false);
  async function setMode(mode: WindowMode) {
    if (changing.current) return;
    changing.current = true;
    try {
      await flushSettings();
      const pending: Promise<unknown>[] = [];
      // Reuse the draft/operation barrier without invoking any updater operation.
      window.dispatchEvent(new CustomEvent("fershot-before-update", { detail: pending }));
      await Promise.all(pending);
      apply(await setWindowLayout(mode));
    } finally { changing.current = false; }
  }

  const pendingAction = useRef<(() => void) | null>(null);
  const [sheetError, setSheetError] = useState("");
  const closing = useRef(false);
  const closeSheet = useCallback(async () => {
    if (closing.current) return;
    closing.current = true;
    try {
      await flushSettings();
      await closeSettingsPanel();
      setSheetError("");
    } catch {
      pendingAction.current = null;
      setSheetError("Settings could not be saved. Complete valid fields and retry.");
    } finally { closing.current = false; }
  }, []);
  const closeRef = useRef(closeSheet);
  closeRef.current = closeSheet;

  // A tray capture may arrive while Settings owns modal focus. Run it after the
  // panel has committed its close, with no paint/timer prerequisite for capture.
  useEffect(() => {
    if (!main) return;
    const receive = (event: Event) => {
      if (!pendingAction.current) pendingAction.current = (event as CustomEvent<() => void>).detail;
      void closeRef.current();
    };
    window.addEventListener("fershot-settings-action", receive);
    return () => window.removeEventListener("fershot-settings-action", receive);
  }, [main]);
  useEffect(() => {
    if (!sheet && pendingAction.current) {
      const action = pendingAction.current;
      pendingAction.current = null;
      action();
    }
  }, [sheet]);
  useEffect(() => {
    if (!main || !isTauri()) return;
    let live = true;
    let off: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const dispose = await listen("fershot-settings-close-requested", () => void closeRef.current());
      if (live) off = dispose; else dispose();
    }).catch(() => {
      if (live) setError("Settings close events are unavailable. Reopen the app to retry.");
    });
    return () => { live = false; off?.(); };
  }, [main]);
  // Edit is about to be shown: switch the tab synchronously first, so a hidden window is revealed
  // already on Edit (never Library, then a tab change). Native's own view event follows with a newer revision.
  useEffect(() => {
    if (!main) return;
    const present = () => flushSync(() => setState(old => old.mode === "unified" && old.view !== "edit" ? { ...old, view: "edit" } : old));
    window.addEventListener("fershot-present-edit", present);
    return () => window.removeEventListener("fershot-present-edit", present);
  }, [main]);
  // Native reveals a hidden window after a view/Settings change only once that change is committed here.
  useLayoutEffect(() => { if (main && unified) void reportContentReady().catch(() => {}); }, [main, unified, state.revision]);
  // Every window: unmask after native reveals it, once WebKit has painted the current view (no stale frame).
  useEffect(() => {
    let live = true, off: (() => void) | undefined;
    void listenWindowShown().then(dispose => { if (live) off = dispose; else dispose(); }).catch(() => {});
    return () => { live = false; off?.(); };
  }, []);
  // R05: on Quit, save the open draft and pending Settings fields, then let native exit (it never waits > 2 s).
  useEffect(() => {
    if (!main || !isTauri()) return;
    let live = true, off: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const dispose = await listen("fershot-before-quit", async () => {
        const pending: Promise<unknown>[] = [flushSettings()];
        window.dispatchEvent(new CustomEvent("fershot-before-update", { detail: pending }));
        await Promise.allSettled(pending);
        await invoke("quit_ready").catch(() => {});
      });
      if (live) off = dispose; else dispose();
    }).catch(() => {});
    return () => { live = false; off?.(); };
  }, [main]);
  // Load the Settings chunk ahead of time so a menu-bar "Settings…" never waits for it.
  useEffect(() => { if (main && unified) void import("./PreferencesWindow"); }, [main, unified]);
  useEffect(() => {
    if (main) document.title = `FerShot X — ${unified && state.view === "library" ? "Library" : "Edit"}`;
  }, [main, unified, state.view]);

  async function navigate(view: string) {
    try { await selectWindowView(view as WindowView); setError(""); }
    catch { setError("The view could not be opened. Retry."); }
  }

  return <WindowLayoutContext.Provider value={{ state, setMode }}>
    {preferences ? <Suspense fallback={loading}>
      {!unified && <PreferencesWindow />}
    </Suspense> : main ? <div className="application-shell" data-layout={state.mode}>
      <UpdaterHost />
      {unified && <header className="application-shell-header">
        <WindowTitleBar section={state.view === "edit" ? "Edit" : "Library"}
          center={<Tabs value={state.view} onValueChange={view => void navigate(view)}>
            <TabsList aria-label="Workspace views" className="application-shell-tabs">
              <TabsTrigger id="workspace-library-tab" value="library" aria-controls="workspace-library-pane">
                <SquareLibrary size={14} />Library
              </TabsTrigger>
              <TabsTrigger id="workspace-edit-tab" value="edit" aria-controls="workspace-edit-pane">
                <SquarePen size={14} />Edit
              </TabsTrigger>
            </TabsList>
          </Tabs>}
          actions={<Button icon={Settings2} variant="ghost" size="icon" aria-label="Settings" className="application-shell-settings"
            onClick={() => void openPreferencesWindow().catch(() => setError("Settings could not be opened."))} />} />
      </header>}
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      <div className="application-shell-body">
        <WindowChromeContext.Provider value={!unified}>
          {/* Keep this subtree at the same position in both modes: never remount the editor. */}
          <WindowActivityContext.Provider value={activeEdit && !sheet}>
            <div className="application-shell-pane" id="workspace-edit-pane"
              role={unified ? "tabpanel" : undefined} aria-labelledby={unified ? "workspace-edit-tab" : undefined}
              hidden={!activeEdit} inert={!activeEdit || sheet}>
              <Suspense fallback={loading}><Workspace /></Suspense>
            </div>
          </WindowActivityContext.Provider>
          {unified && <WindowActivityContext.Provider value={!activeEdit && !sheet}>
            <div className="application-shell-pane" id="workspace-library-pane" role="tabpanel"
              aria-labelledby="workspace-library-tab" hidden={activeEdit} inert={activeEdit || sheet}>
              <Suspense fallback={loading}><LibraryWindow /></Suspense>
            </div>
          </WindowActivityContext.Provider>}
        </WindowChromeContext.Provider>
      </div>
      <Dialog open={sheet} onOpenChange={open => { if (!open) void closeSheet(); }}>
        <DialogContent aria-describedby={undefined} className="settings-sheet" onOpenAutoFocus={() => setSheetError("")}>
          <div className="settings-sheet-heading">
            <DialogTitle>Settings</DialogTitle>
            <Button icon={X} size="icon" variant="ghost" aria-label="Close Settings" onClick={() => void closeSheet()} />
          </div>
          {sheetError && <StatusMessage tone="error">{sheetError}</StatusMessage>}
          <Suspense fallback={loading}><PreferencesWindow embedded initialTab={state.settingsTab ?? "general"} /></Suspense>
        </DialogContent>
      </Dialog>
    </div> : <Suspense fallback={loading}>{!unified && <LibraryWindow />}</Suspense>}
  </WindowLayoutContext.Provider>;
}
