import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, createTestApp, registerCustomer, uniqueSuffix } from './helpers';

describe('Self-service password reset and email verification', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  function forgot(email: string) {
    return request(app.getHttpServer()).post(`${API}/auth/forgot-password`).send({ email });
  }
  function reset(token: string, password: string) {
    return request(app.getHttpServer()).post(`${API}/auth/reset-password`).send({ token, password });
  }
  function tokenFrom(url: string): string {
    return new URL(url).searchParams.get('token') ?? '';
  }

  it('forgot-password answers generically for an unknown email and includes no link', async () => {
    const res = await forgot(`nobody.${uniqueSuffix()}@example.com`);
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.demoUrl).toBeUndefined();
  });

  it('issues a reset link, sets the new password, revokes old sessions and is single-use', async () => {
    const { email, client } = await registerCustomer(app, 'reset');

    const res = await forgot(email);
    expect(res.status).toBe(200);
    expect(typeof res.body.demoUrl).toBe('string');
    expect(res.body.demoUrl).toContain('/reset-password?token=');
    const token = tokenFrom(res.body.demoUrl);
    expect(token.length).toBeGreaterThan(20);

    const done = await reset(token, 'NewSecret@12345!');
    expect(done.status).toBe(200);
    expect(done.body.ok).toBe(true);

    const oldLogin = await request(app.getHttpServer()).post(`${API}/auth/login`).send({ email, password: 'Customer@12345!' });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app.getHttpServer()).post(`${API}/auth/login`).send({ email, password: 'NewSecret@12345!' });
    expect(newLogin.status).toBe(201);

    const refreshed = await client.post('/auth/refresh');
    expect(refreshed.status).toBe(401);

    const again = await reset(token, 'Another@12345!');
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('RESET_LINK_INVALID');
  });

  it('rejects an invalid reset token and a weak password', async () => {
    const bad = await reset('not-a-real-token-value-000000000000000000', 'NewSecret@12345!');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('RESET_LINK_INVALID');

    const { email } = await registerCustomer(app, 'weak');
    const res = await forgot(email);
    const weak = await reset(tokenFrom(res.body.demoUrl), 'short');
    expect(weak.status).toBe(400);
  });

  it('registering and verifying an email marks the account verified', async () => {
    const email = `verify.${uniqueSuffix()}@example.com`;
    const agent = request.agent(app.getHttpServer());
    const reg = await agent.post(`${API}/auth/register`).send({ fullName: 'Verify Me', email, password: 'Customer@12345!' });
    expect(reg.status).toBe(201);
    expect(reg.body.user.emailVerified).toBe(false);
    expect(typeof reg.body.verification?.demoUrl).toBe('string');
    const token = tokenFrom(reg.body.verification.demoUrl);

    const verified = await request(app.getHttpServer()).post(`${API}/auth/verify-email`).send({ token });
    expect(verified.status).toBe(200);
    expect(verified.body.ok).toBe(true);

    const login = await request(app.getHttpServer()).post(`${API}/auth/login`).send({ email, password: 'Customer@12345!' });
    expect(login.status).toBe(201);
    expect(login.body.user.emailVerified).toBe(true);

    const again = await request(app.getHttpServer()).post(`${API}/auth/verify-email`).send({ token });
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('VERIFY_LINK_INVALID');
  });

  it('resend verification requires a signed-in user and returns a fresh link', async () => {
    const anon = await request(app.getHttpServer()).post(`${API}/auth/verify-email/resend`).send({});
    expect(anon.status).toBe(401);

    const { client } = await registerCustomer(app, 'resend');
    const res = await client.post('/auth/verify-email/resend', {});
    expect(res.status).toBe(200);
    expect(typeof res.body.demoUrl).toBe('string');
    const verified = await request(app.getHttpServer()).post(`${API}/auth/verify-email`).send({ token: tokenFrom(res.body.demoUrl) });
    expect(verified.status).toBe(200);

    const already = await client.post('/auth/verify-email/resend', {});
    expect(already.status).toBe(200);
    expect(already.body.alreadyVerified).toBe(true);
  });
});
