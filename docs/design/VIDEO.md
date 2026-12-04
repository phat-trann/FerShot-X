# Video implementation

Installed capture, audio sync, permissions, native region selection and real FTP need the [manual acceptance checklist](../releases/video-manual-acceptance.md).

## Stack

- ScreenCaptureKit loads on demand via libloading 0.7.4 and objc2 0.6.5, so older macOS still launches. Direct MP4 recording requires SCRecordingOutput (macOS 15+).
- Export uses AVFoundation and QuartzCore 0.3.2 bindings to H.264 MP4. No Swift helper, FFmpeg or bundled encoder. See [objc2](https://github.com/madsmtm/objc2) and [SCRecordingOutput](https://developer.apple.com/documentation/screencapturekit/screcordingoutput).
- Video Edit lazily imports pinned [React Timeline Editor 1.0.0](https://github.com/xzdarcy/react-timeline-editor) (MIT, React >=18) for ruler, playhead, virtualized rows and clip drag/resize. Controls use existing UI primitives and tokens.
- React Konva owns highlight/annotation gestures; native hardware video playback and shared controls handle the rest.

## Recording

- One worker owns native objects and the NativeJobs guard; active recording/export also blocks updater installation.
- Fullscreen records the display under the pointer. Area uses native single-display selection, converted to display-local points; pointer metadata is normalized to the region. Geometry and display identity are revalidated.
- Audio is off by default; microphone permission is requested only on explicit Start with the toggle on. Pointer position/buttons are sampled ~30 Hz during recording only; keystrokes are never collected.
- Limits: 30 minutes, 1080p/30fps, ~1 GiB. Stop, limits and Quit finalize the file; errors restore the previous view.
- Stop calls stopCapture with the recording output still attached. Only ScreenCaptureKit stop acknowledgements -3808/-3817 are benign. Delivery requires complete MP4 atoms and readable asset tracks/duration; post-stop `recordedDuration` is not a gate.
- Record Area dimming: one transparent click-through AppKit window with four bands of 24% black outside the region, excluded from capture. It never intercepts input; it closes on every stop/error path.
- Shortcuts use the immediate Hotkeys registry; menu and global accelerators share duplicate suppression. Tray icons keep `monitor.png` outer pixels and composite only Lucide Play/Stop interiors (14px, 2.4 stroke, centered in 18px white PNGs).
- Generic app Reopen is suppressed while recording.
- While starting, recording or finalizing, capture and new Screen/Area recording actions are blocked; only Stop (menu, native controls or the dedicated Stop Recording hotkey) ends the worker. Stop is a no-op when idle.

## Delivery

- Edit presents a sized window before media decoding, with bounded playback failure/retry feedback. Readiness checks `loadedmetadata` and existing `readyState`.
- Thumbnails are generated after delivery, rereading the latest draft under the document lock.
- Immediate upload is frozen at Start and carried only on capture-generated entries; Library reopening never auto-uploads. Failed preparation opens the editable original and keeps any queued job for retry.
- Unchanged video with no visible overlay uploads the original MP4; trim, mute or visible effects require export.
- Save as GIF (`recording_save_gif`, ImagePlay icon, no shortcut) renders the draft through the same export as Save/Copy/Upload, then samples that MP4 with AVAssetImageGenerator (zero tolerance) at 10 fps, scales the longest side to at most 720 px (never upscaled) and writes an infinitely looping GIF with ImageIO (0.1 s per frame, no audio). Trimmed durations over 60 s are refused before the save dialog. Frames stream to the encoder; output is a temp file beside the destination, persisted without overwriting and removed on failure.

## Storage and Library

- Originals are immutable; metadata is stored apart from the small, frequently saved draft. Legacy draft schemaVersion 1 stays readable.
- Local history: 30 days, 200 clips, 5 GiB originals.
- Background recovery restores complete orphan MP4s without document.json: holds job/document guards, skips active/incomplete/symlink paths, caps scans, at most four clips per pass, never overwrites drafts or auto-uploads.
- Library interleaves videos and images; recording errors persist across refresh and select the Local tab.
- Local previews replay draft timing/effects; remote previews show baked output.
- FTP reuses the frozen destination, timestamp naming, transport, HTTP credentials and delete confirmation. MP4 bytes stay native (never base64 over IPC). Authenticated previews stream to a private cache: two concurrent downloads, two completed files (≤1 GiB each), 5-minute TTL; Refresh bypasses, selection changes supersede. Successful transfers remove retry/Local originals and keep thumbnail/history. Remote re-edit starts from the flattened video; pointer metadata and layers are local only.

## Audio

- Clips store optional `hasAudio`; new captures freeze enabled inputs, older/remote/recovered files inspect real tracks. Silent media has no Audio row in timeline, preview or export.

## Timeline

- Layers have enabled/locked state and nonoverlapping clips (project start/end plus `sourceStartMs`). Limits: 32 layers, 64 clips per layer, 256 total.
- Video is the base track; Audio is optional (zero or one). Cursor, click, highlight, text, arrow, cover and image layers can be duplicated or removed. Removing a layer's last clip removes its row.
- Split keeps source offsets; left trim advances them; duplicate uses the next free interval. Delete leaves a gap; Ripple Delete closes it across all layers and refuses locked layers. Undo/autosave store whole draft snapshots.
- A project clock drives preview spans including gaps and repeated source ranges; native AVMutableComposition inserts the same spans. Metadata is remapped before effects; cursor never leaks through gaps; click transitions are detected in source time before cutting.
- Rows are 28px; the row viewport caps at 98px (3.5 rows) below a 42px ruler. The 84px icon-only gutter (Select Layer, Hide, Lock; 22px targets, 11px glyphs) scrolls in sync with the editor. Layer names appear only inside clips. Structural changes remount the editor and restore scroll/playhead.
- Export trim uses dark masks across tracks with pointer-captured handles, arrow keys (100ms, Shift 1s), cancellation and one undo transaction per drag. No start/end sliders, mouse footer switches or add-layer controls.
- Trim snapping: capture at 7px, release at 13px, to clip boundaries, project edges and playhead; labelled guide shows the target; Option bypasses. No haptics or waits.
- Timestamps sent to native are integers: commit rounds times, and Save Draft/Save/Copy/FTP canonicalize all draft timestamps without mutating source geometry or playback precision. Nonfinite/out-of-range values are rejected; invalid-args errors log as `invalid_input` without payloads.

## Cursor

- macOS Arrow uses public `NSCursor.arrowCursor` artwork/hotspot, rasterized via CGImage at bounded size and stored as PNG in the draft. Custom Arrow uses color/size. Style is chosen in a contextual inspector when a Cursor layer is selected.
- Dynamic cursor shapes are not captured; recordings without metadata cannot gain an editable cursor, and baked cursor pixels remain.

## Annotations

- Toolbar order uses integer CSS `order`: Copy/Save/Save as GIF/Upload (0–3), Select/Highlight/Arrow/Text/Cover (10–14), history (20–22).
- Text, Arrow and Cover are timed annotations with their own timeline kinds. Text uses a focused shared Textarea: Enter/blur commits, Shift+Enter newline, Escape cancels; double-click or Edit Text reopens. Arrow stores endpoints; Cover is an opaque fill with no opacity control.
- Export bakes highlights, cursor/clicks, text, arrows, covers and image layers with Core Animation; CATextLayer is displayed explicitly before export.
- Image drags snap edges/centers to other elements and matching canvas anchors (zoom-adjusted 6px capture, 11px release), with dashed target outlines, alignment lines and badges on the non-exported overlay; cleared on end, cancel or blur.
