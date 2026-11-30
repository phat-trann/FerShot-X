# C191 — risk-focused review

Base `a840b55`, FerShot X 1.6.1. Reviewed current source and fresh generated/injected evidence. This is a self-review with corrective implementation, not independent approval. The historical MVP ledger stays 100% → 100%; the findings below have their own acceptance status.

## Open risks, in priority order

### R05 / P1 — Quit has no awaited cross-window persistence barrier

The native Quit menu calls `app.exit(0)` directly (`src-tauri/src/desktop_menu.rs:65`). `lifecycle::on_app_event` delays exit only for active recording. It does not await the image/video draft flush or Settings autosaves. Image and Settings persistence use a 300 ms debounce. The native close-view handler's save path is separate from Quit, and asynchronous pagehide work cannot establish an awaited shutdown boundary. Quitting immediately after an edit or during a slow write can discard the latest changes.

Update preparation now flushes the active image/video, but the Settings window still has its own queued writes and no cross-window acknowledgment before install/restart. A common persistence coordinator should collect per-window acknowledgments, reject failures/timeouts, and allow exit/install only after successful durable writes. Current evidence is source-level; no installed Quit or update was executed. This remains unresolved.

### R06 / P1 — External transfer children have no application-lifetime owner

`ftp::run_transport` spawns `/usr/bin/curl` and waits on a local Child. Other preview/delete/video paths also launch curl. Normal application exit does not cancel/reap these transports. A child may continue after the app exits. On the next launch, recovery marks an uploading job failed; retry can then race the surviving child against the same frozen remote path.

A bounded generated Python parent/child probe confirmed that a child completes after its parent exits. This establishes the process-lifetime primitive, combined with the current source path; it is not an installed-app or network reproduction. Fix with owned transport handles and a coordinated cancel/reap barrier for normal Quit. Crash behavior additionally needs a parent-lifetime mechanism or an in-process transport. Do not kill arbitrary saved PIDs because reuse can target unrelated processes. Evidence is in ignored `artifacts/C191/risk-probes.py` and `.json`. This remains unresolved.

### R07 / P2 — Legacy timestamp names can reuse a remote path

`ftp::timestamp_filename` contains day/hour/minute/second/one sequence digit. With month folders disabled, 2026-11-30 12:00:00 and 2026-12-30 12:00:00 both produce `/s/301200000.png` for sequence zero. Reservation checks the bounded current queue; deleting the older history removes that collision evidence while the remote object remains. A later STOR can overwrite it.

The generated filename-field probe demonstrates the duplicate path. No server was contacted. Resolve the uniqueness contract for this naming mode without changing already allocated retry URLs. Random naming and a month namespace avoid this specific monthly collision. This remains unresolved.

## Corrected risks

### R01 / P1 — Older upload success could remove newer Local work

Previously, image cleanup called `forget(sourceId)` for every successful job, and Library hid all Local rows with that ID. Recording cleanup also retained only IDs. Neither operation checked which draft had been uploaded. A fresh injected browser case reproduced a newer Local draft disappearing after an older upload succeeded.

New image jobs capture an opaque committed-metadata generation token under the existing Local lock. Generation identity changes across atomic metadata replacement and delete/recreate, even when numeric revisions restart. Conditional deletion checks that token under the same native cache lock. Video jobs capture their draft revision, and deferred recording cleanup compares it after leases release. Library hides only the exact published snapshot.

The renderer protects edits before the autosave debounce, rechecks queued cleanup, and invalidates its saved-pixel marker after deletion. Edits arriving during a removal write full source pixels back on their next save instead of losing their draft to an old cleanup tombstone. Upload now awaits draft persistence before allocating its job. Old jobs lacking snapshot evidence preserve Local copies. Existing jobs remain readable; new fields are backward-readable by this version, not a guarantee that older binaries can parse newly written queue rows.

### R02 / P1 — Update preparation omitted the active video draft

The old before-update handler ran only for an image and skipped images based on any successful source ID. Video drafts were omitted. It now awaits the shared current-document preservation path, including the video autosave controller. A delayed injected save proves preparation waits until the video draft is acknowledged. Cross-window Settings/Quit protection remains R05.

### R03 / P2 — A recreated Local snapshot could retain old preview pixels

The preview key used only a numeric revision. Deletion/recreation can restart that counter. Local preview and thumbnail keys now use the committed generation token, with a legacy numeric fallback. The browser regression holds ID and numeric revision constant, changes the generation and requires a fresh image read. The IPC helper now clones Local list responses, matching native IPC instead of sharing mutable test-array references.

### R04 / P2 — Live Text validation had no separate decode concurrency/allocation gate

Rust validated the PNG before reaching VisionKit's analysis cap. Rapid requests could therefore overlap heavyweight decodes. A single owned permit now covers validation/dispatch, releasing on errors and Rust unwinding. The PNG reader has explicit width/height and 128 MiB allocation limits. Generated cases verify exclusive ownership and unwind recovery. This is memory-pressure hardening; it does not prove that historical AppKit gesture crashes are eliminated. Native Live Text selection/zoom/replacement still requires installed verification.

## Verification and handoff

TypeScript and the complete 456-test unit suite passed. Native Rust passed 130 tests with two FTP wire tests excluded. The Local cache crate passed 20 tests. Final injected browser verification passed 87 cases in two batches: 64 Edit/C191 cases, then 23 Library/recording/Live Text/Copy Text cases. Native release compilation and all 67 Python tooling tests passed. Mocks now supply the same snapshot tokens and conditional-delete behavior as native IPC, including the instant-upload cleanup case. No real capture, recognition, audio, clipboard, FTP, permission or signing actions were performed. Formatting/lint delegated to Copilot H01 and not run. Version remains 1.6.1; no commit/push.

Installed retest should cover editing/reopening an image or video while an older upload finishes, pending edits during cleanup, the next draft save/reopen after upload, slow video draft persistence before update, and rapid Live Text image replacement. R05–R07 remain explicit follow-up work.
