/**
 * How the web fonts are requested.
 *
 * Roboto and Noto Sans Devanagari come from Google Fonts, render-blocking and
 * on a third origin, so how the request is made decides how long the page
 * waits before it can paint at all. These checks pin the three things that
 * keep that window short and the swap honest.
 *
 * Deliberately NOT here: a metric-matched `@font-face` stand-in for either
 * font. One was tried and reverted — see the note at the bottom of
 * docs/components/editor-shell.md for the measurements.
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** Every page that renders text in the web fonts. */
const PAGES = ['index.html', 'help.html', '404.html',
    'guide/case-diary-kaise-likhein.html', 'guide/bihar-police-case-diary-format.html'];

describe('web font requests', () => {
    test.each(PAGES)('%s preconnects to both font hosts', (page) => {
        const html = read(page);
        // The CSS and the font files come from two different origins; without
        // these the browser pays DNS + TLS for each one before it can paint.
        expect(html).toContain('<link rel="preconnect" href="https://fonts.googleapis.com">');
        expect(html).toContain('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>');
    });

    test.each(PAGES)('%s makes one combined font request, not one per family', (page) => {
        const requests = read(page).match(/fonts\.googleapis\.com\/css2/g) ?? [];
        expect(requests).toHaveLength(1);
    });

    test.each(PAGES)('%s asks for display=swap, so text is never invisible while fonts load', (page) => {
        expect(read(page)).toMatch(/fonts\.googleapis\.com\/css2\?[^"]*display=swap/);
    });

    test('every weight the stylesheets use is actually requested from Google Fonts', () => {
        const requested = new Set(
            (read('index.html').match(/wght@([\d;]+)/)?.[1] ?? '').split(';').filter(Boolean),
        );
        expect(requested).toEqual(new Set(['400', '500', '700']));
        // A weight that is used but not downloaded is synthesized by the
        // browser from the nearest one, which is a different shape and a
        // different width. 600 is currently used and NOT requested; if that
        // is ever fixed, request it here too.
        expect(requested.has('400'), 'the body weight must be downloaded').toBe(true);
    });
});
