import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, ApiClient, PNG_1X1, createTestApp, login, registerCustomer, uniqueSuffix } from './helpers';

describe('Commerce: quotes, coupons, orders, stock reservation, fulfilment, loyalty and refunds', () => {
  let app: INestApplication;
  let owner: ApiClient;
  let reception: ApiClient;
  let customer: ApiClient;
  let product: any;
  let variant: any;
  let teaVariant: any;
  let variantId: string;

  beforeAll(async () => {
    app = await createTestApp();
    const ownerSession = await login(app, 'owner@serein.example', 'Owner@12345!');
    owner = new ApiClient(ownerSession.agent, ownerSession.csrf, ownerSession.user);
    const receptionSession = await login(app, 'reception@serein.example', 'Reception@12345!');
    reception = new ApiClient(receptionSession.agent, receptionSession.csrf, receptionSession.user);
    customer = (await registerCustomer(app, 'shop')).client;
    product = (await customer.get('/public/products/renewal-serum')).body;
    variant = product.variants.find((entry: any) => entry.availableQuantity >= 3);
    variantId = variant.id;
    const tea = await customer.get('/public/products/calm-adaptogen-tea');
    teaVariant = tea.body.variants[0];
  });
  afterAll(async () => {
    await app.close();
  });

  async function variantStock(sku: string) {
    const res = await owner.get(`/admin/inventory?search=${encodeURIComponent(sku)}&limit=5`);
    const row = (res.body.items as any[]).find((item) => item.sku === sku);
    if (!row) throw new Error(`Variant ${sku} not found in inventory`);
    return { id: row.id as string, stockQuantity: row.stockQuantity as number, reservedQuantity: row.reservedQuantity as number };
  }

  async function createOrder(client: ApiClient, input: Record<string, unknown>, key: string) {
    return client.agent
      .post(`${API}/orders`)
      .set('x-csrf-token', client.csrf)
      .set('Idempotency-Key', key)
      .send(input as object);
  }

  function submitSlip(client: ApiClient, paymentId: string, reference: string) {
    return client.agent
      .post(`${API}/me/payments/${paymentId}/submit`)
      .set('x-csrf-token', client.csrf)
      .field('transferReference', reference)
      .attach('slip', PNG_1X1, { filename: 'slip.png', contentType: 'image/png' });
  }

  it('prices carts on the server, validates coupons and never trusts client-side prices', async () => {
    const quote = await customer.post('/checkout/quote', {
      items: [{ variantId, quantity: 2, unitPrice: '1.00' }],
      fulfillmentType: 'DELIVERY',
      couponCode: 'WELCOME10',
    });
    expect(quote.status).toBe(201);
    const unitMinor = Math.round(Number(variant.sellingPrice) * 100);
    const subtotal = unitMinor * 2;
    const expectedDiscount = Math.min(Math.round(subtotal * 0.1), 30000);
    expect(quote.body.subtotalMinor).toBe(subtotal);
    expect(quote.body.discountMinor).toBe(expectedDiscount);
    expect(quote.body.shippingMinor).toBe(0);
    expect(quote.body.totalMinor).toBe(subtotal - expectedDiscount);
    expect(quote.body.coupon.code).toBe('WELCOME10');

    const cheap = await customer.post('/checkout/quote', { items: [{ variantId: teaVariant.id, quantity: 1 }], fulfillmentType: 'DELIVERY', couponCode: 'GLOW150' });
    expect(cheap.status).toBe(201);
    expect(cheap.body.discountMinor).toBe(0);
    expect(cheap.body.couponError).toContain('minimum spend');
    expect(cheap.body.shippingMinor).toBe(6000);

    const pickup = await customer.post('/checkout/quote', { items: [{ variantId: teaVariant.id, quantity: 1 }], fulfillmentType: 'PICKUP' });
    expect(pickup.body.shippingMinor).toBe(0);
    expect(pickup.body.totalMinor).toBe(cheap.body.subtotalMinor);

    const anon = request.agent(app.getHttpServer());
    const memberAnon = await anon.post(`${API}/checkout/quote`).send({ items: [{ variantId, quantity: 2 }], fulfillmentType: 'PICKUP', couponCode: 'MEMBER15' });
    expect(memberAnon.body.discountMinor).toBe(0);
    expect(memberAnon.body.couponError).toContain('Sign in');
    const memberLogged = await customer.post('/checkout/quote', { items: [{ variantId, quantity: 2 }], fulfillmentType: 'PICKUP', couponCode: 'MEMBER15' });
    expect(memberLogged.body.coupon.code).toBe('MEMBER15');
    expect(memberLogged.body.discountMinor).toBe(Math.min(Math.round(subtotal * 0.15), 40000));

    const wrongScope = await customer.post('/checkout/quote', { items: [{ variantId, quantity: 2 }], fulfillmentType: 'PICKUP', couponCode: 'SERENITY200' });
    expect(wrongScope.body.discountMinor).toBe(0);
    expect(wrongScope.body.couponError).toContain('services');
  });

  it('creates an idempotent order with reservation, approves payment, commits stock and completes fulfilment with points', async () => {
    const sku = variant.sku as string;
    const baseline = await variantStock(sku);
    const key = `order-${uniqueSuffix()}`;
    const input = {
      items: [{ variantId, quantity: 2, unitPrice: '0.01' }],
      fulfillmentType: 'PICKUP',
      couponCode: 'WELCOME10',
      paymentMethod: 'BANK_TRANSFER',
      customerNote: 'E2E order',
      totalMinor: 1,
    };
    const created = await createOrder(customer, input, key);
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('PENDING_PAYMENT');
    const orderId = created.body.id as string;
    const orderNumber = created.body.orderNumber as string;
    const unitMinor = Math.round(Number(variant.sellingPrice) * 100);
    const subtotal = unitMinor * 2;
    const discount = Math.min(Math.round(subtotal * 0.1), 30000);
    expect(created.body.totalMinor).toBe(subtotal - discount);
    expect(created.body.discountTotal).toBe((discount / 100).toFixed(2));
    expect(created.body.items[0].unitPrice).toBe(variant.sellingPrice);
    expect(created.body.payments).toHaveLength(1);
    expect(created.body.payments[0].status).toBe('PENDING');
    const paymentId = created.body.payments[0].id as string;

    const afterReserve = await variantStock(sku);
    expect(afterReserve.stockQuantity).toBe(baseline.stockQuantity);
    expect(afterReserve.reservedQuantity).toBe(baseline.reservedQuantity + 2);

    const retry = await createOrder(customer, input, key);
    expect(retry.status).toBe(201);
    expect(retry.body.id).toBe(orderId);
    const afterRetry = await variantStock(sku);
    expect(afterRetry.reservedQuantity).toBe(baseline.reservedQuantity + 2);

    // Payment must be submitted and approved before the order becomes paid.
    expect((await reception.patch(`/admin/orders/${orderId}/status`, { status: 'PAID' })).status).toBe(400);
    expect((await reception.patch(`/admin/orders/${orderId}/status`, { status: 'PROCESSING' })).status).toBe(409);
    const slip = await submitSlip(customer, paymentId, `ORDER-REF-${uniqueSuffix()}`);
    expect(slip.status).toBe(201);
    expect((await reception.patch(`/admin/orders/${orderId}/status`, { status: 'PROCESSING' })).status).toBe(409);
    const approved = await reception.post(`/admin/payments/${paymentId}/approve`);
    expect(approved.status).toBe(201);
    expect(approved.body.status).toBe('APPROVED');

    const paidOrder = await owner.get(`/admin/orders/${orderId}`);
    expect(paidOrder.body.status).toBe('PAID');
    expect(paidOrder.body.paidAt).toBeTruthy();
    const afterPaid = await variantStock(sku);
    expect(afterPaid.stockQuantity).toBe(baseline.stockQuantity - 2);
    expect(afterPaid.reservedQuantity).toBe(baseline.reservedQuantity);

    const movements = await owner.get(`/admin/inventory/movements?search=${encodeURIComponent(orderNumber)}&limit=20`);
    expect(movements.body.items.some((m: any) => m.type === 'SALE_OUT' && m.referenceId === orderId && m.quantity === -2)).toBe(true);
    const saleMovement = movements.body.items.find((m: any) => m.type === 'SALE_OUT' && m.referenceId === orderId);
    expect(saleMovement).toBeTruthy();

    // Unpaid/other customer cannot cancel or process a paid order.
    const outsider = (await registerCustomer(app, 'orderoutsider')).client;
    expect((await outsider.get(`/orders/${orderId}`)).status).toBe(403);
    expect((await customer.post(`/orders/${orderId}/cancel`, { reason: 'Too late' })).status).toBe(409);
    expect((await customer.patch(`/admin/orders/${orderId}/status`, { status: 'PROCESSING' })).status).toBe(403);

    // Fulfilment transitions.
    const processing = await reception.patch(`/admin/orders/${orderId}/status`, { status: 'PROCESSING', note: 'Packing' });
    expect(processing.status).toBe(200);
    expect(processing.body.status).toBe('PROCESSING');
    expect((await reception.patch(`/admin/orders/${orderId}/status`, { status: 'SHIPPED' })).status).toBe(409); // pickup order
    const ready = await reception.patch(`/admin/orders/${orderId}/status`, { status: 'READY_FOR_PICKUP' });
    expect(ready.status).toBe(200);
    expect((await reception.patch(`/admin/orders/${orderId}/status`, { status: 'COMPLETED' })).status).toBe(200);
    const completed = await owner.get(`/admin/orders/${orderId}`);
    expect(completed.body.status).toBe('COMPLETED');
    expect(completed.body.completedAt).toBeTruthy();
    expect(completed.body.pointsAwardedAt).toBeTruthy();
    expect((await reception.patch(`/admin/orders/${orderId}/status`, { status: 'PROCESSING' })).status).toBe(409);

    const expectedPoints = Math.floor((subtotal - discount) / 100 / 100);
    const membership = await customer.get('/me/membership');
    expect(membership.body.pointsBalance).toBeGreaterThanOrEqual(expectedPoints);
    const earnTransactions = (membership.body.transactions as any[]).filter((tx) => tx.type === 'EARN');
    expect(earnTransactions).toHaveLength(1);
    expect(earnTransactions[0].points).toBe(expectedPoints);

    // Refunding the completed order reverses points and marks the order refunded.
    const balanceBeforeRefund = membership.body.pointsBalance as number;
    const refund = await reception.post(`/admin/payments/${paymentId}/refund`, { reason: 'Customer returned unopened items' });
    expect(refund.status).toBe(201);
    expect(refund.body.status).toBe('REFUNDED');
    const refundedOrder = await owner.get(`/admin/orders/${orderId}`);
    expect(refundedOrder.body.status).toBe('REFUNDED');
    const membershipAfter = await customer.get('/me/membership');
    expect(membershipAfter.body.pointsBalance).toBe(balanceBeforeRefund - expectedPoints);
    expect((membershipAfter.body.transactions as any[]).some((tx) => tx.type === 'REVERSAL' && tx.description.includes(orderNumber))).toBe(true);
  });

  it('releases reservations on unpaid cancellation and rejects over-stock orders', async () => {
    const sku = variant.sku as string;
    const baseline = await variantStock(sku);
    const created = await createOrder(customer, { items: [{ variantId, quantity: 1 }], fulfillmentType: 'PICKUP', paymentMethod: 'SANDBOX_CARD' }, `cancel-${uniqueSuffix()}`);
    expect(created.status).toBe(201);
    const orderId = created.body.id as string;
    const reserved = await variantStock(sku);
    expect(reserved.reservedQuantity).toBe(baseline.reservedQuantity + 1);

    const cancelled = await customer.post(`/orders/${orderId}/cancel`, { reason: 'Changed my mind' });
    expect(cancelled.status).toBe(201);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect(cancelled.body.payments[0].status).toBe('REJECTED');
    const afterCancel = await variantStock(sku);
    expect(afterCancel.stockQuantity).toBe(baseline.stockQuantity);
    expect(afterCancel.reservedQuantity).toBe(baseline.reservedQuantity);
    const movements = await owner.get(`/admin/inventory/movements?search=${encodeURIComponent(created.body.orderNumber)}&limit=20`);
    expect(movements.body.items.some((m: any) => m.type === 'RELEASED' && m.reservedDelta === -1)).toBe(true);
    expect((await customer.post(`/orders/${orderId}/cancel`, {})).status).toBe(409);

    const overstock = await createOrder(customer, { items: [{ variantId, quantity: 50 }], fulfillmentType: 'PICKUP', paymentMethod: 'BANK_TRANSFER' }, `over-${uniqueSuffix()}`);
    expect(overstock.status).toBe(409);
    expect(overstock.body.code).toBe('OUT_OF_STOCK');
    expect((await createOrder(customer, { items: [{ variantId, quantity: 1 }], fulfillmentType: 'DELIVERY', paymentMethod: 'BANK_TRANSFER' }, `addr-${uniqueSuffix()}`)).status).toBe(400);
    expect((await createOrder(customer, { items: [{ variantId, quantity: 1 }], fulfillmentType: 'PICKUP' }, 'short')).status).toBe(400);
  });

  it('keeps inventory auditable: recorded adjustments, no negative stock and role enforcement', async () => {
    const sku = variant.sku as string;
    const baseline = await variantStock(sku);
    const restock = await owner.post(`/admin/inventory/${baseline.id}/adjust`, { type: 'PURCHASE_IN', quantity: 10, note: 'E2E supplier restock', unitCost: '999.00' });
    expect(restock.status).toBe(201);
    expect(restock.body.stockAfter).toBe(baseline.stockQuantity + 10);

    const negative = await owner.post(`/admin/inventory/${baseline.id}/adjust`, { type: 'ADJUSTMENT', quantity: -999999, note: 'Impossible shrink' });
    expect(negative.status).toBe(409);
    expect(negative.body.code).toBe('NEGATIVE_STOCK');
    const unchanged = await variantStock(sku);
    expect(unchanged.stockQuantity).toBe(baseline.stockQuantity + 10);

    const shrink = await owner.post(`/admin/inventory/${baseline.id}/adjust`, { type: 'ADJUSTMENT', quantity: -1, note: 'Damaged unit write-off' });
    expect(shrink.status).toBe(201);
    expect(shrink.body.stockAfter).toBe(baseline.stockQuantity + 9);
    const movementLog = await owner.get('/admin/inventory/movements?type=ADJUSTMENT&search=Damaged&limit=5');
    expect(movementLog.body.items[0]).toMatchObject({ type: 'ADJUSTMENT', quantity: -1, stockBefore: baseline.stockQuantity + 10, stockAfter: baseline.stockQuantity + 9 });

    const reception = (await login(app, 'reception@serein.example', 'Reception@12345!'));
    const receptionClient = new ApiClient(reception.agent, reception.csrf, reception.user);
    expect((await receptionClient.post(`/admin/inventory/${baseline.id}/adjust`, { type: 'PURCHASE_IN', quantity: 1, note: 'No permission' })).status).toBe(403);
    const staffSession = await login(app, 'narin@serein.example', 'Staff@12345!');
    const staff = new ApiClient(staffSession.agent, staffSession.csrf, staffSession.user);
    expect((await staff.post(`/admin/inventory/${baseline.id}/adjust`, { type: 'PURCHASE_IN', quantity: 1, note: 'No permission' })).status).toBe(403);
  });
});
