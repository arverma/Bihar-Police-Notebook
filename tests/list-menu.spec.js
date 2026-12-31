import { test, expect } from '@playwright/test';
import { openFresh, setCaret } from './pagination-helpers.js';

async function ready(page) {
  await openFresh(page);
  await setCaret(page, { page: 0, col: 'right' });
  await page.keyboard.insertText('अमन');
}

test('the numbered-list button stays on the toolbar and still works', async ({ page }) => {
  await ready(page);
  await page.locator('#formatToolbar > [data-cmd="list:ordered"]').click();
  await expect(page.locator('.ProseMirror ol, [contenteditable] ol').first()).toBeVisible();
});

test('the arrow opens a menu with both list types; bulleted applies and closes it', async ({ page }) => {
  await ready(page);
  const toggle = page.locator('#listMenuToggle');
  const menu = page.locator('#listMenu');
  await expect(menu).toBeHidden();
  await toggle.click();
  await expect(menu).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(menu.locator('[data-cmd]')).toHaveCount(2);

  await menu.locator('[data-cmd="list:bullet"]').click();
  await expect(menu).toBeHidden();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('[contenteditable] ul').first()).toBeVisible();
  // The bulleted button is now the visible one, and is pressed.
  await expect(page.locator('#formatToolbar > [data-cmd="list:bullet"]')).toHaveAttribute('aria-pressed', 'true');
});

test('Esc and an outside click close the menu', async ({ page }) => {
  await ready(page);
  const menu = page.locator('#listMenu');
  await page.locator('#listMenuToggle').click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.locator('#listMenuToggle').click();
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 400);
  await expect(menu).toBeHidden();
});

test('the visible button of each dropdown shows the command used last, and remembers it', async ({ page }) => {
  await ready(page);
  const bar = page.locator('#formatToolbar');
  // Defaults.
  await expect(bar.locator('[data-cmd="bold"]')).toBeVisible();
  await expect(bar.locator('[data-cmd="align:justify"]')).toBeVisible();
  await expect(bar.locator('[data-cmd="list:ordered"]')).toBeVisible();

  const pick = async (toggle, menu, cmd) => {
    await page.locator(toggle).click();
    await page.locator(`${menu} [data-cmd="${cmd}"]`).click();
  };
  await pick('#textMenuToggle', '#textMenu', 'italic');
  await pick('#alignMenuToggle', '#alignMenu', 'align:center');
  await pick('#listMenuToggle', '#listMenu', 'list:bullet');

  await expect(bar.locator('> [data-cmd="italic"]')).toBeVisible();
  await expect(bar.locator('> [data-cmd="bold"]')).toHaveCount(0);
  // Nothing becomes unreachable: bold is still in the menu.
  await page.locator('#textMenuToggle').click();
  await expect(page.locator('#textMenu [data-cmd="bold"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bar.locator('> [data-cmd="align:center"]')).toBeVisible();
  await expect(bar.locator('> [data-cmd="list:bullet"]')).toBeVisible();
  await expect(bar.locator('> [data-cmd="list:bullet"]')).toHaveAttribute('aria-label', 'Bulleted list');
  await expect(bar.locator('> [data-cmd="italic"]')).toHaveAttribute('title', /Italic \(Ctrl\+I\)/);

  // The visible button is itself a working button for that command.
  await expect(bar.locator('> [data-cmd="list:bullet"]')).toHaveAttribute('aria-pressed', 'true');

  // Remembered on the next visit.
  await page.reload();
  await expect(page.locator('#formatToolbar > [data-cmd="italic"]')).toBeVisible();
  await expect(page.locator('#formatToolbar > [data-cmd="align:center"]')).toBeVisible();
  await expect(page.locator('#formatToolbar > [data-cmd="list:bullet"]')).toBeVisible();
});

test('the arrow lights up when a command that is not the visible one is in use', async ({ page }) => {
  await ready(page);
  await page.locator('#textMenuToggle').click();
  await page.locator('#textMenu [data-cmd="italic"]').click(); // visible = italic
  await page.keyboard.press('ControlOrMeta+b'); // bold on, but the visible button is italic
  await expect(page.locator('#textMenuToggle')).toHaveClass(/is-active/);
});

test('opening one dropdown closes the other', async ({ page }) => {
  await ready(page);
  await page.locator('#listMenuToggle').click();
  await expect(page.locator('#listMenu')).toBeVisible();
  await page.locator('#textMenuToggle').click();
  await expect(page.locator('#textMenu')).toBeVisible();
  await expect(page.locator('#listMenu')).toBeHidden();
});
