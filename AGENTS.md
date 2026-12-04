# Agent instructions

FerShot X is a macOS menu-bar screenshot, recording and upload app: Tauri 2 + Rust backend, React/TypeScript/Vite frontend. Window entry points: Library (`/`), Edit (`?editor`), Settings (`?preferences`). Version 2.0 supports Separate windows or a Unified main window with Library/Edit tabs and a Settings panel. User guide: [README.md](README.md); setup and checks: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

Reply to the user in their language; write code, comments and Markdown in English. Prefix shell commands with `rtk` (`rtk proxy` for exact output).

## Publication

- Do not commit or push until the user accepts the change. Then commit normally to `main`; never force-push or create tags by hand.
- If a release build fails, diagnose its exact failing step, fix it and push the repair using the same product version. Do not automatically bump a version to retry a failed build. A release-pipeline change can retry an unpublished version; published releases and immutable tags must remain intact. Ask the user before any version change needed to resolve a release-gate conflict.
- `package.json` is the canonical version. Run `npm run version:sync` after a bump and `npm run version:check` before release. Add notes in `docs/releases/<version>.md`.
- Pushing a higher version to `main` triggers the signed Apple Silicon release workflow. Report the push; do not wait for CI.
- Preserve the signing identity, updater public key, historical releases, credentials and user media. Never read private keys or change the local keychain.

## Safety in automated checks

- Never perform real screen capture, recording, OCR, clipboard, FTP/HTTP, notification, keychain, permission or update-install actions. Use injected IPC (`tests/e2e/helpers/v1-ipc.ts`) and generated images/media.
- Do not run Tauri bundling or local signing unless the user asks. `cargo test`, `cargo clippy` and Vite dev are fine.
- Installed-app behavior (capture, windows, gestures, updater) still needs the user's manual check; never claim it from injected tests.

## Code rules

- Native code is Rust; Apple frameworks via `objc2` bindings. The only Swift is the VisionKit Live Text bridge in `src-tauri/live-text`.
- Do not upgrade dependencies or the minimum macOS version unless asked.
- Preserve `WindowShell` retained editor state across tabs/modes. Inactive panes must not handle document shortcuts, play video or show native Live Text. Library commands on `main` require Unified mode; captures remain main-only.
- UI controls come from `src/components/ui`; tokens live in `src/styles/tokens.css`. Follow [docs/design/INTERFACE.md](docs/design/INTERFACE.md), [MACOS.md](docs/design/MACOS.md) and [VIDEO.md](docs/design/VIDEO.md). Fixed dark theme, accent `#257EFE`.
- Diagnostics are error-only, bounded and enum-only: never log payloads, messages, image/text content, URLs, paths or credentials (see [docs/DIAGNOSTICS.md](docs/DIAGNOSTICS.md)). A new Tauri command needs an entry in `src/platform/diagnostic-operations.json`.
- No fake success: saves, uploads, deletions and shortcut changes report real completion or failure. Remote FTP deletion always asks for confirmation.
- Never delete originals, drafts or credentials to make a feature work; keep Local drafts editable and FTP job destinations frozen at enqueue.

## Checks

Use Node 26 (`source ~/.nvm/nvm.sh && nvm use 26`).

```bash
npm run typecheck
npm run test:unit
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

Report failing tests honestly, separating pre-existing failures from new ones.

## Known open risks

- Quit saves the open draft and Settings within a 2 s bound (R05); a slower save can still be cut off.
- R06 (curl on Quit) and R07 (timestamp name reuse) were fixed in 2.1.0; keep their regression tests.
