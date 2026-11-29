/**
 * Boxes that must be reserved before their content arrives.
 *
 * Anything the browser cannot size until a file loads pushes the rest of the
 * page around when it does (CLS). The header logo is the one such box in the
 * static markup; images inside a document are covered by
 * js/editor/images.test.js, and the web fonts by ./fonts.test.js.
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** Intrinsic size declared by images/bihar-police-logo.svg. */
function logoIntrinsicRatio() {
    const svg = read('images/bihar-police-logo.svg').slice(0, 400);
    const w = Number(svg.match(/\bwidth="([\d.]+)"/)[1]);
    const h = Number(svg.match(/\bheight="([\d.]+)"/)[1]);
    return w / h;
}

describe('header logo', () => {
    test('the width/height attributes match the SVG, so its box is the right shape before it loads', () => {
        const img = read('index.html').match(/<img[^>]*bihar-police-logo\.svg[\s\S]*?>/)[0];
        const w = Number(img.match(/\bwidth="(\d+)"/)[1]);
        const h = Number(img.match(/\bheight="(\d+)"/)[1]);
        // The stylesheet fixes the height and leaves the width to the ratio,
        // so a wrong ratio here re-flows the whole header row on load.
        expect(w / h).toBeCloseTo(logoIntrinsicRatio(), 2);
    });

    test.each(['css/editor.css', 'css/layout-shell.css'])(
        '%s pins the logo aspect-ratio as well as its height',
        (file) => {
            const rule = read(file).match(/\.bihar-police-logo-header\s*\{[\s\S]*?\}/)[0];
            expect(rule).toMatch(/height:\s*28px/);
            const ratio = rule.match(/aspect-ratio:\s*([\d.]+)\s*\/\s*([\d.]+)/);
            expect(ratio, `${file}: no aspect-ratio on the logo`).not.toBeNull();
            expect(Number(ratio[1]) / Number(ratio[2])).toBeCloseTo(logoIntrinsicRatio(), 2);
        },
    );
});
