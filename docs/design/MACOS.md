# macOS design application

FerShot X uses [ceorkm/macos-design-skill](https://github.com/ceorkm/macos-design-skill), pinned at `8f528a2364f996cd42f02a10b1b27198a74ca2a3` and installed unmodified in [.agents/skills/macos-design](../../.agents/skills/macos-design/SKILL.md). See [provenance and byte hashes](../third-party/macos-design-skill.json); the upstream README declares MIT (no separate license file). Update only by pinning a new commit and refreshing the manifest.

Read this file and [INTERFACE.md](INTERFACE.md) before the skill's references. User requirements and AGENTS.md override upstream defaults. Tokens live in `src/styles/tokens.css`, materials in `src/styles/macos.css`, controls in `components/ui`.

## Applied principles

- **Chrome:** real macOS traffic lights and Tauri overlay title bars (never imitation dots); shared left-aligned title/version spacing; compact 30px title drag region. Only the active window shows the title glyph; inactive windows keep its layout box (visibility hidden) and soften chrome without dimming documents.
- **Materials:** bounded blur/saturation on chrome, sidebar and popovers only, with layered popup/dialog shadows and opaque fallbacks. Never blur the canvas or body text. These are renderer materials, not native desktop vibrancy. Materials create stacking contexts: keep Edit chrome above the workspace so popups stay clickable, without disabling pointer events or changing canvas geometry.
- **Content first:** Library shows a row list (25% width) and one preview. Empty collections hide irrelevant Edit/selection actions and offer a real Settings action; initial loading looks different from empty.
- **Feedback:** immediate tooltips with shortcut hints (snapped to device pixels, no transformed text), real busy/disabled states, subtle row transitions and drop-zone feedback. Region tools take keyboard focus on entry so Escape cancels immediately.
- **Loading:** icon-only spinner; descriptive text stays in an `sr-only` span inside `role=status` (never display:none). Spinner respects reduced motion.
- **Accessibility:** Radix form/dialog semantics, linked labels, real disabled controls, semantic status colors, non-ring keyboard focus. Reduced motion stops decorative animation; reduced transparency/high contrast use solid materials.

## Project decisions

- Keep the exact system font stack, 14px body, 32px controls, 12px control radius and 20px panels (not upstream 13px/6px).
- Fixed dark appearance and blue accent; no automatic light mode, system accent or language selector.
- Settings/Library controls are framed with real backgrounds; Edit tools are transparent at rest (see INTERFACE.md). No fieldset frames or legends. Hotkey capsules keep 28px geometry.
- No fake optimistic success: hotkeys, FTP upload/deletion, Save and Copy report real completion or failure. No upload-success banners.
- No no-op buttons or fake appearance controls. Search, onboarding, extra sidebars, new drag/export modes and share sheets are product changes, not design additions.
- Avoid `transition: all`, document scaling effects, animated canvas geometry and route animations that could reveal stale captures. Keep lazy window loading and thumbnail/draft caching.

## Windows

- Edit, Library and Settings open and reopen centered in the work area of the display under the pointer, including previously moved windows. Startup geometry and Edit sizing use the same monitor resolver and the actual physical outer size across scale changes.
- Native close/quit behavior and capture/output flows are unchanged.

## Library actions

- The selection toolbar owns Copy/Delete (Local) and Copy links/Remove history/Delete (FTP); do not duplicate them in the preview. Edit, Refresh and Retry upload stay near their context.
- Remove history changes only local FTP history; remote deletion requires explicit confirmation.
- Active uploads block history removal and remote deletion; partial failures keep remaining items selected for retry.

Native appearance, capture, multi-display placement and dragging need manual checks on an installed app.
