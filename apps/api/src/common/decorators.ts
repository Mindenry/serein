import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission, UserRole } from '@serein/shared';
import type { AuthUser } from './types';

export const IS_PUBLIC_KEY = 'isPublic';
export const IS_OPTIONAL_AUTH_KEY = 'isOptionalAuth';
export const ROLES_KEY = 'roles';
export const PERMISSIONS_KEY = 'permissions';
export const SKIP_CSRF_KEY = 'skipCsrf';

/** Route is available without authentication. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
/** Route works anonymously, but attaches the user when a valid token is supplied. */
export const OptionalAuth = () => SetMetadata(IS_OPTIONAL_AUTH_KEY, true);
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
export const RequirePermissions = (...permissions: Permission[]) => SetMetadata(PERMISSIONS_KEY, permissions);
/** Disable the double-submit CSRF check for this route (login/register). */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const request = ctx.switchToHttp().getRequest();
  return request.user as AuthUser;
});
