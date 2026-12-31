/*
 * Recognition worker for TinyASR (Telegram, Apache-2.0, github.com/dkaraush/tinyasr).
 * Adapted from the project's web demo: single-threaded build (the static host
 * cannot send COOP/COEP, so no SharedArrayBuffer). All session logic — streaming
 * pass, re-decodes, VAD, end-of-turn — lives in the WASM library; this file only
 * moves bytes and JSON.
 *
 * Messages in:
 *   {type:"init", wasm, vad, para}        → {type:"ready"}
 *   {type:"model", id, buf}               → {type:"loaded", id, ms}
 *   {type:"start", id, lang}              → {type:"started"}
 *   {type:"audio", x: Float32Array 16k}   → {type:"events", ev:[…]}
 *   {type:"stop"}                         → {type:"events", ev:[…]}, {type:"stopped"}
 * Out on failure: {type:"error", text, fatal?}
 */
let x = null;
let MEM = null;
let vad = null;
let para = null;
const models = {};
let M = 0;
let S = 0;
const BEAM = 1; // greedy full-context pass: beam 4 is ~20% slower in wasm

const mem = () => new Uint8Array(MEM.buffer);

function str(p) {
    if (!p) return null;
    const m = mem();
    let e = p;
    while (m[e]) e += 1;
    return new TextDecoder().decode(m.slice(p, e));
}

function put(b) {
    const p = x.tinyasr_alloc(b.length);
    mem().set(b, p);
    return [p, b.length];
}

const cstr = (s) => put(new TextEncoder().encode(`${s}\0`));
const free = ([p, n]) => x.tinyasr_dealloc(p, n);

function withPcm(a, f) {
    const p = x.tinyasr_alloc(a.length * 4);
    new Float32Array(MEM.buffer, p, a.length).set(a);
    try {
        return f(p);
    } finally {
        x.tinyasr_dealloc(p, a.length * 4);
    }
}

function load(id, buf) {
    if (models[id]) return;
    const a = put(new Uint8Array(buf));
    const v = put(vad);
    const err = x.tinyasr_alloc(256);
    mem()[err] = 0;
    const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
    free(a);
    free(v);
    const e = str(err);
    x.tinyasr_dealloc(err, 256);
    if (!m) throw new Error(e || `could not load ${id}`);
    if (para) {
        const pb = put(para);
        const pe = x.tinyasr_alloc(256);
        x.tinyasr_set_para(m, pb[0], pb[1], pe, 256);
        free(pb);
        x.tinyasr_dealloc(pe, 256);
    }
    models[id] = m;
}

function newSession(lang) {
    const l = cstr(lang);
    const err = x.tinyasr_alloc(512);
    mem()[err] = 0;
    const p = x.tinyasr_session_new(M, l[0], x.tinyasr_clock(), BEAM, 0, err, 512);
    const e = str(err);
    free(l);
    x.tinyasr_dealloc(err, 512);
    if (!p) throw new Error(e || 'could not start recognition');
    return p;
}

function finishSession() {
    if (!S) return [];
    const ev = JSON.parse(str(x.tinyasr_session_finish(S)));
    x.tinyasr_session_free(S);
    S = 0;
    return ev;
}

onmessage = (ev) => {
    const m = ev.data;
    try {
        if (m.type === 'init') {
            vad = new Uint8Array(m.vad);
            para = m.para ? new Uint8Array(m.para) : null;
            const now = () => performance.now() / 1000;
            x = new WebAssembly.Instance(new WebAssembly.Module(m.wasm), { env: { now } }).exports;
            MEM = x.memory;
            postMessage({ type: 'ready' });
        } else if (m.type === 'model') {
            const t = performance.now();
            load(m.id, m.buf);
            postMessage({ type: 'loaded', id: m.id, ms: performance.now() - t });
        } else if (m.type === 'start') {
            finishSession();
            M = models[m.id];
            if (!M) throw new Error(`model ${m.id} is not loaded`);
            S = newSession(m.lang);
            postMessage({ type: 'started' });
        } else if (m.type === 'audio') {
            if (S) {
                const events = JSON.parse(
                    str(withPcm(m.x, (p) => x.tinyasr_session_push(S, p, m.x.length)))
                );
                if (events.length) postMessage({ type: 'events', ev: events });
            }
        } else if (m.type === 'stop') {
            const events = finishSession();
            if (events.length) postMessage({ type: 'events', ev: events });
            postMessage({ type: 'stopped' });
        }
    } catch (err) {
        postMessage({ type: 'error', text: String((err && err.stack) || err) });
    }
};
