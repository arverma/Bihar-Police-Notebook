/**
 * Download-once model storage.
 *
 * A model pack is fetched on first use, verified (SHA-256 of the decompressed
 * bytes), then kept in Cache Storage so every later visit — and every other
 * tab — reuses it with no network. The browser keeps it until the user clears
 * site data (we also ask for persistent storage so it is not evicted under disk
 * pressure).
 */

import { CACHE_NAME, RUNTIME_COMMIT } from './config.js';

/** Cache keys are synthetic URLs, so a model survives a change of mirror. */
const cacheKey = (pack) => new Request(`https://models.bpnt.invalid/tinyasr/${pack.id}/${pack.sha256}`);

/** @param {ArrayBuffer} buf */
export async function sha256Hex(buf) {
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Decompress gzip bytes; anything that is not gzip passes through (a mirror or
 * proxy may already have unpacked it via Content-Encoding).
 * @param {ArrayBuffer} buf
 * @returns {Promise<ArrayBuffer>}
 */
export async function gunzip(buf) {
    const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
    if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).arrayBuffer();
}

function hasCacheStorage() {
    return typeof caches !== 'undefined' && typeof caches.open === 'function';
}

/** Ask the browser not to evict our storage. Best effort, never throws. */
export async function requestPersistence() {
    try {
        if (navigator.storage?.persist && !(await navigator.storage.persisted?.())) {
            await navigator.storage.persist();
        }
    } catch {
        /* unsupported or denied — the cache still works, it is just evictable */
    }
}

/** @param {{id: string, sha256: string}} pack */
export async function isModelCached(pack) {
    if (!hasCacheStorage()) return false;
    try {
        const cache = await caches.open(CACHE_NAME);
        return Boolean(await cache.match(cacheKey(pack)));
    } catch {
        return false;
    }
}

/**
 * Remove a model (frees disk, or recovers from a corrupt entry).
 * @param {{id: string, sha256: string}} pack
 */
export async function deleteModel(pack) {
    if (!hasCacheStorage()) return false;
    try {
        const cache = await caches.open(CACHE_NAME);
        return await cache.delete(cacheKey(pack));
    } catch {
        return false;
    }
}

/**
 * Stream a URL into memory, reporting progress.
 * @param {string} url
 * @param {number} expectedBytes
 * @param {(loaded: number, total: number) => void} onProgress
 * @param {AbortSignal} [signal]
 * @returns {Promise<ArrayBuffer>}
 */
async function download(url, expectedBytes, onProgress, signal) {
    const res = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok || !res.body) throw new Error(`${res.status} ${res.statusText}`.trim());
    const total = Number(res.headers.get('content-length')) || expectedBytes;
    const reader = res.body.getReader();
    const parts = [];
    let loaded = 0;
    onProgress(0, total);
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        loaded += value.length;
        onProgress(Math.min(loaded, total), total);
    }
    return new Blob(parts).arrayBuffer();
}

/**
 * Get a model's decompressed bytes: from Cache Storage when present, else
 * download (trying each mirror), verify, store, return.
 *
 * @param {{id: string, sha256: string, bytes: number, urls: string[]}} pack
 * @param {{ onProgress?: (loaded: number, total: number) => void, onSource?: (source: 'cache'|'network') => void, signal?: AbortSignal }} [opts]
 * @returns {Promise<ArrayBuffer>}
 */
export async function loadModel(pack, opts = {}) {
    const { onProgress = () => {}, onSource = () => {}, signal } = opts;

    if (hasCacheStorage()) {
        try {
            const cache = await caches.open(CACHE_NAME);
            const hit = await cache.match(cacheKey(pack));
            if (hit) {
                const bytes = await gunzip(await hit.arrayBuffer());
                onSource('cache');
                return bytes;
            }
        } catch {
            /* unreadable cache — fall through to the network */
        }
    }

    onSource('network');
    let lastError = null;
    for (const url of pack.urls) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        try {
            const gz = await download(url, pack.bytes, onProgress, signal);
            const bytes = await gunzip(gz.slice(0));
            if ((await sha256Hex(bytes)) !== pack.sha256) {
                throw new Error('checksum mismatch');
            }
            if (hasCacheStorage()) {
                try {
                    const cache = await caches.open(CACHE_NAME);
                    await cache.put(
                        cacheKey(pack),
                        new Response(gz, { headers: { 'content-type': 'application/gzip' } })
                    );
                    void requestPersistence();
                } catch {
                    /* quota / private mode: works this session, downloads again next time */
                }
            }
            return bytes;
        } catch (err) {
            if (err?.name === 'AbortError') throw err;
            lastError = err;
        }
    }
    throw new Error(`Could not download the speech model (${lastError?.message || 'network error'})`);
}

/**
 * Small runtime files (WASM, VAD…), cached per pinned version so the
 * recogniser also starts offline.
 * @param {string} url
 * @returns {Promise<ArrayBuffer>}
 */
export async function fetchRuntimeFile(url) {
    const key = `${url}?v=${RUNTIME_COMMIT}`;
    if (hasCacheStorage()) {
        try {
            const cache = await caches.open(CACHE_NAME);
            const hit = await cache.match(key);
            if (hit) return await hit.arrayBuffer();
            const res = await fetch(url);
            if (!res.ok) throw new Error(`${url}: ${res.status}`);
            await cache.put(key, res.clone());
            return await res.arrayBuffer();
        } catch (err) {
            if (navigator.onLine === false) throw err;
        }
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    return res.arrayBuffer();
}

/**
 * One of our own scripts (worker, audio worklet), network-first so a new release is
 * picked up at once, with the last good copy as the offline fallback. Returns the
 * source text; callers load it through a Blob URL.
 * @param {string} url
 * @returns {Promise<string>}
 */
export async function fetchAppScript(url) {
    try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        if (hasCacheStorage()) {
            try {
                await (await caches.open(CACHE_NAME)).put(url, res.clone());
            } catch {
                /* quota / private mode: just no offline copy */
            }
        }
        return await res.text();
    } catch (err) {
        if (hasCacheStorage()) {
            try {
                const hit = await (await caches.open(CACHE_NAME)).match(url);
                if (hit) return await hit.text();
            } catch {
                /* fall through */
            }
        }
        throw err;
    }
}

