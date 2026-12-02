# C197 — installed Edit opening failures

Installed diagnostics contain two fit_editor_window/show_editor failure pairs plus unhandled promise errors, all labelled 1.6.3. They cannot establish a 1.6.4 regression or the precise native failure. GitHub confirms 1.6.4 is published.

Source required active-display placement before showing retained Edit. Geometry failure now permits show/focus at the existing frame; other windows retain strict geometry and fatal show/focus errors remain fatal. Native logs add bounded window_restore/geometry/show/focus stages. The sizing fallback now handles its rejected show promise.

Validation: TypeScript, seven native lifecycle/presentation tests and five injected browser cases passed, including sizing/show rejection and suspended painting. Formatting/lint delegated to Copilot H01; not run.

Installed root cause remains unconfirmed pending stage-specific reproduction. No user logs changed, live capture, bundle, version bump or publication. Product stays 1.6.4; historical MVP remains 100% → 100%.
