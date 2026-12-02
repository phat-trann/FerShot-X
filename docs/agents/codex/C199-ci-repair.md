# C199 — 1.6.5 CI regression repair and 1.6.6 publication

GitHub run 46795127669 failed in Verify version and fast regressions, before packaging. Local full-suite reproduction showed one failure among 473 cases: the clipboard boundary assertion expected renderer_ipc, while the intended diagnostic context now emits native_dispatch.

Updated that assertion while retaining exact clipboard request count and structured native-error verification. No runtime, signing or workflow code changed. Product metadata and release notes are synchronized to 1.6.6, which carries the unpublished 1.6.5 improvements.

Validation passed: all 473 unit cases across 118 files; TypeScript; 67 Python tooling cases; eight Node release-gate cases; 13 scroll-core cases; version consistency and main release eligibility. Formatting/lint delegated to Copilot H01; not run.

Normal main push is authorized as the release repair; confirmation is reported separately without waiting for CI. Installed Edit acceptance and earlier runtime risks remain open. Historical MVP: 100% → 100%.
