import { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rangesOverlap, timeToMinutes } from '@serein/shared';
import { DB, type Database } from '../src/db/client';
import { bookingHolds } from '../src/db/schema';
import { BookingService } from '../src/modules/booking/booking.service';
import { API, ApiClient, createTestApp, findOpenSlot, login, registerCustomer } from './helpers';

describe('Booking engine: availability, holds, concurrency, rescheduling and cancellation', () => {
  let app: INestApplication;
  let db: Database;
  let serviceId: string;
  let narinStaffId: string;
  let customer: ApiClient;
  let dateCursor = 0;

  beforeAll(async () => {
    app = await createTestApp();
    db = app.get<Database>(DB);
    customer = (await registerCustomer(app, 'booking')).client;
    const list = await customer.get('/public/services');
    const signature = (list.body as any[]).find((service) => service.name === 'Signature Radiance Facial');
    expect(signature).toBeTruthy();
    serviceId = signature.id;
    const detail = await customer.get(`/public/services/${signature.slug}`);
    const narin = (detail.body.staff as any[]).find((member) => member.displayName === 'Narin Thongchai');
    expect(narin).toBeTruthy();
    narinStaffId = narin.id;
  });
  afterAll(async () => {
    await app.close();
  });

  async function nextSlot(staffId = narinStaffId) {
    dateCursor += 1;
    return findOpenSlot(customer, serviceId, { staffId, skipDates: dateCursor % 4 });
  }

  it('returns slots that respect service duration, reset buffer, working hours and breaks', async () => {
    const { date, slots } = await findOpenSlot(customer, serviceId, { staffId: narinStaffId, skipDates: 0 });
    expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(slots.length).toBeGreaterThan(0);
    const res = await customer.get(`/booking/availability?serviceId=${serviceId}&date=${date}&staffId=${narinStaffId}`);
    expect(res.status).toBe(200);
    expect(res.body.durationMinutes).toBe(60);
    expect(res.body.bufferMinutes).toBe(15);
    expect(res.body.timezone).toBe('Asia/Bangkok');
    for (const slot of res.body.slots as Array<{ startAt: string; endAt: string; localStart: string; localEnd: string; staffId: string }>) {
      expect(new Date(slot.endAt).getTime() - new Date(slot.startAt).getTime()).toBe(60 * 60_000);
      expect(slot.staffId).toBe(narinStaffId);
      // Narin's seeded break is 13:00–14:00; the service plus buffer may not overlap it.
      const start = timeToMinutes(slot.localStart);
      const endWithBuffer = timeToMinutes(slot.localEnd) + 15;
      expect(rangesOverlap(start, endWithBuffer, 13 * 60, 14 * 60)).toBe(false);
      expect(start).toBeGreaterThanOrEqual(10 * 60);
      expect(endWithBuffer).toBeLessThanOrEqual(19 * 60);
    }
  });

  it('creates a 10-minute hold, blocks the slot for others, and rejects a second hold on the same slot', async () => {
    const { slot } = await nextSlot();
    const before = Date.now();
    const created = await customer.post('/booking/holds', { serviceId, staffId: narinStaffId, startAt: slot.startAt });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('ACTIVE');
    const ttl = new Date(created.body.expiresAt).getTime() - before;
    expect(ttl).toBeGreaterThan(9 * 60_000);
    expect(ttl).toBeLessThanOrEqual(10 * 60_000 + 5_000);

    const other = (await registerCustomer(app, 'holder')).client;
    const availability = await other.get(`/booking/availability?serviceId=${serviceId}&date=${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(slot.startAt))}&staffId=${narinStaffId}`);
    const starts = (availability.body.slots as Array<{ startAt: string }>).map((entry) => entry.startAt);
    expect(starts).not.toContain(slot.startAt);

    const second = await other.post('/booking/holds', { serviceId, staffId: narinStaffId, startAt: slot.startAt });
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('SLOT_UNAVAILABLE');
  });

  it('allows exactly one of two simultaneous holds for the same practitioner and time', async () => {
    const { slot } = await nextSlot();
    const [first, second] = await Promise.all([registerCustomer(app, 'race1'), registerCustomer(app, 'race2')]);
    const [resA, resB] = await Promise.all([
      first.client.post('/booking/holds', { serviceId, staffId: narinStaffId, startAt: slot.startAt }),
      second.client.post('/booking/holds', { serviceId, staffId: narinStaffId, startAt: slot.startAt }),
    ]);
    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = resA.status === 409 ? resA : resB;
    expect(loser.body.code).toBe('SLOT_UNAVAILABLE');
    const winner = resA.status === 201 ? resA : resB;
    expect(winner.body.staffId).toBe(narinStaffId);
    expect(winner.body.startAt).toBe(slot.startAt);
  });

  it('expires an unpaid hold after its expiry time, frees the slot and rejects confirmation', async () => {
    const { slot } = await nextSlot();
    const holdRes = await customer.post('/booking/holds', { serviceId, staffId: narinStaffId, startAt: slot.startAt });
    expect(holdRes.status).toBe(201);
    const holdId = holdRes.body.id as string;
    // Move the hold's expiry into the past (simulates 10 minutes passing).
    await db.update(bookingHolds).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(bookingHolds.id, holdId));

    const other = (await registerCustomer(app, 'after-expiry')).client;
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(slot.startAt));
    const availability = await other.get(`/booking/availability?serviceId=${serviceId}&date=${date}&staffId=${narinStaffId}`);
    expect((availability.body.slots as Array<{ startAt: string }>).map((entry) => entry.startAt)).toContain(slot.startAt);

    const confirm = await customer.post('/appointments', { holdId, idempotencyKey: `expired-${Date.now()}` });
    expect(confirm.status).toBe(409);
    expect(confirm.body.code).toBe('HOLD_EXPIRED');

    const cleaned = await app.get(BookingService).cleanupExpiredHolds();
    expect(cleaned).toBeGreaterThanOrEqual(1);
    const holdState = await customer.get(`/booking/holds/${holdId}`);
    expect(holdState.body.status).toBe('EXPIRED');

    const rehold = await other.post('/booking/holds', { serviceId, staffId: narinStaffId, startAt: slot.startAt });
    expect(rehold.status).toBe(201);
  });

  it('quotes service coupons, creates an idempotent appointment and its pending deposit payment', async () => {
    const { slot } = await nextSlot();
    const quote = await customer.post('/booking/quote', { serviceId, couponCode: 'SERENITY200' });
    expect(quote.status).toBe(201);
    expect(quote.body.priceMinor).toBe(280000);
    expect(quote.body.discountMinor).toBe(20000);
    expect(quote.body.totalMinor).toBe(260000);
    expect(quote.body.payableNowMinor).toBe(80000);

    const badQuote = await customer.post('/booking/quote', { serviceId, couponCode: 'SKINLOVE20' });
    expect(badQuote.body.discountMinor).toBe(0);
    expect(badQuote.body.couponError).toContain('products');

    const hold = await customer.post('/booking/holds', { serviceId, staffId: narinStaffId, startAt: slot.startAt, idempotencyKey: `hold-${slot.startAt}` });
    expect(hold.status).toBe(201);
    const key = `appt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const payload = { holdId: hold.body.id, couponCode: 'SERENITY200', customerNotes: 'Please use fragrance-free products.', paymentMethod: 'BANK_TRANSFER', idempotencyKey: key };
    const first = await customer.post('/appointments', payload);
    expect(first.status).toBe(201);
    expect(first.body.status).toBe('PENDING_PAYMENT');
    expect(first.body.totalAmount).toBe('2600.00');
    expect(first.body.depositAmount).toBe('800.00');
    expect(first.body.payments).toHaveLength(1);
    expect(first.body.payments[0].status).toBe('PENDING');
    expect(first.body.payments[0].amountMinor).toBe(80000);
    expect(new Date(first.body.endAt).getTime() - new Date(first.body.startAt).getTime()).toBe(60 * 60_000);
    expect(first.body.customerNotes).toBe('Please use fragrance-free products.');

    const retry = await customer.post('/appointments', { ...payload, couponCode: undefined });
    expect(retry.status).toBe(201);
    expect(retry.body.id).toBe(first.body.id);
    expect(retry.body.payments).toHaveLength(1);
  });

  it('reschedules an appointment to a free slot and rejects unavailable or past times', async () => {
    const { slots } = await nextSlot();
    const hold = await customer.post('/booking/holds', { serviceId, staffId: narinStaffId, startAt: slots[0].startAt });
    const created = await customer.post('/appointments', { holdId: hold.body.id, idempotencyKey: `resched-${Date.now()}`, paymentMethod: 'SANDBOX_CARD' });
    expect(created.status).toBe(201);
    const appointmentId = created.body.id as string;

    // Pick a free slot far enough away that the 15-minute reset buffer cannot overlap the old one.
    const originalMs = new Date(slots[0].startAt).getTime();
    let target = slots.find((entry: { startAt: string }) => Math.abs(new Date(entry.startAt).getTime() - originalMs) >= 120 * 60_000);
    if (!target) {
      const found = await nextSlot();
      target = found.slot;
    }
    const moved = await customer.post(`/appointments/${appointmentId}/reschedule`, { staffId: narinStaffId, startAt: target.startAt });
    expect(moved.status).toBe(201);
    expect(moved.body.startAt).toBe(target.startAt);

    const oldDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(slots[0].startAt));
    const oldAvailability = await customer.get(`/booking/availability?serviceId=${serviceId}&date=${oldDate}&staffId=${narinStaffId}`);
    expect((oldAvailability.body.slots as Array<{ startAt: string }>).map((entry) => entry.startAt)).toContain(slots[0].startAt);
    const newDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(target.startAt));
    const newAvailability = await customer.get(`/booking/availability?serviceId=${serviceId}&date=${newDate}&staffId=${narinStaffId}`);
    expect((newAvailability.body.slots as Array<{ startAt: string }>).map((entry) => entry.startAt)).not.toContain(target.startAt);

    const unavailableTime = new Date(Date.now() + 2 * 86_400_000);
    unavailableTime.setUTCHours(20, 0, 0, 0);
    const invalid = await customer.post(`/appointments/${appointmentId}/reschedule`, { staffId: narinStaffId, startAt: unavailableTime.toISOString() });
    expect(invalid.status).toBe(409);
    expect(invalid.body.code).toBe('SLOT_UNAVAILABLE');

    const past = await customer.post(`/appointments/${appointmentId}/reschedule`, { staffId: narinStaffId, startAt: new Date(Date.now() - 86_400_000).toISOString() });
    expect(past.status).toBe(400);
  });

  it('cancels a pending appointment, frees the slot, rejects its unpaid payment and blocks other customers', async () => {
    const { slot } = await nextSlot();
    const hold = await customer.post('/booking/holds', { serviceId, staffId: narinStaffId, startAt: slot.startAt });
    const created = await customer.post('/appointments', { holdId: hold.body.id, idempotencyKey: `cancel-${Date.now()}`, paymentMethod: 'PROMPTPAY_QR' });
    expect(created.status).toBe(201);
    const appointmentId = created.body.id as string;
    const paymentId = created.body.payments[0].id as string;

    const outsider = (await registerCustomer(app, 'outsider')).client;
    const forbiddenCancel = await outsider.post(`/appointments/${appointmentId}/cancel`, { reason: 'Not mine' });
    expect(forbiddenCancel.status).toBe(403);
    expect((await outsider.get(`/appointments/${appointmentId}`)).status).toBe(403);

    const cancelled = await customer.post(`/appointments/${appointmentId}/cancel`, { reason: 'Schedule changed' });
    expect(cancelled.status).toBe(201);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect(cancelled.body.cancelReason).toBe('Schedule changed');
    expect(cancelled.body.payments[0].status).toBe('REJECTED');

    const again = await customer.post(`/appointments/${appointmentId}/cancel`, {});
    expect(again.status).toBe(409);

    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(slot.startAt));
    const availability = await outsider.get(`/booking/availability?serviceId=${serviceId}&date=${date}&staffId=${narinStaffId}`);
    expect((availability.body.slots as Array<{ startAt: string }>).map((entry) => entry.startAt)).toContain(slot.startAt);

    // The rejected payment cannot be approved or hijacked by another customer.
    const reception = await login(app, 'reception@serein.example', 'Reception@12345!');
    const approveRejected = await reception.agent.post(`${API}/admin/payments/${paymentId}/approve`).set('x-csrf-token', reception.csrf);
    expect(approveRejected.status).toBe(409);
    const hijack = await outsider.agent
      .post(`${API}/me/payments/${paymentId}/submit`)
      .set('x-csrf-token', outsider.csrf)
      .field('transferReference', 'HIJACK-REF-0001')
      .attach('slip', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Xq8WAAAAAElFTkSuQmCC', 'base64'), { filename: 'slip.png', contentType: 'image/png' });
    expect(hijack.status).toBe(403);
  });

  it('assigns a specific practitioner when requesting any available staff and isolates staff calendars', async () => {
    const hold = await customer.post('/booking/holds', { serviceId, startAt: (await findOpenSlot(customer, serviceId, { skipDates: 3 })).slot.startAt });
    expect(hold.status).toBe(201);
    expect(hold.body.staffId).toBeTruthy();
    expect(hold.body.staffName).toBeTruthy();

    const narin = await login(app, 'narin@serein.example', 'Staff@12345!');
    const narinClient = new ApiClient(narin.agent, narin.csrf, narin.user);
    expect((await narinClient.get('/staff/me')).status).toBe(200);
    expect((await narinClient.get('/staff/overview')).status).toBe(200);
    // Staff cannot use reception/admin appointment lists or modify other practitioners' appointments.
    expect((await narinClient.get('/admin/appointments')).status).toBe(403);
    const ownerSession = await login(app, 'owner@serein.example', 'Owner@12345!');
    const owner = new ApiClient(ownerSession.agent, ownerSession.csrf, ownerSession.user);
    const adminList = await owner.get('/admin/appointments?limit=100');
    const foreign = (adminList.body.items as any[]).find((item) => item.staffId !== narin.user.staffProfileId);
    expect(foreign).toBeTruthy();
    const foreignUpdate = await narinClient.patch(`/staff/appointments/${foreign.id}/status`, { status: 'CHECKED_IN' });
    expect(foreignUpdate.status).toBe(403);
  });
});
