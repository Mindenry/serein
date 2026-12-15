import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AppModule } from '../src/app.module';

export const API = '/api/v1';
export const PASSWORD = 'Customer@12345!';

/** Valid 1x1 PNG used by payment slip upload tests. */
export const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Xq8WAAAAAElFTkSuQmCC',
  'base64',
);

export async function createTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  void ValidationPipe;
  await app.init();
  return app;
}

export interface Session {
  agent: ReturnType<typeof request.agent>;
  csrf: string;
  user: any;
  accessCookie: string;
  refreshCookie: string;
}

export function cookieValue(setCookie: string[] | string | undefined, name: string): string | null {
  const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const cookie of cookies) {
    const match = cookie.match(new RegExp(`^${name}=([^;]+)`));
    if (match) return decodeURIComponent(match[1]);
  }
  return null;
}

export function csrfFrom(setCookie: string[] | string | undefined): string {
  return cookieValue(setCookie, 'serein_csrf') ?? '';
}

export class ApiClient {
  constructor(
    public agent: ReturnType<typeof request.agent>,
    public csrf = '',
    public user: any = null,
  ) {}

  get(path: string) {
    return this.agent.get(`${API}${path}`);
  }

  post(path: string, body?: unknown) {
    const req = this.agent.post(`${API}${path}`);
    if (this.csrf) req.set('x-csrf-token', this.csrf);
    return body === undefined ? req : req.send(body as object);
  }

  patch(path: string, body?: unknown) {
    const req = this.agent.patch(`${API}${path}`).set('x-csrf-token', this.csrf);
    return body === undefined ? req : req.send(body as object);
  }

  put(path: string, body?: unknown) {
    return this.agent.put(`${API}${path}`).set('x-csrf-token', this.csrf).send(body as object);
  }

  delete(path: string) {
    return this.agent.delete(`${API}${path}`).set('x-csrf-token', this.csrf);
  }
}

export async function login(app: INestApplication, email: string, password: string): Promise<Session> {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post(`${API}/auth/login`).send({ email, password });
  if (res.status !== 201) throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  const setCookie = res.headers['set-cookie'] as unknown as string[];
  return {
    agent,
    csrf: csrfFrom(setCookie),
    user: res.body.user,
    accessCookie: cookieValue(setCookie, 'serein_access') ?? '',
    refreshCookie: cookieValue(setCookie, 'serein_refresh') ?? '',
  };
}

export async function loginClient(app: INestApplication, email: string, password: string): Promise<ApiClient> {
  const session = await login(app, email, password);
  return new ApiClient(session.agent, session.csrf, session.user);
}

export function uniqueSuffix(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

let emailCounter = 0;
export async function registerCustomer(app: INestApplication, label = 'customer'): Promise<{ client: ApiClient; email: string; password: string; name: string }> {
  emailCounter += 1;
  const suffix = `${Date.now().toString(36)}${emailCounter}`;
  const email = `e2e.${label}.${suffix}@example.com`;
  const password = PASSWORD;
  const name = `Test ${label} ${suffix}`;
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post(`${API}/auth/register`).send({ fullName: name, email, password, phone: '+66 08 000 9999' });
  if (res.status !== 201) throw new Error(`Register failed: ${res.status} ${JSON.stringify(res.body)}`);
  const setCookie = res.headers['set-cookie'] as unknown as string[];
  return { client: new ApiClient(agent, csrfFrom(setCookie), res.body.user), email, password, name };
}

/** Returns the next YYYY-MM-DD date (Bangkok) that has at least one slot for the service. */
export async function findOpenSlot(client: ApiClient, serviceId: string, options: { staffId?: string; skipDates?: number } = {}) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const base = new Date(`${today}T00:00:00Z`);
  for (let offset = 1 + (options.skipDates ?? 0); offset <= 25; offset += 1) {
    const date = new Date(base.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    const res = await client.get(`/booking/availability?serviceId=${serviceId}&date=${date}${options.staffId ? `&staffId=${options.staffId}` : ''}`);
    if (res.status !== 200) throw new Error(`Availability failed: ${res.status} ${JSON.stringify(res.body)}`);
    if (res.body.slots.length > 0) return { date, slot: res.body.slots[0] as { startAt: string; endAt: string; staffId: string; localStart: string }, slots: res.body.slots };
  }
  throw new Error('No open slot found within 25 days');
}

export function toMinor(value: string): number {
  return Math.round(Number(value) * 100);
}
