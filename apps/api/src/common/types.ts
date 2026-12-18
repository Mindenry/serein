import type { LoyaltyTier, UserRole } from '@serein/shared';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  businessId: string;
  branchId: string | null;
  staffProfileId: string | null;
  loyaltyTier?: LoyaltyTier | null;
  emailVerified?: boolean;
}

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  typ: 'access';
  iat?: number;
  exp?: number;
  /** Millisecond-precision issue time so revoking within the same second still invalidates old tokens. */
  iatMs?: number;
}
