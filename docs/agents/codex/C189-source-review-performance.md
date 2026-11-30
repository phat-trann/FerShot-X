# C189 — source review and performance corrections

Reviewed the current source at base `35eb603`. Repository-wide inventory covered 262 production TypeScript/TSX/Rust files, about 27,900 lines before this change. Detailed review followed the active renderer/native paths for capture, image editing/output, Library/cache/drafts, recording/playback/timeline, FTP/HTTP credentials, Live Text, windows, shortcuts, updater/diagnostics and release scripts. Static inspection, compilation and regressions provide different evidence. This is a self-review and implementation report, not independent approval or a guarantee that every runtime path is defect-free.

## Findings corrected

| Finding | Result |
| --- | --- |
| P2 — Image output repeatedly decodes PNG into a canvas and encodes it again | A weakly held immutable PNG source preserves the original or freshly rendered bytes. Metadata-only Library/Edit and output copies inherit that source. Concurrent reads share one FileReader and release the temporary base64 promise after settlement. Source/dimension changes require rasterization. Temporary raster canvases release their backing pixels. |
| P2 — Native Local persistence recompresses already valid PNG | Validate once and retain exact PNG bytes and checksum identity. Legacy JPEG input still converts to PNG. Corrupt/oversized inputs are rejected. |
| P2 — Local thumbnails decode twice and parse the full unused draft | A dedicated path reads original pixels and decodes once. It no longer transfers a full-size base64 image through a second internal decoder. Damaged legacy drafts remain untouched and do not prevent original-image thumbnails. Opening an editable draft still validates it. |
| P2 — Draft-only saves scan/deserialize the entire collection unnecessarily | Skip the unused creation-time lookup and the unused list argument to byte accounting. Metadata enumeration drops from three passes to one in this path. Existing retention, byte budgets and journal transactions remain enforced. |
| P2 — Scroll Capture prepares raw stitched pixels through a PNG encode/decode round trip | Construct a Raster by taking ownership of bounded RGBA pixels. Final output still encodes once and enforces byte limits. Exact length, dimension and alpha/channel parity have generated tests. |
| P2 — FTP previews repeat full decode/encode work | Validate once, preserve PNG bytes, normalize JPEG when needed, and cache the validated payload. The native cache holds at most two encoded entries of 8 MiB each with the existing expiry. Existing thumbnails read/decode once. Authentication, frozen targets, queue reservations and remote deletion remain unchanged. |
| P2 — Playback starts duplicate asynchronous media requests | A synthetic delayed media element reproduced four play requests across three animation frames. One in-flight request now owns each media element. Late completion pauses itself after pause/unmount/gap/mute, and stale failures cannot terminate a newer playback session. The FTP fallback draft is stable across clock renders. |
| P2 — Initial updater read can replace newer events | A delayed initial read no longer overwrites a received available/download/install status. Subscription cleanup remains intact. |

## Synthetic measurements

Generated 1024×768 RGBA, five iterations, debug dependencies on this machine. Local PNG validation/save preparation measured **447.86 → 63.57 ms/iteration** after removing recompression. Scroll output preparation measured **427.60 → 0.10 ms/iteration** after removing intermediate PNG encode/decode. The latter excludes the final required PNG encode. Pixel equivalence passed. These are isolated CPU-stage samples, not installed app startup/capture latency or release-profile benchmarks. Reproduction source and results are ignored artifacts at `artifacts/C189/performance.rs` and `performance.txt`.

## Remaining review targets

- Workspace, KonvaWorkbench and VideoWorkspace still combine document ownership, gestures, persistence and output orchestration. Extract these incrementally under regression coverage rather than replacing all state management during a performance patch.
- Local cache opening still performs expiry enumeration under its exclusive lock. The collection is bounded, but large histories can add disk latency. Moving retention to background maintenance needs explicit active-image ownership and failure handling.
- Video editing still updates React on its project clock. Actual long-video interaction profiling is needed before changing timeline/render scheduling or introducing workers.
- Real capture-to-Edit, Record Area guides, native Live Text gestures, notifications and configured FTP require installed macOS verification. Automated checks use generated media and injected IPC.

## Verification and handoff

TypeScript with unused-symbol checks passed. Vitest passed 452 tests. Native Rust passed 127 tests with two FTP wire tests excluded, and the image/cache crates passed another 30 tests. All 67 Python tooling tests passed. Playwright passed 83 injected cases across Edit, Library, recording, Live Text and Copy Text. Native release compilation and synchronized 1.6.0 metadata checks passed. Formatting/lint delegated to Copilot H01 and not run in this task. No version bump, app bundle, live capture/OCR/audio/clipboard/server/permission action, signing/Keychain change, commit or push. Product metadata stays at 1.6.0 for user acceptance. Historical MVP acceptance remains **100% → 100%**.

Manual retest should cover repeated Local/FTP selection and reopening, edited Copy/Save/Upload output, draft reopening with Blur/Magnifier/Text, video play/pause and switching while loading, Escape during Scroll Capture, and Settings Updates during a slow check/download.
