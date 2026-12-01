# C195 — first-capture foreground delivery

Successful foreground capture no longer restores Settings/Library before Edit presentation. Cancellation, capture failure and background/immediate-upload flows restore the prior windows. A normal capture synchronously commits its new React canvas before waiting on size/decode presentation, avoiding dependence on a hidden renderer animation frame. Existing stale-document cancellation remains intact.

Checks: TypeScript passed; two generated native restore-policy cases passed; five injected browser presentation cases passed using bundled Chromium headless, including suspended animation frames and close/replacement cancellation. System Chrome startup stalled and that owned test attempt was stopped. Formatting/lint delegated to Copilot H01; not run.

These checks support the correction but do not reproduce installed AppKit window ordering. Manual acceptance: open Settings and Library, trigger Capture once, confirm fresh Edit appears without another shortcut; check Cancel and immediate upload. Version remains 1.6.3. No live capture, bundle, commit or push. Historical MVP remains 100% → 100%.
