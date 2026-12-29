/**
 * HTML-first diary boot shell: clone #diaryPageTemplate into #diaryPages
 * before the module graph runs, and clear it when createDocSheet mounts.
 */
import { describe, test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const docSheet = readFileSync(join(ROOT, 'js/editor/doc-sheet.js'), 'utf8');

describe('diary boot shell', () => {
    test('index.html clones #diaryPageTemplate into #diaryPages before main.js', () => {
        expect(html).toContain('data-bp-boot-shell');
        expect(html).toContain('diaryPageTemplate');
        expect(html).toContain("getItem('lastActiveDocType') === 'letter'");
        // Sync boot script must run before the deferred module entry.
        const bootAt = html.indexOf("page.setAttribute('data-bp-boot-shell'");
        const mainAt = html.indexOf('<script type="module" src="js/main.js">');
        expect(bootAt).toBeGreaterThan(-1);
        expect(mainAt).toBeGreaterThan(bootAt);
    });

    test('createDocSheet removes the boot shell before TipTap mounts', () => {
        const fn = docSheet.slice(docSheet.indexOf('export function createDocSheet'));
        const removeAt = fn.indexOf('[data-bp-boot-shell]');
        const editorAt = fn.indexOf('const editor = createDocEditor');
        expect(removeAt).toBeGreaterThan(-1);
        expect(editorAt).toBeGreaterThan(removeAt);
    });
});
