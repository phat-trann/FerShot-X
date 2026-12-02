# C202 — authorized 1.6.7 publication

The user requests pushing C200/C201. Accepted implementation/report hashes match; source behavior is unchanged during release preparation. Version metadata and release notes are synchronized to 1.6.7.

This candidate corrects incompatible Retina cursor/monitor coordinate spaces, defers startup geometry failure and removes false visible sizing errors after successful Edit fallback while retaining diagnostics and genuine show failures.

Release checks passed: 67 Python tooling cases, eight Node release-gate cases, one injected updater case, version consistency and main release eligibility. Accepted evidence remains TypeScript, all 473 unit cases, 14 generated native cases and seven injected Edit presentation cases. Formatting/lint delegated to Copilot H01; not run.

Normal main push is authorized; its confirmation is reported separately without waiting for CI. Signing/updater configuration, media and permissions are unchanged. Installed startup/Retina/Edit acceptance and existing runtime risks remain pending. Historical MVP: 100% → 100%.
