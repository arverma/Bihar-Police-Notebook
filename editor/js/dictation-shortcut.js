/**
 * Dictation shortcut: the Option key (Mac) / Alt key (Windows, Linux), pressed on its own.
 * This mirrors Wispr Flow, whose default is a single held key.
 *
 *  - HOLD it, speak, release → push-to-talk: dictation stops when you let go.
 *  - DOUBLE-TAP it → hands-free: keeps listening; tap it once more (or Esc) to stop.
 *
 * A web page cannot see the Fn key (Wispr Flow's Mac default) or a bare Ctrl+Win,
 * so Option/Alt is the closest single key. It is only a trigger when nothing else
 * is pressed with it: Option+letter (accents, Hindi layouts), Alt+Tab, Alt+Arrow and
 * so on cancel the pending hold, and a quick single tap does nothing at all.
 * Ctrl/⌘+Shift+D keeps working as a plain toggle.
 *
 * Pure logic with injected side effects so it can be unit-tested.
 */

/** Held at least this long → it is push-to-talk (shorter presses are taps). */
export const HOLD_MS = 250;
/** Two taps within this window → hands-free. */
export const DOUBLE_TAP_MS = 400;

/** @param {KeyboardEvent} e */
export function isTriggerKey(e) {
    return e.code === 'AltLeft' || e.code === 'AltRight';
}

/** True when the trigger key is pressed with no other modifier (so it is not a chord). */
export function isBareTrigger(e) {
    return isTriggerKey(e) && !e.ctrlKey && !e.metaKey && !e.shiftKey;
}

/** @returns {boolean} */
export function isMacPlatform() {
    const p = navigator.userAgentData?.platform || navigator.platform || '';
    return /mac|iphone|ipad/i.test(p);
}

/** Human label for tooltips and help text. */
export function shortcutLabel(mac = isMacPlatform()) {
    return mac ? 'Option ⌥' : 'Alt';
}

/**
 * @param {object} deps
 * @param {() => boolean} deps.isActive   a dictation session is running or loading
 * @param {() => void | Promise<void>} deps.start  begin (or resume) dictation
 * @param {() => void} deps.stop          end dictation
 * @param {() => number} [deps.now]
 * @param {number} [deps.holdMs]
 * @param {number} [deps.doubleTapMs]
 * @param {(fn: () => void, ms: number) => any} [deps.setTimer]
 * @param {(id: any) => void} [deps.clearTimer]
 */
export function createOptionShortcut({
    isActive,
    start,
    stop,
    now = () => performance.now(),
    holdMs = HOLD_MS,
    doubleTapMs = DOUBLE_TAP_MS,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
}) {
    let down = false;
    let timer = null;
    let talking = false; // push-to-talk started by this press
    let consumed = false; // this press already did its job (stopped, or became a chord): release does nothing
    let lastTapAt = 0;

    function disarm() {
        if (timer !== null) clearTimer(timer);
        timer = null;
    }

    return {
        /** Bare Option/Alt pressed (ignore auto-repeat). */
        press() {
            if (down) return;
            down = true;
            consumed = false;
            talking = false;
            if (isActive()) {
                // Any press while listening stops it (the hands-free "tap again").
                consumed = true;
                lastTapAt = 0;
                stop();
                return;
            }
            timer = setTimer(() => {
                timer = null;
                talking = true;
                lastTapAt = 0;
                void start();
            }, holdMs);
        },
        /** Option/Alt released, or the window lost focus. */
        release() {
            if (!down) return;
            down = false;
            disarm();
            if (consumed) return;
            if (talking) {
                talking = false;
                if (isActive()) stop();
                return;
            }
            // A short tap: harmless alone, hands-free when it is the second of two.
            const t = now();
            if (lastTapAt && t - lastTapAt <= doubleTapMs) {
                lastTapAt = 0;
                void start();
            } else {
                lastTapAt = t;
            }
        },
        /** Another key went down while Option/Alt was held → it is a chord, not our trigger. */
        otherKey() {
            lastTapAt = 0;
            if (!down) return;
            disarm();
            if (talking) {
                talking = false;
                if (isActive()) stop();
            }
            consumed = true;
        },
        isDown: () => down,
    };
}
