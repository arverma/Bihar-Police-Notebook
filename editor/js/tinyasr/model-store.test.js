import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { loadModel, isModelCached, deleteModel, gunzip, fetchAppScript } from './model-store.js';

const plain = new TextEncoder().encode('pretend this is a 40 MB speech model');
const sha = createHash('sha256').update(plain).digest('hex');
const gz = gzipSync(plain);
const pack = { id: 'test-pack', sha256: sha, bytes: gz.length, urls: ['https://a.test/m.gz', 'https://b.test/m.gz'] };

/** Minimal Cache Storage: enough for put/match/delete/keys. */
function fakeCaches() {
    const stores = new Map();
    return {
        async open(name) {
            if (!stores.has(name)) stores.set(name, new Map());
            const m = stores.get(name);
            return {
                async match(req) {
                    const hit = m.get(req.url ?? req);
                    return hit ? hit.clone() : undefined;
                },
                async put(req, res) {
                    m.set(req.url ?? req, res.clone());
                },
                async delete(req) {
                    return m.delete(req.url ?? req);
                },
            };
        },
    };
}

const respond = (bytes, init = {}) => new Response(bytes, { status: 200, ...init });
const toArrayBuffer = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

beforeEach(() => {
    vi.stubGlobal('caches', fakeCaches());
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe('loadModel', () => {
    it('downloads once, then serves later loads from the cache with no network', async () => {
        const fetchMock = vi.fn(async () => respond(gz));
        vi.stubGlobal('fetch', fetchMock);

        expect(await isModelCached(pack)).toBe(false);
        const first = await loadModel(pack);
        expect(Buffer.from(first).equals(Buffer.from(plain))).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(await isModelCached(pack)).toBe(true);

        fetchMock.mockImplementation(async () => {
            throw new Error('offline');
        });
        const sources = [];
        const second = await loadModel(pack, { onSource: (s) => sources.push(s) });
        expect(Buffer.from(second).equals(Buffer.from(plain))).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(sources).toEqual(['cache']);
    });

    it('reports download progress up to the total', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => respond(gz, { headers: { 'content-length': String(gz.length) } })));
        const seen = [];
        await loadModel(pack, { onProgress: (loaded, total) => seen.push([loaded, total]) });
        expect(seen.at(-1)).toEqual([gz.length, gz.length]);
    });

    it('falls back to the next mirror when one fails', async () => {
        const fetchMock = vi.fn(async (url) => {
            if (new URL(url).hostname === 'a.test') throw new Error('mirror down');
            return respond(gz);
        });
        vi.stubGlobal('fetch', fetchMock);
        const bytes = await loadModel(pack);
        expect(Buffer.from(bytes).equals(Buffer.from(plain))).toBe(true);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('rejects a corrupted download and never caches it', async () => {
        const bad = gzipSync(new TextEncoder().encode('tampered'));
        vi.stubGlobal('fetch', vi.fn(async () => respond(bad)));
        await expect(loadModel(pack)).rejects.toThrow(/Could not download/);
        expect(await isModelCached(pack)).toBe(false);
    });

    it('stops immediately when aborted', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => respond(gz)));
        const ctl = new AbortController();
        ctl.abort();
        await expect(loadModel(pack, { signal: ctl.signal })).rejects.toThrow(/abort/i);
    });

    it('still works (re-downloading each time) when Cache Storage is unavailable', async () => {
        vi.stubGlobal('caches', undefined);
        const fetchMock = vi.fn(async () => respond(gz));
        vi.stubGlobal('fetch', fetchMock);
        await loadModel(pack);
        await loadModel(pack);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('deleteModel forces a fresh download', async () => {
        const fetchMock = vi.fn(async () => respond(gz));
        vi.stubGlobal('fetch', fetchMock);
        await loadModel(pack);
        expect(await deleteModel(pack)).toBe(true);
        expect(await isModelCached(pack)).toBe(false);
        await loadModel(pack);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });
});

describe('gunzip', () => {
    it('unpacks gzip and passes plain bytes through', async () => {
        expect(Buffer.from(await gunzip(toArrayBuffer(gz))).equals(Buffer.from(plain))).toBe(true);
        expect(Buffer.from(await gunzip(toArrayBuffer(plain))).equals(Buffer.from(plain))).toBe(true);
    });
});

describe('fetchAppScript', () => {
    it('is network-first, and falls back to the last good copy when offline', async () => {
        const fetchMock = vi.fn(async () => respond('v1 source'));
        vi.stubGlobal('fetch', fetchMock);
        expect(await fetchAppScript('https://app.test/worker.js')).toBe('v1 source');

        fetchMock.mockImplementation(async () => respond('v2 source'));
        expect(await fetchAppScript('https://app.test/worker.js')).toBe('v2 source'); // new release wins

        fetchMock.mockImplementation(async () => {
            throw new TypeError('Failed to fetch');
        });
        expect(await fetchAppScript('https://app.test/worker.js')).toBe('v2 source'); // offline
    });

    it('throws when offline and nothing was ever cached', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => {
            throw new TypeError('Failed to fetch');
        }));
        await expect(fetchAppScript('https://app.test/never.js')).rejects.toThrow();
    });
});
