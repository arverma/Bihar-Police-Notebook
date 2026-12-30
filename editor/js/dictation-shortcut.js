/**
 * Dictation shortcut: Ctrl+Shift+Space (Windows/Linux) / ⌘⇧Space (Mac).
 *
 *  - HOLD it, speak, release → push-to-talk: dictation stops when you let go.
 *  - TAP it → hands-free: keeps listening; tap again (or Esc) to stop.
 *
 * Why this chord: a browser page cannot see the Fn key or a bare Ctrl+Win, so
 * push-to-talk needs a real key. Space + Shift + the command key has no browser,
 * OS or IME binding on either platform, and is easy to hold with one hand.
 * Ctrl/⌘+Shift+D keeps working as a plain toggle.
 *
 * Pure logic with injected side effects so it can be unit-tested.
 */

/** Held at least this long → releasing the keys ends dictation (push-to-talk). */
export const HOLD_MS = 350;

/** Keys whose release ends a hold. macOS drops Space's keyup while ⌘ is down, so ⌘/Shift/Ctrl count too. */
const CHORD_KEYS = new Set(['Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight']);

/** @param {KeyboardEvent} e */
export function isShortcutChord(e) {
    return e.code === 'Space' && e.shiftKey && (e.ctrlKey || e.metaKey) && !e.altKey;
}

/** @param {KeyboardEvent} e */
export function isChordKey(e) {
    return CHORD_KEYS.has(e.code);
}

/** @returns {boolean} */
export function isMacPlatform() {
    const p = navigator.userAgentData?.platform || navigator.platform || '';
    return /mac|iphone|ipad/i.test(p);
}

/** Human label for tooltips and help text. */
export function shortcutLabel(mac = isMacPlatform()) {
    return mac ? '⌘⇧Space' : 'Ctrl+Shift+Space';
}

/**
 * @param {object} deps
 * @param {() => boolean} deps.isActive   a dictation session is running or loading
 * @param {() => void | Promise<void>} deps.start  begin (or resume) dictation
 * @param {() => void} deps.stop          end dictation
 * @param {() => number} [deps.now]
 * @param {number} [deps.holdMs]
 */
export function createHoldToTalk({ isActive, start, stop, now = () => performance.now(), holdMs = HOLD_MS }) {
    let pressedAt = 0;
    let down = false;
    let handled = false; // this press already stopped a running session: its release does nothing

    return {
        /** Chord pressed (ignore auto-repeat). */
        press() {
            if (down) return;
            down = true;
            pressedAt = now();
            if (isActive()) {
                handled = true;
                stop();
            } else {
                handled = false;
                void start();
            }
        },
        /** Any chord key released, or the window lost focus. */
        release() {
            if (!down) return;
            down = false;
            if (handled) return;
            if (now() - pressedAt >= holdMs && isActive()) stop();
        },
        isDown: () => down,
    };
}
