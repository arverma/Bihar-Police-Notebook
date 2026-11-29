# Editor shell

The editor UI is a fixed app chrome around the A4 page preview. Markup lives in `editor/index.html`; layout tokens and shell CSS are in `editor/css/tokens.css`, `layout-shell.css`, `header-responsive.css`.

## Layout blocks

```mermaid
flowchart TB
  body[body.app-shell]
  header[Fixed_header]
  appBody[app-body]
  sidebar[History_sidebar]
  main[main.main-content]
  stage[editor-stage]

  body --> header
  body --> appBody
  appBody --> sidebar
  appBody --> main
  main --> stage
```

| Region | Responsibility |
|--------|----------------|
| Header | History toggle, brand, document name, the format toolbar (centre pill, with the dictation mic at its right end), PDF (Hindi Typing toggle on wider screens). On the mobile layout (<1024px) the toolbar leaves the header: it docks flush above the on-screen keyboard and appears only while the user is in the document editor (see below) |
| History sidebar | Top (fixed): one row with the **Diary ▾ / Letter** switcher on the left and the **New diary / New letter** button beside it (it follows the switcher), then a full-width search box. Middle (scrolls): documents grouped by day, each row a name, time and a **…** menu (**Move to Trash**, then **Download Word**). Footer: backup status in words ("Back up to Drive", "Backing up…", "Backed up", "N not backed up", "Backup failed · retry"; opens the sync menu) and **Trash** with a count |
| `main-content` | Desktop vertical scrollport; padding for fixed header |
| `editor-stage` | Page preview; on mobile also the scroll / pinch viewport |

Orchestration: `editor/js/main.js` (sidebar toggle, template switch, autosave hooks, chrome height).

## History behavior

- Opens/closes only via the panel button (or Ctrl/Cmd+H / B) — not by outside click.
- On the desktop layout (≥1024px), opening History nudges the workspace slightly; on smaller screens it is an overlay drawer.
- Documents are grouped by **date created**; older day groups start collapsed. Each row shows last-updated time.
- Each row's **…** button is always visible (never hover-only), so touch and keyboard users can reach it. It opens one shared menu ([`popmenu.js`](../../editor/js/popmenu.js): arrow keys, Esc returns focus, outside press closes). Word export: [Word export](word-export.md).
- A row shows a cloud badge only when it needs attention (pending or failed backup); a fully backed-up list carries none, because the footer already says "Backed up".
- Using the row menu, the Trash dialog or the Undo toast does not collapse the panel, even though they sit outside the `<aside>`.
- The Drive button keeps the same chrome as its neighbours; the sync state is a corner dot (red = not connected / error, blue = syncing, green = connected) plus the button's title and label.
- Drive backup menu (sidebar): **Sync all** (pull + push), **Sync new** (push pending only), **Disconnect**.

## Scroll ownership

```mermaid
flowchart LR
  subgraph desktop [Desktop]
    mainD[main-content_scrolls]
  end
  subgraph mobile [Mobile_lt_1024px]
    stageM[editor-stage_scrolls]
  end
```

- **Desktop:** `.editor-stage` stays `overflow: visible` so wheel events reach `.main-content`.
- **Mobile:** `.main-content` is `overflow: hidden`; `#editorStage` scrolls (and handles pinch).

See: [Desktop vs mobile](../desktop-vs-mobile.md), [Page preview](page-preview.md).

## Phone formatting bar

On the mobile layout (<1024px) the format toolbar is a `position: fixed` bar ([`keyboard-dock.js`](../../editor/js/editor/keyboard-dock.js), styles in `header-responsive.css`):

- **Placement:** `bottom` is the gap between the layout viewport and the `visualViewport` (`keyboardInset`), i.e. the keyboard's height, so the bar sits directly above it on iOS (which pans rather than resizes) and Android alike. It follows `visualViewport` resize/scroll.
- **When it shows:** only after a tap or key press, while the document editor root (`.bp-doc`) or the bar itself has focus. Diary header fields (FIR, date…) live inside that root but are not formattable, so they do not raise it; neither does the programmatic focus on load or for a new document.
- **Keys:** The same look as the desktop pill: white bar, navy icons, transparent 40px buttons and thin group rules, with a rounded top edge. Centred when they fit; the row scrolls sideways when they do not (narrow phones), with an edge shadow showing there is more. Mousedown on the bar is prevented (`toolbar.js`), so a tap never takes focus from the editor.
- On desktop (≥1024px) nothing changes: the pill stays in the header.


## Icons

Icons are local, not a font or CDN. Markup stays `<i class="fas fa-name" aria-hidden="true"></i>`; [`css/icons.css`](../../editor/css/icons.css) draws each name as a Lucide-style SVG (24px grid, 2px stroke) used as a CSS mask over `currentColor`. They follow the text colour and `font-size`, add no network request and work offline. To add one, add a `.fa-<name>` rule there; `js/icons.test.js` fails if the HTML or JS uses a name with no rule. Icons are decorative, so the button carries the `aria-label` / `title`.

## Layout stability (CLS)

Anything the page cannot size until a file arrives — or until JavaScript runs — pushes the rest of the page around when it lands. Three boxes are reserved up front, and one deliberately is not:

- **The header, and the format toolbar inside it.** `#formatToolbar` ships with `hidden` and [`toolbar.js`](../../editor/js/editor/toolbar.js) clears it once the commands are wired. On the desktop layout it is a flex item in the header row, so collapsing it to `display: none` meanwhile made the header 20px shorter and let the brand and PDF button spread across the middle — then everything snapped back on mount, moving the whole app body and resizing `.editor-stage`. That measured **CLS 0.24 at 1280px and 0.31 at 1024px**, against a 0.1 "good" budget, on every desktop-width visit. Two things keep it still: `css/editor.css` reserves the toolbar's box with `visibility: hidden` instead of collapsing it, and `--layout-header-h` in `css/tokens.css` states the header's *real* height (77px desktop, 57px mobile) so `--chrome-top` is right before main.js measures anything. `tests/header-reserve.spec.js` pins both at four widths either side of the 1024px breakpoint. The mobile layout was never affected: there the toolbar is `position: fixed` above the keyboard and takes no header space.

- **Web fonts.** Roboto and Noto Sans Devanagari come from Google Fonts, render-blocking and on a third origin. The pages preconnect to `fonts.googleapis.com` and `fonts.gstatic.com` and make one combined request rather than one per family, which is what keeps the pre-paint window short. `css/fonts.test.js` pins all three, plus the weights.

  There is deliberately **no** metric-matched `@font-face` stand-in. One was tried and reverted, for two measured reasons. First, a stand-in declared without a `font-weight` descriptor only covers weight 400, and the browser then synthesizes bold from that single face rather than falling through to a real system bold — measured at 794.7px against the real 855.9px for the same string, a 7.7% width error that reflows when the web font lands. 37 of the 40 `font-weight` declarations in this app are 500, 600 or 700, so a 400-only stand-in degrades almost all of the styled text. Second, even done per weight, the whole font swap was only worth about 0.0025 CLS on the text-heaviest page, and Devanagari already falls back per glyph to the best font the device has (Noto on Android, Kohinoor on iOS). Forcing those to Noto's metrics moved the text 183px rather than the 25px of leaving them alone.

- **The header logo.** `images/bihar-police-logo.svg` is 250 × 292.83, and the stylesheet renders it at `height: 28px; width: auto` — so the `width`/`height` attributes, and a matching `aspect-ratio`, have to state that ratio or the header row re-flows by ~4px when the SVG lands. `css/layout-stability.test.js` keeps the three in step.
- **Pictures in a document.** An image node stores its natural pixel size (`w` / `h`, written by `prepareImage`) alongside its percentage width, and the node view puts them on the `<img>` as `width`/`height` before the data URL decodes. Without them a picture lays out at zero height and grows into place as the document opens. Documents written before this keep working: the ratio is measured on `load` as it always was.

All figures measured in Chrome against the deployed site.
