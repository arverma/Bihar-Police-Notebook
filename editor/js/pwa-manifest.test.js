// Guards PWA installability: the browser's install UI requires a linked manifest
// with an `id` and real icon files.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const editorDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(resolve(editorDir, 'manifest.webmanifest'), 'utf8'));
const indexHtml = readFileSync(resolve(editorDir, 'index.html'), 'utf8');

describe('PWA manifest', () => {
    it('has the fields install requires', () => {
        expect(manifest.id).toBeTruthy();
        expect(manifest.name).toBeTruthy();
        expect(manifest.start_url).toBeTruthy();
        expect(manifest.display).toBe('standalone');
    });

    it('declares 192 and 512 icons plus a maskable one, and every file exists', () => {
        const has = (size, purpose) =>
            manifest.icons.some((i) => i.sizes === size && i.purpose === purpose);
        expect(has('192x192', 'any')).toBe(true);
        expect(has('512x512', 'any')).toBe(true);
        expect(has('512x512', 'maskable')).toBe(true);
        for (const icon of manifest.icons) {
            expect(existsSync(resolve(editorDir, icon.src)), icon.src).toBe(true);
        }
    });

    it('is linked from index.html, and the header has no install button', () => {
        expect(indexHtml).toMatch(/<link rel="manifest" href="manifest\.webmanifest">/);
        // Install is offered by the browser's own UI (address bar / menu), not in the app header.
        expect(indexHtml).not.toMatch(/<install[\s>]/);
    });
});
