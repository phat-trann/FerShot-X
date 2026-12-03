# Development

Use the repository’s `.nvmrc` (Node 26.13.0) and the existing Rust toolchain. Do not change global Node defaults.

```sh
npm ci
npm run version:check
npm run tauri dev
```

Safe automated checks use injected native APIs and synthetic image data:

```sh
npm run typecheck
npm run test:unit
npm run test:e2e
```

Build only when packaging is intended:

```sh
npm run build
cargo test --manifest-path src-tauri/Cargo.toml --lib --offline
npm run tauri build -- --bundles app
```

`package.json` is the version source. After an intentional version change, run `npm run version:sync`; `npm run version:check` checks renderer, native and lockfile metadata and the README heading. Keep versions unchanged while a candidate awaits acceptance. Patches fix existing behavior; minor versions add compatible features.

Commit and push require explicit user acceptance. An increased stable version pushed to `main` triggers the existing signed macOS release workflow. Ordinary pushes without a version increase skip release creation. Preserve the updater public key and configured app-signing identity. See [release configuration](releases/UPDATES.md) for user-managed secrets and signing setup.

Never commit credentials, signing private keys, captures, generated evidence or build output. Native capture, notification, multi-display and real signed-update checks remain distinct from injected browser tests. Historical research and immutable review packets preserve their original provenance.

## Native Live Text bridge

The only Swift feature code is `src-tauri/live-text`, a dependency-free Swift package wrapping public VisionKit ImageAnalyzer/ImageAnalysisOverlayView for macOS 13+. The user authorized this narrow exception in C178; capture/recording and other native features remain Rust. `build.rs` uses already-locked swift-rs 1.0.9 to build its static archive. Install the normal Apple command-line tools; no Swift version upgrade or third-party OCR engine is needed. VisionKit is weak-linked and Swift concurrency loads from `/usr/lib/swift`; runtime availability gates older systems.

Library sends the loaded PNG to Rust only after explicit Live Text activation. PNGs are bounded to 32 MiB base64/32 megapixels, viewport/caller/request IDs are validated, and native analysis is limited to two in-flight tasks with one displayed view. Results/text stay in native memory; the renderer receives only enum status. App-owned IPC contains no extracted text. Close/image changes cancel ownership; stale completions cannot attach to a newer view. Native scroll views are clipped to the Library preview and hidden under DOM modals/loading overlays.

Safe checks: `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib live_text::`; injected browser `tests/e2e/codex-c178.spec.ts`. These do not invoke real recognition or the clipboard. Installed text selection, native menu/⌘C, window placement and physical gestures require manual verification.

### Failure diagnostics

Registered application IPC failures are observed centrally at renderer startup; request arguments and error messages are never copied to logs. The bounded command allowlist is shared in `src/platform/diagnostic-operations.json`; add new command names there when wiring IPC. Existing wrappers remain compatible and duplicate failures for the same operation are coalesced for one second. Native panic/start/stop stages and Live Text timeouts have dedicated metadata.

On startup, the latest recent FerShot X `.ips` report is classified as gesture, memory or other native crash. Only that enum is logged once; macOS retains the original crash report. A fatal signal cannot safely run ordinary logging in-process. Inspect `errors.log` and the original DiagnosticReports file for installed crash investigation. This does not replace real-user reproduction or guarantee diagnosis of every failure.

## Image capture presentation

Capture dispatch must not await browser animation frames or timers, even if WKWebView reports visible/focused: macOS can suspend both. The native capture runner hides application windows before capture; the renderer masks the old canvas synchronously.

After the new image canvas is committed, Edit uses one `present_editor` IPC transaction to size and reveal the window. Native code permits a retained-frame fallback only for window geometry failures; invalid dimensions and real show failures remain errors. It does not recenter a second time after sizing. Image decoding/painting proceeds behind the loading indicator and cannot gate foreground presentation. The five-second watchdog reports stalls only; it never drives opening.

Injected regressions cover stale focus flags with suspended frames/timers, exactly one presentation, blank rather than old pixels, delayed decode after close/replacement, immediate-upload exclusion and Library handoffs. Test mocks model the native transaction internally; installed macOS placement and perceived latency remain manual checks.

## Window layout (2.0)

`window_layout.rs` owns a versioned mode file independent of application preferences/media and a revisioned in-memory destination. Read the snapshot after subscribing to `fershot-window-layout`; older reads must not override newer events. Separate is the migration default. Both modes reuse the retained main editor. Unified routes Library requests, Copy Text and Settings to that host instead of creating another visible window. Settings remains a native independent window in Separate and becomes a Radix focus-trapped panel in Unified.

`WindowShell` keeps the editor mounted across tab/mode changes. `WindowActivityContext` limits document shortcuts, pauses hidden video playback and closes native Live Text when another pane owns the surface. Capture/global action listeners remain mounted; Capture from the Settings panel first flushes and closes it. Image menu accelerators cannot act on a hidden editor or Settings. The original editor presentation IPC remains unchanged in Separate; Unified remembers image/video geometry for returning to Separate, but opens/reopens the shared frame at 80% of the active display work area. Images start at 100% if they fit, otherwise at exact Fit.

Library commands grant the main renderer access only in Unified; capture commands remain main-only. Session events/inboxes reach the correct host, while library invalidation reaches both renderers. Video preview reads explicitly request a preview pin rather than inferring their purpose from the native window label. Cleanup remains authorized after switching modes.

Safe coverage: `tests/e2e/window-layout.spec.ts` (injected IPC/generated images), existing image/Copy Text/video suites, and `window_layout::tests`. Installed window placement, macOS shortcuts, VisionKit and real capture/recording remain manual checks in [the 2.0 checklist](releases/2.0.0-manual-acceptance.md). No bundle or version publication is implied by these checks.

Reveal handshake: `preferences_window::reveal_when_ready` keeps a hidden host hidden until its renderer calls `content_ready`: Settings after mounting, and `WindowShell` after committing each unified layout revision (used when native switches a hidden unified window to Library). A 1 s fallback reveals it anyway. Edit is never gated on this: `showEditor`/`presentEditor` dispatch `fershot-present-edit`, `WindowShell` selects Edit with `flushSync`, and the IPC is sent after a microtask so an enclosing capture `flushSync` has committed. The `library` window has `create: false` and is built from its config by `lifecycle::ensure_library` when Separate mode first needs it.

`window_mask` hides WebKit's stale frame: `bring_to_front` (and the separate Edit show) set a hidden window's alpha to 0 before showing it, emit `fershot-window-shown`, and restore alpha after the renderer reports `window_painted` two animation frames later, or after a 300 ms fallback. A failed show restores alpha immediately.

`cli_bridge` serves command-line uploads. The app binary doubles as the client: `main` calls `cli_main` first, which handles `fershot …`/`… upload` and exits without starting Tauri. The client sends one JSON line to `~/Library/Application Support/dev.fershot.x/cli.sock` (created by the running app, mode 0600); the app checks the persisted `fershot-cli-access.json` switch on every request, uploads each absolute path with `ftp::upload_now` (same read limits, queue, naming and history as Library uploads, one transfer at a time) and returns per-file URLs or errors. Settings → CLI toggles access and links `~/.local/bin/fershot` to the current binary, never replacing a non-link file.
