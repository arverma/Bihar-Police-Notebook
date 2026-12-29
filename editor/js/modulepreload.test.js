/**
 * Cold-start module graph is fetched in parallel via <link rel="modulepreload">.
 * Without these, js/main.js walks a 5–6 level import chain serially before the
 * diary page (th.left-column) can paint.
 */
import { describe, test, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');

describe('modulepreload for cold-start graph', () => {
    const hrefs = [...html.matchAll(/<link\s+rel="modulepreload"\s+href="([^"]+)"\s*>/g)].map((m) => m[1]);

    test('preloads the entry module and the TipTap vendor bundle', () => {
        expect(hrefs).toContain('js/main.js');
        expect(hrefs).toContain('vendor/tiptap/tiptap.esm.js');
    });

    test('preloads the diary mount chain that clones #diaryPageTemplate', () => {
        for (const path of [
            'js/diary-sheet.js',
            'js/editor/doc-sheet.js',
            'js/editor/mount.js',
            'js/editor/page-views.js',
            'js/editor/pager/plugin.js',
        ]) {
            expect(hrefs, path).toContain(path);
        }
    });

    test('every modulepreload href exists on disk', () => {
        expect(hrefs.length).toBeGreaterThan(20);
        for (const href of hrefs) {
            expect(existsSync(join(ROOT, href)), href).toBe(true);
        }
    });
});
