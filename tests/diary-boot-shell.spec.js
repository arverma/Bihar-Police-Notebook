import { test, expect } from '@playwright/test';

/**
 * The blank diary page is painted from HTML (cloned out of #diaryPageTemplate)
 * before js/main.js finishes, so th.left-column can be LCP. The live editor
 * removes [data-bp-boot-shell] on mount.
 */

/** Hold main.js so only the sync boot script + CSS have run. */
async function openWithoutApp(page, { letterLast = false } = {}) {
  await page.setViewportSize({ width: 393, height: 851 });
  let release;
  const held = new Promise((r) => (release = r));
  await page.route('**/js/main.js', async (route) => {
    await held;
    await route.continue();
  });
  if (letterLast) {
    await page.addInitScript(() => {
      localStorage.setItem('lastActiveDocType', 'letter');
      localStorage.removeItem('lastActiveDocId');
    });
  } else {
    await page.addInitScript(() => {
      localStorage.removeItem('lastActiveDocType');
      localStorage.removeItem('lastActiveDocId');
    });
  }
  await page.goto('/', { waitUntil: 'commit' });
  return release;
}

test('before the app mounts, the diary boot shell paints th.left-column', async ({ page }) => {
  const release = await openWithoutApp(page);
  const shell = page.locator('#diaryPages [data-bp-boot-shell]');
  await expect(shell).toBeVisible();
  await expect(shell.locator('th.left-column')).toBeVisible();
  await expect(shell.locator('th.left-column')).toContainText('कार्रवाई');
  // One shell only — no duplicate pages while waiting on JS.
  await expect(page.locator('#diaryPages .diary-page')).toHaveCount(1);

  release();
  await page.waitForFunction(() => window.__uxInitComplete === true);
  await expect(page.locator('[data-bp-boot-shell]')).toHaveCount(0);
  await expect(page.locator('.editor-diary .bp-doc-diary .diary-page').first()).toBeVisible();
  await expect(page.locator('.editor-diary th.left-column').first()).toBeVisible();
});

test('letter-last visits hide the diary boot shell before main.js runs', async ({ page }) => {
  const release = await openWithoutApp(page, { letterLast: true });
  // Letter wrapper may still have zero height (empty #letterPages) before the
  // app mounts — assert display, not Playwright "visible".
  await expect.poll(async () => page.locator('.editor-diary').evaluate((el) => getComputedStyle(el).display)).toBe('none');
  await expect.poll(async () => page.locator('.editor-letter').evaluate((el) => getComputedStyle(el).display)).not.toBe('none');
  await expect(page.locator('[data-bp-boot-shell]')).toHaveCount(0);

  release();
  await page.waitForFunction(() => window.__uxInitComplete === true);
  // Still on letter after startup (empty history → new letter).
  await expect(page.locator('.editor-letter')).toBeVisible();
  await expect(page.locator('.editor-diary')).toBeHidden();
  await expect(page.locator('[data-bp-boot-shell]')).toHaveCount(0);
});

test('mounting the diary editor does not leave a duplicate boot page', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 851 });
  await page.addInitScript(() => {
    localStorage.removeItem('lastActiveDocType');
    localStorage.removeItem('lastActiveDocId');
  });
  await page.goto('/');
  await page.waitForFunction(() => window.__uxInitComplete === true);
  await expect(page.locator('[data-bp-boot-shell]')).toHaveCount(0);
  // Live editor owns the pages; add-page button is a sibling, not a second shell.
  const pages = page.locator('.editor-diary .bp-doc-diary .diary-page');
  await expect(pages).toHaveCount(1);
  await expect(pages.first().locator('th.left-column')).toBeVisible();
});
