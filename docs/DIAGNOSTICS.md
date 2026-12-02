# Error diagnostics

Application IPC calls use `src/platform/ipc.ts`. Failures are classified by `diagnostic-context.ts` and persisted through the native diagnostic store. Unknown operation/code text is excluded or mapped to a fixed fallback. Cancellation and successful polling are not persisted.

A report contains timestamp, app/build, area, fixed operation, stage, code and bounded duration. Native crash/panic import retains only sanitized origin/location metadata. No argument, error message, stack payload, image, recognized text, URL, credential or private path belongs in diagnostic metadata.

Add future native commands to `diagnostic-operations.json`. Native tests check the registered handler list and renderer stage/code compatibility. Use a fixed stage for background work that outlives its IPC request, as FTP transfer/result persistence does. Log a failure before emitting UI recovery; a failed logger must never replace the original application error.

Deduplication keys include operation, stage and code with a one-second window. The existing native store limits entries/bytes, tracks dropped records, preserves malformed files and applies configured retention. Errors are available in Settings → Advanced → Open Logs Folder as readable `errors.log` and structured `events.json`.

Coverage is at application boundaries and selected native stages; it does not imply a trace of every internal function. OS termination before a diagnostic can be persisted remains outside this guarantee. Installed macOS behavior requires user acceptance.

Native technical failures also include a repository source file basename and line/column through track_caller. Absolute build paths are stripped. Renderer failures use the fixed command and stage rather than persisting arbitrary JavaScript stacks or error messages.

## Investigation signals

These record intermittent capture problems that are not plain IPC failures. Each is one bounded, enum-only entry (operation, stage, code, duration and, for scrolling, frame count) with no image data.

| Operation | Stage | Logged when |
| --- | --- | --- |
| `capture_present` | slowest of `image_decode`, `window_geometry`, `window_show` | Captured pixels took more than 1.5 s to appear in Edit. |
| `capture_present_stalled` | step still pending | Edit never appeared for a capture (checked after 5 s and when the next capture starts). |
| `global_shortcut` | `action_ignored` | Edit dropped a capture action: `busy`, `recording_failed` (recording active), `forbidden_window` (dialog open) or `invalid_input` (typing in a field). |
| `global_shortcut` | `hotkey_release` | macOS never delivered the key release for the previous press; duration is how long it looked held. |
| `capture_job_wait` | `job_wait` | A capture waited 300 ms or more for another native job, or gave up after 3 s (`busy`). |
| `recording_maintenance` | `maintenance` | Background recording maintenance took 1 s or more. |
| `capture_scroll_image` | `scroll_limit`, `stitch_frames`, `post_scroll` | Scrolling capture reached its size limit, could use only one frame, or stopped because the pointer moved. |
