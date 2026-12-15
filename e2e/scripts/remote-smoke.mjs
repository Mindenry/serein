// Read-only smoke test against a deployed SEREIN site.
// Usage: node e2e/scripts/remote-smoke.mjs https://serein-studio.netlify.app
import { chromium } from '@playwright/test';

const base = (process.argv[2] ?? process.env.E2E_BASE_URL ?? 'https://serein-studio.netlify.app').replace(/\/$/, '');
const results = [];
const browser = await chromium.launch();

async function newPage(context) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      const text = message.text();
      if (!/401|Failed to load resource/.test(text)) errors.push(`console: ${text}`);
    }
  });
  page.on('response', (response) => {
    if (response.status() >= 500) errors.push(`http ${response.status()}: ${response.url()}`);
  });
  return { page, errors };
}

async function check(name, context, path, assert) {
  const { page, errors } = await newPage(context);
  try {
    await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await assert(page);
    results.push({ name, ok: true });
    console.log(`ok   ${name}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`FAIL ${name}: ${error.message.split('\n')[0]}`);
  } finally {
    if (errors.length) console.log(`  browser errors on ${path}: ${errors.slice(0, 3).join(' | ')}`);
    await page.close();
  }
}

const anonymous = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await check('home renders hero and API data', anonymous, '/', async (page) => {
  await page.waitForSelector('#hero-title', { timeout: 20000 });
  await page.waitForFunction(() => document.body.innerText.includes('Signature Radiance Facial') || document.body.innerText.includes('Serein Eau de Parfum'), null, { timeout: 25000 }).catch(() => {});
  const text = await page.locator('body').innerText();
  if (!/radiance/i.test(text)) throw new Error('Hero copy missing');
  if (!/Signature Radiance Facial|Serein Eau de Parfum/.test(text)) throw new Error('Catalogue data did not render');
});
await check('shop lists products', anonymous, '/shop', async (page) => {
  await page.waitForFunction(() => document.querySelectorAll('a[href^="/shop/"]').length >= 6, null, { timeout: 25000 });
});
await check('services list treatments', anonymous, '/services', async (page) => {
  await page.waitForFunction(() => document.body.innerText.includes('Signature Radiance Facial'), null, { timeout: 25000 });
});
await check('anonymous booking visit redirects to sign in', anonymous, '/booking', async (page) => {
  await page.waitForURL((url) => url.pathname.startsWith('/login'), { timeout: 25000 });
});
await anonymous.close();

async function signIn(context, email, password) {
  const { page } = await newPage(context);
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 25000 });
  await page.close();
}

const staff = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await signIn(staff, 'owner@serein.example', 'Owner@12345!');
await check('owner signs in and sees dashboard', staff, '/admin', async (page) => {
  await page.waitForFunction(() => document.body.innerText.includes('Dashboard') && !document.body.innerText.includes('Sign in'), null, { timeout: 25000 });
  await page.waitForFunction(() => document.querySelectorAll('.admin-metric, .metric-card, [class*="stat"]').length > 0 || /Revenue/i.test(document.body.innerText), null, { timeout: 20000 });
});
await check('admin payments list loads', staff, '/admin/payments', async (page) => {
  await page.waitForFunction(() => /PAY-/.test(document.body.innerText), null, { timeout: 25000 });
});
await check('admin calendar loads', staff, '/admin/calendar', async (page) => {
  await page.waitForFunction(() => document.body.innerText.length > 200, null, { timeout: 25000 });
});
await check('admin reports load', staff, '/admin/reports', async (page) => {
  await page.waitForFunction(() => /Net revenue/i.test(document.body.innerText), null, { timeout: 25000 });
});
await staff.close();

const customer = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await signIn(customer, 'customer@serein.example', 'Customer@12345!');
await check('customer account overview loads', customer, '/account', async (page) => {
  await page.waitForFunction(() => /Good (morning|afternoon|evening)|Welcome|Membership/i.test(document.body.innerText) && !document.body.innerText.includes('Sign in to'), null, { timeout: 25000 });
});
await check('customer appointments load', customer, '/account/appointments', async (page) => {
  await page.waitForFunction(() => /appointment/i.test(document.body.innerText) && document.body.innerText.length > 300, null, { timeout: 25000 });
});
await check('customer orders list loads', customer, '/account/orders', async (page) => {
  await page.waitForFunction(() => /Orders/.test(document.body.innerText) && !/couldn.t load your orders/i.test(document.body.innerText), null, { timeout: 25000 });
});
await check('customer membership loads', customer, '/account/membership', async (page) => {
  await page.waitForFunction(() => /points/i.test(document.body.innerText), null, { timeout: 25000 });
});
await check('customer can open booking wizard', customer, '/booking', async (page) => {
  await page.waitForFunction(() => document.body.innerText.includes('Signature Radiance Facial'), null, { timeout: 25000 });
});
await customer.close();

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
