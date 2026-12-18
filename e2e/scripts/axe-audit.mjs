// Automated accessibility scan with axe-core against a running or deployed SEREIN site.
// Usage: node e2e/scripts/axe-audit.mjs https://serein-studio.netlify.app
import { chromium } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = (process.argv[2] ?? 'https://serein-studio.netlify.app').replace(/\/$/, '');
const results = [];

async function scan(context, label, path) {
  const page = await context.newPage();
  try {
    await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page
      .waitForFunction(() => (document.querySelector('#__nuxt')?.children.length ?? 0) > 0 || Boolean(document.querySelector('main')), null, { timeout: 20000 })
      .catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(500);
    const analysis = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const violations = analysis.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.length,
      targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
    }));
    results.push({ label, path, violations });
    const totalNodes = violations.reduce((n, v) => n + v.nodes, 0);
    console.log(`${violations.length ? 'FAIL' : 'PASS'} ${label.padEnd(26)} violations=${violations.length} nodes=${totalNodes}`);
    for (const v of violations) console.log(`   [${v.impact}] ${v.id} (${v.nodes}): ${v.help} -> ${v.targets.join(' | ').slice(0, 160)}`);
  } catch (error) {
    results.push({ label, path, error: error.message.split('\n')[0] });
    console.log(`ERR  ${label}: ${error.message.split('\n')[0]}`);
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch();
const anon = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const services = await (await anon.request.get(`${base}/api/v1/public/services`)).json();
const products = await (await anon.request.get(`${base}/api/v1/public/products?limit=1`)).json();
const firstProduct = products.items?.[0] ?? products[0];

await scan(anon, 'home', '/');
await scan(anon, 'shop', '/shop');
await scan(anon, 'product detail', `/shop/${firstProduct.slug}`);
await scan(anon, 'services', '/services');
await scan(anon, 'service detail', `/services/${services[0].slug}`);
await scan(anon, 'promotions', '/promotions');
await scan(anon, 'contact', '/contact');
await scan(anon, 'policies', '/policies');
await scan(anon, 'login', '/login');
await scan(anon, 'register', '/register');
await scan(anon, 'forgot password', '/forgot-password');
await scan(anon, 'reset password', '/reset-password?token=invalid-token-value-000000000000000000000000');
await scan(anon, 'verify email', '/verify-email?token=invalid-token-value-000000000000000000000000');

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await scan(mobile, 'mobile home', '/');
await scan(mobile, 'mobile shop', '/shop');
await mobile.close();

async function login(context, email, password) {
  const res = await context.request.post(`${base}/api/v1/auth/login`, { data: { email, password } });
  if (res.status() !== 201) throw new Error(`login failed ${res.status()}`);
}
const customer = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await login(customer, 'customer@serein.example', 'Customer@12345!');
await scan(customer, 'account overview', '/account');
await scan(customer, 'account appointments', '/account/appointments');
await scan(customer, 'account orders', '/account/orders');
await scan(customer, 'booking wizard', '/booking');
await scan(customer, 'account membership', '/account/membership');
await customer.close();

const owner = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await login(owner, 'owner@serein.example', 'Owner@12345!');
await scan(owner, 'admin dashboard', '/admin');
await scan(owner, 'admin calendar', '/admin/calendar');
await scan(owner, 'admin payments', '/admin/payments');
await scan(owner, 'admin reviews', '/admin/reviews');
await scan(owner, 'admin reports', '/admin/reports');
await owner.close();

const staff = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await login(staff, 'narin@serein.example', 'Staff@12345!');
await scan(staff, 'staff portal', '/staff');
await staff.close();

await browser.close();
const output = join(tmpdir(), 'serein-axe-audit.json');
writeFileSync(output, JSON.stringify(results, null, 2));
const failing = results.filter((r) => r.violations?.length || r.error);
const totalViolations = results.reduce((n, r) => n + (r.violations?.length ?? 0), 0);
const byImpact = {};
for (const r of results) for (const v of r.violations ?? []) byImpact[v.impact] = (byImpact[v.impact] ?? 0) + 1;
console.log(`\nAXE SUMMARY pages=${results.length} pagesWithFindings=${failing.length} violations=${totalViolations} byImpact=${JSON.stringify(byImpact)}`);
console.log(`report: ${output}`);
process.exit(failing.some((r) => r.error || r.violations.some((v) => ['critical', 'serious'].includes(v.impact))) ? 1 : 0);
