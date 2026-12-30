import { test, expect } from '@playwright/test';
import { gzipSync } from 'node:zlib';

/**
 * Offline voice typing (TinyASR): first use downloads a ~30 MB model once.
 * These tests never download the real model — the model hosts are stubbed with
 * a corrupt file, which exercises the first-use sheet, the checksum guard and
 * the retry path, and proves nothing bad is cached.
 */

test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  },
});

const MODEL_HOSTS = ['**/*.r2.dev/**', '**/huggingface.co/**', '**/raw.githubusercontent.com/**'];

async function openApp(page) {
  await page.goto('/');
  await page.waitForFunction(() => window.__uxInitComplete);
  const mic = page.locator('.dictation-mic');
  test.skip(!(await mic.isVisible()), 'dictation is not offered in this viewport/browser');
  const tiny = await page.evaluate(async () => {
    const { isTinyAsrSupported } = await import('/js/tinyasr/engine.js');
    return isTinyAsrSupported();
  });
  test.skip(!tiny, 'TinyASR needs WebAssembly SIMD and AudioWorklet');
  return mic;
}

test.describe('TinyASR first-use download', () => {
  test('shows the one-time download sheet, rejects a corrupt model and offers retry', async ({ page }) => {
    const requests = [];
    for (const host of MODEL_HOSTS) {
      await page.route(host, (route) => {
        requests.push(route.request().url());
        route.fulfill({
          status: 200,
          contentType: 'application/gzip',
          body: gzipSync(Buffer.from('not a real model')),
        });
      });
    }

    const mic = await openApp(page);
    await mic.click();
    await page.locator('[data-action="allow-mic"]').click();

    // Failure surfaces with a retry button instead of hanging or silently falling back.
    const sheet = page.locator('#dictationSheet');
    await expect(sheet.locator('[data-action="retry"]')).toBeVisible({ timeout: 30_000 });
    await expect(sheet).toContainText('Could not download the voice model');

    // A model that failed its checksum is never kept.
    const cached = await page.evaluate(async () => {
      const keys = await (await caches.open('bpnt-tinyasr-v1')).keys();
      return keys.map((r) => r.url).filter((u) => u.includes('models.bpnt.invalid'));
    });
    expect(cached).toEqual([]);

    // Retry goes back to the download sheet and tries again.
    const before = requests.length;
    await sheet.locator('[data-action="retry"]').click();
    await expect.poll(() => requests.length, { timeout: 30_000 }).toBeGreaterThan(before);
    await expect(sheet.locator('[data-action="retry"]')).toBeVisible({ timeout: 30_000 });

    // Declining leaves the editor usable and dictation idle.
    await sheet.locator('[data-action="cancel"]').click();
    await expect(sheet).not.toHaveAttribute('open', '');
    await expect(page.locator('#dictationFab')).toHaveAttribute('data-status', 'idle');
  });

  test('onboarding copy promises on-device recognition and a one-time download', async ({ page }) => {
    const mic = await openApp(page);
    await mic.click();
    const sheet = page.locator('#dictationSheet');
    await expect(sheet).toContainText('one-time voice model download');
    await expect(sheet).toContainText('fully on this device');
  });

  test('dictation is Hindi-only: no language switch, no English model', async ({ page }) => {
    await openApp(page);
    await expect(page.locator('.dictation-lang')).toHaveCount(0);
    const modelUrls = await page.evaluate(async () => {
      const { MODEL_PACK } = await import('/js/tinyasr/config.js');
      return MODEL_PACK.urls;
    });
    expect(modelUrls.join(' ')).not.toContain('en-ru-uk');
  });

  test('Ctrl+Shift+Space starts dictation without typing a space; the mic advertises the shortcut', async ({ page }) => {
    const mic = await openApp(page);
    await expect(mic).toHaveAttribute('title', /Ctrl\+Shift\+Space|⌘⇧Space/);

    const field = page.locator('[data-field="event_date_place"]').first();
    await field.click();
    await field.evaluate((el) => {
      el.textContent = 'अ';
    });
    await field.click();

    await page.keyboard.down('Control');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Space');
    await page.keyboard.up('Shift');
    await page.keyboard.up('Control');

    // First use → the onboarding sheet (which proves the chord reached dictation) …
    await expect(page.locator('#dictationSheet')).toHaveAttribute('open', '');
    await expect(page.locator('#dictationSheet')).toContainText('Shortcut');
    // … and the chord itself typed nothing into the document.
    await expect(field).toHaveText('अ');
  });
});

