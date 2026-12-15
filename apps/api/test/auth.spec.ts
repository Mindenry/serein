import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, ApiClient, cookieValue, createTestApp, csrfFrom, login, registerCustomer, uniqueSuffix } from './helpers';

describe('Authentication, sessions and authorization basics', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('registers a customer, sets secure cookie attributes and returns the customer role', async () => {
    const email = `auth.${uniqueSuffix()}@example.com`;
    const res = await request(app.getHttpServer()).post(`${API}/auth/register`).send({
      fullName: 'Auth Test Customer',
      email: email.toUpperCase(),
      password: 'Customer@12345!',
    });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: email.toLowerCase(), role: 'CUSTOMER' });
    expect(res.body.accessToken).toBeUndefined();
    const cookies = res.headers['set-cookie'] as unknown as string[];
    const access = cookies.find((cookie) => cookie.startsWith('serein_access='));
    const refresh = cookies.find((cookie) => cookie.startsWith('serein_refresh='));
    const csrf = cookies.find((cookie) => cookie.startsWith('serein_csrf='));
    expect(access).toContain('HttpOnly');
    expect(refresh).toContain('HttpOnly');
    expect(refresh).toContain('Path=/api/v1/auth');
    expect(csrf).not.toContain('HttpOnly');
    expect(cookieValue(cookies, 'serein_access')).toBeTruthy();
  });

  it('rejects duplicate email registration with 409 and malformed input with 400 details', async () => {
    const { email } = await registerCustomer(app, 'dupe');
    const duplicate = await request(app.getHttpServer()).post(`${API}/auth/register`).send({ fullName: 'Another Name', email, password: 'Customer@12345!' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('EMAIL_IN_USE');

    const invalid = await request(app.getHttpServer()).post(`${API}/auth/register`).send({ fullName: 'X', email: 'not-an-email', password: 'short' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(invalid.body.details)).toBe(true);
    expect(invalid.body.details.length).toBeGreaterThanOrEqual(2);
  });

  it('logs in with valid credentials and rejects invalid credentials with a generic error', async () => {
    const { email, password } = await registerCustomer(app, 'login');
    const good = await login(app, email, password);
    expect(good.user.email).toBe(email);
    const bad = await request(app.getHttpServer()).post(`${API}/auth/login`).send({ email, password: 'WrongPassword1!' });
    expect(bad.status).toBe(401);
    expect(bad.body.code).toBe('INVALID_CREDENTIALS');
    expect(bad.body.message).toBe('Email or password is incorrect.');
    const unknown = await request(app.getHttpServer()).post(`${API}/auth/login`).send({ email: 'nobody@example.com', password: 'WrongPassword1!' });
    expect(unknown.status).toBe(401);
    expect(unknown.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('requires authentication and the correct role for protected endpoints', async () => {
    expect((await request(app.getHttpServer()).get(`${API}/me/profile`)).status).toBe(401);
    expect((await request(app.getHttpServer()).get(`${API}/admin/dashboard`)).status).toBe(401);
    const { client } = await registerCustomer(app, 'roles');
    expect((await client.get('/me/profile')).status).toBe(200);
    const forbidden = await client.get('/admin/dashboard');
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.code).toBe('FORBIDDEN');
    const staffArea = await client.get('/staff/me');
    expect(staffArea.status).toBe(403);
  });

  it('enforces double-submit CSRF on cookie-authenticated mutations', async () => {
    const { client } = await registerCustomer(app, 'csrf');
    const address = {
      label: 'Home',
      recipientName: 'CSRF Tester',
      phone: '+66 08 000 1111',
      line1: '1 Demo Road',
      subdistrict: 'Khlong Tan Nuea',
      district: 'Watthana',
      province: 'Bangkok',
      postalCode: '10110',
    };
    const without = await client.agent.post(`${API}/me/addresses`).send(address);
    expect(without.status).toBe(403);
    expect(without.body.code).toBe('CSRF_FAILED');
    const wrong = await client.agent.post(`${API}/me/addresses`).set('x-csrf-token', 'wrong-token').send(address);
    expect(wrong.status).toBe(403);
    const withToken = await client.post('/me/addresses', address);
    expect(withToken.status).toBe(201);
    expect(withToken.body.label).toBe('Home');
  });

  it('rotates refresh tokens and revokes the whole family when an old token is replayed', async () => {
    const { client } = await registerCustomer(app, 'refresh');
    const sessionBefore = await login(app, (client.user as any).email, 'Customer@12345!');
    const oldRefresh = sessionBefore.refreshCookie;
    const oldCsrf = sessionBefore.csrf;
    const rotated = await sessionBefore.agent.post(`${API}/auth/refresh`).set('x-csrf-token', oldCsrf);
    expect(rotated.status).toBe(201);
    const rotatedCookies = rotated.headers['set-cookie'] as unknown as string[];
    const newRefresh = cookieValue(rotatedCookies, 'serein_refresh')!;
    const newCsrf = csrfFrom(rotatedCookies);
    expect(newRefresh).not.toBe(oldRefresh);

    // Replay the already-rotated token: rejected, and the whole family is revoked.
    const replay = await request(app.getHttpServer())
      .post(`${API}/auth/refresh`)
      .set('Cookie', `serein_refresh=${oldRefresh}; serein_csrf=${oldCsrf}`)
      .set('x-csrf-token', oldCsrf);
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('REFRESH_REUSED');

    const afterReuse = await request(app.getHttpServer())
      .post(`${API}/auth/refresh`)
      .set('Cookie', `serein_refresh=${newRefresh}; serein_csrf=${newCsrf}`)
      .set('x-csrf-token', newCsrf);
    expect(afterReuse.status).toBe(401);
  });

  it('revokes the session on logout and rejects the old refresh cookie', async () => {
    const session = await login(app, 'customer@serein.example', 'Customer@12345!');
    const refreshCookie = session.refreshCookie;
    const csrf = session.csrf;
    const out = await session.agent.post(`${API}/auth/logout`).set('x-csrf-token', csrf);
    expect(out.status).toBe(201);
    const me = await session.agent.get(`${API}/me/profile`);
    expect(me.status).toBe(401);
    const reuse = await request(app.getHttpServer())
      .post(`${API}/auth/refresh`)
      .set('Cookie', `serein_refresh=${refreshCookie}; serein_csrf=${csrf}`)
      .set('x-csrf-token', csrf);
    expect(reuse.status).toBe(401);
  });

  it('changes a password, revokes sessions and accepts only the new password', async () => {
    const { client, email, password } = await registerCustomer(app, 'password');
    const wrong = await client.post('/me/password', { currentPassword: 'NotThePassword1', newPassword: 'NewPassword@123' });
    expect(wrong.status).toBe(401);
    const changed = await client.post('/me/password', { currentPassword: password, newPassword: 'NewPassword@123' });
    expect(changed.status).toBe(201);
    expect(changed.body.reauthRequired).toBe(true);
    expect((await client.get('/me/profile')).status).toBe(401);
    const oldLogin = await request(app.getHttpServer()).post(`${API}/auth/login`).send({ email, password });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(app.getHttpServer()).post(`${API}/auth/login`).send({ email, password: 'NewPassword@123' });
    expect(newLogin.status).toBe(201);
  });

  it('invalidates the session immediately when an admin disables a customer account', async () => {
    const { client, email } = await registerCustomer(app, 'disable');
    const owner = await login(app, 'owner@serein.example', 'Owner@12345!');
    const ownerClient = new ApiClient(owner.agent, owner.csrf, owner.user);
    const disable = await ownerClient.patch(`/admin/customers/${client.user.id}`, { isActive: false });
    expect(disable.status).toBe(200);
    expect(disable.body.isActive).toBe(false);
    expect((await client.get('/me/profile')).status).toBe(401);
    const loginAttempt = await request(app.getHttpServer()).post(`${API}/auth/login`).send({ email, password: 'Customer@12345!' });
    expect(loginAttempt.status).toBe(403);
    expect(loginAttempt.body.code).toBe('ACCOUNT_DISABLED');
  });
});
