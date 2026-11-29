import { test, expect } from '@playwright/test';

/**
 * The header must be the same height before and after the app mounts.
 *
 * `#formatToolbar` ships with `hidden` and js/editor/toolbar.js clears it once
 * the commands are wired. On the desktop layout it is a flex item in the
 * header row, so while it was collapsed to `display: none` the header was
 * 20px shorter and `--chrome-top` (which offsets the whole app body, and sizes
 * `.editor-stage`) was 20px too small. Everything below the header then
 * dropped the moment main.js ran — measured at CLS 0.24 on desktop, against a
 * "good" budget of 0.1.
 *
 * Both halves of the fix are pinned here: css/editor.css reserves the
 * toolbar's box with `visibility` rather than collapsing it, and
 * css/tokens.css states the header's real height so the CSS and main.js's own
 * measurement agree from the first paint.
 */

/** Hold main.js in flight: what the stylesheets alone lay out. */
async function openWithoutApp(page, width, height = 900) {
  await page.setViewportSize({ width, height });
  let release;
  const held = new Promise((r) => (release = r));
  await page.route('**/js/main.js', async (route) => {
    await held;
    await route.continue();
  });
  // `commit`: a module script blocks DOMContentLoaded, and this one is held.
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('.header-frame')).toBeVisible();
  return release;
}

const geometry = (page) => page.evaluate(() => ({
  headerH: Math.round(document.querySelector('.header-frame').getBoundingClientRect().height),
  // --chrome-top computes to its `calc()` text until something uses it, so
  // read the offset it actually produces on the app body.
  chromeTop: Math.round(parseFloat(getComputedStyle(document.querySelector('.app-body')).paddingTop)),
  stageTop: Math.round(document.querySelector('.editor-stage').getBoundingClientRect().top),
}));

// 1024px is the desktop boundary; 1023px is the last mobile width.
for (const [label, width] of [['desktop', 1280], ['desktop boundary', 1024], ['mobile', 393], ['mobile boundary', 1023]]) {
  test(`${label} (${width}px): the header does not change height when the app mounts`, async ({ page }) => {
    const release = await openWithoutApp(page, width);
    const before = await geometry(page);

    release();
    await page.waitForFunction(() => window.__uxInitComplete);
    await expect.poll(async () => (await geometry(page)).headerH).toBe(before.headerH);
    const after = await geometry(page);

    expect(after, 'the app mount must not move the header or the app body').toEqual(before);
    // The token is what reserves the space, so the editor stage has to start
    // exactly under the header before main.js has measured anything.
    expect(before.stageTop, '--chrome-top disagrees with the rendered header').toBe(before.headerH);
  });
}

test('desktop: the toolbar keeps its box while it waits for the app, and is not interactive', async ({ page }) => {
  const release = await openWithoutApp(page, 1280);
  const toolbar = page.locator('#formatToolbar');
  await expect(toolbar).toBeHidden();                 // visibility:hidden counts as hidden
  const reserved = await toolbar.boundingBox();
  expect(reserved, 'the toolbar must still take up space in the header row').not.toBeNull();
  expect(reserved.height).toBeGreaterThan(40);

  release();
  await page.waitForFunction(() => window.__uxInitComplete);
  await expect(toolbar).toBeVisible();
  const shown = await toolbar.boundingBox();
  expect(Math.round(shown.height)).toBe(Math.round(reserved.height));
  expect(Math.round(shown.y)).toBe(Math.round(reserved.y));
});

test('desktop: loading the app shifts the layout well inside the "good" CLS budget', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  // Hold main.js just long enough that the stylesheets get to paint first —
  // the ordering every real visitor sees, and the one a fast local machine
  // would otherwise skip, hiding the shift this test exists to catch.
  await page.route('**/js/main.js', async (route) => {
    await new Promise((r) => setTimeout(r, 500));
    await route.continue();
  });
  await page.goto('/', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__uxInitComplete);
  await page.waitForTimeout(2000);
  // Good is < 0.1; this was 0.24 when the header grew on mount.
  expect(await page.evaluate(() => window.__cls)).toBeLessThan(0.02);
});
