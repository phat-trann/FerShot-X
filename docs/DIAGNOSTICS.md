# Error diagnostics

Application IPC calls use `src/platform/ipc.ts`. Failures are classified by `diagnostic-context.ts` and persisted through the native diagnostic store. Unknown operation/code text is excluded or mapped to a fixed fallback. Cancellation and successful polling are not persisted.

A report contains timestamp, app/build, area, fixed operation, stage, code and bounded duration. Native crash/panic import retains only sanitized origin/location metadata. No argument, error message, stack payload, image, recognized text, URL, credential or private path belongs in diagnostic metadata.

Add future native commands to `diagnostic-operations.json`. Native tests check the registered handler list and renderer stage/code compatibility. Use a fixed stage for background work that outlives its IPC request, as FTP transfer/result persistence does. Log a failure before emitting UI recovery; a failed logger must never replace the original application error.

Deduplication keys include operation, stage and code with a one-second window. The existing native store limits entries/bytes, tracks dropped records, preserves malformed files and applies configured retention. Errors are available in Settings → Advanced → Open Logs Folder as readable `errors.log` and structured `events.json`.

Coverage is at application boundaries and selected native stages; it does not imply a trace of every internal function. OS termination before a diagnostic can be persisted remains outside this guarantee. Installed macOS behavior requires user acceptance.

Native technical failures also include a repository source file basename and line/column through track_caller. Absolute build paths are stripped. Renderer failures use the fixed command and stage rather than persisting arbitrary JavaScript stacks or error messages.
