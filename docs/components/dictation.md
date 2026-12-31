# Voice dictation (बोलकर लिखें)

In-app microphone for the desktop layout, at the right end of the format toolbar in the top bar. On the mobile layout (**<1024px**, tablets included) it is hidden — use the keyboard’s microphone instead.

Modules: `editor/js/dictation.js` (browser Web Speech engine + spoken-punctuation helpers), `editor/js/tinyasr/` (offline TinyASR engine), `dictation-ui.js` (toolbar mic / sheets; picks the engine).

## Engines

| Engine | Used when | Audio |
|--------|-----------|-------|
| **TinyASR** (`js/tinyasr/engine.js`) | Browser has WebAssembly SIMD, AudioWorklet and `DecompressionStream` (verified in Chromium; Firefox and Safari should qualify but are untested) | Never leaves the device |
| Web Speech (`js/dictation.js`) | Fallback; or force it with `localStorage["bpnt.dictation.engine"] = "browser"` | Browser's recogniser (Google's service in Chrome unless an on-device pack exists) |

Both expose the same contract (`start / pause / resume / stop / toggle`, `onStatus / onInterim / onFinal / …`), so `dictation-ui.js` drives either.

### TinyASR: how it behaves

- **Hindi only.** There is no English dictation and no language switch (the model pack `hi-mr-ur` also knows Marathi and Urdu; we only use Hindi).
- **First use:** the mic click shows a sheet ("Downloading voice model · one time only") with a real progress bar (~32 MB).
- **Downloaded once, kept for good:** the verified model (SHA-256 of the decompressed bytes, so any mirror works) is stored in Cache Storage (`bpnt-tinyasr-v1`) and we ask for persistent storage. Later visits and tabs reuse it with no network; it is only gone if the user clears site data. Bump `CACHE_NAME` in `js/tinyasr/config.js` to invalidate everyone.
- **Where the model comes from:** our own Cloudflare R2 bucket first (`MODEL_CDN_BASE` in `js/tinyasr/config.js`; empty = skipped), then Hugging Face at a pinned revision, then a pinned GitHub raw URL. It is not committed here (Cloudflare Pages rejects files over 25 MiB). The small runtime (`vendor/tinyasr/`: WASM, VAD, paragraph model) ships with the app. R2 setup: create a bucket, apply `scripts/r2-cors.json`, expose it on a public domain, run `scripts/upload-tinyasr-model.sh <bucket>`, then set `MODEL_CDN_BASE`. Cost: R2's free tier (10 GB, 10 M reads/month, no egress fees) covers this many times over.
- **Live text:** words being spoken stream into the floating bubble and get corrected as the model hears more context; each finished sentence is inserted into the document once (`commit` events). The end-of-session paragraph re-split (`replace`) is ignored on purpose, so text the user already edited is never rewritten.
- **Hindi punctuation:** the model ends sentences with `.`; `hindiPunctuation()` turns a full stop that follows Devanagari into `।`.
- **Memory:** the recogniser (~150 MB) lives in a Web Worker and is released 5 minutes after dictation stops.
- **Single thread:** threaded WASM needs COOP/COEP headers, which we do not send.

## Shortcut

**Option ⌥** (Mac) · **Alt** (Windows/Linux), pressed on its own — the same one-key idea as Wispr Flow. Logic in `js/dictation-shortcut.js`:

- **Hold** it ≥ 250 ms, speak, release → push-to-talk.
- **Double-tap** it (two taps within 400 ms) → hands-free; press it once more or Esc to stop.
- A single quick tap does nothing, so Alt's normal menu behaviour is unaffected.
- Pressing any other key while it is down (Option+letter accents, Alt+Tab, Alt+Arrow) or adding Ctrl/⌘/Shift cancels the trigger.
- Ctrl/⌘+Shift+D still toggles.

A web page cannot see the Fn key (Wispr Flow's Mac default) or a bare Ctrl+Win, so Option/Alt is the closest single key. The keyup of Alt is `preventDefault`ed so Windows/Linux browsers do not focus their menu bar.

## Flow

```mermaid
flowchart TD
  tap[Mic_or_Ctrl_Shift_D]
  onboard[First_run_permission_sheets]
  start[Start_engine]
  device{Web_Speech_only_On_device_pack}
  listen[Listening_insert_text]
  ask[Ask_before_cloud]
  cloud[Online_recognition]

  tap --> onboard
  onboard --> start
  start --> device
  device -->|available| listen
  device -->|missing| ask
  ask -->|allow| cloud
  cloud --> listen
  ask -->|deny| stop[Stay_idle]
```

## Behavior notes (Web Speech fallback)

- Prefers **on-device** recognition in Chrome when the language pack is installed.
- Cloud path asks for consent first; the app does not store audio.
- The mic sits in the toolbar (language chip, mic, and a stop button while a session is active); Esc ends an active session (desktop).
- Mobile: `syncFabVisibility()` keeps the control hidden and stop the engine on resize into mobile.

See: [Typing](typing.md), [Desktop vs mobile](../desktop-vs-mobile.md).
