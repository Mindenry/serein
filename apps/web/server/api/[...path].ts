import { getRequestURL, proxyRequest } from 'h3';

/**
 * Same-origin proxy from the Nuxt server to the NestJS API.
 * Keeps auth cookies on the web origin and avoids browser CORS entirely.
 */
export default defineEventHandler((event) => {
  const config = useRuntimeConfig(event);
  const path = getRouterParam(event, 'path') ?? '';
  const query = getRequestURL(event).search;
  const target = `${String(config.apiInternal).replace(/\/$/, '')}/api/${path}${query}`;
  return proxyRequest(event, target);
});
