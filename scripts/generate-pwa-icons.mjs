// Renders the PWA install icons from editor/images/bihar-police-logo.svg.
// Run: node scripts/generate-pwa-icons.mjs
//   icon-192.png / icon-512.png        purpose "any"      (shield fills ~78% of height)
//   icon-maskable-512.png              purpose "maskable" (shield inside the 80% safe circle)
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'editor', 'images');
const svg = readFileSync(join(root, 'bihar-police-logo.svg'), 'utf8');
const dataUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
const BG = '#ffffff';

const targets = [
    { file: 'icon-192.png', size: 192, shield: 0.78 },
    { file: 'icon-512.png', size: 512, shield: 0.78 },
    // Maskable: launchers crop to a circle of 80% diameter; keep the shield well inside.
    { file: 'icon-maskable-512.png', size: 512, shield: 0.56 },
];

const browser = await chromium.launch();
for (const t of targets) {
    const page = await browser.newPage({ viewport: { width: t.size, height: t.size } });
    const h = Math.round(t.size * t.shield);
    await page.setContent(
        `<body style="margin:0;background:${BG};display:grid;place-items:center;width:${t.size}px;height:${t.size}px">` +
        `<img src="${dataUrl}" style="height:${h}px;width:auto"></body>`);
    await page.screenshot({ path: join(root, t.file) });
    await page.close();
    console.log('wrote', t.file);
}
await browser.close();
