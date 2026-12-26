// Renders the PWA install icons: a high-resolution recreation of the app icon
// (editor/images/icon128.png — red notebook, navy spine with spiral binding,
// curled top-right corner, Bihar Police shield) from editor/images/bihar-police-logo.svg.
// Run: node scripts/generate-pwa-icons.mjs
//   icon-192.png / icon-512.png   purpose "any"      full notebook design
//   icon-maskable-512.png         purpose "maskable" red field + shield inside the 80% safe circle
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'editor', 'images');
const svg = readFileSync(join(root, 'bihar-police-logo.svg'), 'utf8');
const logo = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
const RED = '#fe0100';
const NAVY = '#052361';

// Designed on a 512 grid; scaled to the target size with deviceScaleFactor.
const rings = Array.from({ length: 10 }, (_, i) =>
    `<rect x="0" y="${70 + i * 37.5}" width="25" height="10" rx="5" fill="${NAVY}"/>`).join('');
const notebook = `
  <rect width="512" height="512" fill="${RED}"/>
  <rect width="28" height="52" fill="${NAVY}"/>
  <rect y="446" width="28" height="66" fill="${NAVY}"/>
  ${rings}
  <defs>
    <linearGradient id="curl" x1="1" y1="0" x2="0.25" y2="0.75">
      <stop offset="0" stop-color="#ffffff"/><stop offset="0.7" stop-color="#e9e6dd"/><stop offset="1" stop-color="#b9b3a4"/>
    </linearGradient>
  </defs>
  <path d="M392 0 H512 V126 C486 96 440 60 392 0Z" fill="url(#curl)"/>`;
const flat = `<rect width="512" height="512" fill="${RED}"/>`;

const targets = [
    { file: 'icon-192.png', size: 192, art: notebook, shieldH: 345, shieldTop: 83, shieldCx: 256 },
    { file: 'icon-512.png', size: 512, art: notebook, shieldH: 345, shieldTop: 83, shieldCx: 256 },
    { file: 'icon-maskable-512.png', size: 512, art: flat, shieldH: 290, shieldTop: 111, shieldCx: 256 },
];

const browser = await chromium.launch();
for (const t of targets) {
    const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: t.size / 512 });
    await page.setContent(
        `<body style="margin:0;width:512px;height:512px;position:relative;overflow:hidden">` +
        `<svg width="512" height="512" viewBox="0 0 512 512" style="position:absolute;inset:0">${t.art}</svg>` +
        `<img src="${logo}" style="position:absolute;top:${t.shieldTop}px;height:${t.shieldH}px;` +
        `left:${t.shieldCx - (t.shieldH * 25 / 29.283) / 2}px"></body>`);
    await page.screenshot({ path: join(root, t.file) });
    await page.close();
    console.log('wrote', t.file);
}
await browser.close();
