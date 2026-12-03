# Interface system

Apply the macOS design adapter in [MACOS.md](MACOS.md). Installed native behavior still needs manual checks.

## Windows

- Every window opens centered on the work area of the display under the pointer. Library opens at 75% of that area, Video Edit at 80%, Image Edit sizes to the image, and Settings is fixed at 532×637.
- Settings → General → Window layout switches between Separate windows (the original three-window arrangement) and Single window (Library/Edit tabs with an in-window Settings panel). Separate is the migration default; only the mode persists across app restarts.
- Single window chrome is one 30px drag row: plain "FerShot X" title, centered Library/Edit segmented tabs (no track background; only the active view sits on a raised #4A4B51 pill with white text; icons follow the text color; hover brightens inactive text slightly to the secondary text color) and a 24px Settings icon beside the version. Returning to an empty Edit tab reopens the last closed Local image or video, unless it was deleted meanwhile. An inactive Library defers change-driven refreshes until its tab returns. Single window has no Library sidebar footer; the selection bar is the sidebar's bottom row at the same height as the preview metadata footer.
- Library sidebar top row: Local/FTP tabs plus an outline icon button "Upload Images to FTP" (ImageUp). Success switches to the FTP tab without a banner; only skipped files or failures show a message.
- Settings → CLI (SquareTerminal tab between Advanced and Updates): "Allow command-line uploads" checkbox (default off), an Install/Reinstall Command action, and selectable monospace guide blocks for usage and an AI-agent instruction.
- FTP rows uploaded with `fershot upload` (source id `cli-…`) show a SquareTerminal icon in the accent color (#257EFE), the same size as the gray cloud icon it replaces, with no background or text badge (screen readers get "Uploaded from the command line"); other rows are unchanged.
- A hidden window is never revealed on the wrong view: captures and Library→Edit opens select Edit before the window appears; Settings and native Library destinations appear only after their content renders (bounded 1 s fallback), in both layouts. The separate Library webview is created on first use, so Single window never loads it.
- Zoom popover: Fit (above the track, pointing down) and 100% (below, pointing up) are centered exactly on their values on the 1–800% slider. They are neutral at rest; only the one matching the current zoom gets the accent fill.
- Revealed windows start transparent and become opaque after their renderer paints a fresh frame (300 ms fallback), so WebKit's stale frame from the hidden window never flashes.
- In Separate, only Edit or Library is visible at a time; Settings is independent. In Single, the shared window opens centered at 80% of the work area, independent of image/video dimensions; changing tabs or opening the Settings panel keeps the frame. Switching back restores the most recent Edit geometry.
- Inactive panes stay mounted to preserve image/video edits and undo history; they cannot handle document shortcuts or retain a visible Live Text overlay. Video playback pauses when leaving a pane or opening Settings.
- Close hides the window; closing Edit also flushes/closes its document and releases video ownership, while tab changes keep the document mounted. Command-Q quits. In Single, Command-W while Settings is open closes that panel after flushing valid settings.

## Components

- All controls come from `src/components/ui` (shadcn/Radix Button, Switch, Toggle, Tabs, AlertDialog; shared Input, NativeSelect, Slider, Checkbox, Radio, Progress). Native button/input/select/textarea/progress tags exist only inside that library; layout, labels, images and canvases stay ordinary HTML.
- Tokens live in `src/styles/tokens.css`, applied by `src/styles/design-system.css`; component details in `components/ui/controls.css`. Window styles consume tokens and never add another control scale.

## Tokens

| Property | Value |
| --- | --- |
| UI font (`--font-ui`) | `system-ui, -apple-system, BlinkMacSystemFont, sans-serif` |
| Body / label / caption / heading | 14 / 14 / 12 / 16px |
| Body / control / heading weight | 400 / 500 / 600 |
| Body line height | 1.5 |
| Control height / radius / padding | 32 / 12 / 12px |
| Field gap / form gap | 8 / 16px |
| Panel radius / padding | 20 / 20px |
| Spacing scale | 4, 8, 12, 16, 24, 32px |
| Base / elevated | #232427 / #303136 |
| Accent / selected | #257EFE / #0F1216 |
| Primary / secondary text | #FFFFFF / #DEDEDF |
| Selected border | 0.5px, white at 14% |

UI font tokens never change annotation fonts or exported pixels.

## Surfaces

- Window bodies, headers, Settings navigation and Library sidebar share opaque #232427; material tokens alias it (no alpha tints).
- Raised popovers/context panels use #303136; inputs and selected controls use #0F1216.
- Preserve semantic status colors, actual image pixels and transparency checkerboards.

## Buttons and states

- Button needs an explicit leading Lucide icon (`icon={Save}`) or an existing leading icon child; never infer variant/icon from text.
- Framed actions (Settings, Library): 32px, 12px radius, 8px icon/text gap, fine border and real background. `default`/`link` blue with white content; `success` green, `warning` amber, `destructive` red as tinted surface/border; `secondary`/`outline`/`ghost` neutral raised gray with white content.
- Hover brightens the surface and keeps the semantic border color; no accent hover borders on ordinary actions. Enabled opacity 1, disabled .45.
- `plain` is for custom geometry only (canvas handles, Library rows, status strip). Dialog actions reuse Button through Radix Slot.
- Keyboard focus is subtle brightness only, no focus rings. Respect reduced motion.
- ToolHint composes child refs/handlers and keeps existing aria-describedby and shortcut text.

## Forms

- Use Input, NativeSelect, Slider, Radio; CheckboxField for control-first options (checkbox before its linked label); SwitchField for labelled switches (label first, switch last); Checkbox for item inclusion. Never reverse order with CSS.
- FieldGroup/FieldLabel/FieldDescription provide layout; FTP/HTTP labels use FieldLabel. Keep native constraint validation.
- Use `--field-gap`, `--form-gap`, `--control-gap`, `--space-*` rather than ad hoc margins.
- Keep pill switches, circular radio/slider thumbs and small canvas handles; form rounding never changes canvas hit targets.

## Settings

- Layout rules live in `PreferencesWindow.css`; shared styles must not add group margins or reverse control order.
- Navigation: centered 72px tabs, 25.92px icons, labels at 88% of caption size, compact header, 12px navigation top inset, 24px content top inset.
- Content: centered 420px column; rows `minmax(0,1fr) 50%` with right-aligned labels and controls starting at the center line. Local 12px UI/label text, 11px supporting text. Rows gap `--settings-row-gap: 6px`, sections `--settings-section-gap: 12px`. Controls stay 32px; contained scrolling.
- Groups: no card padding, no legend; keep native fieldsets with aria-label. Each section has a left-aligned heading followed by a thin divider line. Save destination and FTP publishing are always visible (no details/summary).
- No static explanatory copy, routine saved/cleared notices, Done button or footer. Errors appear in content; keep actionable errors and updater feedback.
- Folder Choose/Reset are labelled icon-only buttons beside the read-only folder field. Startup retry, update check and Open Logs Folder are bare 24px Lucide icons after their text; retry sits outside the label so it never toggles the checkbox. Logs: one retention row with input, "days" and the folder icon.
- JPEG quality is disabled and dimmed unless JPEG is the save format. Port is a 96px numeric field. HTTPS preview authentication shows the icon-only loading state until its values load.

### Autosave

- All Settings fields (General/Advanced, FTP/HTTP credentials, export name, scroll speed, log retention) persist automatically through existing IPC; no Save buttons.
- Coalesce edits for 300ms, serialize writes, keep the latest pending snapshot and never overwrite newer input with an older acknowledgement. No save on initial load.
- Invalid edits stay visible and cancel pending valid snapshots; failures stay retryable. Flush on blur/unmount.
- Folder dialogs and updater actions remain explicit.

### Hotkeys

- Sections Screenshots, Recording and App (no separate Hotkeys heading); native action IDs and `SHORTCUT_ROWS` order unchanged.
- Borderless rows, right-aligned labels, 160×28px capsules showing macOS modifier glyphs. Unassigned capsules show a quiet dash with dashed border; hover/focus reveals "Record Shortcut", which is also the accessible text. An inline circled × clears that row.
- Recording or clearing applies immediately through the atomic native command; other assignments are preserved, pending requests disable editing, failures keep confirmed values.
- Escape, unmodified Tab and focus loss cancel recording; ignore repeat/composition. Use physical Key/Digit codes so Shift/Option chords resolve correctly.
- No Install/Remove footer; Reset Shortcuts appears only when native state reports a fault.

### Updates

- Shows the app icon, Current version with an adjacent icon-only check button (spinner while checking, green check when current, no up-to-date text), and New version with an inline install icon only when the updater reports one.
- Install is user-triggered only and holds one busy lock across download, draft flush, native operation/FTP guard, install and restart. Automatic checks and notifications never install.
- Busy failures retry without re-downloading verified bytes; install failure needs a fresh check; restart failure allows restart-only retry.
- No Test Notification in Settings; background update notifications stay.

## Library

- Selected rows use accent tint (blue 20%, border 45%), not #0F1216.
- Row dates are compact (Today / Yesterday / day month, time); full timestamp in the row tooltip and metadata footer.
- Remove history is a neutral outline action; only remote deletion is red.
- The metadata line is reserved before and after image decoding so the header never shifts.

## Edit

- Image workspace fills all space below the toolbar: no inset frame, padding or fixed aspect ratio. Keep image proportions, small-image 100% opening scale, Fit to available size. Property popovers float and never shrink the workspace; Crop uses the same area.
- Tool controls (toolbar, overflow/add-image menus, crop/resize actions): transparent background and border at rest, elevated surface and fine border on hover without layout shift, selected tools/presets use accent ink without fill.
- Toolbar groups separated by 1px hairline dividers: output | Select | Rectangle, Ellipse, Line, Arrow, Pen | Text, Counter, Highlight | Spotlight, Magnifier, Blur | Undo, Redo, Delete.
- Status cells show one value line; Pointer Color (Tab), Image Size and Zoom labels live in tool hints. The pointer-color indicator stays circular.
- Editable color inputs are full-bleed 32×32px squares, no padding, border or rounding.
- Zoom popover: keep the Fit marker aligned to its slider percentage and offer a 100% action beside it.
- The selection Transformer is not padded (padding moves anchors off element bounds and changes hit targets).
- Resize popover: text-only 25/33/50% and 1×/2×/4× presets, 24px controls, proportional dimension fields, one blue Resize action, warning "Can't be undone". No Crop Region, Cancel or close icon; Escape/outside click dismisses without applying. This is the allowed exception to leading icons and 32px geometry.
- Edit opens on the work area of the display under the pointer.

## Video timeline controls

- Timeline/transport icons use `ui-editor-icon-button`: transparent rest, neutral ink, fine framed hover, accent pressed ink, standard disabled opacity, brightness-only focus. Default glyph 16px, 1.75 stroke.
- Layer gutter uses 22px targets and 11px glyphs, icon-only (no repeated layer names); accessible names stay on actions and groups. Clip text, selection and trim handles stay specialized.
