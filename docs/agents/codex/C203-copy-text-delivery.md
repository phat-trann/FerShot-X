# C203 — retained Library Copy Text delivery

User reports delayed Library presentation after Copy Text in installed 1.6.6. Existing logs do not establish a Copy Text-specific native failure. Source notified the Library before attempting its reveal.

Native handoff now reveals Library before notification, retaining the saved inbox when reveal fails. Library drains pending text requests on visibility and focus as well as initial subscription/capture events. Focus checks do not refresh unrelated FTP history. Existing single-flight drain, Local selection/Live Text, cancellation and recording guards remain.

Validation: TypeScript; 473 unit cases; four native library/order tests; six injected Copy Text cases passed. Final focus/visibility cases also passed after adding the no-FTP-refresh assertion. An initial 5-second listener-startup poll timed out under concurrent checks; isolated rerun passed all six. Formatting/lint delegated to Copilot H01; not run.

Installed AppKit liveness remains manual acceptance. No live capture/OCR, bundle, version bump or publication. Version remains 1.6.7; historical MVP: 100% → 100%.
