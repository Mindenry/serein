# Test Results

**Run date:** 15 December 2026
**Host:** Windows, Node.js v26.13.0, pnpm 10.34.9
**Services:** native MySQL 8.4.13 (`localhost:3306`) and Memurai (Redis-compatible, `localhost:6379`). Docker Desktop was unstable on this host, so the container images were not executed (Compose config only).

All results below come from commands actually executed in this environment after the fixes described.

## Summary

| Check | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | **Passed** — 6 Turbo tasks successful (shared, types, api, web + dependency builds), 0 errors, 0 warnings. |
| Typecheck | `pnpm typecheck` | **Passed** — 6 Turbo tasks successful (shared, types, api, web). |
| Unit + integration + E2E | `pnpm test` | **Passed** — 6 Turbo tasks; **46 tests passed, 0 failed** (shared 7, web 5, API 32, Playwright 2). |
| Production build | `pnpm build` | **Passed** — 4 builds successful (shared, types, api, web); Nuxt Nitro output 3.71 MB (866 kB gzip). |
| Compose validation | `docker compose -f infra/docker/docker-compose.yml config --quiet` | **Valid** (images not built). |

## Unit tests

### `@serein/shared` — 7 passed
- money helpers: parsing/formatting decimal strings without drift, rejecting over-precision and float drift, percent/basis-point and multiplication arithmetic, THB formatting.
- coupon calculation: capped percentage discounts, fixed discount limited to eligible items, never exceeding the basket.
- time helpers: clock-time parsing and interval overlap boundaries.

### `@serein/web` — 5 passed
- Bangkok date arithmetic across month/year boundaries, weekday mapping, admin `datetime-local` → UTC, display formatting in `Asia/Bangkok`, money/status/initials formatting.

## API integration tests — 32 passed (5 files)

```
✓ test/auth.spec.ts     (9 tests)
✓ test/booking.spec.ts  (8 tests)
✓ test/commerce.spec.ts (4 tests)
✓ test/payments.spec.ts (4 tests)
✓ test/admin.spec.ts    (7 tests)
Test Files  5 passed (5)
Tests       32 passed (32)
Duration    ~6.9 s
```

**Concurrency evidence.** `booking.spec.ts → allows exactly one of two simultaneous holds for the same practitioner and time` fires two authenticated `POST /booking/holds` requests in parallel for the same staff member and slot and asserts the sorted statuses equal `[201, 409]` with the loser receiving `SLOT_UNAVAILABLE`.

This test initially **failed** (`[201, 201]`) under `REPEATABLE READ`: the waiting transaction's snapshot did not see the winner's hold after acquiring the staff row lock. The booking transactions were changed to `READ COMMITTED` (while keeping the staff-row `FOR UPDATE` serialisation) and the test passed on the next run. It remains in the suite as regression protection.

**Defects found and fixed during test hardening (all verified by the suite):**
1. Concurrent holds both succeeded under default isolation → `READ COMMITTED` on hold/appointment/reschedule transactions.
2. Admin payments list returned `{}` items (missing `await Promise.all` around async mapper) → fixed; payment history and review operate on real rows.
3. Partial refund cancelled the linked appointment → cancellation now only on full refunds.
4. Password change did not invalidate the current access cookie → `session_invalid_before` + millisecond `iatMs` claim added; test passes.
5. STAFF role could read the admin dashboard through `dashboard:read` → permission removed; staff portal is separate.
6. `public:business` cache key mismatch meant settings updates served stale public info → correct key invalidated.
7. Duplicate category slugs threw 500 instead of 409 and slug checks looked at the wrong table → category-specific uniqueness check plus Drizzle `error.cause` unwrapping in the exception filter.
8. Inventory report failed under `ONLY_FULL_GROUP_BY` (non-aggregated columns) → sums added.
9. Contact throttle was applied twice (route guard + global guard), halving the limit and miscoding 429 as `INTERNAL_ERROR` → duplicate guard removed and status-code mapping fixed.
10. HTML/validation errors in tests themselves were corrected (wrong coupon scope assumption, buffer-aware reschedule target, hydration-aware locators).

## End-to-end tests — 2 passed (Playwright, Chromium)

```
Running 2 tests using 1 worker
ok 1 [chromium] customer books, staff approves deposit, checks in and completes; admin sees the completed appointment (≈10.7 s)
ok 2 [chromium] customer buys a product, admin processes and completes the order; inventory, points and reports update (≈7.4 s)
2 passed (22.0 s)
```

Both journeys ran against the seeded development database with the Nuxt dev server and built API, using real browser interactions for registration, wizard booking, slip upload, admin payment drawer approval with confirmation, staff check-in/start/complete, admin order processing, customer refresh, membership page, reports table and CSV download. The authenticated API was used only for cross-checking revenue/stock/report values and for approving the order payment in journey 2 (payment approval UI is already covered by journey 1).

## Screenshot/smoke pass

`e2e/scripts/screenshots.mjs` loaded 30 public/account/admin/staff views plus a 390 px mobile home page with a real browser after the final seed reset. All returned the expected `h1` and logged no console errors (the expected `401 /auth/me` for anonymous visitors is filtered). Captures are stored in `docs/screenshots/`.

## Not verified in this environment

- **Docker image builds and container runtime** — Docker Desktop repeatedly exited on this Windows host, so `docker compose config` was validated but `docker compose build/up` was not executed. The Dockerfiles follow the same pnpm install/build steps that passed locally.
- **GitHub Actions CI run** — workflow file is provided; it has not been executed on GitHub from this environment.
- **Live payment gateway, email/SMS delivery, load testing, screen-reader automation** — not implemented or not part of this release (see TEST_STRATEGY).

## Reproduce

```bash
# infrastructure: MySQL 8.4 and Redis on default ports (Docker Compose or native)
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm lint
pnpm typecheck
pnpm test          # shared + web + API integration + Playwright E2E
pnpm build
```
