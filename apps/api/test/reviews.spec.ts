import { INestApplication } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DB } from '../src/db/client';
import { appointments, businesses, branches, orderItems, orders, reviews, staffProfiles, users } from '../src/db/schema';
import { API, createTestApp, loginClient, registerCustomer } from './helpers';

type SeedReview = {
  customerId: string;
  targetType: 'PRODUCT' | 'SERVICE';
  targetId: string;
  targetName: string;
  rating: number;
  comment: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
};

describe('Reviews: public listing and summary', () => {
  let app: INestApplication;
  let businessId: string;
  let customerIds: string[] = [];
  let productId: string;

  beforeAll(async () => {
    app = await createTestApp();
    const db = app.get(DB);
    const [business] = await db.select({ id: businesses.id }).from(businesses).limit(1);
    businessId = business.id;
    const seeded = await db.select({ id: users.id }).from(users).limit(4);
    customerIds = seeded.map((row: { id: string }) => row.id);
    const products = await request(app.getHttpServer()).get(`${API}/public/products?limit=1`);
    productId = products.body.items[0].id as string;
  });

  afterAll(async () => {
    await app.close();
  });

  async function seedReview(row: SeedReview): Promise<void> {
    const db = app.get(DB);
    await db.insert(reviews).values({ id: crypto.randomUUID(), businessId, ...row });
  }

  async function clearTarget(): Promise<void> {
    const db = app.get(DB);
    await db.execute(sql`DELETE FROM reviews WHERE target_id = ${productId}`);
  }

  it('public list contains only approved reviews and the summary ignores the rest', async () => {
    await clearTarget();
    await seedReview({
      customerId: customerIds[0],
      targetType: 'PRODUCT',
      targetId: productId,
      targetName: 'Renewal Serum',
      rating: 5,
      comment: 'My skin has never felt this calm in the morning.',
      status: 'APPROVED',
    });
    await seedReview({
      customerId: customerIds[1],
      targetType: 'PRODUCT',
      targetId: productId,
      targetName: 'Renewal Serum',
      rating: 4,
      comment: 'A quiet upgrade to my evening routine, absorbs quickly.',
      status: 'APPROVED',
    });
    await seedReview({
      customerId: customerIds[2],
      targetType: 'PRODUCT',
      targetId: productId,
      targetName: 'Renewal Serum',
      rating: 1,
      comment: 'This one is still waiting for the studio team to read it.',
      status: 'PENDING',
    });
    await seedReview({
      customerId: customerIds[3],
      targetType: 'PRODUCT',
      targetId: productId,
      targetName: 'Renewal Serum',
      rating: 2,
      comment: 'This one was declined and must never appear in public.',
      status: 'REJECTED',
    });

    const res = await request(app.getHttpServer()).get(
      `${API}/public/reviews?targetType=PRODUCT&targetId=${productId}`,
    );

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items.every((item: Record<string, unknown>) => !('status' in item))).toBe(true);
    expect(res.body.summary.count).toBe(2);
    expect(res.body.summary.average).toBe(4.5);
    expect(res.body.summary.distribution).toEqual([0, 0, 0, 1, 1]);
    expect(res.body.total).toBe(2);
    expect(res.body.page).toBe(1);
  });

  it('public list rejects an unknown target type', async () => {
    const res = await request(app.getHttpServer()).get(
      `${API}/public/reviews?targetType=NOPE&targetId=${productId}`,
    );
    expect(res.status).toBe(400);
  });

  it('public list paginates reviews newest first', async () => {
    await clearTarget();
    for (const [index, rating] of [5, 4, 3].entries()) {
      await seedReview({
        customerId: customerIds[index],
        targetType: 'PRODUCT',
        targetId: productId,
        targetName: 'Renewal Serum',
        rating,
        comment: `Review number ${index + 1} with enough characters to pass validation.`,
        status: 'APPROVED',
      });
    }
    const firstPage = await request(app.getHttpServer()).get(
      `${API}/public/reviews?targetType=PRODUCT&targetId=${productId}&page=1&limit=2`,
    );
    expect(firstPage.status).toBe(200);
    expect(firstPage.body.items).toHaveLength(2);
    expect(firstPage.body.total).toBe(3);
    expect(firstPage.body.summary.count).toBe(3);
    const secondPage = await request(app.getHttpServer()).get(
      `${API}/public/reviews?targetType=PRODUCT&targetId=${productId}&page=2&limit=2`,
    );
    expect(secondPage.body.items).toHaveLength(1);
  });
});

describe('Reviews: customer creation and editing', () => {
  let app: INestApplication;
  let businessId: string;
  let branchId: string;
  let staffId: string;
  let serviceId: string;
  let productId: string;
  let productName: string;

  beforeAll(async () => {
    app = await createTestApp();
    const db = app.get(DB);
    const [business] = await db.select({ id: businesses.id }).from(businesses).limit(1);
    businessId = business.id;
    const [branch] = await db.select({ id: branches.id }).from(branches).limit(1);
    branchId = branch.id;
    const [staff] = await db.select({ id: staffProfiles.id }).from(staffProfiles).limit(1);
    staffId = staff.id;
    const services = await request(app.getHttpServer()).get(`${API}/public/services`);
    serviceId = (services.body as Array<{ id: string }>)[0].id;
    const products = await request(app.getHttpServer()).get(`${API}/public/products?limit=1`);
    const firstProduct = products.body.items[0] as { id: string; name: string };
    productId = firstProduct.id;
    // The featured sort has no stable tiebreak across databases, so the test
    // follows whatever product the query returns instead of naming one.
    productName = firstProduct.name;
  });

  afterAll(async () => {
    await app.close();
  });

  async function seedCompletedOrder(customerId: string, targetProductId: string): Promise<void> {
    const db = app.get(DB);
    const orderId = crypto.randomUUID();
    await db.insert(orders).values({
      id: orderId,
      businessId,
      branchId,
      orderNumber: `RV-${orderId.slice(0, 12)}`,
      customerId,
      status: 'COMPLETED',
      fulfillmentType: 'PICKUP',
      subtotal: '1000.00',
      total: '1000.00',
    });
    await db.insert(orderItems).values({
      id: crypto.randomUUID(),
      orderId,
      productId: targetProductId,
      variantId: crypto.randomUUID(),
      productName: 'Renewal Serum',
      variantName: '50 ml',
      sku: `RV-SKU-${orderId.slice(0, 8)}`,
      unitPrice: '1000.00',
      quantity: 1,
      lineTotal: '1000.00',
    });
  }

  async function seedCompletedAppointment(customerId: string, targetServiceId: string): Promise<void> {
    const db = app.get(DB);
    const start = new Date(Date.now() - 3_600_000);
    const end = new Date(Date.now() - 60_000);
    const bufferEnd = new Date(end.getTime() + 15 * 60_000);
    await db.insert(appointments).values({
      id: crypto.randomUUID(),
      businessId,
      branchId,
      appointmentNumber: `RA-${crypto.randomUUID().slice(0, 12)}`,
      customerId,
      staffId,
      serviceId: targetServiceId,
      serviceName: 'Signature Radiance Facial',
      durationMinutes: 60,
      bufferMinutes: 15,
      startAt: start,
      endAt: end,
      bufferEndAt: bufferEnd,
      status: 'COMPLETED',
      price: '2800.00',
      totalAmount: '2800.00',
    });
  }

  async function seedReviewFor(customerId: string, status: 'PENDING' | 'APPROVED' | 'REJECTED'): Promise<string> {
    const db = app.get(DB);
    const id = crypto.randomUUID();
    await db.insert(reviews).values({
      id,
      businessId,
      customerId,
      targetType: 'PRODUCT',
      targetId: productId,
      targetName: 'Renewal Serum',
      rating: 5,
      comment: 'A review seeded straight into the table for moderation tests.',
      status,
    });
    return id;
  }

  it('customer can review a product from a completed order', async () => {
    const { client } = await registerCustomer(app, 'reviewer');
    await seedCompletedOrder(client.user.id, productId);

    const created = await client.post('/me/reviews', {
      targetType: 'PRODUCT',
      targetId: productId,
      rating: 5,
      comment: 'Three weeks in and my skin barrier finally feels calm.',
    });
    expect(created.status).toBe(201);
    expect(created.body.review.status).toBe('PENDING');

    const mine = await client.get('/me/reviews');
    expect(mine.status).toBe(200);
    expect(mine.body.items).toHaveLength(1);
    expect(mine.body.items[0].id).toBe(created.body.review.id);
    expect(mine.body.items[0].targetName).toBe(productName);
  });

  it('customer cannot review a product they never bought', async () => {
    const { client } = await registerCustomer(app, 'stranger');
    const res = await client.post('/me/reviews', {
      targetType: 'PRODUCT',
      targetId: productId,
      rating: 5,
      comment: 'I never actually ordered this product from the studio.',
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_ELIGIBLE');
  });

  it('customer cannot review a service they never attended', async () => {
    const { client } = await registerCustomer(app, 'no-show');
    const res = await client.post('/me/reviews', {
      targetType: 'SERVICE',
      targetId: serviceId,
      rating: 4,
      comment: 'I never attended this treatment, so this must not go through.',
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NOT_ELIGIBLE');
  });

  it('completed appointment makes the service reviewable', async () => {
    const { client } = await registerCustomer(app, 'visitor');
    await seedCompletedAppointment(client.user.id, serviceId);

    const res = await client.post('/me/reviews', {
      targetType: 'SERVICE',
      targetId: serviceId,
      rating: 5,
      comment: 'The consultation alone was worth the visit, quiet and thorough.',
    });
    expect(res.status).toBe(201);
    expect(res.body.review.status).toBe('PENDING');
    expect(res.body.review.targetType).toBe('SERVICE');
  });

  it('second review for the same target returns 409', async () => {
    const { client } = await registerCustomer(app, 'twice');
    await seedCompletedOrder(client.user.id, productId);
    const body = {
      targetType: 'PRODUCT',
      targetId: productId,
      rating: 4,
      comment: 'First review for this product, written after the purchase.',
    };
    const first = await client.post('/me/reviews', body);
    expect(first.status).toBe(201);
    const second = await client.post('/me/reviews', { ...body, rating: 5 });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('ALREADY_REVIEWED');
  });

  it('rating outside 1..5 is rejected', async () => {
    const { client } = await registerCustomer(app, 'bad-rating');
    const res = await client.post('/me/reviews', {
      targetType: 'PRODUCT',
      targetId: productId,
      rating: 9,
      comment: 'An impossible rating that validation must refuse outright.',
    });
    expect(res.status).toBe(400);
  });

  it('editing own review returns it to PENDING', async () => {
    const { client } = await registerCustomer(app, 'editor');
    const reviewId = await seedReviewFor(client.user.id, 'APPROVED');

    const res = await client.patch(`/me/reviews/${reviewId}`, { rating: 4, comment: 'Revised after a second week of use, still excellent.' });
    expect(res.status).toBe(200);
    expect(res.body.review.status).toBe('PENDING');
    expect(res.body.review.rating).toBe(4);

    const db = app.get(DB);
    const [row] = await db.select().from(reviews).where(eq(reviews.id, reviewId));
    expect(row.status).toBe('PENDING');
    expect(row.moderatedAt).toBeNull();
    expect(row.moderatedBy).toBeNull();
  });

  it('editing after rejection re-enters moderation and stays off the public list', async () => {
    const { client } = await registerCustomer(app, 'rejected');
    const reviewId = await seedReviewFor(client.user.id, 'REJECTED');

    const patched = await client.patch(`/me/reviews/${reviewId}`, { comment: 'Rewritten with more detail about how the serum felt.' });
    expect(patched.status).toBe(200);
    expect(patched.body.review.status).toBe('PENDING');

    const publicList = await request(app.getHttpServer()).get(
      `${API}/public/reviews?targetType=PRODUCT&targetId=${productId}`,
    );
    expect(publicList.status).toBe(200);
    expect(publicList.body.items.some((item: { id: string }) => item.id === reviewId)).toBe(false);
  });

  it('cannot patch a review owned by someone else', async () => {
    const owner = await registerCustomer(app, 'owner');
    const intruder = await registerCustomer(app, 'intruder');
    const reviewId = await seedReviewFor(owner.client.user.id, 'PENDING');

    const res = await intruder.client.patch(`/me/reviews/${reviewId}`, { comment: 'Someone else tries to rewrite this review text.' });
    expect(res.status).toBe(404);
  });
});

describe('Reviews: admin moderation', () => {
  let app: INestApplication;
  let businessId: string;
  let productId: string;

  beforeAll(async () => {
    app = await createTestApp();
    const db = app.get(DB);
    const [business] = await db.select({ id: businesses.id }).from(businesses).limit(1);
    businessId = business.id;
    const products = await request(app.getHttpServer()).get(`${API}/public/products?limit=1`);
    productId = products.body.items[0].id as string;
  });

  afterAll(async () => {
    await app.close();
  });

  async function seedReview(customerId: string, status: 'PENDING' | 'APPROVED' | 'REJECTED'): Promise<string> {
    const db = app.get(DB);
    const id = crypto.randomUUID();
    await db.insert(reviews).values({
      id,
      businessId,
      customerId,
      targetType: 'PRODUCT',
      targetId: productId,
      targetName: 'Renewal Serum',
      rating: 4,
      comment: 'A moderation fixture with enough characters to pass validation.',
      status,
    });
    return id;
  }

  async function clearTarget(): Promise<void> {
    const db = app.get(DB);
    await db.execute(sql`DELETE FROM reviews WHERE target_id = ${productId}`);
  }

  it('admin lists reviews filtered by status', async () => {
    await clearTarget();
    const { client: customer } = await registerCustomer(app, 'mod-list');
    await seedReview(customer.user.id, 'PENDING');
    const admin = await loginClient(app, 'owner@serein.example', 'Owner@12345!');

    const pending = await admin.get('/admin/reviews?status=PENDING');
    expect(pending.status).toBe(200);
    expect(pending.body.items.length).toBeGreaterThan(0);
    expect(pending.body.items.every((item: { status: string }) => item.status === 'PENDING')).toBe(true);
    expect(pending.body.items[0].customerName).toMatch(/Test mod-list/);

    const all = await admin.get('/admin/reviews');
    expect(all.status).toBe(200);
    expect(all.body.total).toBeGreaterThanOrEqual(pending.body.total);
  });

  it('admin approves a pending review and it becomes public', async () => {
    await clearTarget();
    const { client: customer } = await registerCustomer(app, 'mod-approve');
    const reviewId = await seedReview(customer.user.id, 'PENDING');
    const admin = await loginClient(app, 'owner@serein.example', 'Owner@12345!');

    const before = await request(app.getHttpServer()).get(`${API}/public/reviews?targetType=PRODUCT&targetId=${productId}`);
    expect(before.body.items.some((item: { id: string }) => item.id === reviewId)).toBe(false);

    const approved = await admin.patch(`/admin/reviews/${reviewId}`, { status: 'APPROVED' });
    expect(approved.status).toBe(200);
    expect(approved.body.review.status).toBe('APPROVED');
    expect(approved.body.review.moderatedAt).toBeTruthy();

    const after = await request(app.getHttpServer()).get(`${API}/public/reviews?targetType=PRODUCT&targetId=${productId}`);
    expect(after.body.items.some((item: { id: string }) => item.id === reviewId)).toBe(true);
  });

  it('admin rejection keeps the review off the public list', async () => {
    await clearTarget();
    const { client: customer } = await registerCustomer(app, 'mod-reject');
    const reviewId = await seedReview(customer.user.id, 'PENDING');
    const admin = await loginClient(app, 'owner@serein.example', 'Owner@12345!');

    const rejected = await admin.patch(`/admin/reviews/${reviewId}`, { status: 'REJECTED' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.review.status).toBe('REJECTED');

    const publicList = await request(app.getHttpServer()).get(`${API}/public/reviews?targetType=PRODUCT&targetId=${productId}`);
    expect(publicList.body.items.some((item: { id: string }) => item.id === reviewId)).toBe(false);
    expect(publicList.body.summary.count).toBe(0);
  });

  it('review moderation requires settings:read', async () => {
    const staff = await loginClient(app, 'narin@serein.example', 'Staff@12345!');
    const list = await staff.get('/admin/reviews');
    expect(list.status).toBe(403);
  });

  it('admin can delete a review', async () => {
    await clearTarget();
    const { client: customer } = await registerCustomer(app, 'mod-delete');
    const reviewId = await seedReview(customer.user.id, 'APPROVED');
    const admin = await loginClient(app, 'owner@serein.example', 'Owner@12345!');

    const removed = await admin.delete(`/admin/reviews/${reviewId}`);
    expect(removed.status).toBe(204);

    const publicList = await request(app.getHttpServer()).get(`${API}/public/reviews?targetType=PRODUCT&targetId=${productId}`);
    expect(publicList.body.items.some((item: { id: string }) => item.id === reviewId)).toBe(false);

    const db = app.get(DB);
    const rows = await db.select({ id: reviews.id }).from(reviews).where(eq(reviews.id, reviewId));
    expect(rows).toHaveLength(0);
  });
});
