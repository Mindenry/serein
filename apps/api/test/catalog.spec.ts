import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API, createTestApp } from './helpers';

describe('Public catalog: category counts aggregate active catalog rows', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports product counts that sum to the active product total', async () => {
    const [products, categories] = await Promise.all([
      request(app.getHttpServer()).get(`${API}/public/products?limit=48`),
      request(app.getHttpServer()).get(`${API}/public/product-categories`),
    ]);
    expect(products.status).toBe(200);
    expect(categories.status).toBe(200);
    const counts = (categories.body as Array<{ productCount: number }>).map((category) => Number(category.productCount));
    expect(counts.length).toBeGreaterThan(0);
    expect(counts.every((count) => count > 0)).toBe(true);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(products.body.total);
  });

  it('reports service counts that sum to the active service total', async () => {
    const [services, categories] = await Promise.all([
      request(app.getHttpServer()).get(`${API}/public/services`),
      request(app.getHttpServer()).get(`${API}/public/service-categories`),
    ]);
    expect(services.status).toBe(200);
    expect(categories.status).toBe(200);
    const counts = (categories.body as Array<{ serviceCount: number }>).map((category) => Number(category.serviceCount));
    expect(counts.length).toBeGreaterThan(0);
    expect(counts.every((count) => count > 0)).toBe(true);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe((services.body as unknown[]).length);
  });
});
