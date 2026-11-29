/**
 * Layout stability of the web fonts.
 *
 * Roboto and Noto Sans Devanagari arrive from Google Fonts with
 * `display=swap`, so text first paints in whatever the device can supply.
 * css/fonts.css pins that first paint to the same font through `local()`
 * wherever the device has it, and a stack only benefits while it actually
 * names that stand-in. These checks fail when a new `font-family` forgets
 * one, or when a page stops loading fonts.css / preconnecting to the font
 * hosts.
 */
import { describe, test, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** Every page that renders text in the web fonts. */
const PAGES = ['index.html', 'help.html', '404.html',
    'guide/case-diary-kaise-likhein.html', 'guide/bihar-police-case-diary-format.html'];

/** The web fonts. Each one's local stand-in is named "<font> Local". */
const WEB_FONTS = ['Roboto', 'Noto Sans Devanagari'];

/** Sources carrying `font-family` declarations: the stylesheets and the pages' inline CSS. */
const SOURCES = [
    ...readdirSync(join(ROOT, 'css')).filter((f) => f.endsWith('.css') && f !== 'fonts.css').map((f) => `css/${f}`),
    ...PAGES,
];

describe('web font stand-ins', () => {
    test('fonts.css names each web font as its own local stand-in, and downloads nothing', () => {
        const css = read('css/fonts.css');
        for (const font of WEB_FONTS) {
            const rule = css.match(new RegExp(`font-family: "${font} Local";[^}]*`));
            expect(rule, `no "${font} Local" rule`).not.toBeNull();
            // The same family, or the stand-in is not metric-identical.
            expect(rule[0]).toMatch(new RegExp(`src:\\s*local\\("${font}"\\);`));
        }
        expect(css).not.toMatch(/src:[^;]*url\(/);
    });

    test.each(SOURCES)('%s names the stand-in after every web font', (file) => {
        const text = read(file);
        for (const decl of text.match(/font-family\s*:[^;}\n]*/g) ?? []) {
            for (const font of WEB_FONTS) {
                // `"Roboto-Medium"` and the like are different names, not this font.
                if (!new RegExp(`(['"])${font}\\1`).test(decl)) continue;
                expect(decl, `${file}: "${font}" without its stand-in in ${decl.trim()}`)
                    .toMatch(new RegExp(`(['"])${font}\\1\\s*,\\s*(['"])${font} Local\\2`));
            }
        }
    });

    test.each(PAGES)('%s loads fonts.css and preconnects to the font hosts', (page) => {
        const html = read(page);
        expect(html).toMatch(/<link rel="stylesheet" href="[^"]*css\/fonts\.css">/);
        expect(html).toContain('<link rel="preconnect" href="https://fonts.googleapis.com">');
        expect(html).toContain('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>');
        // One combined request, not one render-blocking request per family.
        expect(html.match(/fonts\.googleapis\.com\/css2/g) ?? []).toHaveLength(1);
    });

    test('the Google Fonts request still asks for display=swap', () => {
        for (const page of PAGES) {
            expect(read(page)).toMatch(/fonts\.googleapis\.com\/css2\?[^"]*display=swap/);
        }
    });
});
