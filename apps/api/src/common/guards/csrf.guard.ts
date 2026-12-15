import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { SKIP_CSRF_KEY } from '../decorators';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Double-submit CSRF protection for cookie-authenticated state-changing requests.
 * Bearer-token clients (no auth cookies) are unaffected. Requests that carry an
 * auth cookie must echo the readable `serein_csrf` cookie in `X-CSRF-Token`.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [context.getHandler(), context.getClass()]);
    if (skip) return true;

    const request = context.switchToHttp().getRequest<Request>();
    if (SAFE_METHODS.has(request.method.toUpperCase())) return true;

    const cookies = request.cookies as Record<string, string | undefined> | undefined;
    const usesAuthCookie = Boolean(cookies?.serein_access || cookies?.serein_refresh);
    if (!usesAuthCookie) return true;

    const header = request.headers['x-csrf-token'];
    const csrfCookie = cookies?.serein_csrf;
    if (typeof header !== 'string' || !csrfCookie) {
      throw new ForbiddenException({ code: 'CSRF_FAILED', message: 'Missing CSRF token.' });
    }
    const a = Buffer.from(header);
    const b = Buffer.from(csrfCookie);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new ForbiddenException({ code: 'CSRF_FAILED', message: 'Invalid CSRF token.' });
    }
    return true;
  }
}
