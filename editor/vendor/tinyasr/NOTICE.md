# TinyASR runtime (vendored)

Speech recognition runtime for in-browser, offline voice typing.

- Project: TinyASR by Telegram — https://github.com/dkaraush/tinyasr
- Pinned commit: `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`
- Models: https://huggingface.co/TelegramMessenger/TinyASR (pinned revision in `js/tinyasr/config.js`)
- License: Apache-2.0 (see `LICENSE` here). Models trained mainly on YODAS v3
  (CC BY 3.0); voice-activity detection is Silero VAD (MIT).

| File | Source path in the repo | Purpose |
|------|-------------------------|---------|
| `tinyasr.wasm` | `web/tinyasr.wasm` | WebAssembly runtime (SIMD128) |
| `tinyasr-relaxed.wasm` | `web/tinyasr-relaxed.wasm` | Same, faster where the browser has relaxed SIMD |
| `silero_vad.onnx.gz` | `models/silero_vad.onnx.gz` | Voice-activity detection |
| `tinypar.tpar.gz` | `models/tinypar.tpar.gz` | Paragraph splitting for long text |

The ~30 MB language models are **not** committed (Cloudflare Pages caps a file at
25 MiB). The browser downloads them once on first use, checks their SHA-256 and
keeps them in Cache Storage. See `js/tinyasr/config.js`.

To update: bump the commit above, re-download these four files, update the
revision and hashes in `js/tinyasr/config.js`.
