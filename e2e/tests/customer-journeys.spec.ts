import { expect, request as playwrightRequest, test, type APIRequestContext, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SLIP_PATH = resolve(__dirname, '..', 'fixtures', 'slip.png');
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const PASSWORD = 'Customer@12345!';

function unique(label: string): string {
  return `${label}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

async function registerCustomer(page: Page, label: string): Promise<{ name: string; email: string }> {
  const suffix = unique(label);
  const name = `E2E ${label} ${suffix}`;
  const email = `e2e.${label.toLowerCase()}.${suffix}@example.com`;
  await page.goto('/register', { waitUntil: 'networkidle' });
  await page.waitForSelector('#reg-name');
  await page.fill('#reg-name', name);
  await page.fill('#reg-email', email);
  await page.fill('#reg-phone', '+66 08 000 1234');
  await page.fill('#reg-password', PASSWORD);
  await page.fill('#reg-confirm', PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  // Registration now pauses on a confirmation panel (with the demo verification link when email is unconfigured).
  const continueLink = page.getByRole('link', { name: 'Continue to your account' });
  await expect(continueLink).toBeVisible({ timeout: 30_000 });
  await continueLink.click();
  await page.waitForURL((url) => url.pathname === '/account', { timeout: 30_000 });
  await expect(page.locator('h1')).toContainText('Good to see you');
  return { name, email };
}

async function login(page: Page, email: string, password: string): Promise<void> {
  await page.goto('/login', { waitUntil: 'networkidle' });
  await page.waitForSelector('#login-email');
  await page.fill('#login-email', email);
  await page.fill('#login-password', password);
  await expect(page.locator('#login-email')).toHaveValue(email);
  await expect(page.locator('#login-password')).toHaveValue(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await expect(page.locator('h1').first()).toBeVisible();
}

async function apiLogin(email: string, password: string): Promise<{ api: APIRequestContext; csrf: string }> {
  const api = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const res = await api.post('/api/v1/auth/login', { data: { email, password } });
  expect(res.status()).toBe(201);
  const state = await api.storageState();
  const csrf = state.cookies.find((cookie) => cookie.name === 'serein_csrf')?.value ?? '';
  expect(csrf.length).toBeGreaterThan(10);
  return { api, csrf };
}

async function submitSlip(page: Page, reference: string, filePath = SLIP_PATH): Promise<void> {
  const panel = page.locator('.payment-panel').first();
  await expect(panel).toBeVisible();
  await panel.locator('input[type="file"]').setInputFiles(filePath);
  await panel.locator('input[id$="-ref"]').fill(reference);
  await panel.getByRole('button', { name: /Submit for review/ }).click();
  await expect(panel).toContainText('Awaiting staff review', { timeout: 20_000 });
}

test('customer books, staff approves deposit, checks in and completes; admin sees the completed appointment', async ({ page, browser }) => {
  const suffix = unique('booking');
  const customer = await registerCustomer(page, `Booking${suffix}`);

  const owner = await apiLogin('owner@serein.example', 'Owner@12345!');
  const beforeDashboard = await (await owner.api.get('/api/v1/admin/dashboard')).json();

  // 1. Booking wizard
  await page.goto('/booking', { waitUntil: 'networkidle' });
  await expect(page.locator('h1')).toContainText('Book a treatment');
  await page.locator('.booking-service', { hasText: 'Signature Radiance Facial' }).click();
  await expect(page.locator('.booking-panel h2')).toContainText('Who would you like to see');

  await page.locator('.staff-option', { hasText: 'Narin Thongchai' }).click();
  await page.getByRole('button', { name: /Choose a date & time/ }).click();
  await expect(page.locator('.booking-panel h2')).toContainText('Pick a date and time');
  await expect(page.locator('.booking-panel .loading-block')).toHaveCount(0, { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(500);

  let found = (await page.locator('.slot-btn').count()) > 0;
  for (let i = 1; i < 14 && !found; i += 1) {
    const responsePromise = page.waitForResponse((res) => res.url().includes('/api/v1/booking/availability') && res.request().method() === 'GET', { timeout: 15_000 });
    await page.locator('.date-pill').nth(i).click();
    await responsePromise;
    await page.waitForTimeout(200);
    found = (await page.locator('.slot-btn').count()) > 0;
  }
  expect(found, 'expected at least one available slot for Narin within 14 days').toBeTruthy();
  await page.locator('.slot-btn').first().click();
  await page.locator('.booking-panel').getByRole('button', { name: 'Review & confirm', exact: true }).click();
  await expect(page.locator('.booking-panel h2')).toContainText('Review your booking');

  // 2. Hold the slot for 10 minutes, then confirm the appointment
  const holdButton = page.getByRole('button', { name: 'Hold this time' });
  await expect(holdButton).toBeEnabled({ timeout: 15_000 });
  await holdButton.click();
  await expect(page.getByText('Time held for you.')).toBeVisible({ timeout: 20_000 });
  const confirmButton = page.getByRole('button', { name: 'Confirm appointment' });
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();
  await page.waitForURL(/\/account\/appointments\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await expect(page.locator('h1')).toContainText('Signature Radiance Facial');
  const appointmentText = await page.locator('body').innerText();
  const appointmentNumber = appointmentText.match(/SA-\d{6}-[A-Z0-9]{6}/)?.[0] ?? '';
  expect(appointmentNumber).toMatch(/^SA-/);
  await expect(page.locator('.account-head .badge').first()).toContainText('Pending payment');

  // 3. Submit the sandbox deposit slip
  await submitSlip(page, `E2E-BOOK-${suffix}`);

  // 4. Reception reviews and approves the deposit in the admin payments drawer
  const receptionContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const receptionPage = await receptionContext.newPage();
  await login(receptionPage, 'reception@serein.example', 'Reception@12345!');
  await receptionPage.goto('/admin/payments?status=SUBMITTED', { waitUntil: 'networkidle' });
  const paymentRow = receptionPage.locator('tbody tr', { hasText: customer.name }).first();
  await expect(paymentRow).toBeVisible({ timeout: 20_000 });
  await paymentRow.getByRole('button', { name: 'Review' }).click();
  const drawer = receptionPage.locator('dialog.modal').first();
  await expect(drawer.getByRole('button', { name: 'Approve payment' })).toBeVisible({ timeout: 20_000 });
  await drawer.getByRole('button', { name: 'Approve payment' }).click();
  const confirmDialog = receptionPage.locator('dialog.modal').last();
  await expect(confirmDialog).toContainText('Approve');
  await confirmDialog.getByRole('button', { name: 'Approve payment' }).click();
  await expect(receptionPage.locator('.toast', { hasText: 'Payment approved' })).toBeVisible({ timeout: 20_000 });
  await expect(drawer.locator('.drawer-summary')).toContainText('Approved', { timeout: 20_000 });
  await drawer.getByRole('button', { name: 'Close dialog' }).click();
  await receptionContext.close();

  // Dashboard revenue reflects the approved deposit.
  const afterDashboard = await (await owner.api.get('/api/v1/admin/dashboard')).json();
  expect(afterDashboard.revenue.todayMinor - beforeDashboard.revenue.todayMinor).toBeGreaterThanOrEqual(80_000);

  // 5. Customer sees the confirmed appointment
  await page.getByRole('button', { name: /Refresh status/ }).click();
  await expect(page.locator('.account-head .badge').first()).toContainText('Confirmed', { timeout: 20_000 });
  await expect(page.locator('.payment-panel').first()).toContainText('Payment approved');

  // 6. Staff checks the guest in, starts and completes the service
  const staffContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const staffPage = await staffContext.newPage();
  await login(staffPage, 'narin@serein.example', 'Staff@12345!');
  await expect(staffPage.locator('h1')).toContainText('Good day, Narin');
  await staffPage.waitForLoadState('networkidle').catch(() => {});
  const upcomingItem = staffPage.locator('.mini-list-item', { hasText: customer.name }).first();
  await expect(upcomingItem).toBeVisible({ timeout: 20_000 });
  await upcomingItem.getByRole('button', { name: 'Open' }).click();
  const staffModal = staffPage.locator('dialog.modal').first();
  await expect(staffModal).toContainText(appointmentNumber, { timeout: 20_000 });
  await staffModal.getByRole('button', { name: 'Check in guest' }).click();
  await expect(staffPage.locator('.toast', { hasText: 'Appointment updated' }).first()).toBeVisible({ timeout: 20_000 });
  await expect(staffModal.getByRole('button', { name: 'Start service' })).toBeVisible({ timeout: 20_000 });
  await staffModal.getByRole('button', { name: 'Start service' }).click();
  await expect(staffModal.getByRole('button', { name: 'Complete service' })).toBeVisible({ timeout: 20_000 });
  await staffModal.getByRole('button', { name: 'Complete service' }).click();
  await staffPage.locator('dialog.modal').last().getByRole('button', { name: 'Complete service' }).click();
  await expect(staffModal.locator('.modal-head')).toContainText('Completed', { timeout: 20_000 });
  await staffModal.getByRole('button', { name: 'Close dialog' }).click();
  await staffContext.close();

  // 7. Customer and admin both reflect the completed service
  await page.getByRole('button', { name: /Refresh status/ }).click();
  await expect(page.locator('.account-head .badge').first()).toContainText('Completed', { timeout: 20_000 });
  await expect(page.locator('.notice.success', { hasText: 'Treatment complete' })).toBeVisible();

  const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ownerPage = await ownerContext.newPage();
  await login(ownerPage, 'owner@serein.example', 'Owner@12345!');
  await ownerPage.goto('/admin/appointments', { waitUntil: 'networkidle' });
  await ownerPage.locator('.admin-filters input[type="search"]').fill(appointmentNumber);
  await ownerPage.getByRole('button', { name: 'Search', exact: true }).click();
  const adminRow = ownerPage.locator('tbody tr', { hasText: appointmentNumber }).first();
  await expect(adminRow).toBeVisible({ timeout: 20_000 });
  await expect(adminRow.locator('.badge')).toContainText('Completed');
  await ownerPage.goto('/admin', { waitUntil: 'networkidle' });
  await expect(ownerPage.locator('h1')).toHaveText('Dashboard');
  await expect(ownerPage.locator('.admin-kpi', { hasText: "Today's net revenue" })).toBeVisible();
  await ownerContext.close();
  await owner.api.dispose();
});

test('customer buys a product, admin processes and completes the order; inventory, points and reports update', async ({ page, browser }) => {
  const suffix = unique('shop');
  const customer = await registerCustomer(page, `Shop${suffix}`);
  const owner = await apiLogin('owner@serein.example', 'Owner@12345!');

  const stockBeforeRes = await owner.api.get('/api/v1/admin/inventory?search=SER-001-1&limit=5');
  const stockBeforeBody = await stockBeforeRes.json();
  const stockBeforeRow = stockBeforeBody.items.find((item: any) => item.sku === 'SER-001-1');
  expect(stockBeforeRow, 'Renewal Serum 30 ml variant must exist').toBeTruthy();
  const stockBefore = stockBeforeRow.stockQuantity as number;

  // 1. Add Renewal Serum to the bag and apply a coupon in the cart
  await page.goto('/shop', { waitUntil: 'networkidle' });
  await page.locator('.product-card', { hasText: 'Renewal Serum' }).locator('.product-name').click();
  await expect(page.locator('h1')).toHaveText('Renewal Serum');
  await page.getByRole('button', { name: /Add to bag/ }).click();
  await expect(page.locator('.toast', { hasText: 'Added to your bag' })).toBeVisible();
  await page.getByRole('link', { name: /Shopping bag/ }).click();
  await page.waitForURL('**/cart');
  await expect(page.locator('.cart-line')).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator('.summary-card .summary-total')).toContainText('฿2,490.00', { timeout: 15_000 });

  await page.fill('#coupon-code', 'WELCOME10');
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.summary-card .form-success')).toContainText('WELCOME10 applied', { timeout: 15_000 });
  // 10% of 2,490 = 249 discount → total 2,241.00
  await expect(page.locator('.summary-card .summary-total')).toContainText('฿2,241.00', { timeout: 15_000 });
  await page.getByRole('link', { name: /Proceed to checkout/ }).click();

  // 2. Checkout with store pickup
  await page.waitForURL('**/checkout');
  await expect(page.locator('h1')).toContainText('Almost yours');
  await expect(page.locator('.order-mini')).toHaveCount(1, { timeout: 15_000 });
  await page.locator('input[name="fulfilment"][value="PICKUP"]').check();
  await expect(page.locator('.summary-card .summary-row', { hasText: 'Pickup' })).toBeVisible({ timeout: 15_000 });
  await page.fill('#co-note', 'E2E pickup order — please wrap carefully.');
  const placeButton = page.getByRole('button', { name: /Place order/ });
  await expect(placeButton).toBeEnabled({ timeout: 15_000 });
  await placeButton.click();
  await page.waitForURL(/\/account\/orders\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await expect(page.locator('h1')).toContainText('Thank you for your order');
  const orderText = await page.locator('body').innerText();
  const orderNumber = orderText.match(/SO-\d{6}-[A-Z0-9]{6}/)?.[0] ?? '';
  expect(orderNumber).toMatch(/^SO-/);
  await expect(page.locator('.account-head .badge').first()).toContainText('Pending payment');

  // 3. Submit the sandbox slip, then approve via the authenticated admin API
  await submitSlip(page, `E2E-ORDER-${suffix}`);
  const submittedRes = await owner.api.get(`/api/v1/admin/payments?status=SUBMITTED&search=${orderNumber}`);
  const submittedBody = await submittedRes.json();
  expect(submittedBody.items).toHaveLength(1);
  const paymentId = submittedBody.items[0].id as string;
  const approveRes = await owner.api.post(`/api/v1/admin/payments/${paymentId}/approve`, { headers: { 'x-csrf-token': owner.csrf } });
  expect(approveRes.status()).toBe(201);

  // Stock is committed (SALE_OUT) once the payment is approved.
  const stockPaidRes = await owner.api.get('/api/v1/admin/inventory?search=SER-001-1&limit=5');
  const stockPaidRow = (await stockPaidRes.json()).items.find((item: any) => item.id === stockBeforeRow.id);
  expect(stockPaidRow.stockQuantity).toBe(stockBefore - 1);

  await page.getByRole('button', { name: /Refresh order/ }).click();
  await expect(page.locator('.account-head .badge').first()).toContainText('Paid', { timeout: 20_000 });

  // 4. Owner processes, readies for pickup and completes the order in the admin UI
  const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const ownerPage = await ownerContext.newPage();
  await login(ownerPage, 'owner@serein.example', 'Owner@12345!');
  await ownerPage.goto('/admin/orders', { waitUntil: 'networkidle' });
  await ownerPage.locator('.admin-filters input[type="search"]').fill(orderNumber);
  await ownerPage.getByRole('button', { name: 'Search', exact: true }).click();
  const orderRow = ownerPage.locator('tbody tr', { hasText: orderNumber }).first();
  await expect(orderRow).toBeVisible({ timeout: 20_000 });
  await orderRow.getByRole('button', { name: 'Open' }).click();
  const orderModal = ownerPage.locator('dialog.modal').first();
  await expect(orderModal.getByRole('button', { name: 'Start processing' })).toBeVisible({ timeout: 20_000 });
  await orderModal.getByRole('button', { name: 'Start processing' }).click();
  await expect(orderModal.getByRole('button', { name: 'Mark ready for pickup' })).toBeVisible({ timeout: 20_000 });
  await orderModal.getByRole('button', { name: 'Mark ready for pickup' }).click();
  await expect(orderModal.getByRole('button', { name: 'Complete order' })).toBeVisible({ timeout: 20_000 });
  await orderModal.getByRole('button', { name: 'Complete order' }).click();
  const completeDialog = ownerPage.locator('dialog.modal').last();
  await expect(completeDialog).toContainText('Complete this order');
  await completeDialog.getByRole('button', { name: 'Complete order' }).click();
  await expect(orderModal.locator('.modal-head')).toContainText('Completed', { timeout: 20_000 });
  await orderModal.getByRole('button', { name: 'Close dialog' }).click();

  // 5. Customer sees completion and membership points
  await page.getByRole('button', { name: /Refresh order/ }).click();
  await expect(page.locator('.account-head .badge').first()).toContainText('Completed', { timeout: 20_000 });
  await expect(page.locator('.notice.success', { hasText: 'Order complete' })).toBeVisible();
  await page.goto('/account/membership', { waitUntil: 'networkidle' });
  await expect(page.locator('body')).toContainText('Points earned from order');

  // 6. Inventory movements and reports reflect the completed transaction
  const movementsRes = await owner.api.get(`/api/v1/admin/inventory/movements?search=${orderNumber}&limit=20`);
  const movements = (await movementsRes.json()).items as any[];
  expect(movements.some((movement) => movement.type === 'SALE_OUT' && movement.quantity === -1 && movement.referenceId)).toBeTruthy();

  const reportRes = await owner.api.get('/api/v1/admin/reports?type=products');
  expect(reportRes.status()).toBe(200);
  const report = await reportRes.json();
  const renewalRow = report.tables[0].rows.find((row: any) => row.product === 'Renewal Serum');
  expect(renewalRow, 'product sales report should include Renewal Serum after a completed order').toBeTruthy();
  expect(Number(renewalRow.units)).toBeGreaterThanOrEqual(1);

  // 7. Reports UI renders the live table and exports CSV
  await ownerPage.goto('/admin/reports?type=products', { waitUntil: 'networkidle' });
  await expect(ownerPage.locator('h1')).toContainText('Reports & analytics');
  await expect(ownerPage.locator('table.data-table', { hasText: 'Renewal Serum' }).first()).toBeVisible({ timeout: 20_000 });
  const downloadPromise = ownerPage.waitForEvent('download', { timeout: 20_000 });
  await ownerPage.getByRole('button', { name: /Export CSV/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('serein-products-');
  expect(download.suggestedFilename()).toMatch(/\.csv$/);

  await ownerContext.close();
  await owner.api.dispose();
});
