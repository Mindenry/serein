// Detailed read-only audit of a deployed SEREIN site.
// Usage: node e2e/scripts/audit-live.mjs https://serein-studio.netlify.app
// Writes a JSON report to $TEMP/serein-live-audit.json and prints a summary.
import { chromium, request } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = (process.argv[2] ?? 'https://serein-studio.netlify.app').replace(/\/$/, '');
const startedAt = new Date().toISOString();
const report = { base, startedAt, pages: [], links: [], checks: [], issues: [] };
const issue = (severity, area, message) => {
  report.issues.push({ severity, area, message });
  console.log(`[${severity}] ${area}: ${message}`);
};
const check = (name, ok, detail = '') => {
  report.checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) issue('medium', 'check', `${name}${detail ? `: ${detail}` : ''}`);
};

const browser = await chromium.launch();
const anon = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const publicLinks = new Set();
const publicApi = anon.request;

async function getJson(path) {
  const res = await publicApi.get(`${base}${path}`);
  if (!res.ok()) throw new Error(`${path} -> ${res.status()}`);
  return res.json();
}

const services = await getJson('/api/v1/public/services');
const products = await getJson('/api/v1/public/products?limit=10');
const productItems = products.items ?? products;
const firstService = services[0];
const secondService = services.find((s) => s.slug !== firstService.slug);
const firstProduct = productItems[0];
const secondProduct = productItems.find((p) => p.slug !== firstProduct.slug);

async function auditPage(context, path, options = {}) {
  const { expectH1 = true, collectLinks = false, label = path, allowApiErrors = [] } = options;
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const apiFailures = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (/401 \(Unauthorized\)|Failed to load resource: the server responded with a status of 401/.test(text)) return;
    // The intentional unknown-route probe logs Nuxt's not-found error; handled separately below.
    if (label === 'unknown route' && /Page not found|NUXT_E1005/i.test(text)) return;
    consoleErrors.push(text.slice(0, 240));
  });
  page.on('response', (res) => {
    const url = res.url();
    if (!url.includes('/api/v1/')) return;
    if (res.status() < 400) return;
    const pathname = new URL(url).pathname + new URL(url).search;
    if (/\/auth\/me$/.test(pathname) && res.status() === 401) return;
    if (allowApiErrors.some((re) => re.test(pathname))) return;
    apiFailures.push(`${res.status()} ${pathname}`);
  });

  let navStatus = null;
  let navError = '';
  try {
    const response = await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    navStatus = response?.status() ?? null;
    // The SPA renders client-side; wait until Vue has mounted something.
    await page
      .waitForFunction(() => (document.querySelector('#__nuxt')?.children.length ?? 0) > 0 || Boolean(document.querySelector('h1')), null, { timeout: 20000 })
      .catch(() => {});
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(400);
  } catch (error) {
    navError = error.message.split('\n')[0];
  }

  const dom = await page.evaluate(({ collectLinks }) => {
    const text = (el) => (el?.innerText ?? '').replace(/\s+/g, ' ').trim();
    const h1s = Array.from(document.querySelectorAll('h1')).map(text);
    const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '';
    const title = document.title;
    const bodyText = text(document.body);
    const nameOf = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || text(el) || el.querySelector('img[alt]')?.getAttribute('alt') || '').trim();
    const unnamedButtons = Array.from(document.querySelectorAll('button')).filter((b) => b.offsetParent !== null && !nameOf(b)).length;
    const unnamedLinks = Array.from(document.querySelectorAll('a[href]')).filter((a) => a.offsetParent !== null && !nameOf(a)).length;
    const inputsWithoutLabel = Array.from(document.querySelectorAll('input:not([type="hidden"]), select, textarea')).filter((el) => {
      if (el.offsetParent === null) return false;
      if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.getAttribute('title')) return false;
      if (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) return false;
      if (el.closest('label')) return false;
      return true;
    }).map((el) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.name ? '[name=' + el.name + ']' : ''}`).slice(0, 8);
    const imagesWithoutAlt = Array.from(document.querySelectorAll('img')).filter((img) => !img.hasAttribute('alt')).length;
    const imgs = Array.from(document.querySelectorAll('img'));
    const brokenImages = imgs.filter((img) => (img.currentSrc || img.src) && img.complete && img.naturalWidth === 0).map((img) => img.getAttribute('src')).slice(0, 6);
    const badge = {
      badgeFrame: Boolean(document.getElementById('nl-badge-frame')),
      hudFrame: Boolean(document.getElementById('nl-hud-frame')),
      hudScripts: Array.from(document.querySelectorAll('script')).filter((s) => /\/\.netlify\/scripts\/hud/.test(s.src || '')).length,
      poweredText: /powered by netlify|built with netlify/i.test(document.documentElement.innerHTML),
    };
    const hrefs = collectLinks ? Array.from(document.querySelectorAll('a[href]')).map((a) => a.href) : [];
    return {
      title, metaDesc, h1s, bodyTextLength: bodyText.length, bodyTextSample: bodyText.slice(0, 220),
      unnamedButtons, unnamedLinks, inputsWithoutLabel, imagesWithoutAlt, brokenImages, badge, hrefs,
      overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      viewport: window.innerWidth,
      errorPage: Boolean(document.querySelector('[data-error-page], .error-page, #__nuxt_error')),
    };
  }, { collectLinks }).catch((error) => ({ evalError: error.message }));

  if (collectLinks && dom.hrefs) {
    for (const href of dom.hrefs) {
      try {
        const url = new URL(href);
        if (url.origin === base) publicLinks.add(url.pathname + url.search);
      } catch { /* ignore */ }
    }
  }
  const entry = { label, path, finalUrl: page.url(), navStatus, navError, ...dom, pageErrors, consoleErrors, apiFailures };
  report.pages.push(entry);

  if (navStatus !== 200) issue('high', 'page', `${label} returned HTTP ${navStatus} ${navError}`);
  if (pageErrors.length) issue('high', 'page', `${label} page errors: ${pageErrors.slice(0, 2).join(' | ')}`);
  if (consoleErrors.length) issue('medium', 'page', `${label} console errors: ${consoleErrors.slice(0, 2).join(' | ')}`);
  if (apiFailures.length) issue('high', 'api', `${label} API failures: ${apiFailures.slice(0, 3).join(' | ')}`);
  if (expectH1 && (!dom.h1s || dom.h1s.length === 0)) issue('medium', 'a11y/seo', `${label} has no h1`);
  if (dom.brokenImages?.length) issue('medium', 'assets', `${label} broken images: ${dom.brokenImages.join(', ')}`);
  if (dom.imagesWithoutAlt) issue('low', 'a11y', `${label} ${dom.imagesWithoutAlt} img without alt attribute`);
  if (dom.unnamedButtons) issue('low', 'a11y', `${label} ${dom.unnamedButtons} visible buttons without accessible name`);
  if (dom.unnamedLinks) issue('low', 'a11y', `${label} ${dom.unnamedLinks} visible links without accessible name`);
  if (dom.inputsWithoutLabel?.length) issue('low', 'a11y', `${label} form controls without label: ${dom.inputsWithoutLabel.join(', ')}`);
  if (dom.badge && (dom.badge.badgeFrame || dom.badge.hudFrame || dom.badge.hudScripts || dom.badge.poweredText)) issue('medium', 'branding', `${label} still shows Netlify badge/HUD`);
  if (dom.overflow > 1) issue('medium', 'responsive', `${label} horizontal overflow ${dom.overflow}px at ${dom.viewport}px viewport`);
  if (label === 'unknown route') {
    const showsNotFound = /not found|404|could not be found|doesn.t exist|page you/i.test(dom.bodyTextSample ?? '');
    check('unknown route renders a not-found page', showsNotFound && dom.bodyTextLength > 20, `bodyLength=${dom.bodyTextLength}`);
    issue('low', 'seo', `unknown routes return HTTP ${navStatus} (SPA soft 404; the not-found page renders client-side)`);
  }
  await page.close();
  return entry;
}

// ---------- Public pages ----------
const publicRoutes = [
  ['home', '/'],
  ['about', '/about'],
  ['services', '/services'],
  ['service detail', `/services/${firstService.slug}`],
  ['shop', '/shop'],
  ['product detail', `/shop/${firstProduct.slug}`],
  ['promotions', '/promotions'],
  ['locations', '/locations'],
  ['contact', '/contact'],
  ['policies', '/policies'],
  ['login', '/login'],
  ['register', '/register'],
  ['cart', '/cart'],
  ['booking (anonymous)', '/booking'],
  ['unknown route', '/this-route-does-not-exist-audit'],
];
for (const [label, path] of publicRoutes) {
  await auditPage(anon, path, { label, collectLinks: true, expectH1: label !== 'booking (anonymous)' });
}

// Direct deep-link loads (SPA fallback check)
for (const [label, path, expect] of [
  ['deep link service', `/services/${secondService?.slug ?? firstService.slug}`, secondService?.name ?? firstService.name],
  ['deep link product', `/shop/${secondProduct?.slug ?? firstProduct.slug}`, secondProduct?.name ?? firstProduct.name],
]) {
  const entry = await auditPage(anon, path, { label });
  check(`${label} renders expected content`, entry.bodyTextSample?.includes(expect.slice(0, 18)) || entry.h1s?.some((h) => h.includes(expect.slice(0, 12))), entry.h1s?.join(' / '));
}

// ---------- Public API + security headers ----------
const apiChecks = [
  ['/api/v1/health', 200], ['/api/v1/health/ready', 200], ['/api/v1/public/business', 200],
  ['/api/v1/public/services', 200], ['/api/v1/public/products?limit=1', 200], ['/api/v1/public/testimonials', 200],
  ['/api/v1/public/promotions', 200], ['/api/v1/public/service-categories', 200], ['/api/v1/public/product-categories', 200],
  ['/api/v1/auth/me', 401], ['/api/v1/admin/dashboard', 401],
  ['/api/v1/account/does-not-exist', 404], ['/api/docs', 404], ['/api/docs-json', 404],
];
for (const [path, expected] of apiChecks) {
  const res = await publicApi.get(`${base}${path}`);
  check(`GET ${path} -> ${expected}`, res.status() === expected, `got ${res.status()}`);
}
for (const [asset, expectedType] of [['/robots.txt', /text\/plain/], ['/sitemap.xml', /xml/], ['/favicon.svg', /svg/], ['/images/demo/sample-slip.png', /image\/png/]]) {
  const res = await publicApi.get(`${base}${asset}`);
  const type = res.headers()['content-type'] ?? '';
  check(`asset ${asset} is 200 with expected content type`, res.status() === 200 && expectedType.test(type), `${res.status()} ${type}`);
}

const homeRes = await publicApi.get(`${base}/`);
for (const [header, needle] of [['x-frame-options', 'DENY'], ['x-content-type-options', 'nosniff'], ['referrer-policy', 'strict-origin'], ['permissions-policy', 'camera=()'], ['strict-transport-security', 'max-age=']]) {
  const value = homeRes.headers()[header] ?? '';
  check(`static header ${header}`, value.toLowerCase().includes(needle.toLowerCase()), value);
  if (header === 'permissions-policy') {
    const csp = homeRes.headers()['content-security-policy'] ?? '';
    check('static Content-Security-Policy restricts scripts and framing', /default-src 'self'/.test(csp) && /frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp), csp.slice(0, 120));
  }
}
const healthRes = await publicApi.get(`${base}/api/v1/health`);
for (const header of ['x-powered-by']) check(`function omits ${header}`, !healthRes.headers()[header], String(healthRes.headers()[header] ?? 'absent'));
check('function sets x-content-type-options', (healthRes.headers()['x-content-type-options'] ?? '').includes('nosniff'), String(healthRes.headers()['x-content-type-options'] ?? ''));
check('function sets HSTS', (healthRes.headers()['strict-transport-security'] ?? '').includes('max-age='), String(healthRes.headers()['strict-transport-security'] ?? ''));

// CORS
{
  const allowed = await publicApi.fetch(`${base}/api/v1/health`, { headers: { Origin: base } });
  const evil = await publicApi.fetch(`${base}/api/v1/health`, { headers: { Origin: 'https://evil.example' } });
  check('CORS allows site origin', allowed.headers()['access-control-allow-origin'] === base, String(allowed.headers()['access-control-allow-origin'] ?? 'absent'));
  check('CORS rejects unknown origin', !evil.headers()['access-control-allow-origin'], String(evil.headers()['access-control-allow-origin'] ?? 'absent'));
}

// Rate limit sanity on contact without spamming: only check OPTIONS/preflight shape? skip destructive; login throttle tested locally.
// Public internal endpoint must reject anonymous callers
{
  const res = await publicApi.post(`${base}/api/v1/internal/maintenance`, { data: {} });
  check('maintenance endpoint rejects missing secret', res.status() === 401, `got ${res.status()}`);
}

// ---------- Link crawl (public pages) ----------
const skipLink = /^\/(logout|login\?redirect=.*)/;
for (const link of [...publicLinks].sort()) {
  if (skipLink.test(link) || link.startsWith('/api/')) continue;
  // Netlify redirects page paths to a trailing slash (301); follow redirects when checking links.
  const res = await publicApi.get(`${base}${link}`).catch(() => null);
  const status = res ? res.status() : 0;
  const ok = status === 200;
  report.links.push({ link, status, ok });
  if (!ok) issue('medium', 'links', `public link ${link} returned ${status}`);
}
console.log(`Checked ${report.links.length} unique internal links from public pages; ${report.links.filter((l) => l.ok).length} returned 200.`);

// ---------- Authenticated browsers ----------
async function login(context, email, password) {
  const res = await context.request.post(`${base}/api/v1/auth/login`, { data: { email, password } });
  if (res.status() !== 201) throw new Error(`login ${email} -> ${res.status()} ${await res.text()}`);
  const state = await context.storageState();
  return state.cookies;
}

// Owner / admin
const owner = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const ownerCookies = await login(owner, 'owner@serein.example', 'Owner@12345!');
const ownerAccess = ownerCookies.find((c) => c.name === 'serein_access');
const ownerRefresh = ownerCookies.find((c) => c.name === 'serein_refresh');
const ownerCsrf = ownerCookies.find((c) => c.name === 'serein_csrf');
check('owner login sets httpOnly access cookie', Boolean(ownerAccess?.httpOnly && ownerAccess?.secure && ownerAccess?.sameSite === 'Lax'), JSON.stringify({ httpOnly: ownerAccess?.httpOnly, secure: ownerAccess?.secure, sameSite: ownerAccess?.sameSite }));
check('owner login sets scoped httpOnly refresh cookie', Boolean(ownerRefresh?.httpOnly && ownerRefresh?.secure && ownerRefresh?.path === '/api/v1/auth'), ownerRefresh?.path ?? 'missing');
check('owner login sets readable CSRF cookie', Boolean(ownerCsrf && !ownerCsrf.httpOnly && ownerCsrf.secure), JSON.stringify({ httpOnly: ownerCsrf?.httpOnly, secure: ownerCsrf?.secure }));

const adminRoutes = ['/admin', '/admin/calendar', '/admin/appointments', '/admin/orders', '/admin/payments', '/admin/products', '/admin/services', '/admin/inventory', '/admin/staff', '/admin/schedules', '/admin/customers', '/admin/promotions', '/admin/membership', '/admin/reports', '/admin/settings', '/admin/audit-logs'];
for (const path of adminRoutes) {
  const entry = await auditPage(owner, path, { label: `owner ${path}`, collectLinks: path === '/admin' });
  if (!entry.bodyTextSample || entry.bodyTextSample.length < 80) issue('medium', 'admin', `${path} rendered little text`);
}

// Owner API checks
{
  const me = await owner.request.get(`${base}/api/v1/auth/me`);
  check('owner /auth/me returns OWNER', me.status() === 200 && (await me.json()).role === 'OWNER', `status ${me.status()}`);
  const dash = await owner.request.get(`${base}/api/v1/admin/dashboard`);
  const dashJson = await dash.json().catch(() => ({}));
  check('owner dashboard API returns aggregates', dash.status() === 200 && dashJson.revenue && Array.isArray(dashJson.revenueTrend), `status ${dash.status()}`);
  const reportRes = await owner.request.get(`${base}/api/v1/admin/reports?type=revenue`);
  check('owner revenue report API returns', reportRes.status() === 200, `status ${reportRes.status()}`);
  const csv = await owner.request.get(`${base}/api/v1/admin/reports/export?type=revenue`);
  check('owner CSV export returns text/csv', csv.status() === 200 && (csv.headers()['content-type'] ?? '').includes('text/csv'), `${csv.status()} ${csv.headers()['content-type']}`);
  const audit = await owner.request.get(`${base}/api/v1/admin/audit-logs?limit=5`);
  check('owner audit log API returns rows', audit.status() === 200, `status ${audit.status()}`);
}
// CSRF check on logout (expected blocked without header)
{
  const page = await owner.newPage();
  const noCsrf = await page.request.post(`${base}/api/v1/auth/logout`, { data: {} });
  check('cookie-auth logout without CSRF rejected', noCsrf.status() === 403, `got ${noCsrf.status()}`);
  const wrongCsrf = await page.request.post(`${base}/api/v1/auth/logout`, { data: {}, headers: { 'x-csrf-token': 'wrong' } });
  check('cookie-auth logout with wrong CSRF rejected', wrongCsrf.status() === 403, `got ${wrongCsrf.status()}`);
  const good = await page.request.post(`${base}/api/v1/auth/logout`, { data: {}, headers: { 'x-csrf-token': ownerCsrf.value } });
  check('cookie-auth logout with CSRF succeeds', good.status() === 201 || good.status() === 200, `got ${good.status()}`);
  await page.close();
}
await owner.close();

// Customer / account
const customer = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await login(customer, 'customer@serein.example', 'Customer@12345!');
const accountRoutes = ['/account', '/account/appointments', '/account/orders', '/account/payments', '/account/membership', '/account/addresses', '/account/profile', '/account/notifications'];
for (const path of accountRoutes) {
  await auditPage(customer, path, { label: `customer ${path}` });
}
// detail routes
{
  const appts = await (await customer.request.get(`${base}/api/v1/me/appointments`)).json().catch(() => []);
  const list = Array.isArray(appts) ? appts : appts.items ?? [];
  if (list[0]?.id) await auditPage(customer, `/account/appointments/${list[0].id}`, { label: 'customer appointment detail' });
  else issue('low', 'customer', 'no appointment returned for detail page audit');
  const orders = await (await customer.request.get(`${base}/api/v1/orders`)).json().catch(() => []);
  const olist = Array.isArray(orders) ? orders : orders.items ?? [];
  if (olist[0]?.id) await auditPage(customer, `/account/orders/${olist[0].id}`, { label: 'customer order detail' });
  else issue('low', 'customer', 'no order returned for detail page audit');
}
{
  const adminAttempt = await customer.request.get(`${base}/api/v1/admin/dashboard`);
  check('customer blocked from admin API (403)', adminAttempt.status() === 403, `got ${adminAttempt.status()}`);
  const adminPage = await customer.newPage();
  await adminPage.goto(`${base}/admin`, { waitUntil: 'domcontentloaded' });
  await adminPage.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await adminPage.waitForTimeout(500);
  const adminPageState = { url: adminPage.url(), hasDashboardH1: await adminPage.locator('h1', { hasText: 'Dashboard' }).count(), text: (await adminPage.locator('body').innerText()).slice(0, 180).replace(/\n+/g, ' | ') };
  report.checks.push({ name: 'customer /admin page guard', ok: adminPageState.hasDashboardH1 === 0, detail: JSON.stringify(adminPageState) });
  console.log(`${adminPageState.hasDashboardH1 === 0 ? 'PASS' : 'FAIL'} customer /admin page guard (${adminPageState.url})`);
  if (adminPageState.hasDashboardH1 !== 0) issue('high', 'authz', 'customer can see admin dashboard shell');
  await adminPage.close();
}
await customer.close();

// Staff portal
const staffCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await login(staffCtx, 'narin@serein.example', 'Staff@12345!');
await auditPage(staffCtx, '/staff', { label: 'staff /staff' });
{
  const staffAdmin = await staffCtx.request.get(`${base}/api/v1/admin/dashboard`);
  check('staff blocked from admin API (403)', staffAdmin.status() === 403, `got ${staffAdmin.status()}`);
}
await staffCtx.close();

// ---------- Mobile viewport ----------
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
for (const path of ['/', '/shop', '/services', '/login', '/cart']) {
  await auditPage(mobile, path, { label: `mobile ${path}`, collectLinks: false });
}
const mobileCustomer = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
await login(mobileCustomer, 'customer@serein.example', 'Customer@12345!');
for (const path of ['/account', '/booking']) {
  await auditPage(mobileCustomer, path, { label: `mobile customer ${path}`, collectLinks: false });
}
await mobileCustomer.close();
await mobile.close();

// Final badge statement on live home
const finalPage = await anon.newPage();
await finalPage.goto(`${base}/?audit=${Date.now()}`, { waitUntil: 'networkidle' });
await finalPage.waitForTimeout(1500);
const badge = await finalPage.evaluate(() => ({
  badgeFrame: Boolean(document.getElementById('nl-badge-frame')),
  hudFrame: Boolean(document.getElementById('nl-hud-frame')),
  hudScripts: Array.from(document.querySelectorAll('script')).filter((s) => /\/\.netlify\/scripts\/hud/.test(s.src || '')).length,
  poweredText: /powered by netlify|built with netlify/i.test(document.documentElement.innerHTML),
}));
check('no Powered by Netlify badge/HUD on live home', !badge.badgeFrame && !badge.hudFrame && badge.hudScripts === 0 && !badge.poweredText, JSON.stringify(badge));

await browser.close();
report.finishedAt = new Date().toISOString();
const out = join(tmpdir(), 'serein-live-audit.json');
writeFileSync(out, JSON.stringify(report, null, 2));
const sev = report.issues.reduce((acc, i) => { acc[i.severity] = (acc[i.severity] ?? 0) + 1; return acc; }, {});
console.log(`\nAUDIT SUMMARY pages=${report.pages.length} checks=${report.checks.length} passed=${report.checks.filter((c) => c.ok).length} links=${report.links.length} issues=${JSON.stringify(sev)}`);
console.log(`report: ${out}`);
process.exit(report.issues.some((i) => i.severity === 'high') ? 1 : 0);
