# C200 — pointer-display geometry and startup failure

Installed 1.6.6 logs show repeated Edit geometry failures and setup panic at Tauri app.rs:1444. Sanitized crash frames show abort during application event dispatch; they do not independently identify every exception cause.

Pinned Tao 0.37.2 cursor_position converts AppKit points using physical primary-display height/scale, while monitor_from_point compares CGDisplayBounds in desktop points. That pairing can reject valid Retina coordinates. active_monitor now reuses the CoreGraphics pointer-display resolver and looks up an unscaled interior point of that display. No primary-display guess is introduced. Initial geometry errors log window_setup and defer to open-time positioning instead of aborting setup.

Validation passed: four pointer/display tests, eight lifecycle tests, two native diagnostic coverage/schema tests, TypeScript and all 473 unit cases. Installed startup, Edit placement and multi-display behavior require user retest. No live pointer/capture/permission actions, media deletion, version bump or publication. Historical MVP: 100% → 100%.
