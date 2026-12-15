import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, ApiClient, createTestApp, login, registerCustomer, uniqueSuffix } from './helpers';

describe('Admin operations, RBAC, settings, reports, CSV export and rate limiting', () => {
  let app: INestApplication;
  let owner: ApiClient;
  let manager: ApiClient;
  let reception: ApiClient;
  let staff: ApiClient;
  let customer: ApiClient;

  beforeAll(async () => {
    app = await createTestApp();
    const ownerSession = await login(app, 'owner@serein.example', 'Owner@12345!');
    owner = new ApiClient(ownerSession.agent, ownerSession.csrf, ownerSession.user);
    const managerSession = await login(app, 'manager@serein.example', 'Manager@12345!');
    manager = new ApiClient(managerSession.agent, managerSession.csrf, managerSession.user);
    const receptionSession = await login(app, 'reception@serein.example', 'Reception@12345!');
    reception = new ApiClient(receptionSession.agent, receptionSession.csrf, receptionSession.user);
    const staffSession = await login(app, 'narin@serein.example', 'Staff@12345!');
    staff = new ApiClient(staffSession.agent, staffSession.csrf, staffSession.user);
    customer = (await registerCustomer(app, 'adminsec')).client;
  });
  afterAll(async () => {
    await app.close();
  });

  it('enforces the role and permission matrix on admin modules', async () => {
    expect((await customer.get('/admin/dashboard')).status).toBe(403);
    expect((await customer.get('/admin/orders')).status).toBe(403);
    expect((await customer.get('/admin/customers')).status).toBe(403);
    expect((await customer.get('/admin/reports?type=overview')).status).toBe(403);
    expect((await customer.get('/admin/audit-logs')).status).toBe(403);

    expect((await staff.get('/admin/dashboard')).status).toBe(403);
    expect((await staff.get('/admin/orders')).status).toBe(403);
    expect((await staff.get('/admin/appointments')).status).toBe(403);
    expect((await staff.get('/admin/payments')).status).toBe(403);

    // Reception can operate orders/payments/customers but cannot edit the catalogue or settings.
    expect((await reception.get('/admin/orders')).status).toBe(200);
    expect((await reception.get('/admin/payments?status=SUBMITTED')).status).toBe(200);
    expect((await reception.get('/admin/customers')).status).toBe(200);
    expect((await reception.get('/admin/staff')).status).toBe(200);
    expect((await reception.post('/admin/service-categories', { name: 'Reception Not Allowed' })).status).toBe(403);
    expect((await reception.patch('/admin/settings', { settings: { announcement: 'Nope' } })).status).toBe(403);
    expect((await reception.get('/admin/reports?type=revenue')).status).toBe(403);
    expect((await reception.get('/admin/audit-logs')).status).toBe(403);

    // Manager can run operations and edit the catalogue, but cannot change business settings.
    expect((await manager.get('/admin/dashboard')).status).toBe(200);
    expect((await manager.get('/admin/audit-logs')).status).toBe(200);
    expect((await manager.patch('/admin/settings', { settings: { announcement: 'Manager cannot change' } })).status).toBe(403);
    expect((await owner.get('/admin/settings')).status).toBe(200);
  });

  it('updates validated business settings, invalidates the public cache and writes an audit log', async () => {
    const before = await owner.get('/admin/settings');
    const original = before.body.announcement as string;
    const marker = `E2E announcement ${uniqueSuffix()}`;
    const updated = await owner.patch('/admin/settings', { settings: { announcement: marker, shippingFeeThb: 75 } });
    expect(updated.status).toBe(200);
    expect(updated.body.announcement).toBe(marker);
    expect(updated.body.shippingFeeThb).toBe(75);
    const publicBusiness = await request(app.getHttpServer()).get(`${API}/public/business`);
    expect(publicBusiness.body.settings.announcement).toBe(marker);

    const audit = await owner.get('/admin/audit-logs?action=settings.updated&limit=5');
    expect(audit.status).toBe(200);
    expect(audit.body.items.some((entry: any) => entry.summary?.includes('announcement'))).toBe(true);

    const invalid = await owner.patch('/admin/settings', { settings: { bookingHoldMinutes: 99 } });
    expect(invalid.status).toBe(400);
    const unknown = await owner.patch('/admin/settings', { settings: { notARealSetting: true } });
    expect(unknown.status).toBe(400);

    const restored = await owner.patch('/admin/settings', { settings: { announcement: original, shippingFeeThb: 60 } });
    expect(restored.status).toBe(200);
  });

  it('rejects validation errors and handles hostile search input safely', async () => {
    expect((await manager.get('/admin/products/not-a-uuid')).status).toBe(400);
    expect((await owner.get('/admin/audit-logs?page=0')).status).toBe(400);
    const hostile = await customer.get(`/public/products?search=${encodeURIComponent("' OR 1=1 --")}`);
    expect(hostile.status).toBe(200);
    expect(Array.isArray(hostile.body.items)).toBe(true);
    const badRegister = await request(app.getHttpServer()).post(`${API}/auth/register`).send({ fullName: '', email: 'nope', password: 'x' });
    expect(badRegister.status).toBe(400);
    const badCoupon = await manager.post('/admin/coupons', { code: 'x', name: '', type: 'PERCENTAGE', value: '150', startsAt: new Date().toISOString(), endsAt: new Date().toISOString() });
    expect(badCoupon.status).toBe(400);
  });

  it('creates catalogue records with opening stock movements and blocks invalid category operations', async () => {
    const categories = await manager.get('/admin/product-categories');
    const categoryId = categories.body[0].id as string;
    const suffix = uniqueSuffix();
    const sku = `E2E-${suffix.toUpperCase()}`.slice(0, 30);
    const created = await manager.post('/admin/products', {
      categoryId,
      name: `E2E Night Balm ${suffix}`,
      shortDescription: 'A test-only product created by the automated suite.',
      description: 'A test-only product created by the automated suite to verify catalogue writes and opening stock.',
      variants: [{ name: '30 ml', sku, costPrice: '100.00', sellingPrice: '450.00', stockQuantity: 7, lowStockThreshold: 2 }],
    });
    expect(created.status).toBe(201);
    expect(created.body.variants).toHaveLength(1);
    expect(created.body.variants[0]).toMatchObject({ sku, stockQuantity: 7, reservedQuantity: 0 });
    const variantId = created.body.variants[0].id as string;

    const movements = await manager.get(`/admin/inventory/movements?variantId=${variantId}`);
    expect(movements.body.items).toHaveLength(1);
    expect(movements.body.items[0]).toMatchObject({ type: 'PURCHASE_IN', quantity: 7, stockBefore: 0, stockAfter: 7 });

    const publicProduct = await request(app.getHttpServer()).get(`${API}/public/products/${created.body.slug}`);
    expect(publicProduct.status).toBe(200);
    expect(publicProduct.body.variants[0].availableQuantity).toBe(7);
    expect(publicProduct.body.variants[0].costPrice).toBeUndefined();

    const duplicateSku = await manager.post(`/admin/products/${created.body.id}/variants`, { name: 'Duplicate', sku, costPrice: '100.00', sellingPrice: '500.00', stockQuantity: 1, lowStockThreshold: 2 });
    expect(duplicateSku.status).toBe(409);
    expect(duplicateSku.body.code).toBe('SKU_IN_USE');

    const updated = await manager.patch(`/admin/products/${created.body.id}`, { isFeatured: true });
    expect(updated.status).toBe(200);
    expect(updated.body.isFeatured).toBe(true);

    expect((await reception.post('/admin/products', { categoryId, name: 'No permission', shortDescription: 'Nope nope', description: 'Reception cannot create products at all.' })).status).toBe(403);

    const inUse = await manager.delete(`/admin/product-categories/${categoryId}`);
    expect(inUse.status).toBe(409);
    expect(inUse.body.code).toBe('CATEGORY_IN_USE');

    const newCategory = await manager.post('/admin/product-categories', { name: `E2E Category ${suffix}` });
    expect(newCategory.status).toBe(201);
    const duplicateCategory = await manager.post('/admin/product-categories', { name: `E2E Category ${suffix}` });
    expect(duplicateCategory.status).toBe(409);
    expect((await manager.patch(`/admin/product-categories/${newCategory.body.id}`, { isActive: false })).status).toBe(200);
    expect((await manager.delete(`/admin/product-categories/${newCategory.body.id}`)).status).toBe(200);
  });

  it('generates every report type from live data and exports CSV', async () => {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const from = new Date(new Date(`${today}T00:00:00Z`).getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
    for (const type of ['overview', 'revenue', 'products', 'services', 'staff', 'appointments', 'customers', 'inventory']) {
      const res = await owner.get(`/admin/reports?type=${type}&from=${from}&to=${today}`);
      expect(res.status, `report ${type}`).toBe(200);
      expect(res.body.from).toBe(from);
      expect(res.body.to).toBe(today);
      expect(res.body.definition.length).toBeGreaterThan(30);
      expect(Array.isArray(res.body.cards)).toBe(true);
      expect(res.body.cards.length).toBeGreaterThan(0);
      expect(Array.isArray(res.body.tables)).toBe(true);
      expect(res.body.tables.length).toBeGreaterThan(0);
    }
    const products = await owner.get(`/admin/reports?type=products&from=${from}&to=${today}`);
    expect(products.body.tables[0].rows.length).toBeGreaterThan(0);
    expect(products.body.tables[0].rows[0]).toHaveProperty('product');
    expect(products.body.tables[0].rows[0]).toHaveProperty('units');
    expect(products.body.tables[0].rows[0]).toHaveProperty('revenue');
    const inventory = await owner.get('/admin/reports?type=inventory');
    expect(inventory.body.tables[0].rows.length).toBeGreaterThanOrEqual(28);

    const csv = await owner.get(`/admin/reports/export?type=revenue&from=${from}&to=${today}`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain('attachment; filename="serein-revenue-');
    expect(csv.text.split('\r\n')[0]).toContain('Date,Order revenue,Service revenue,Refunds,Net revenue,Payments');
    expect((await manager.get('/admin/reports/export?type=products')).status).toBe(200);
    expect((await owner.get('/admin/reports?type=unknown')).status).toBe(400);
    expect((await owner.get('/admin/reports?type=revenue&from=2026-13-01&to=2026-12-01')).status).toBe(400);
  });

  it('returns a dashboard built from real aggregates and an empty-safe shape', async () => {
    const res = await owner.get('/admin/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.revenue.monthMinor).toBeGreaterThan(0);
    expect(res.body.revenueTrend.length).toBe(14);
    expect(res.body.revenueTrend.every((day: any) => day.totalMinor === day.orderMinor + day.serviceMinor)).toBe(true);
    expect(res.body.appointments.today).toBeGreaterThanOrEqual(0);
    expect(res.body.orders.pendingPayment).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(res.body.topProducts)).toBe(true);
    expect(Array.isArray(res.body.lowStock)).toBe(true);
  });

  it('rate limits the public contact endpoint', async () => {
    const send = (index: number) =>
      request(app.getHttpServer()).post(`${API}/public/contact`).send({
        name: 'Rate Limit Tester',
        email: `ratelimit${index}@example.com`,
        subject: `Rate limit probe ${index}`,
        message: 'This message is part of the automated rate-limit verification and is intentionally short.',
      });
    for (let i = 0; i < 5; i += 1) {
      const res = await send(i);
      expect(res.status, `contact request ${i + 1}`).toBe(201);
    }
    const blocked = await send(5);
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMITED');
  });

  it('runs maintenance jobs only with the configured secret', async () => {
    const missing = await request(app.getHttpServer()).post(`${API}/internal/maintenance`);
    expect(missing.status).toBe(401);
    const wrong = await request(app.getHttpServer()).post(`${API}/internal/maintenance`).set('x-maintenance-secret', 'wrong-secret');
    expect(wrong.status).toBe(401);
    const ok = await request(app.getHttpServer()).post(`${API}/internal/maintenance`).set('x-maintenance-secret', 'test-maintenance-secret');
    expect(ok.status).toBe(200);
    expect(ok.body).toHaveProperty('expiredHolds');
    expect(ok.body).toHaveProperty('expiredAppointments');
    expect(ok.body).toHaveProperty('remindersSent');
    expect(ok.body).toHaveProperty('expiredPoints');
  });
});
