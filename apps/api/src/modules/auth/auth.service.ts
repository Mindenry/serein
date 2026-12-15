import { ConflictException, ForbiddenException, Inject, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { and, eq, isNull } from 'drizzle-orm';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DB } from '../../db/client';
import type { Database } from '../../db/client';
import { branches, businesses, customerProfiles, memberships, refreshTokens, staffProfiles, users } from '../../db/schema';
import type { AuthUser, JwtPayload, RequestMeta } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { LoginInput, RegisterInput } from '@serein/shared';

export interface IssuedSession {
  user: AuthUser;
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  csrfToken: string;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class AuthService {
  private readonly dummyHashPromise = argon2.hash(randomBytes(16).toString('hex'), {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async register(input: RegisterInput, meta: RequestMeta): Promise<IssuedSession> {
    const email = input.email.toLowerCase();
    const existing = await this.db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      throw new ConflictException({ code: 'EMAIL_IN_USE', message: 'An account with this email already exists.' });
    }
    const [business] = await this.db.select().from(businesses).limit(1);
    if (!business) throw new ServiceUnavailableException({ code: 'NOT_CONFIGURED', message: 'The business has not been seeded.' });
    const [branch] = await this.db.select().from(branches).where(eq(branches.businessId, business.id)).limit(1);
    const passwordHash = await argon2.hash(input.password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
    const userId = randomUUID();

    await this.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        businessId: business.id,
        branchId: branch?.id ?? null,
        email,
        passwordHash,
        fullName: input.fullName,
        phone: input.phone || null,
        role: 'CUSTOMER',
      });
      await tx.insert(customerProfiles).values({ id: randomUUID(), userId });
      await tx.insert(memberships).values({ id: randomUUID(), customerId: userId });
      await this.audit.log(
        {
          actor: { id: userId, email, businessId: business.id },
          action: 'auth.registered',
          entityType: 'user',
          entityId: userId,
          summary: 'Customer account created',
          meta,
        },
        tx,
      );
      await this.notifications.create(
        {
          userId,
          type: 'WELCOME',
          title: 'Welcome to SEREIN',
          message: 'Your account is ready. Book a treatment or explore the collection.',
          link: '/account',
        },
        tx,
      );
    });
    return this.issueSession(userId, randomUUID(), null, meta);
  }

  async login(input: LoginInput, meta: RequestMeta): Promise<IssuedSession> {
    const email = input.email.toLowerCase();
    const [row] = await this.db.select().from(users).where(eq(users.email, email)).limit(1);
    const genericError = { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' };
    if (!row) {
      // Perform a dummy verify to keep timing roughly constant for unknown emails.
      const dummyHash = await this.dummyHashPromise;
      await argon2.verify(dummyHash, input.password).catch(() => false);
      throw new UnauthorizedException(genericError);
    }
    const valid = await argon2.verify(row.passwordHash, input.password).catch(() => false);
    if (!valid) throw new UnauthorizedException(genericError);
    if (!row.isActive) throw new ForbiddenException({ code: 'ACCOUNT_DISABLED', message: 'This account has been disabled.' });

    await this.db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, row.id));
    const session = await this.issueSession(row.id, randomUUID(), null, meta);
    await this.audit.log({
      actor: { id: row.id, email: row.email, businessId: row.businessId },
      action: 'auth.login',
      entityType: 'user',
      entityId: row.id,
      summary: 'Signed in',
      meta,
    });
    return session;
  }

  async refresh(rawToken: string | undefined, meta: RequestMeta): Promise<IssuedSession> {
    if (!rawToken) throw new UnauthorizedException({ code: 'REFRESH_MISSING', message: 'No refresh session was supplied.' });
    const tokenHash = sha256(rawToken);
    const [existing] = await this.db.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, tokenHash)).limit(1);
    if (!existing) throw new UnauthorizedException({ code: 'REFRESH_INVALID', message: 'Your session has expired. Please sign in again.' });

    if (existing.revokedAt) {
      // Reuse of a rotated/revoked token: revoke the whole token family (possible theft).
      await this.db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.familyId, existing.familyId), isNull(refreshTokens.revokedAt)));
      await this.audit.log({
        actor: { id: existing.userId, email: 'unknown' },
        action: 'auth.refresh_reuse_detected',
        entityType: 'session',
        entityId: existing.familyId,
        summary: 'Revoked token replayed; token family revoked',
        meta,
      });
      throw new UnauthorizedException({ code: 'REFRESH_REUSED', message: 'Your session is no longer valid. Please sign in again.' });
    }
    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException({ code: 'REFRESH_EXPIRED', message: 'Your session has expired. Please sign in again.' });
    }

    const newTokenId = randomUUID();
    const newRaw = randomBytes(48).toString('base64url');
    const newHash = sha256(newRaw);
    const refreshExpiresAt = new Date(Date.now() + this.refreshTtlDays() * 86_400_000);

    await this.db.transaction(async (tx) => {
      const rotated = await tx
        .update(refreshTokens)
        .set({ revokedAt: new Date(), replacedByTokenId: newTokenId })
        .where(and(eq(refreshTokens.id, existing.id), isNull(refreshTokens.revokedAt)));
      if (rotated[0].affectedRows !== 1) {
        await tx
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.familyId, existing.familyId), isNull(refreshTokens.revokedAt)));
        throw new UnauthorizedException({ code: 'REFRESH_REUSED', message: 'Your session is no longer valid. Please sign in again.' });
      }
      await tx.insert(refreshTokens).values({
        id: newTokenId,
        userId: existing.userId,
        familyId: existing.familyId,
        tokenHash: newHash,
        expiresAt: refreshExpiresAt,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
    });

    const user = await this.loadAuthUser(existing.userId);
    if (!user) throw new UnauthorizedException({ code: 'ACCOUNT_DISABLED', message: 'This account has been disabled.' });
    return this.signSession(user, newRaw, refreshExpiresAt);
  }

  async logout(rawToken: string | undefined, userId: string | null, meta: RequestMeta): Promise<void> {
    let auditUserId = userId;
    if (rawToken) {
      const tokenHash = sha256(rawToken);
      const [existing] = await this.db.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, tokenHash)).limit(1);
      if (existing) {
        auditUserId = existing.userId;
        await this.db
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.familyId, existing.familyId), isNull(refreshTokens.revokedAt)));
      }
    }
    if (auditUserId) {
      const [user] = await this.db
        .select({ id: users.id, email: users.email, businessId: users.businessId })
        .from(users)
        .where(eq(users.id, auditUserId))
        .limit(1);
      if (user) {
        await this.audit.log({ actor: user, action: 'auth.logout', entityType: 'session', entityId: auditUserId, summary: 'Signed out', meta });
      }
    }
  }

  async logoutAll(user: AuthUser, meta: RequestMeta): Promise<void> {
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.userId, user.id), isNull(refreshTokens.revokedAt)));
      // Invalidate outstanding access tokens as well, not just refresh sessions.
      await tx.update(users).set({ sessionInvalidBefore: now }).where(eq(users.id, user.id));
      await this.audit.log({ actor: user, action: 'auth.logout_all', entityType: 'session', entityId: user.id, summary: 'All sessions revoked (refresh and access tokens)', meta }, tx);
    });
  }

  async me(userId: string): Promise<AuthUser> {
    const user = await this.loadAuthUser(userId);
    if (!user) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Account is unavailable.' });
    return user;
  }

  private async issueSession(
    userId: string,
    familyId: string,
    _parentId: string | null,
    meta: RequestMeta,
  ): Promise<IssuedSession> {
    const user = await this.loadAuthUser(userId);
    if (!user) throw new UnauthorizedException({ code: 'ACCOUNT_DISABLED', message: 'This account has been disabled.' });
    const raw = randomBytes(48).toString('base64url');
    const refreshExpiresAt = new Date(Date.now() + this.refreshTtlDays() * 86_400_000);
    await this.db.insert(refreshTokens).values({
      id: randomUUID(),
      userId,
      familyId,
      tokenHash: sha256(raw),
      expiresAt: refreshExpiresAt,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
    return this.signSession(user, raw, refreshExpiresAt);
  }

  private async signSession(user: AuthUser, refreshToken: string, refreshExpiresAt: Date): Promise<IssuedSession> {
    const ttl = Number(this.config.get('JWT_ACCESS_TTL_SECONDS') ?? 900);
    const payload: JwtPayload = { sub: user.id, email: user.email, role: user.role, typ: 'access', iatMs: Date.now() };
    const accessToken = await this.jwt.signAsync(payload, { expiresIn: ttl });
    return {
      user,
      accessToken,
      accessTokenExpiresAt: new Date(Date.now() + ttl * 1000).toISOString(),
      refreshToken,
      refreshExpiresAt,
      csrfToken: randomBytes(32).toString('hex'),
    };
  }

  private refreshTtlDays(): number {
    return Number(this.config.get('REFRESH_TOKEN_TTL_DAYS') ?? 7);
  }

  async loadAuthUser(userId: string): Promise<AuthUser | null> {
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
        staffProfileId: staffProfiles.id,
        loyaltyTier: memberships.tier,
      })
      .from(users)
      .leftJoin(staffProfiles, eq(staffProfiles.userId, users.id))
      .leftJoin(memberships, eq(memberships.customerId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    const row = rows[0];
    if (!row || !row.isActive) return null;
    return {
      id: row.id,
      email: row.email,
      fullName: row.fullName,
      phone: row.phone,
      role: row.role,
      businessId: row.businessId,
      branchId: row.branchId,
      staffProfileId: row.staffProfileId ?? null,
      loyaltyTier: row.loyaltyTier ?? null,
    };
  }
}
