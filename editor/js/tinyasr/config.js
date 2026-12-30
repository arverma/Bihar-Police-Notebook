/**
 * TinyASR (Telegram, Apache-2.0) — offline speech recognition in WebAssembly.
 * Pinned assets; see vendor/tinyasr/NOTICE.md for how to update.
 */

/** Hugging Face revision the model URLs are pinned to (immutable). */
export const MODEL_REVISION = '0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239';
/** TinyASR git commit the WASM runtime and the mirror URLs are pinned to. */
export const RUNTIME_COMMIT = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';

/** Bump to invalidate every cached model (e.g. after a bad release). */
export const CACHE_NAME = 'bpnt-tinyasr-v1';

export const VENDOR_BASE = new URL('../../vendor/tinyasr/', import.meta.url).href;

const hf = (file) =>
    `https://huggingface.co/TelegramMessenger/TinyASR/resolve/${MODEL_REVISION}/models/${file}`;
const gh = (file) =>
    `https://raw.githubusercontent.com/dkaraush/tinyasr/${RUNTIME_COMMIT}/models/${file}`;

/**
 * Public base URL of our own model bucket (Cloudflare R2), no trailing slash, e.g.
 * 'https://models.example.com'. Leave empty to use only the Hugging Face / GitHub
 * mirrors. Files live at `<base>/tinyasr/<MODEL_REVISION>/<file>`; upload them with
 * scripts/upload-tinyasr-model.sh. The bucket must allow GET from the app's origin (CORS).
 */
export const MODEL_CDN_BASE = 'https://pub-522c9b84dac6423ab9644075f416f2af.r2.dev';

const cdn = (file) => (MODEL_CDN_BASE ? `${MODEL_CDN_BASE}/tinyasr/${MODEL_REVISION}/${file}` : null);

/**
 * The Hindi model (Hindi + Marathi + Urdu share it; we only use Hindi). Dictation is
 * Hindi-only. `sha256` is of the *decompressed* model, so it holds whichever mirror
 * served the (differently gzipped) file. Mirrors are tried in order.
 */
export const MODEL_PACK = Object.freeze({
    id: 'hi-mr-ur',
    code: 'hi',
    label: 'हिंदी',
    file: 'hi-mr-ur.tzf.gz',
    bytes: 31845582,
    sha256: '8b936c34c4aa1857425c016e5e304db87419129d3509835fd539ade5ddd4a133',
    urls: [cdn('hi-mr-ur.tzf.gz'), hf('hi-mr-ur.tzf.gz'), gh('hi-mr-ur.tzf.gz')].filter(Boolean),
});

/** Small runtime files shipped with the app. */
export const RUNTIME_FILES = Object.freeze({
    wasm: `${VENDOR_BASE}tinyasr.wasm`,
    wasmRelaxed: `${VENDOR_BASE}tinyasr-relaxed.wasm`,
    vad: `${VENDOR_BASE}silero_vad.onnx.gz`,
    para: `${VENDOR_BASE}tinypar.tpar.gz`,
});
