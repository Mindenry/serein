# Security Checklist

Scope: first-release codebase at the time of handoff. Status values: **Done**, **Partial**, **Not implemented**. This is an engineering self-assessment, not a penetration-test report or certification.

## Authentication

| Control | Status | Evidence / notes |
| --- | --- | --- |
| Password hashing with Argon2id | Done | `argon2.hash(..., { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 })` in registration, staff creation and password change. No plaintext passwords stored or logged. |
| Password strength policy | Done | ≥ 10 chars, lowercase, uppercase, digit (shared Zod `passwordSchema`); checked client- and server-side. |
| Generic invalid-credential response | Done | Unknown email and wrong password both return `401 INVALID_CREDENTIALS` with "Email or password is incorrect." Unknown email performs a dummy Argon2 verify. |
| Short-lived access tokens | Done | 15-minute JWT (configurable `JWT_ACCESS_TTL_SECONDS`); delivered as `httpOnly` cookie only, never in JSON. |
| Secure refresh-token storage | Done | 48 random bytes; only SHA-256 hash stored; `httpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`; `Secure` via `COOKIE_SECURE` (must be `true` behind HTTPS). |
| Refresh-token rotation | Done | Every refresh revokes the presented row and inserts a new one with the same family id. |
| Refresh-token reuse detection | Done | Replaying a rotated/revoked token revokes the whole family and audits `auth.refresh_reuse_detected`. Tested. |
| Session revocation | Done | Logout revokes the refresh family and clears cookies; logout-all revokes refresh tokens and sets `users.session_invalid_before`, which rejects outstanding access tokens immediately; password change does the same. |
| Account disable | Done | `users.is_active = false`, refresh tokens revoked; `AuthGuard` and login reject disabled accounts. Tested. |
| Email verification | Not implemented | Anyone can register with an unused email address; no outbound email provider. Documented limitation. |
| Self-service password reset | Not implemented | Password change exists for signed-in users; forgotten passwords need an administrator. |
| Brute-force / rate limiting | Partial | Login 60/min, register 20/min, refresh 120/min per IP via `@nestjs/throttler`; contact form 5/min, booking availability 180/min, etc. Storage is in-memory per API process, so limits reset on restart and are not shared across replicas. |
| Staff initial passwords | Partial | Created by owner/manager with the same password policy and shown once in the admin UI; no forced change on first login and no invite-email flow. |

## Authorization

| Control | Status | Evidence / notes |
| --- | --- | --- |
| Backend authorization on every protected route | Done | `AuthGuard` + `RolesGuard` + `PermissionsGuard` registered globally; admin controllers require `@RequirePermissions(...)`; `/me` routes use `@Roles('CUSTOMER')`; staff portal uses `@Roles('STAFF')` and ownership checks in services. |
| Role matrix single source of truth | Done | `packages/shared/src/permissions.ts`; UI mirrors it for hiding actions. |
| Object-level ownership checks | Done | Customers can only read/modify their own orders, appointments, payments, addresses and slips; staff can only access appointments assigned to their staff profile; staff-owned records checked in `BookingService`/`StaffService`. Tested with cross-customer and cross-role attempts. |
| STAFF excluded from admin modules | Done | STAFF has no admin dashboard permission and cannot call `/admin/*` (verified in tests). Staff portal exposes only own data and allowed status transitions. |
| Privilege escalation guards | Partial | Role is never accepted from request bodies; user updates cannot change role. There is no admin UI to create another OWNER/SUPER_ADMIN account (only the seed creates them). |

## Web and session security

| Control | Status | Evidence / notes |
| --- | --- | --- |
| Cookie flags | Done | `httpOnly`, `SameSite=Lax`, `Secure` configurable; refresh cookie path-scoped. `COOKIE_SECURE=true` is required in production. |
| CSRF protection | Done | Double-submit token on unsafe requests carrying auth cookies; token compared with `timingSafeEqual`. Login/register exempt (no session yet). Verified by tests (missing/wrong token → 403). |
| CORS | Done | API `enableCors` with explicit origin list from `WEB_ORIGIN`, `credentials: true`, restricted methods/headers. Browser web traffic is same-origin through the Nuxt proxy. |
| Security headers | Partial | Helmet enabled with CSP disabled (`contentSecurityPolicy: false`) because Swagger UI is served from the same process; HSTS/cross-origin isolation not tuned for production. |
| XSS | Partial | Vue escapes template interpolation; no user HTML is rendered; `v-html` is used only in `UiIcon.vue` over a static in-file icon map. Rich text is limited to plain text fields. CSP is not enabled. |
| Open redirect | Done | Login/register only follow `redirect` query values that start with `/` and not `//`. |
| CSRF on refresh | Done | `/auth/refresh` requires matching CSRF cookie + header when auth cookies are present. |
| Secure file handling | Done | Slips: memory upload, 5 MB limit, magic-byte validation (PNG/JPEG/WebP/PDF), random stored filename, no user filename in path, private streaming endpoint with ownership/role check, `nosniff`, `private, no-store`, path-traversal guard. Files are not executed or served statically. |
| Sensitive data in frontend bundle | Done | Only `NUXT_PUBLIC_*` config reaches the client; JWT secret, DB/Redis URLs and sandbox config stay server-side. |
| Secrets in git | Done | `.env` and `.env.*` ignored except examples; `.env.example` has development-only placeholders. No real credentials in the repository. |
| Dependency hygiene | Partial | Lockfile committed; no automated `pnpm audit`/Dependabot gate in CI. |

## Input validation and error handling

| Control | Status | Evidence / notes |
| --- | --- | --- |
| Schema validation on all inputs | Done | Zod pipes on bodies/queries for auth, booking, checkout, payments, admin CRUD, reports; `ParseUUIDPipe` for IDs. Shared schemas used by the frontend too. |
| Parameterised SQL | Done | Drizzle ORM query builder / parameter binding; hostile search input is covered by a test. |
| Mass-assignment protection | Done | Controllers pass validated fields to explicit service updates; clients cannot set role, statuses, totals, stock or password hashes directly. |
| Server-side price and stock validation | Done | Quotes, checkouts, holds, appointments and payments are always recalculated/locked in the database. |
| Safe errors | Done | `GlobalExceptionFilter` returns a consistent error envelope; unknown errors are logged with stack traces and returned as generic `500 INTERNAL_ERROR`; duplicate keys/deadlocks mapped to 409 without SQL details. |
| File upload errors | Done | Invalid type/size/duplicate reference return specific 400/409/413 codes; Multer limits applied. |

## Business-logic abuse resistance

| Control | Status | Evidence / notes |
| --- | --- | --- |
| Double-booking prevention | Done | Staff-row `FOR UPDATE` + READ COMMITTED revalidation, tested with simultaneous requests. |
| Hold expiry / unpaid appointment expiry | Done | 10-minute hold TTL, 30-minute payment window (configurable), maintenance jobs; no expiry while a slip is awaiting review. |
| Order idempotency | Done | Customer-scoped idempotency key under membership-row lock and unique index; retries return the same order. |
| Stock oversell prevention | Done | Reservation under variant locks; payment approval commits; negative on-hand adjustments blocked; test coverage. |
| Payment forgery resistance | Done | Orders/appointments cannot be confirmed by direct status changes; payment must be `SUBMITTED` and approved; staff cannot approve `PENDING`; duplicate transfer references rejected; unique payment reference. |
| Refund abuse | Done | Refund sum checked against payment amount under row lock; only approved payments; sandbox only. |
| Coupon over-redemption | Done | Coupon row locked during eligibility check + redemption insert; usage and per-customer counts; membership-only and scope checks. |
| Loyalty abuse | Done | Points only on completed, paid orders; unique `(order_id, EARN)`; row-locked balances; non-negative balance on redemption/adjustment; earn/redeem/expire/reversal all ledgered. |
| IDOR on public IDs | Done | UUID primary keys; ownership checks; slips private. |
| Audit logging | Done | Sensitive operations write `audit_logs` (auth login/logout, registration, password change, order/appointment/payment/refund transitions, inventory adjustments, catalogue/staff/coupon/reward/settings changes, time-off decisions, points adjustments). Payment transitions also write `payment_audit_logs`. |

## Infrastructure and operations

| Control | Status | Evidence / notes |
| --- | --- | --- |
| Environment validation | Done | Zod `envSchema` fails startup on missing/invalid configuration (e.g. short JWT secret). |
| Structured logging | Done | JSON logs from `StructuredLogger`, request interceptor and job processor. No request bodies, passwords, tokens or slip contents are logged. |
| Health / readiness | Done | `/health` liveness; `/health/ready` checks MySQL and Redis. |
| Error monitoring / alerting | Not implemented | Logs go to stdout/stderr only; no Sentry/OpenTelemetry integration. |
| Backups | Partial | Documented procedures in `BACKUP_RESTORE.md`; no automated backup job or restore drill in the repository. |
| TLS | Not implemented in app | Terminate TLS at a reverse proxy/load balancer; set `COOKIE_SECURE=true`. The bundled Compose setup serves plain HTTP for local use only. |
| Dependency and container scanning | Not implemented | No SCA/image scan in CI. |
| Rate-limit storage across replicas | Not implemented | In-memory throttler storage; use a Redis-backed `ThrottlerStorage` before horizontal scaling. |
| Object storage / malware scanning for slips | Not implemented | Local disk only; files are validated by magic bytes but not virus-scanned. |

## Pre-production actions (recommended)

1. Set `NODE_ENV=production`, `COOKIE_SECURE=true`, a strong random `JWT_ACCESS_SECRET`, explicit `WEB_ORIGIN`, and non-default database/Redis credentials.
2. Put web + API behind TLS; keep the API port private (browser uses the web proxy).
3. Replace the sandbox payment provider with a vetted PSP adapter, webhook signature verification, idempotency and reconciliation reports.
4. Move slip storage to private object storage with encryption and malware scanning.
5. Use Redis-backed rate limiting, centralised logging/monitoring, automated backups with tested restores, and a WAF.
6. Add email verification and password reset, and enforce a password change for newly created staff accounts.
7. Add CSP (self-hosted fonts/images plus explicit connect-src), dependency/image scanning and periodic access reviews.
8. Replace synthetic demo accounts, testimonials and policies with real, reviewed content and credentials.
