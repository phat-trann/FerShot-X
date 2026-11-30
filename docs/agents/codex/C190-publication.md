# C190 — authorized 1.6.1 publication

The user accepts C189 and requests commit/push. Release 1.6.1 includes its PNG reuse, Local/FTP thumbnail and draft optimizations, direct RGBA scrolling preparation, playback lifecycle protection and updater snapshot correction.

Verified all 21 C189 snapshots before release preparation. Production source remains unchanged. The updater regression now derives a distinct candidate version from the current product version so a version bump cannot confuse Current and Available labels. Metadata and README are synchronized; release notes added.

Release checks passed: TypeScript including unused symbols, 21 focused unit tests, 67 Python tooling tests, version synchronization and automatic release eligibility. C189's 759 generated/injected cases and native release compilation are prior evidence. Dependencies, signing/updater configuration and workflow are unchanged. Formatting/lint delegated to Copilot H01, not run.

Normal main commit/push is authorized. CI publication runs asynchronously. Installed macOS acceptance remains separate. Historical MVP stays 100% → 100%.
