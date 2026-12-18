import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { and, eq } from 'drizzle-orm';
import type { Request } from 'express';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import { staffProfiles, users } from '../../db/schema';
import { IS_OPTIONAL_AUTH_KEY, IS_PUBLIC_KEY } from '../decorators';
import type { AuthUser, JwtPayload } from '../types';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    @Inject(DB) private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets);
    if (isPublic) return true;
    const isOptional = this.reflector.getAllAndOverride<boolean>(IS_OPTIONAL_AUTH_KEY, targets);

    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = this.extractToken(request);
    if (!token) {
      if (isOptional) return true;
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Authentication is required.' });
    }

    try {
      const payload = await this.jwt.verifyAsync<JwtPayload>(token);
      if (payload.typ !== 'access' || !payload.sub) throw new Error('Invalid token type');
      const rows = await this.db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          role: users.role,
          businessId: users.businessId,
          branchId: users.branchId,
          isActive: users.isActive,
          sessionInvalidBefore: users.sessionInvalidBefore,
          staffProfileId: staffProfiles.id,
          emailVerifiedAt: users.emailVerifiedAt,
        })
        .from(users)
        .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
        .where(and(eq(users.id, payload.sub), eq(users.isActive, true)))
        .limit(1);
      const user = rows[0];
      if (!user) throw new Error('User not found or inactive');
      if (user.sessionInvalidBefore) {
        // Tokens issued before the last password change or "sign out everywhere" are revoked immediately.
        if (!payload.iatMs || payload.iatMs < user.sessionInvalidBefore.getTime()) throw new Error('Session revoked');
      }
      request.user = {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        role: user.role,
        businessId: user.businessId,
        branchId: user.branchId,
        staffProfileId: user.staffProfileId ?? null,
        emailVerified: Boolean(user.emailVerifiedAt),
      };
      return true;
    } catch {
      if (isOptional) return true;
      throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Your session is invalid or has expired.' });
    }
  }

  private extractToken(request: Request): string | null {
    const header = request.headers.authorization;
    if (header?.startsWith('Bearer ')) return header.slice(7).trim();
    const cookies = request.cookies as Record<string, string | undefined> | undefined;
    return cookies?.serein_access ?? null;
  }
}
