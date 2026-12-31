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
  await expect(toggle).toHaveClass(/is-active/); // bullets are the active type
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

test('bold stays on the toolbar; italic and underline live in the text menu', async ({ page }) => {
  await ready(page);
  await expect(page.locator('#formatToolbar > [data-cmd="bold"]')).toBeVisible();
  await expect(page.locator('#formatToolbar > [data-cmd="italic"]')).toHaveCount(0);
  await expect(page.locator('#formatToolbar > [data-cmd="underline"]')).toHaveCount(0);

  const menu = page.locator('#textMenu');
  await page.locator('#textMenuToggle').click();
  await expect(menu).toBeVisible();
  await menu.locator('[data-cmd="italic"]').click();
  await expect(menu).toBeHidden();
  await expect(page.locator('#textMenuToggle')).toHaveClass(/is-active/);
  await expect(page.locator('[contenteditable] em, [contenteditable] i').first()).toBeAttached();
});

test('opening one dropdown closes the other', async ({ page }) => {
  await ready(page);
  await page.locator('#listMenuToggle').click();
  await expect(page.locator('#listMenu')).toBeVisible();
  await page.locator('#textMenuToggle').click();
  await expect(page.locator('#textMenu')).toBeVisible();
  await expect(page.locator('#listMenu')).toBeHidden();
});
