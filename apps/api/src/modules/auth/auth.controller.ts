import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type VerifyEmailInput,
} from '@serein/shared';
import { CurrentUser, OptionalAuth, Public, SkipCsrf } from '../../common/decorators';
import { requestMeta } from '../../common/request';
import type { AuthUser } from '../../common/types';
import { zodPipe } from '../../common/zod.pipe';
import { AuthService, type IssuedSession } from './auth.service';

const ACCESS_COOKIE = 'serein_access';
const REFRESH_COOKIE = 'serein_refresh';
const CSRF_COOKIE = 'serein_csrf';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @SkipCsrf()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('register')
  async register(
    @Body(zodPipe(registerSchema)) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { session, verification } = await this.auth.register(body, requestMeta(req));
    this.setCookies(res, session);
    return { user: session.user, accessTokenExpiresAt: session.accessTokenExpiresAt, verification };
  }

  @Public()
  @SkipCsrf()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('forgot-password')
  forgotPassword(@Body(zodPipe(forgotPasswordSchema)) body: ForgotPasswordInput, @Req() req: Request) {
    return this.auth.requestPasswordReset(body, requestMeta(req));
  }

  @Public()
  @SkipCsrf()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Post('reset-password')
  resetPassword(@Body(zodPipe(resetPasswordSchema)) body: ResetPasswordInput, @Req() req: Request) {
    return this.auth.resetPassword(body, requestMeta(req));
  }

  @Public()
  @SkipCsrf()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @Post('verify-email')
  verifyEmail(@Body(zodPipe(verifyEmailSchema)) body: VerifyEmailInput, @Req() req: Request) {
    return this.auth.verifyEmail(body, requestMeta(req));
  }

  @ApiBearerAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('verify-email/resend')
  resendVerification(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.auth.resendVerification(user.id, requestMeta(req));
  }

  @Public()
  @SkipCsrf()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('login')
  async login(
    @Body(zodPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await this.auth.login(body, requestMeta(req));
    this.setCookies(res, session);
    return { user: session.user, accessTokenExpiresAt: session.accessTokenExpiresAt };
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = req.cookies as Record<string, string | undefined>;
    const session = await this.auth.refresh(cookies?.[REFRESH_COOKIE], requestMeta(req));
    this.setCookies(res, session);
    return { user: session.user, accessTokenExpiresAt: session.accessTokenExpiresAt };
  }

  @OptionalAuth()
  @Post('logout')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookies = req.cookies as Record<string, string | undefined>;
    const user = (req as Request & { user?: AuthUser }).user;
    await this.auth.logout(cookies?.[REFRESH_COOKIE], user?.id ?? null, requestMeta(req));
    this.clearCookies(res);
    return { ok: true };
  }

  @ApiBearerAuth()
  @Post('logout-all')
  async logoutAll(@CurrentUser() user: AuthUser, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logoutAll(user, requestMeta(req));
    this.clearCookies(res);
    return { ok: true };
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  private cookieBase(): CookieOptions {
    const domain = this.config.get<string>('COOKIE_DOMAIN');
    return {
      secure: Boolean(this.config.get('COOKIE_SECURE')),
      sameSite: 'lax',
      ...(domain ? { domain } : {}),
    };
  }

  private setCookies(res: Response, session: IssuedSession): void {
    const prefix = this.config.get<string>('API_PREFIX') ?? 'api/v1';
    const accessTtl = Number(this.config.get('JWT_ACCESS_TTL_SECONDS') ?? 900);
    const refreshTtl = Number(this.config.get('REFRESH_TOKEN_TTL_DAYS') ?? 7);
    const base = this.cookieBase();
    res.cookie(ACCESS_COOKIE, session.accessToken, { ...base, httpOnly: true, path: '/', maxAge: accessTtl * 1000 });
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      ...base,
      httpOnly: true,
      path: `/${prefix}/auth`,
      maxAge: refreshTtl * 86_400_000,
    });
    res.cookie(CSRF_COOKIE, session.csrfToken, {
      ...base,
      httpOnly: false,
      path: '/',
      maxAge: refreshTtl * 86_400_000,
    });
  }

  private clearCookies(res: Response): void {
    const prefix = this.config.get<string>('API_PREFIX') ?? 'api/v1';
    const base = this.cookieBase();
    res.clearCookie(ACCESS_COOKIE, { ...base, path: '/' });
    res.clearCookie(REFRESH_COOKIE, { ...base, path: `/${prefix}/auth` });
    res.clearCookie(CSRF_COOKIE, { ...base, path: '/' });
  }
}
