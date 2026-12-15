import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = (process.env.BASE ?? 'http://localhost:3000').replace(/\/$/, '');
const OUT = 'E:/Code/serein/docs/screenshots';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const results = [];

async function makePage(viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!text.includes('401 (Unauthorized)')) errors.push(text);
    }
  });
  page.on('pageerror', (err) => errors.push('PAGEERROR ' + err.message));
  return { context, page, errors };
}

async function login(page, email, password) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#login-email');
  await page.waitForTimeout(500);
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await page.click('button[type=submit]');
  for (let i = 0; i < 40; i += 1) {
    await page.waitForTimeout(500);
    if (!page.url().includes('/login')) break;
  }
  if (page.url().includes('/login')) {
    console.log('LOGIN STUCK', email, (await page.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | '));
  }
  await page.waitForSelector('h1', { timeout: 20000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(900);
}

async function shot(page, errors, name, path, options = {}) {
  const { fullPage = true } = options;
  await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForSelector('h1', { timeout: 20000 });
  await page.waitForTimeout(700);
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 700) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 70));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage });
  const h1 = await page.locator('h1').first().innerText().catch(() => '(none)');
  results.push({ name, path, h1: h1.replace(/\n/g, ' ').slice(0, 70), errors: [...errors] });
  errors.length = 0;
}

// Guest pages
{
  const { context, page, errors } = await makePage();
  await shot(page, errors, 'home', '/');
  await shot(page, errors, 'shop', '/shop');
  await shot(page, errors, 'product-detail', '/shop/renewal-serum');
  await shot(page, errors, 'services', '/services');
  await shot(page, errors, 'service-detail', '/services/signature-radiance-facial');
  await shot(page, errors, 'promotions', '/promotions');
  await shot(page, errors, 'contact', '/contact');
  await shot(page, errors, 'about', '/about', { fullPage: false });
  await context.close();
}

// Customer pages
{
  const { context, page, errors } = await makePage();
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#login-email');
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/login.png`, fullPage: false });
  await login(page, 'customer@serein.example', 'Customer@12345!');
  await shot(page, errors, 'account-overview', '/account');
  await shot(page, errors, 'account-membership', '/account/membership');
  await shot(page, errors, 'booking-step1', '/booking');
  await shot(page, errors, 'account-orders', '/account/orders');
  await shot(page, errors, 'account-appointments', '/account/appointments');
  await context.close();
}

// Owner admin pages
{
  const { context, page, errors } = await makePage();
  await login(page, 'owner@serein.example', 'Owner@12345!');
  await page.waitForSelector('h1');
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}/admin-dashboard.png`, fullPage: true });
  results.push({ name: 'admin-dashboard', path: page.url(), h1: await page.locator('h1').first().innerText(), errors: [...errors] });
  errors.length = 0;
  await shot(page, errors, 'admin-calendar', '/admin/calendar');
  await shot(page, errors, 'admin-appointments', '/admin/appointments');
  await shot(page, errors, 'admin-orders', '/admin/orders');
  await shot(page, errors, 'admin-payments', '/admin/payments');
  await shot(page, errors, 'admin-products', '/admin/products');
  await shot(page, errors, 'admin-inventory', '/admin/inventory');
  await shot(page, errors, 'admin-services', '/admin/services');
  await shot(page, errors, 'admin-staff', '/admin/staff');
  await shot(page, errors, 'admin-schedules', '/admin/schedules');
  await shot(page, errors, 'admin-customers', '/admin/customers');
  await shot(page, errors, 'admin-promotions', '/admin/promotions');
  await shot(page, errors, 'admin-membership', '/admin/membership');
  await shot(page, errors, 'admin-reports', '/admin/reports');
  await shot(page, errors, 'admin-settings', '/admin/settings');
  await shot(page, errors, 'admin-audit', '/admin/audit-logs');
  await context.close();
}

// Staff portal
{
  const { context, page, errors } = await makePage();
  await login(page, 'narin@serein.example', 'Staff@12345!');
  await shot(page, errors, 'staff-portal', '/staff');
  await context.close();
}

// Mobile home
{
  const { context, page, errors } = await makePage({ width: 390, height: 844 });
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h1');
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/mobile-home.png`, fullPage: false });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  results.push({ name: 'mobile-home', path: '/', h1: 'mobile', errors: [...errors], overflow });
  await context.close();
}

await browser.close();
for (const r of results) {
  console.log(`${r.errors.length ? 'ERR ' : 'OK  '} ${r.name.padEnd(24)} h1="${r.h1}"${r.overflow ? ` overflow=${r.overflow}` : ''}${r.errors.length ? ' errors=' + JSON.stringify(r.errors.slice(0, 3)) : ''}`);
}
