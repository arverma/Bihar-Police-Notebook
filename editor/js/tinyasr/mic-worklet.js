/*
 * Microphone → 16 kHz mono Float32 in 40 ms pieces, off the main thread.
 * The AudioContext runs at the device rate (a 16 kHz context on a 48 kHz input
 * gives silence on some setups); this resamples by linear interpolation over a
 * 3-tap average when downsampling. Adapted from TinyASR's web demo (Apache-2.0).
 */
class TinyAsrMic extends AudioWorkletProcessor {
    constructor() {
        super();
        this.ratio = sampleRate / 16000;
        this.t = 0; // fractional read position carried across blocks
        this.prev = 0; // last raw sample of the previous block
        this.prevSmoothed = 0; // last smoothed sample of the previous block
        this.out = new Float32Array(640 * 4);
        this.n = 0;
    }

    process(inputs) {
        const c = inputs[0] && inputs[0][0];
        if (!c) return true;
        const r = this.ratio;
        const n = c.length;
        const x = new Float32Array(n);
        for (let j = 0; j < n; j += 1) {
            const a = j > 0 ? c[j - 1] : this.prev;
            const b = c[j];
            const d = j + 1 < n ? c[j + 1] : c[j];
            x[j] = r >= 2 ? (a + b + d) / 3 : b;
        }
        let t = this.t;
        while (t < n - 1) {
            const k = Math.floor(t);
            const f = t - k;
            const a = k < 0 ? this.prevSmoothed : x[k];
            this.push(a + (x[k + 1] - a) * f);
            t += r;
        }
        this.t = t - n;
        this.prev = c[n - 1];
        this.prevSmoothed = x[n - 1];
        return true;
    }

    push(v) {
        if (this.n === this.out.length) {
            const bigger = new Float32Array(this.out.length * 2);
            bigger.set(this.out);
            this.out = bigger;
        }
        this.out[this.n] = v;
        this.n += 1;
        if (this.n >= 640) {
            const piece = this.out.slice(0, this.n);
            this.n = 0;
            this.port.postMessage(piece, [piece.buffer]);
        }
    }
}
registerProcessor('tinyasr-mic', TinyAsrMic);
