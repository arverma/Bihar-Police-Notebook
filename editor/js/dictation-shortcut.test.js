import { describe, it, expect, vi } from 'vitest';
import { createHoldToTalk, isShortcutChord, isChordKey, shortcutLabel, HOLD_MS } from './dictation-shortcut.js';

function setup(active = false) {
    let t = 0;
    const state = { active };
    const start = vi.fn(() => {
        state.active = true;
    });
    const stop = vi.fn(() => {
        state.active = false;
    });
    const h = createHoldToTalk({ isActive: () => state.active, start, stop, now: () => t });
    return { h, start, stop, state, at: (ms) => (t = ms) };
}

describe('hold-to-talk', () => {
    it('hold: starts on press and stops on release', () => {
        const { h, start, stop, at } = setup();
        at(0);
        h.press();
        expect(start).toHaveBeenCalledTimes(1);
        at(HOLD_MS + 200);
        h.release();
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('tap: keeps listening after a quick press and release', () => {
        const { h, start, stop, state, at } = setup();
        at(0);
        h.press();
        at(HOLD_MS - 100);
        h.release();
        expect(start).toHaveBeenCalledTimes(1);
        expect(stop).not.toHaveBeenCalled();
        expect(state.active).toBe(true);
    });

    it('a second tap stops hands-free dictation, and its release does not restart it', () => {
        const { h, start, stop, at } = setup(true);
        at(0);
        h.press();
        expect(stop).toHaveBeenCalledTimes(1);
        at(HOLD_MS + 500);
        h.release();
        expect(start).not.toHaveBeenCalled();
        expect(stop).toHaveBeenCalledTimes(1);
    });

    it('key auto-repeat does not restart or toggle', () => {
        const { h, start, stop, at } = setup();
        at(0);
        h.press();
        h.press();
        h.press();
        expect(start).toHaveBeenCalledTimes(1);
        expect(stop).not.toHaveBeenCalled();
    });

    it('release without a press (focus returning to the window) is ignored', () => {
        const { h, stop } = setup(true);
        h.release();
        expect(stop).not.toHaveBeenCalled();
    });

    it('a long hold whose session already ended does not stop twice', () => {
        const { h, stop, state, at } = setup();
        at(0);
        h.press();
        state.active = false; // e.g. the model failed to load
        at(HOLD_MS + 100);
        h.release();
        expect(stop).not.toHaveBeenCalled();
    });
});

describe('chord detection', () => {
    const ev = (o) => ({ code: 'Space', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false, ...o });

    it('matches Ctrl+Shift+Space and Cmd+Shift+Space', () => {
        expect(isShortcutChord(ev({ ctrlKey: true }))).toBe(true);
        expect(isShortcutChord(ev({ metaKey: true }))).toBe(true);
    });

    it('does not match plain Space, Shift+Space, or AltGr (Ctrl+Alt) combos', () => {
        expect(isShortcutChord(ev({ shiftKey: false, ctrlKey: true }))).toBe(false);
        expect(isShortcutChord(ev({}))).toBe(false);
        expect(isShortcutChord(ev({ ctrlKey: true, altKey: true }))).toBe(false);
        expect(isShortcutChord(ev({ code: 'KeyD', ctrlKey: true }))).toBe(false);
    });

    it('treats Space, Shift, Ctrl and Meta releases as the end of a hold', () => {
        for (const code of ['Space', 'ShiftLeft', 'ControlRight', 'MetaLeft']) expect(isChordKey({ code })).toBe(true);
        expect(isChordKey({ code: 'KeyA' })).toBe(false);
    });

    it('labels the shortcut per platform', () => {
        expect(shortcutLabel(true)).toBe('⌘⇧Space');
        expect(shortcutLabel(false)).toBe('Ctrl+Shift+Space');
    });
});
