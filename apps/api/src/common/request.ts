import type { Request } from 'express';
import type { RequestMeta } from './types';

export function requestMeta(req: Request): RequestMeta {
  const forwarded = req.headers['x-forwarded-for'];
  const ip =
    (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : null) ??
    req.ip ??
    req.socket?.remoteAddress ??
    null;
  return {
    ip: ip ? ip.slice(0, 64) : null,
    userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300) || null,
  };
}
