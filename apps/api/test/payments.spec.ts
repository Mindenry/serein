import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, ApiClient, PNG_1X1, createTestApp, findOpenSlot, login, registerCustomer, uniqueSuffix } from './helpers';

describe('Payments: sandbox slip review, duplicate references, refunds and authorization', () => {
  let app: INestApplication;
  let customer: ApiClient;
  let otherCustomer: ApiClient;
  let reception: ApiClient;
  let serviceId: string;
  let staffId: string;
  let slotCursor = 0;

  beforeAll(async () => {
    app = await createTestApp();
    customer = (await registerCustomer(app, 'pay')).client;
    otherCustomer = (await registerCustomer(app, 'payother')).client;
    const receptionSession = await login(app, 'reception@serein.example', 'Reception@12345!');
    reception = new ApiClient(receptionSession.agent, receptionSession.csrf, receptionSession.user);
    const services = await customer.get('/public/services');
    const service = (services.body as any[]).find((entry) => entry.name === 'Signature Radiance Facial');
    serviceId = service.id;
    const detail = await customer.get(`/public/services/${service.slug}`);
    staffId = (detail.body.staff as any[]).find((member) => member.displayName === 'Narin Thongchai').id;
  });
  afterAll(async () => {
    await app.close();
  });

  async function createPendingPayment(label: string) {
    slotCursor += 1;
    const { slot } = await findOpenSlot(customer, serviceId, { staffId, skipDates: (slotCursor + 1) % 5 });
    const hold = await customer.post('/booking/holds', { serviceId, staffId, startAt: slot.startAt });
    expect(hold.status).toBe(201);
    const appointment = await customer.post('/appointments', {
      holdId: hold.body.id,
      idempotencyKey: `pay-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      paymentMethod: 'BANK_TRANSFER',
    });
    expect(appointment.status).toBe(201);
    expect(appointment.body.status).toBe('PENDING_PAYMENT');
    return { appointmentId: appointment.body.id as string, payment: appointment.body.payments[0] as any };
  }

  function submitSlip(client: ApiClient, paymentId: string, fields: { transferReference?: string; note?: string }, file?: { buffer: Buffer; filename: string; contentType: string }) {
    const req = client.agent.post(`${API}/me/payments/${paymentId}/submit`).set('x-csrf-token', client.csrf);
    if (fields.transferReference) req.field('transferReference', fields.transferReference);
    if (fields.note) req.field('note', fields.note);
    if (file) req.attach('slip', file.buffer, { filename: file.filename, contentType: file.contentType });
    return req;
  }

  it('validates slip presence, magic bytes and transfer references before review', async () => {
    const { payment } = await createPendingPayment('validate');
    const noSlip = await submitSlip(customer, payment.id, { transferReference: 'REF-NO-SLIP' });
    expect(noSlip.status).toBe(400);
    expect(noSlip.body.code).toBe('SLIP_REQUIRED');

    const noRef = await submitSlip(customer, payment.id, {}, { buffer: PNG_1X1, filename: 'slip.png', contentType: 'image/png' });
    expect(noRef.status).toBe(400);
    expect(noRef.body.code).toBe('TRANSFER_REFERENCE_REQUIRED');

    const fakeImage = await submitSlip(
      customer,
      payment.id,
      { transferReference: `REF-FAKE-${uniqueSuffix()}` },
      { buffer: Buffer.from('<script>alert(1)</script> not an image'), filename: 'slip.png', contentType: 'image/png' },
    );
    expect(fakeImage.status).toBe(400);
    expect(fakeImage.body.code).toBe('INVALID_FILE_TYPE');

    const stillPending = await customer.get(`/me/payments/${payment.id}`);
    expect(stillPending.body.status).toBe('PENDING');
  });

  it('reviews a slip: rejects, allows resubmission, rejects duplicates and approves once', async () => {
    const { appointmentId, payment } = await createPendingPayment('lifecycle');
    const ref = `PAY-REF-${uniqueSuffix()}`;
    const submitted = await submitSlip(customer, payment.id, { transferReference: ref, note: 'First try' }, { buffer: PNG_1X1, filename: 'slip.png', contentType: 'image/png' });
    expect(submitted.status).toBe(201);
    expect(submitted.body.status).toBe('SUBMITTED');
    expect(submitted.body.slipOriginalName).toBe('slip.png');
    expect(submitted.body.slipUrl).toContain(`/payments/${payment.id}/slip`);

    // Duplicate transfer reference on another payment is rejected before staff review.
    const second = await createPendingPayment('dupe');
    const duplicateRef = await submitSlip(otherCustomer, second.payment.id, { transferReference: ref }, { buffer: PNG_1X1, filename: 'slip.png', contentType: 'image/png' });
    expect(duplicateRef.status).toBe(403); // payment belongs to the first customer
    const dupeSameCustomer = await submitSlip(customer, second.payment.id, { transferReference: ref }, { buffer: PNG_1X1, filename: 'slip2.png', contentType: 'image/png' });
    expect(dupeSameCustomer.status).toBe(409);
    expect(dupeSameCustomer.body.code).toBe('DUPLICATE_TRANSFER_REFERENCE');

    // Slip is private: owner and staff may read it, another customer may not.
    expect((await customer.agent.get(`${API}/payments/${payment.id}/slip`)).status).toBe(200);
    const staffSlip = await reception.agent.get(`${API}/payments/${payment.id}/slip`);
    expect(staffSlip.status).toBe(200);
    expect(staffSlip.headers['content-type']).toContain('image/png');
    expect((await otherCustomer.agent.get(`${API}/payments/${payment.id}/slip`)).status).toBe(403);
    expect((await otherCustomer.get(`/me/payments/${payment.id}`)).status).toBe(403);

    // Pending/unsubmitted payments cannot be approved or refunded.
    expect((await reception.post(`/admin/payments/${second.payment.id}/approve`)).status).toBe(409);
    expect((await reception.post(`/admin/payments/${second.payment.id}/refund`, { reason: 'Not allowed' })).status).toBe(409);
    expect((await customer.post(`/admin/payments/${payment.id}/approve`)).status).toBe(403);

    // Reject with a reason, then allow the customer to correct and resubmit.
    expect((await reception.post(`/admin/payments/${payment.id}/reject`, {})).status).toBe(400);
    const rejected = await reception.post(`/admin/payments/${payment.id}/reject`, { reason: 'Slip is unreadable' });
    expect(rejected.status).toBe(201);
    expect(rejected.body.status).toBe('REJECTED');
    expect(rejected.body.rejectionReason).toBe('Slip is unreadable');
    const appointmentAfterReject = await customer.get(`/appointments/${appointmentId}`);
    expect(appointmentAfterReject.body.status).toBe('PENDING_PAYMENT');
    expect((await reception.post(`/admin/payments/${payment.id}/approve`)).status).toBe(409);

    const corrected = await submitSlip(customer, payment.id, { transferReference: `${ref}-R` }, { buffer: PNG_1X1, filename: 'slip-corrected.png', contentType: 'image/png' });
    expect(corrected.status).toBe(201);
    expect(corrected.body.status).toBe('SUBMITTED');
    expect(corrected.body.rejectionReason).toBeNull();

    const approved = await reception.post(`/admin/payments/${payment.id}/approve`);
    expect(approved.status).toBe(201);
    expect(approved.body.status).toBe('APPROVED');
    expect(approved.body.auditLogs.map((log: any) => log.action)).toEqual(expect.arrayContaining(['CREATED', 'SUBMITTED', 'REJECTED', 'APPROVED']));
    expect((await reception.post(`/admin/payments/${payment.id}/approve`)).status).toBe(409);
    expect((await submitSlip(customer, payment.id, { transferReference: `${ref}-X` }, { buffer: PNG_1X1, filename: 'again.png', contentType: 'image/png' })).status).toBe(409);

    const appointment = await customer.get(`/appointments/${appointmentId}`);
    expect(appointment.body.status).toBe('CONFIRMED');
    expect(appointment.body.paidAmount).toBe(payment.amount);
    const history = appointment.body.history as any[];
    expect(history[history.length - 1].toStatus).toBe('CONFIRMED');
  });

  it('records partial and full refunds, cancels the linked appointment and guards over-refunds', async () => {
    const { appointmentId, payment } = await createPendingPayment('refund');
    const submitted = await submitSlip(customer, payment.id, { transferReference: `REF-REFUND-${uniqueSuffix()}` }, { buffer: PNG_1X1, filename: 'slip.png', contentType: 'image/png' });
    expect(submitted.status).toBe(201);
    expect((await reception.post(`/admin/payments/${payment.id}/approve`)).status).toBe(201);

    const partial = await reception.post(`/admin/payments/${payment.id}/refund`, { amount: '300.00', reason: 'Goodwill gesture' });
    expect(partial.status).toBe(201);
    expect(partial.body.status).toBe('PARTIALLY_REFUNDED');
    expect(partial.body.refundedAmountMinor).toBe(30000);
    expect((await customer.get(`/appointments/${appointmentId}`)).body.status).toBe('CONFIRMED');

    const tooMuch = await reception.post(`/admin/payments/${payment.id}/refund`, { amount: '9999.00', reason: 'Too much' });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.code).toBe('INVALID_REFUND_AMOUNT');

    const remaining = await reception.post(`/admin/payments/${payment.id}/refund`, { reason: 'Remaining balance refunded' });
    expect(remaining.status).toBe(201);
    expect(remaining.body.status).toBe('REFUNDED');
    expect(remaining.body.refundedAmountMinor).toBe(payment.amountMinor);
    expect(remaining.body.refunds).toHaveLength(2);

    const appointment = await customer.get(`/appointments/${appointmentId}`);
    expect(appointment.body.status).toBe('CANCELLED');
    expect(appointment.body.cancelReason).toContain('Refunded');
    expect(appointment.body.paidAmount).toBe('0.00');

    const afterFull = await reception.post(`/admin/payments/${payment.id}/refund`, { reason: 'Again' });
    expect(afterFull.status).toBe(409);
  });

  it('keeps staff payment endpoints and customer payment history behind authentication and roles', async () => {
    const mine = await customer.get('/me/payments');
    expect(mine.status).toBe(200);
    expect(Array.isArray(mine.body)).toBe(true);
    expect(mine.body.length).toBeGreaterThan(0);
    expect((await otherCustomer.get('/admin/payments')).status).toBe(403);
    const staffSession = await login(app, 'narin@serein.example', 'Staff@12345!');
    const staff = new ApiClient(staffSession.agent, staffSession.csrf, staffSession.user);
    expect((await staff.get('/admin/payments')).status).toBe(403);
    expect((await staff.post('/admin/payments/00000000-0000-4000-8000-000000000000/approve')).status).toBe(403);
    expect((await reception.get('/admin/payments?status=APPROVED&limit=5')).status).toBe(200);
  });
});
