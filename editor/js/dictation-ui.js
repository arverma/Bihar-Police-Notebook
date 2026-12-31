/**
 * Dictation mic (right end of the format toolbar) + onboarding sheet UI.
 */

import { MOBILE_QUERY } from './layout.js';
import { getPref, setPref, DICTATION_ONBOARDED_KEY } from './prefs.js';
import {
    isDictationSupported,
    createDictationEngine,
    probePackAvailability,
    installLanguagePack,
    hasCloudConsent,
    DEFAULT_LANG,
    queryMicPermission,
} from './dictation.js';
import {
    createOptionShortcut,
    isTriggerKey,
    isBareTrigger,
    shortcutLabel,
} from './dictation-shortcut.js';
import { createTinyAsrEngine, isTinyAsrSupported } from './tinyasr/engine.js';
import { MODEL_PACK } from './tinyasr/config.js';
import { isModelCached } from './tinyasr/model-store.js';

/**
 * @typedef {object} DictationUiHooks
 * @property {() => { el: HTMLElement, start: number, end: number, field?: object } | null} getTarget
 * @property {(text: string) => void} insertText
 * @property {(msg: string) => void} [notify]
 */

/**
 * @param {DictationUiHooks} hooks
 * @returns {{ engine: ReturnType<typeof createDictationEngine>, stop: () => void } | null}
 */
export function initDictation(hooks) {
    // Offline TinyASR where the browser can run it; the browser's own recogniser otherwise
    // (or when the user pinned it with localStorage bpnt.dictation.engine = "browser").
    const useTiny = isTinyAsrSupported() && getPref('dictation.engine', 'tinyasr') !== 'browser';
    if (!useTiny && !isDictationSupported()) {
        return null;
    }

    const root = document.getElementById('dictationFab');
    const sheet = document.getElementById('dictationSheet');
    if (!root || !sheet) {
        console.warn('Dictation markup missing');
        return null;
    }

    const micBtn = root.querySelector('.dictation-mic');
    const endBtn = root.querySelector('.dictation-end');
    const modeDot = root.querySelector('.dictation-mode');
    const interimEl = document.getElementById('dictationInterim');
    const levelRing = root.querySelector('.dictation-level');

    const sheetBody = sheet.querySelector('.dictation-sheet-body');
    const sheetClose = sheet.querySelector('.dictation-sheet-close');

    // Dictation is Hindi-only.
    const currentLang = DEFAULT_LANG;
    const shortcut = shortcutLabel();

    /** @type {ReturnType<typeof createDictationEngine>} */
    /** Receives model-download progress while the one-time download runs. */
    let progressSink = null;

    const makeEngine = useTiny ? createTinyAsrEngine : createDictationEngine;
    const engine = makeEngine({
        onStatus(status) {
            updateFabState(status);
            if (status === 'needs-consent') {
                showCloudConsent(engine.getLang());
            }
            if (status === 'loading') {
                showInterim('मॉडल तैयार हो रहा है… · Preparing voice model…');
            } else if (status === 'listening') {
                showInterim('');
            }
        },
        onProgress({ lang, loaded, total, source }) {
            progressSink?.(loaded, total, lang);
            if (source === 'cache' || engine.getStatus() !== 'loading') return;
            const pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
            const mb = (n) => (n / 1e6).toFixed(0);
            showInterim(
                `आवाज़ मॉडल डाउनलोड हो रहा है (सिर्फ़ एक बार) · ${pct}% (${mb(loaded)}/${mb(total)} MB)`
            );
        },
        onInterim(text) {
            showInterim(text);
        },
        onFinal(text) {
            if (!text) return;
            const prepared = withLeadingSpace(text);
            hooks.insertText(prepared);
        },
        onMode(onDevice) {
            if (!modeDot) return;
            modeDot.dataset.mode = onDevice ? 'device' : 'cloud';
            modeDot.title = onDevice
                ? 'On-device recognition (offline)'
                : 'Online recognition (browser speech service)';
            modeDot.setAttribute('aria-label', modeDot.title);
        },
        onLevel(level) {
            if (!levelRing) return;
            const scale = 1 + level * 0.45;
            levelRing.style.setProperty('--dictation-level', String(scale));
            levelRing.style.opacity = String(0.25 + level * 0.55);
        },
        onError(code) {
            if (code === 'not-allowed' || code === 'service-not-allowed') {
                showDeniedSheet();
            } else if (code === 'unsupported') {
                hooks.notify?.('Voice dictation is not supported in this browser.');
            } else if (code === 'model-load-failed') {
                hooks.notify?.(
                    'Could not download the voice model. Check your internet connection and try again.'
                );
            } else if (code !== 'aborted' && code !== 'no-speech') {
                hooks.notify?.('Dictation error. Try again.');
            }
        },
        onNeedsConsent(lang) {
            showCloudConsent(lang);
        },
    });

    /** @param {string} text */
    function showInterim(text) {
        if (!interimEl) return;
        if (text) {
            interimEl.textContent = text;
            interimEl.hidden = false;
        } else {
            interimEl.textContent = '';
            interimEl.hidden = true;
        }
    }

    const mobileMq = window.matchMedia(MOBILE_QUERY);

    function isMobileUi() {
        return mobileMq.matches;
    }

    function syncFabVisibility() {
        if (isMobileUi()) {
            engine.stop?.();
            root.hidden = true;
            if (interimEl) {
                interimEl.hidden = true;
                interimEl.textContent = '';
            }
            return;
        }
        root.hidden = false;
    }

    syncFabVisibility();
    if (typeof mobileMq.addEventListener === 'function') {
        mobileMq.addEventListener('change', syncFabVisibility);
    } else if (typeof mobileMq.addListener === 'function') {
        mobileMq.addListener(syncFabVisibility);
    }

    updateFabState('idle');

    micBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        void handleMicTap();
    });

    endBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        engine.stop();
    });
    endBtn?.addEventListener('pointerdown', (e) => e.preventDefault());

    sheetClose?.addEventListener('click', () => {
        sheet.close();
    });

    sheet.addEventListener('cancel', (e) => {
        // Allow Esc to close unless we're mid critical flow — always allow
        void e;
    });

    // Hold Option/Alt to talk, double-tap for hands-free: see dictation-shortcut.js.
    const optionKey = createOptionShortcut({
        isActive: () => engine.isSessionActive(),
        start: () => handleMicTap(),
        stop: () => engine.stop(),
    });

    document.addEventListener('keydown', (e) => {
        if (isMobileUi()) return;
        if (isTriggerKey(e)) {
            if (isBareTrigger(e)) {
                if (!e.repeat) optionKey.press();
                else if (optionKey.isDown()) e.preventDefault();
            } else {
                optionKey.otherKey(); // Alt together with Ctrl/⌘/Shift: a chord, not ours
            }
            return;
        }
        // Any other key while Option/Alt is down means Option+key (accents, Alt+Tab…).
        if (optionKey.isDown()) optionKey.otherKey();
        const meta = e.metaKey || e.ctrlKey;
        if (meta && e.shiftKey && (e.key === 'd' || e.key === 'D')) {
            e.preventDefault();
            void handleMicTap();
            return;
        }
        if (e.key === 'Escape' && engine.isSessionActive()) {
            e.preventDefault();
            e.stopPropagation();
            engine.stop();
        }
    }, true);

    document.addEventListener('keyup', (e) => {
        if (!isTriggerKey(e) || !optionKey.isDown()) return;
        // Stop Windows/Linux browsers from focusing their menu bar when Alt is let go.
        e.preventDefault();
        optionKey.release();
    }, true);
    window.addEventListener('blur', () => optionKey.release());

    async function handleMicTap() {
        if (isMobileUi()) return;
        const onboarded = Boolean(getPref(DICTATION_ONBOARDED_KEY, false));
        if (!onboarded) {
            const ok = await runOnboarding(currentLang);
            if (!ok) return;
            setPref(DICTATION_ONBOARDED_KEY, true);
        }

        // Ensure we have a target before starting
        const target = hooks.getTarget();
        if (!target?.el) {
            hooks.notify?.('Click in the document first, then speak.');
        }

        const result = await engine.toggle();
        if (result === 'needs-consent') {
            showCloudConsent(engine.getLang());
        }
    }

    /**
     * @param {string} status
     */
    function updateFabState(status) {
        root.dataset.status = status;
        const active =
            status === 'listening' ||
            status === 'paused' ||
            status === 'needs-consent' ||
            status === 'loading';
        root.classList.toggle('is-active', active);
        root.classList.toggle('is-listening', status === 'listening');
        root.classList.toggle('is-paused', status === 'paused');
        root.classList.toggle('is-loading', status === 'loading');

        const icon = micBtn?.querySelector('i');
        if (icon) {
            icon.className =
                status === 'listening'
                    ? 'fas fa-pause'
                    : status === 'paused'
                        ? 'fas fa-play'
                        : status === 'loading'
                            ? 'fas fa-spinner fa-spin'
                            : 'fas fa-microphone';
        }
        if (micBtn) {
            const label =
                status === 'listening'
                    ? 'Pause dictation'
                    : status === 'paused'
                        ? 'Resume dictation'
                        : status === 'loading'
                            ? 'Cancel voice model download'
                            : `Start dictation — hold ${shortcut} to talk, double-tap for hands-free`;
            micBtn.setAttribute('aria-label', label);
            micBtn.title = label;
        }
        if (endBtn) {
            endBtn.hidden = !active;
            endBtn.title = 'Stop dictation';
            endBtn.setAttribute('aria-label', 'Stop dictation');
        }
        if (status === 'idle' && interimEl) {
            interimEl.hidden = true;
            interimEl.textContent = '';
        }
    }

    /**
     * @param {string} text
     */
    function withLeadingSpace(text) {
        const t = hooks.getTarget();
        if (!t?.el) return text;
        
        let before = '';
        if (t.field) {
            before = t.field.getText().slice(Math.max(0, t.start - 1), t.start);
        } else if (t.el.value !== undefined) {
            before = t.el.value.slice(Math.max(0, t.start - 1), t.start);
        } else {
            before = t.el.textContent?.slice(Math.max(0, t.start - 1), t.start) || '';
        }

        if (!before || /\s/.test(before) || text.startsWith('\n')) {
            return text;
        }
        // Don't add space before punctuation-only finals
        if (/^[।,?!.]/.test(text.trimStart())) {
            return text.trimStart();
        }
        return ' ' + text;
    }

    // --- Onboarding / sheets ---

    /**
     * Full first-run flow for a language. Returns true if ready to dictate.
     * @param {string} lang
     */
    async function runOnboarding(lang) {
        return new Promise((resolve) => {
            renderSheetIntro(lang, resolve);
            if (!sheet.open) sheet.showModal();
        });
    }

    /**
     * @param {string} lang
     * @param {(ok: boolean) => void} done
     */
    function renderSheetIntro(lang, done) {
        if (!sheetBody) return;
        const langLabel = 'हिंदी';
        sheetBody.innerHTML = `
            <div class="dictation-sheet-icon" aria-hidden="true"><i class="fas fa-microphone"></i></div>
            <h2 class="dictation-sheet-title">बोलकर लिखें</h2>
            <p class="dictation-sheet-sub">Voice dictation</p>
            <p class="dictation-sheet-copy">
                बोलें, और पाठ दस्तावेज़ में लिख जाएगा।
                ${useTiny
                    ? 'आपकी आवाज़ आपके कंप्यूटर पर ही पहचानी जाती है — कहीं भेजी नहीं जाती, इंटरनेट के बिना भी चलती है।'
                    : 'जहाँ संभव हो, आवाज़ आपके कंप्यूटर पर ही पहचानी जाती है — ऑफ़लाइन।'}
            </p>
            <p class="dictation-sheet-copy muted">
                ${useTiny
                    ? `Speak, and text appears as you talk. Recognition (${langLabel}) runs fully on this device; a one-time voice model download (about 30 MB) is saved for next time.`
                    : `Speak, and text appears in your document. Prefer on-device recognition (${langLabel}) when available.`}
            </p>
            <p class="dictation-sheet-copy">
                <strong>शॉर्टकट:</strong> <kbd>${shortcut}</kbd> दबाए रखकर बोलें, छोड़ते ही रुक जाएगा।
                दो बार जल्दी दबाने पर लगातार सुनता रहेगा।
            </p>
            <p class="dictation-sheet-copy muted">
                Shortcut: hold <kbd>${shortcut}</kbd> to talk, release to stop. Double-tap it to keep listening.
            </p>
            <div class="dictation-sheet-actions">
                <button type="button" class="dictation-sheet-primary" data-action="allow-mic"
                    title="Allow microphone access">
                    माइक की अनुमति दें · Allow microphone
                </button>
                <button type="button" class="dictation-sheet-secondary" data-action="cancel"
                    title="Not now">
                    अभी नहीं · Not now
                </button>
            </div>
        `;

        sheetBody.querySelector('[data-action="cancel"]')?.addEventListener('click', () => {
            sheet.close();
            done(false);
        });

        sheetBody.querySelector('[data-action="allow-mic"]')?.addEventListener('click', async () => {
            const result = await engine.requestMic();
            if (result !== 'granted') {
                renderDenied(done);
                return;
            }
            await continueAfterMic(lang, done);
        });
    }

    /**
     * @param {string} lang
     * @param {(ok: boolean) => void} done
     */
    async function continueAfterMic(lang, done) {
        if (useTiny) {
            await downloadTinyModel(lang, done);
            return;
        }
        const avail = await probePackAvailability(lang);
        if (avail === 'available') {
            sheet.close();
            done(true);
            return;
        }
        if (avail === 'downloadable' || avail === 'downloading' || avail === 'unsupported') {
            if (avail === 'unsupported') {
                // No pack API — need cloud consent
                renderCloudConsent(lang, done);
                return;
            }
            renderPackProgress(lang);
            const ok = await installLanguagePack(lang);
            // Re-probe
            let state = await probePackAvailability(lang);
            if (!ok || state !== 'available') {
                // Poll briefly while downloading
                for (let i = 0; i < 20 && state === 'downloading'; i += 1) {
                    await sleep(500);
                    state = await probePackAvailability(lang);
                }
            }
            if (state === 'available') {
                sheet.close();
                done(true);
                return;
            }
            // Pack failed / unavailable → cloud consent
            renderCloudConsent(lang, done);
            return;
        }
        // unavailable
        renderCloudConsent(lang, done);
    }

    /**
     * One-time TinyASR model download with a real progress bar. Cached models skip it.
     * @param {string} lang
     * @param {(ok: boolean) => void} done
     */
    async function downloadTinyModel(lang, done) {
        const pack = MODEL_PACK;
        if (await isModelCached(pack)) {
            sheet.close();
            done(true);
            return;
        }
        renderTinyProgress(pack);
        const bar = sheetBody?.querySelector('.dictation-progress-bar');
        const label = sheetBody?.querySelector('[data-role="progress-label"]');
        const track = sheetBody?.querySelector('.dictation-progress');
        progressSink = (loaded, total) => {
            const pct = total ? Math.min(100, (loaded / total) * 100) : 0;
            if (bar) bar.style.width = `${pct.toFixed(1)}%`;
            if (track) track.setAttribute('aria-valuenow', String(Math.round(pct)));
            if (label) {
                label.textContent = `${Math.round(pct)}% · ${(loaded / 1e6).toFixed(0)} / ${(total / 1e6).toFixed(0)} MB`;
            }
        };
        try {
            await engine.prefetch(lang);
            progressSink = null;
            sheet.close();
            done(true);
        } catch (err) {
            progressSink = null;
            console.error('[dictation] model download failed', err);
            renderTinyDownloadFailed(lang, done);
        }
    }

    /** @param {{label: string, bytes: number}} pack */
    function renderTinyProgress(pack) {
        if (!sheetBody) return;
        const mb = Math.round(pack.bytes / 1e6);
        sheetBody.innerHTML = `
            <div class="dictation-sheet-icon" aria-hidden="true"><i class="fas fa-download"></i></div>
            <h2 class="dictation-sheet-title">${pack.label} आवाज़ मॉडल</h2>
            <p class="dictation-sheet-sub">Downloading voice model · one time only</p>
            <p class="dictation-sheet-copy">
                लगभग ${mb} MB, सिर्फ़ एक बार। इसके बाद यह आपके कंप्यूटर पर सहेजा रहेगा और
                इंटरनेट के बिना भी चलेगा।
            </p>
            <div class="dictation-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100"
                aria-valuenow="0" aria-label="Downloading voice model">
                <div class="dictation-progress-bar is-determinate" style="width:0%"></div>
            </div>
            <p class="dictation-sheet-copy muted" data-role="progress-label" aria-live="off">0%</p>
        `;
    }

    /**
     * @param {string} lang
     * @param {(ok: boolean) => void} done
     */
    function renderTinyDownloadFailed(lang, done) {
        if (!sheetBody) return;
        sheetBody.innerHTML = `
            <div class="dictation-sheet-icon is-error" aria-hidden="true"><i class="fas fa-triangle-exclamation"></i></div>
            <h2 class="dictation-sheet-title">मॉडल डाउनलोड नहीं हुआ</h2>
            <p class="dictation-sheet-sub">Could not download the voice model</p>
            <p class="dictation-sheet-copy">
                इंटरनेट कनेक्शन जाँचें और फिर कोशिश करें।
            </p>
            <div class="dictation-sheet-actions">
                <button type="button" class="dictation-sheet-primary" data-action="retry"
                    title="Try again">
                    फिर कोशिश करें · Retry
                </button>
                <button type="button" class="dictation-sheet-secondary" data-action="cancel"
                    title="Not now">
                    अभी नहीं · Not now
                </button>
            </div>
        `;
        sheetBody.querySelector('[data-action="retry"]')?.addEventListener('click', () => {
            void downloadTinyModel(lang, done);
        });
        sheetBody.querySelector('[data-action="cancel"]')?.addEventListener('click', () => {
            sheet.close();
            done(false);
        });
    }

    /**
     * @param {string} lang
     * @returns {Promise<boolean>}
     */
    function runPackDownload(lang) {
        return new Promise(async (resolve) => {
            renderPackProgress(lang);
            if (!sheet.open) sheet.showModal();
            const ok = await installLanguagePack(lang);
            let state = await probePackAvailability(lang);
            for (let i = 0; i < 20 && state === 'downloading'; i += 1) {
                await sleep(500);
                state = await probePackAvailability(lang);
            }
            if (state === 'available' || ok) {
                sheet.close();
                resolve(true);
                return;
            }
            renderCloudConsent(lang, resolve);
        });
    }

    /** @param {string} lang */
    function renderPackProgress(lang) {
        if (!sheetBody) return;
        const name = 'हिंदी';
        sheetBody.innerHTML = `
            <div class="dictation-sheet-icon" aria-hidden="true"><i class="fas fa-download"></i></div>
            <h2 class="dictation-sheet-title">${name} भाषा पैक</h2>
            <p class="dictation-sheet-sub">Downloading language pack</p>
            <p class="dictation-sheet-copy">
                ${name} भाषा पैक डाउनलोड हो रहा है… यह सिर्फ़ एक बार होगा।
            </p>
            <div class="dictation-progress" role="progressbar" aria-valuetext="Downloading">
                <div class="dictation-progress-bar"></div>
            </div>
            <div class="dictation-sheet-actions">
                <button type="button" class="dictation-sheet-secondary" data-action="bg"
                    title="Keep downloading in the background">
                    पृष्ठभूमि में जारी रखें · Continue in background
                </button>
            </div>
        `;
        sheetBody.querySelector('[data-action="bg"]')?.addEventListener('click', () => {
            sheet.close();
        });
    }

    /**
     * @param {string} lang
     */
    function showCloudConsent(lang) {
        renderCloudConsent(lang, async (ok) => {
            if (ok) {
                sheet.close();
                await engine.continueWithCloud();
            } else {
                sheet.close();
                engine.stop();
            }
        });
        if (!sheet.open) sheet.showModal();
    }

    /**
     * @param {string} lang
     * @param {(ok: boolean) => void} done
     */
    function renderCloudConsent(lang, done) {
        if (!sheetBody) return;
        const name = 'हिंदी';
        sheetBody.innerHTML = `
            <div class="dictation-sheet-icon is-warn" aria-hidden="true"><i class="fas fa-cloud"></i></div>
            <h2 class="dictation-sheet-title">ऑनलाइन पहचान?</h2>
            <p class="dictation-sheet-sub">Use online recognition?</p>
            <p class="dictation-sheet-copy">
                आपके कंप्यूटर पर ${name} पहचान उपलब्ध नहीं है। क्या हम Google की ऑनलाइन सेवा का उपयोग करें?
                आपकी आवाज़ पहचान के लिए भेजी जाएगी, कहीं सहेजी नहीं जाएगी।
            </p>
            <p class="dictation-sheet-copy muted">
                On-device ${name} recognition is unavailable. Allow Google’s online service?
                Audio is sent for recognition only — this app does not record or store it.
            </p>
            <div class="dictation-sheet-actions">
                <button type="button" class="dictation-sheet-primary" data-action="allow"
                    title="Allow online recognition">
                    अनुमति दें · Allow
                </button>
                <button type="button" class="dictation-sheet-secondary" data-action="deny"
                    title="Cancel">
                    रद्द करें · Cancel
                </button>
            </div>
        `;
        sheetBody.querySelector('[data-action="allow"]')?.addEventListener('click', () => done(true));
        sheetBody.querySelector('[data-action="deny"]')?.addEventListener('click', () => done(false));
    }

    function showDeniedSheet() {
        renderDenied(() => {});
        if (!sheet.open) sheet.showModal();
    }

    /** @param {(ok: boolean) => void} [done] */
    function renderDenied(done) {
        if (!sheetBody) return;
        sheetBody.innerHTML = `
            <div class="dictation-sheet-icon is-error" aria-hidden="true"><i class="fas fa-microphone-slash"></i></div>
            <h2 class="dictation-sheet-title">माइक ब्लॉक है</h2>
            <p class="dictation-sheet-sub">Microphone blocked</p>
            <p class="dictation-sheet-copy">
                बोलकर लिखने के लिए माइक्रोफ़ोन की अनुमति चाहिए।
            </p>
            <ol class="dictation-sheet-steps">
                <li>Address bar में <strong>🔒</strong> या साइट सेटिंग्स आइकन पर क्लिक करें</li>
                <li><strong>Microphone</strong> → <strong>Allow</strong> चुनें</li>
                <li>पेज रीफ़्रेश करें, फिर फिर से माइक बटन दबाएँ</li>
            </ol>
            <p class="dictation-sheet-copy muted">
                Chrome: click the lock icon in the address bar → Site settings → Microphone → Allow, then refresh.
            </p>
            <div class="dictation-sheet-actions">
                <button type="button" class="dictation-sheet-primary" data-action="close"
                    title="Got it">
                    समझ गया · Got it
                </button>
            </div>
        `;
        sheetBody.querySelector('[data-action="close"]')?.addEventListener('click', () => {
            sheet.close();
            done?.(false);
        });
    }

    return {
        engine,
        stop: () => engine.stop(),
    };
}

/** @param {number} ms */
function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}
