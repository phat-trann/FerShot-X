# C193 — Copy Text shortcut and menu icon

Copy Text now defaults to Command-Shift-T. Native startup upgrades legacy unassigned Copy Text once, preserves custom bindings and accelerators already owned by another action, and saves shortcut schema 3. Explicitly clearing the shortcut remains cleared after restart. Existing bindings restore before the default is attempted; registration conflicts and failed persistence preserve previous working assignments and surface the existing Settings warning.

The tray uses the installed Lucide 1.70.0 scan-text paths, rasterized white at 18px with the existing 12px glyph footprint. Menu shortcut hints continue using native accelerators.

Validation: TypeScript with unused checks; 13 native shortcut tests, 3 menu tests; 4 injected browser cases covering menu/global dispatch, cancellation, recording exclusion and Hotkeys assignment. Formatting/lint delegated to Copilot H01; not run.

Installed macOS registration, menu appearance and actual Live Text capture remain manual verification. Version stays 1.6.2; no bundle, commit or push. Historical MVP acceptance: 100% → 100%.
