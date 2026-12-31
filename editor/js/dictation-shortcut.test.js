import { describe, it, expect, vi } from 'vitest';
import {
    createOptionShortcut,
    isTriggerKey,
    isBareTrigger,
    shortcutLabel,
    HOLD_MS,
    DOUBLE_TAP_MS,
} from './dictation-shortcut.js';

/** Manual clock + timers so the tests are deterministic. */
function setup(active = false) {
    let t = 0;
    let timers = [];
    const state = { active };
    const start = vi.fn(() => {
        state.active = true;
    });
    const stop = vi.fn(() => {
        state.active = false;
    });
    const s = createOptionShortcut({
        isActive: () => state.active,
        start,
        stop,
        now: () => t,
        setTimer: (fn, ms) => {
            const timer = { fn, at: t + ms };
            timers.push(timer);
            return timer;
        },
        clearTimer: (timer) => {
            timers = timers.filter((x) => x !== timer);
        },
    });
    const advance = (ms) => {
        t += ms;
        for (const timer of [...timers]) {
            if (timer.at <= t) {
                timers = timers.filter((x) => x !== timer);
                timer.fn();
            }
        }
    };
    return { s, start, stop, state, advance };
}

describe('Option/Alt shortcut', () => {
    it('hold: starts once held long enough and stops on release', () => {
        const { s, start, stop, advance } = setup();
        s.press();
        expect(start).not.toHaveBeenCalled();
        advance(HOLD_MS);
        expect(start).toHaveBeenCalledTimes(1);
        advance(1500);
        s.release();
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('a single quick tap does nothing (Alt keeps its menu / accent behaviour)', () => {
        const { s, start, stop, advance } = setup();
        s.press();
        advance(HOLD_MS - 100);
        s.release();
        advance(2000);
        expect(start).not.toHaveBeenCalled();
        expect(stop).not.toHaveBeenCalled();
    });

    it('double-tap starts hands-free, and one more press stops it', () => {
        const { s, start, stop, state, advance } = setup();
        s.press();
        advance(80);
        s.release();
        advance(120);
        s.press();
        advance(80);
        s.release();
        expect(start).toHaveBeenCalledTimes(1);
        expect(state.active).toBe(true);

        advance(3000);
        s.press();
        expect(stop).toHaveBeenCalledTimes(1);
        advance(60);
        s.release(); // the release of the stopping press must not restart
        expect(start).toHaveBeenCalledTimes(1);
        expect(state.active).toBe(false);
    });

    it('two taps too far apart are not a double-tap', () => {
        const { s, start, advance } = setup();
        s.press();
        advance(80);
        s.release();
        advance(DOUBLE_TAP_MS + 50);
        s.press();
        advance(80);
        s.release();
        expect(start).not.toHaveBeenCalled();
    });

    it('Option+letter (another key while held) never starts dictation', () => {
        const { s, start, advance } = setup();
        s.press();
        advance(60);
        s.otherKey();
        advance(1000);
        s.release();
        expect(start).not.toHaveBeenCalled();
    });

    it('a chord key after a tap cancels the double-tap window', () => {
        const { s, start, advance } = setup();
        s.press();
        advance(80);
        s.release();
        s.otherKey();
        s.press();
        advance(80);
        s.release();
        expect(start).not.toHaveBeenCalled();
    });

    it('pressing another key during push-to-talk stops it', () => {
        const { s, stop, advance } = setup();
        s.press();
        advance(HOLD_MS);
        s.otherKey();
        expect(stop).toHaveBeenCalledTimes(1);
        s.release();
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('ignores auto-repeat presses', () => {
        const { s, start, advance } = setup();
        s.press();
        s.press();
        s.press();
        advance(HOLD_MS);
        expect(start).toHaveBeenCalledTimes(1);
    });

    it('losing window focus mid-hold ends push-to-talk', () => {
        const { s, stop, advance } = setup();
        s.press();
        advance(HOLD_MS + 100);
        s.release(); // what the blur handler calls
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('releasing before the hold threshold never fires the pending start', () => {
        const { s, start, advance } = setup();
        s.press();
        advance(HOLD_MS - 10);
        s.release();
        advance(500);
        expect(start).not.toHaveBeenCalled();
    });
});

describe('key matching', () => {
    it('matches Alt/Option only when no other modifier is down', () => {
        expect(isTriggerKey({ code: 'AltLeft' })).toBe(true);
        expect(isTriggerKey({ code: 'AltRight' })).toBe(true);
        expect(isTriggerKey({ code: 'Space' })).toBe(false);
        expect(isBareTrigger({ code: 'AltLeft' })).toBe(true);
        expect(isBareTrigger({ code: 'AltLeft', ctrlKey: true })).toBe(false);
        expect(isBareTrigger({ code: 'AltLeft', metaKey: true })).toBe(false);
        expect(isBareTrigger({ code: 'AltLeft', shiftKey: true })).toBe(false);
    });

    it('labels the key per platform', () => {
        expect(shortcutLabel(true)).toBe('Option ⌥');
        expect(shortcutLabel(false)).toBe('Alt');
    });
});
