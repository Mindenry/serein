/**
 * One-off PWA icon renderer (Task 10).
 *
 * Renders apps/web/public/favicon.svg onto the #07110d background at the
 * exact sizes the manifest needs, then verifies each PNG's dimensions by
 * parsing the IHDR chunk. Run from the e2e directory (Playwright lives there):
 *
 *   node scripts/render-icons.mjs
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(HERE, '..', '..', 'apps', 'web', 'public');
const OUT = path.join(PUBLIC, 'icons');
const svgSource = readFileSync(path.join(PUBLIC, 'favicon.svg'), 'utf8').trim();
const svg = svgSource.replace('<svg ', '<svg style="display:block;width:100%;height:100%" ');

mkdirSync(OUT, { recursive: true });

// scale: icon size relative to the frame. Regular icons get padding, the
// maskable icon sits at 80% inside the safe zone, the apple touch icon is
// full-bleed on an opaque background.
const targets = [
  { name: 'icon-192.png', size: 192, scale: 0.76 },
  { name: 'icon-512.png', size: 512, scale: 0.76 },
  { name: 'maskable-512.png', size: 512, scale: 0.8 },
  { name: 'apple-touch-180.png', size: 180, scale: 1 },
];

function pngSize(file) {
  const buf = readFileSync(file);
  if (buf.length < 24 || buf.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error(`${file} is not a PNG`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

const browser = await chromium.launch();
let failed = false;

for (const target of targets) {
  const { name, size, scale } = target;
  const px = Math.round(size * scale);
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(
    `<!doctype html><html><head><meta charset="utf-8"><style>
      html, body { margin: 0; width: ${size}px; height: ${size}px; background: #07110d; overflow: hidden; }
      body { display: flex; align-items: center; justify-content: center; }
      .icon { width: ${px}px; height: ${px}px; }
    </style></head><body><div class="icon">${svg}</div></body></html>`,
  );
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, omitBackground: false });
  await page.close();

  const { width, height, bytes } = pngSize(file);
  const ok = width === size && height === size && bytes > 0;
  if (!ok) failed = true;
  console.log(`${ok ? 'OK ' : 'FAIL'} ${name} ${width}x${height} ${bytes} bytes`);
}

await browser.close();
if (failed) process.exit(1);
