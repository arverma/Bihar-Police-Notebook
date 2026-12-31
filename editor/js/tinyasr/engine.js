/**
 * Voice dictation engine backed by TinyASR (offline, WebAssembly).
 *
 * Same contract as createDictationEngine() in ../dictation.js, so dictation-ui
 * can drive either. Differences: no cloud mode or consent flow (audio never
 * leaves the device), a `loading` status while the one-time model download runs,
 * and `onProgress` for it.
 *
 * Live behaviour (mirrors the TinyASR demo): the words being spoken stream into
 * `onInterim` and are rewritten as the model hears more context; each finished
 * sentence arrives once via `onFinal` and is what gets inserted in the document.
 */

import { applyVoiceEdits } from '../dictation.js';
import { MODEL_PACK, RUNTIME_FILES } from './config.js';
import { loadModel, fetchRuntimeFile, fetchAppScript, gunzip } from './model-store.js';
import { wordsToText, partialToText, hindiPunctuation } from './words.js';

const IDLE_STOP_MS = 2 * 60 * 1000;
/** Free the ~150 MB the recogniser holds once dictation has been idle this long. */
const WORKER_TTL_MS = 5 * 60 * 1000;

/**
 * Can this browser run the recogniser? (WASM SIMD, AudioWorklet, streams.)
 * @returns {boolean}
 */
export function isTinyAsrSupported() {
    try {
        if (typeof WebAssembly !== 'object' || typeof Worker === 'undefined') return false;
        if (typeof AudioWorkletNode === 'undefined' || typeof DecompressionStream === 'undefined') return false;
        if (!navigator.mediaDevices?.getUserMedia) return false;
        // Minimal module using a v128 instruction: valid only where SIMD is supported.
        const simd = new Uint8Array([
            0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253,
            98, 11,
        ]);
        return WebAssembly.validate(simd);
    } catch {
        return false;
    }
}

/**
 * @typedef {'idle'|'loading'|'listening'|'paused'|'error'} TinyStatus
 * @typedef {object} TinyCallbacks
 * @property {(status: TinyStatus, detail?: object) => void} [onStatus]
 * @property {(text: string) => void} [onInterim]
 * @property {(text: string) => void} [onFinal]
 * @property {(onDevice: boolean) => void} [onMode]
 * @property {(level: number) => void} [onLevel]
 * @property {(code: string) => void} [onError]
 * @property {(p: {loaded: number, total: number, source: 'cache'|'network'}) => void} [onProgress]
 */

/** @param {TinyCallbacks} [callbacks] */
export function createTinyAsrEngine(callbacks = {}) {
    /** @type {TinyStatus} */
    let status = 'idle';
    let sessionActive = false;
    let worker = null;
    let workerReady = null; // Promise<void>
    const loadedModels = new Set();
    const modelLoads = new Map(); // pack id -> Promise<void>
    let abort = null; // AbortController for an in-flight download
    let mic = null; // { stream, ctx, node }
    let startToken = 0; // invalidates an in-flight start() when stop() is called
    let idleTimer = null;
    let ttlTimer = null;
    let waiters = [];

    function emitStatus(next, detail) {
        status = next;
        callbacks.onStatus?.(next, detail);
    }

    function bumpIdleWatch() {
        clearTimeout(idleTimer);
        if (!sessionActive) return;
        idleTimer = setTimeout(() => stop(), IDLE_STOP_MS);
    }

    // ---- worker plumbing ----

    function waitFor(type, match = () => true) {
        return new Promise((resolve, reject) => {
            waiters.push({ type, match, resolve, reject });
        });
    }

    function failWaiters(err) {
        const pending = waiters;
        waiters = [];
        pending.forEach((w) => w.reject(err));
    }

    function onWorkerMessage(ev) {
        const m = ev.data;
        if (m.type === 'events') {
            handleEvents(m.ev);
            return;
        }
        if (m.type === 'error') {
            console.error('[tinyasr]', m.text);
            const err = new Error(m.text);
            if (waiters.length) failWaiters(err);
            else fail('engine-error');
            return;
        }
        const i = waiters.findIndex((w) => w.type === m.type && w.match(m));
        if (i >= 0) {
            const [w] = waiters.splice(i, 1);
            w.resolve(m);
        }
    }

    async function pickWasm() {
        try {
            const relaxed = await fetchRuntimeFile(RUNTIME_FILES.wasmRelaxed);
            if (WebAssembly.validate(relaxed)) return relaxed;
        } catch {
            /* fall back to the plain build */
        }
        return fetchRuntimeFile(RUNTIME_FILES.wasm);
    }

    function ensureWorker() {
        clearTimeout(ttlTimer);
        if (workerReady) return workerReady;
        workerReady = (async () => {
            const [wasm, vadGz, paraGz] = await Promise.all([
                pickWasm(),
                fetchRuntimeFile(RUNTIME_FILES.vad).then(gunzip),
                fetchRuntimeFile(RUNTIME_FILES.para).then(gunzip).catch(() => null),
            ]);
            // Through a Blob URL (source cached for offline use); WebKit needs the URL to
            // outlive the constructor, so it is revoked once the worker has answered.
            const workerSrc = await fetchAppScript(new URL('./worker.js', import.meta.url).href);
            const workerUrl = URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' }));
            const w = new Worker(workerUrl);
            worker = w;
            w.onmessage = (ev) => {
                URL.revokeObjectURL(workerUrl);
                w.onmessage = onWorkerMessage;
                onWorkerMessage(ev);
            };
            w.onerror = (e) => {
                e.preventDefault?.();
                failWaiters(new Error(e.message || 'worker failed'));
                destroyWorker();
                if (sessionActive) fail('engine-error');
            };
            const ready = waitFor('ready');
            const transfer = [wasm, vadGz];
            if (paraGz) transfer.push(paraGz);
            w.postMessage({ type: 'init', wasm, vad: vadGz, para: paraGz }, transfer);
            await ready;
        })().catch((err) => {
            workerReady = null;
            throw err;
        });
        return workerReady;
    }

    function destroyWorker() {
        clearTimeout(ttlTimer);
        if (worker) {
            worker.onmessage = null;
            worker.onerror = null;
            worker.terminate();
        }
        worker = null;
        workerReady = null;
        loadedModels.clear();
        modelLoads.clear();
    }

    function scheduleWorkerTtl() {
        clearTimeout(ttlTimer);
        ttlTimer = setTimeout(destroyWorker, WORKER_TTL_MS);
    }

    /** Make sure the model is in the worker (downloading it once if needed). */
    function ensureModel() {
        const pack = MODEL_PACK;
        if (loadedModels.has(pack.id)) return Promise.resolve();
        if (modelLoads.has(pack.id)) return /** @type {Promise<void>} */ (modelLoads.get(pack.id));
        const task = (async () => {
            await ensureWorker();
            abort = new AbortController();
            let source = 'network';
            const buf = await loadModel(pack, {
                signal: abort.signal,
                onSource: (s) => {
                    source = s;
                },
                onProgress: (loaded, total) => callbacks.onProgress?.({ loaded, total, source }),
            });
            const loaded = waitFor('loaded', (m) => m.id === pack.id);
            worker.postMessage({ type: 'model', id: pack.id, buf }, [buf]);
            await loaded;
            loadedModels.add(pack.id);
        })().finally(() => {
            modelLoads.delete(pack.id);
            abort = null;
        });
        modelLoads.set(pack.id, task);
        return task;
    }

    // ---- recognition events → callbacks ----

    function handleEvents(events) {
        const tidy = hindiPunctuation;
        let interim = null;
        for (const e of events) {
            if (e.type === 'commit') {
                const text = tidy(wordsToText(e.words));
                if (text.trim()) callbacks.onFinal?.(applyVoiceEdits(text));
                interim = '';
            } else if (e.type === 'partial') {
                interim = tidy(partialToText(e));
            }
            // "replace" (whole-session paragraph re-split at stop) is not applied: the
            // sentences are already in the document and the user may have edited them.
        }
        if (interim !== null) callbacks.onInterim?.(interim);
        if (events.length) bumpIdleWatch();
    }

    // ---- microphone ----

    async function openMic(raw, onChunk) {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: raw
                ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
                : true,
            video: false,
        });
        const ctx = new AudioContext();
        try {
            const workletSrc = await fetchAppScript(new URL('./mic-worklet.js', import.meta.url).href);
            const workletUrl = URL.createObjectURL(new Blob([workletSrc], { type: 'text/javascript' }));
            try {
                await ctx.audioWorklet.addModule(workletUrl);
            } finally {
                URL.revokeObjectURL(workletUrl);
            }
            const src = ctx.createMediaStreamSource(stream);
            const node = new AudioWorkletNode(ctx, 'tinyasr-mic');
            node.port.onmessage = (ev) => onChunk(ev.data);
            src.connect(node);
            if (ctx.state === 'suspended') await ctx.resume();
            return { stream, ctx, node };
        } catch (err) {
            stream.getTracks().forEach((t) => t.stop());
            ctx.close().catch(() => {});
            throw err;
        }
    }

    function closeMic() {
        if (!mic) return;
        const m = mic;
        mic = null;
        m.node.port.onmessage = null;
        m.stream.getTracks().forEach((t) => t.stop());
        m.ctx.close().catch(() => {});
        callbacks.onLevel?.(0);
    }

    /** Open the mic and stream it to the worker; reopen with the browser's own processing if the raw input is silent. */
    async function startCapture(token) {
        let raw = true;
        let heard = 0;
        let peak = 0;
        const onChunk = (x) => {
            if (token !== startToken) return;
            let sum = 0;
            for (let i = 0; i < x.length; i += 1) {
                const v = x[i];
                sum += v * v;
                const a = Math.abs(v);
                if (a > peak) peak = a;
            }
            callbacks.onLevel?.(Math.min(1, Math.sqrt(sum / x.length) * 3));
            heard += x.length;
            // 2 s of near-zero samples from the raw mic: some setups only deliver sound with
            // the browser's own gain control. Retry once with it on.
            if (raw && heard >= 2 * 16000 && peak < 0.001) {
                raw = false;
                heard = 0;
                const old = mic;
                openMic(false, onChunk)
                    .then((m) => {
                        if (token !== startToken || !sessionActive) {
                            m.stream.getTracks().forEach((t) => t.stop());
                            m.ctx.close().catch(() => {});
                            return;
                        }
                        if (old === mic) closeMic();
                        mic = m;
                    })
                    .catch(() => {});
            }
            worker?.postMessage({ type: 'audio', x }, [x.buffer]);
        };
        mic = await openMic(true, onChunk);
    }

    // ---- public API ----

    function fail(code) {
        sessionActive = false;
        startToken += 1;
        clearTimeout(idleTimer);
        closeMic();
        callbacks.onInterim?.('');
        callbacks.onError?.(code);
        emitStatus('error', { code });
    }

    /** @returns {Promise<'granted'|'denied'>} */
    async function requestMic() {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            stream.getTracks().forEach((t) => t.stop());
            return 'granted';
        } catch {
            return 'denied';
        }
    }

    /** Download + load the model without starting the mic (used by onboarding). */
    async function prefetch() {
        await ensureModel();
        if (!sessionActive) scheduleWorkerTtl();
    }

    async function beginSession(token) {
        const pack = MODEL_PACK;
        if (!loadedModels.has(pack.id)) {
            emitStatus('loading');
            try {
                await ensureModel();
            } catch (err) {
                if (token !== startToken) return false; // cancelled
                console.error('[tinyasr] model load failed', err);
                fail('model-load-failed');
                return false;
            }
        }
        if (token !== startToken) return false;
        try {
            await startCapture(token);
        } catch (err) {
            if (token !== startToken) return false;
            fail(err?.name === 'NotAllowedError' || err?.name === 'SecurityError' ? 'not-allowed' : 'start-failed');
            return false;
        }
        if (token !== startToken) {
            closeMic();
            return false;
        }
        const started = waitFor('started');
        worker.postMessage({ type: 'start', id: pack.id, lang: pack.code });
        try {
            await started;
        } catch {
            if (token === startToken) fail('start-failed');
            return false;
        }
        if (token !== startToken) return false;
        callbacks.onMode?.(true);
        bumpIdleWatch();
        emitStatus('listening');
        return true;
    }

    async function start() {
        if (!isTinyAsrSupported()) {
            emitStatus('error', { code: 'unsupported' });
            callbacks.onError?.('unsupported');
            return false;
        }
        sessionActive = true;
        startToken += 1;
        return beginSession(startToken);
    }

    /** Flush the session (final sentences arrive) and release the mic. */
    function endSession() {
        closeMic();
        if (worker) {
            const stopped = waitFor('stopped').catch(() => {});
            worker.postMessage({ type: 'stop' });
            return stopped;
        }
        return Promise.resolve();
    }

    function pause() {
        if (!sessionActive || status !== 'listening') return;
        startToken += 1;
        void endSession().then(() => callbacks.onInterim?.(''));
        emitStatus('paused');
        bumpIdleWatch();
    }

    async function resume() {
        if (!sessionActive || status !== 'paused') return;
        startToken += 1;
        await beginSession(startToken);
    }

    function stop() {
        const wasLoading = status === 'loading';
        sessionActive = false;
        startToken += 1;
        clearTimeout(idleTimer);
        if (wasLoading) abort?.abort();
        void endSession().then(() => callbacks.onInterim?.(''));
        emitStatus('idle');
        scheduleWorkerTtl();
    }

    /** @returns {Promise<'started'|'paused'|'resumed'|'cancelled'|false>} */
    async function toggle() {
        if (status === 'loading') {
            stop();
            return 'cancelled';
        }
        if (status === 'listening') {
            pause();
            return 'paused';
        }
        if (status === 'paused') {
            await resume();
            return 'resumed';
        }
        return (await start()) ? 'started' : false;
    }

    return {
        getStatus: () => status,
        isOnDevice: () => true,
        isSessionActive: () => sessionActive,
        requestMic,
        prefetch,
        start,
        pause,
        resume,
        stop,
        toggle,
        // Cloud fallback does not exist here; kept so callers can use either engine.
        continueWithCloud: () => start(),
    };
}
