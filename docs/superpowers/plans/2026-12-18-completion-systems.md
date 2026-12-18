# Completion Systems Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship five completion systems — moderated customer reviews, a ⌘K command
palette, JSON-LD structured data, PWA installability, and navigation/a11y polish —
so the storefront reads as trustworthy, findable and finished.

**Architecture:** Reviews are a new NestJS module (`modules/reviews`) with
public / me / admin controllers over one `reviews` table; eligibility is
computed server-side from `orders`/`order_items` and `appointments`. The palette
filters the full public catalogue client-side. JSON-LD, manifest, service worker
and focus/loading polish are web-only additions.

**Tech Stack:** Nuxt 4 (Vue 3), NestJS 11 + Drizzle ORM + PostgreSQL, Zod in
`@serein/shared`, DTO types in `@serein/types`, Vitest + Supertest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-18-completion-systems-design.md`

## Global Constraints

- No new runtime dependencies. No commits (owner reviews the working tree).
- Server is the source of truth: eligibility, status transitions, prices.
- Only `APPROVED` reviews are public. One review per (customer, target).
  Creating sets `PENDING`; any customer edit returns it to `PENDING`.
- Reviewer names are masked publicly: first word of full name + first letter of
  the next word + `.` (e.g. `Pimchanok R.`).
- Copy: English, sentence case, no exclamation marks, no hype words.
- UI follows the Nocturne Botanica tokens in `atelier.css` (`--radius*`,
  `--dur-*`, `--ease-out`, one accent `--lime`), 4px spacing grid, WCAG 2.2 AA.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e` and the axe audit
  (0 violations) must pass when the plan is done.
- API tests live in `apps/api/test/reviews.spec.ts` and use the existing
  helpers (`createTestApp`, `loginClient`, `registerCustomer`) with fixtures
  inserted through the `DB` token where a full purchase flow is too heavy.
- Web e2e lives in `e2e/tests/storefront-tools.spec.ts`.

## Review Focus

1. **A rejected review leaking back to the public page.** Customer edits their
   review after rejection → status returns to `PENDING` and the public list must
   not contain it. Pinned by Task 3 test `editing after rejection re-enters
   moderation and stays off the public list`.
2. **Public endpoint leaking non-approved rows.** Pinned by Task 2 test
   `public list contains only approved reviews and the summary ignores the rest`.
3. **Eligibility bypass.** Reviewing a product never ordered, or a service never
   attended, must fail with 403 `NOT_ELIGIBLE` — Task 3 tests for both targets.
4. **Palette keyboard traps.** Escape must close and restore focus to the
   trigger; Enter must navigate; ArrowDown must not scroll the page — pinned by
   Task 8 e2e `command palette searches, navigates and restores focus`.
5. **Service worker caching private HTML.** `/account`, `/admin`, `/staff`,
   `/login`, `/register`, `/cart`, `/checkout` navigations are network-only and
   never stored — pinned by Task 10 step that asserts the deny-list in `sw.js`
   covers every private prefix (static check in `node --check` + code review).
6. **`?review=1` after client-side navigation.** The PDP form must open when the
   query arrives via SPA navigation, not only on hard load — Task 5 step:
   `watch(() => route.query.review)` in `ReviewSection`.

---

### Task 1: Reviews schema, migrations and shared contracts

**Files:**
- Modify: `apps/api/src/db/schema.ts` (append `reviews` table next to `testimonials`)
- Create: `apps/api/drizzle/*.sql` via `pnpm db:generate` (generated migration)
- Modify: `packages/shared/src/schemas.ts` (review Zod schemas)
- Modify: `packages/types/src/index.ts` (review DTO interfaces)

**Interfaces:**
- Produces (used by Tasks 2–7):
  - Table export `reviews` with columns: `id`, `businessId`, `customerId`,
    `targetType: 'PRODUCT'|'SERVICE'`, `targetId`, `targetName` (snapshot ≤180),
    `rating` int, `comment` varchar(1000), `status: 'PENDING'|'APPROVED'|'REJECTED'`,
    `moderatedBy?`, `moderatedAt?`, `createdAt`, `updatedAt`; unique index
    `(customerId, targetType, targetId)`, index `(targetType, targetId, status)`.
  - `@serein/shared`: `reviewCreateSchema { targetType, targetId(uuid), rating(1..5 int), comment(10..1000) }`,
    `reviewPatchSchema { rating?, comment? }` (at least one key),
    `reviewModerationSchema { status: 'APPROVED'|'REJECTED' }`,
    `reviewListQuerySchema { targetType, targetId(uuid), page=1, limit=10(1..50) }`,
    `reviewAdminQuerySchema { status?, targetType?, page=1, limit=20(1..50) }`,
    each with exported inferred type.
  - `@serein/types`: `ReviewTargetType`, `ReviewStatus`,
    `ReviewPublic { id, rating, comment, customerName, createdAt }`,
    `ReviewSummary { average: number; count: number; distribution: [n1,n2,n3,n4,n5] }`,
    `ReviewListResponse { summary, items: ReviewPublic[], page, pageSize, total }`,
    `MyReview { id, targetType, targetId, targetName, rating, comment, status, createdAt, updatedAt }`,
    `AdminReview { MyReview minus targetName plus customerName }`,
    `ReviewActionResponse { review: MyReview }`, `AdminReviewListResponse { items: AdminReview[], page, pageSize, total }`.

- [ ] **Step 1: Append the `reviews` table** to `apps/api/src/db/schema.ts`
      mirroring `testimonials` column helpers (`id()`, `createdAt()`, `updatedAt()`,
      varchar ids referencing `businesses`/`users`) plus the columns and indexes
      above; `rating` is `integer().notNull()`, `status` a `text` enum defaulting
      to `'PENDING'`.
- [ ] **Step 2: Generate and apply the migration**
      Run: `pnpm db:generate` then `pnpm db:migrate`
      Expected: a new `apps/api/drizzle/0001_*.sql` containing
      `CREATE TABLE reviews` + both indexes; migrate exits 0.
- [ ] **Step 3: Add the Zod schemas** to `packages/shared/src/schemas.ts` and
      re-export them from `packages/shared/src/index.ts` (follow how
      `productQuerySchema` is exported).
- [ ] **Step 4: Add the DTO interfaces** to `packages/types/src/index.ts` with
      the exact shapes listed above.
- [ ] **Step 5: Rebuild workspace type packages and typecheck**
      Run: `pnpm --filter @serein/shared build && pnpm --filter @serein/types build && pnpm typecheck`
      Expected: exit 0.

---

### Task 2: Public reviews endpoint

**Files:**
- Create: `apps/api/src/modules/reviews/reviews.module.ts`
- Create: `apps/api/src/modules/reviews/reviews.service.ts`
- Create: `apps/api/src/modules/reviews/reviews.public.controller.ts`
- Modify: `apps/api/src/app.module.ts` (register `ReviewsModule`)
- Test: `apps/api/test/reviews.spec.ts`

**Interfaces:**
- Consumes: Task 1 table + `reviewListQuerySchema`.
- Produces: `GET /api/v1/public/reviews?targetType&targetId&page&limit` → 200
  `ReviewListResponse`; service method
  `listPublic(query): Promise<ReviewListResponse>`; helper
  `maskName(fullName: string): string` exported from `reviews.service.ts` for
  reuse by Task 4.

- [ ] **Step 1: Write the failing test** in `apps/api/test/reviews.spec.ts`

```ts
it('public list contains only approved reviews and the summary ignores the rest', async () => {
  // fixture: insert 2 APPROVED + 1 PENDING + 1 REJECTED review for one product via app.get(DB)
  const res = await request(app.getHttpServer()).get(
    `${API}/public/reviews?targetType=PRODUCT&targetId=${productId}`,
  );
  expect(res.status).toBe(200);
  expect(res.body.items).toHaveLength(2);
  expect(res.body.items.every((r: any) => !('status' in r))).toBe(true);
  expect(res.body.summary.count).toBe(2);
  expect(res.body.summary.average).toBe(4.5);
  expect(res.body.summary.distribution).toEqual([0, 0, 0, 1, 1]);
});
it('public list rejects an unknown target type', async () => {
  const res = await request(app.getHttpServer()).get(`${API}/public/reviews?targetType=NOPE&targetId=${productId}`);
  expect(res.status).toBe(400);
});
```

- [ ] **Step 2: Run to verify it fails**
      Run: `pnpm --filter @serein/api test -- reviews`
      Expected: FAIL (404 route / table missing).
- [ ] **Step 3: Implement** `ReviewsModule`, `ReviewsService.listPublic`
      (join `users` for `fullName`, mask with `maskName`, filter
      `status = 'APPROVED'`, order `createdAt DESC`, paginate, compute summary
      with one grouped aggregate query over all approved rows for the target),
      `ReviewsPublicController` (`@Public()`, `@Query(zodPipe(reviewListQuerySchema))`),
      register in `app.module.ts`.
- [ ] **Step 4: Run the tests to green**
      Run: `pnpm --filter @serein/api test -- reviews`
      Expected: PASS (both).
- [ ] **Step 5: Commit is held** — owner reviews the tree (Global Constraints).

---

### Task 3: Customer review endpoints

**Files:**
- Create: `apps/api/src/modules/reviews/reviews.me.controller.ts`
- Modify: `apps/api/src/modules/reviews/reviews.service.ts`
- Test: `apps/api/test/reviews.spec.ts` (append)

**Interfaces:**
- Produces:
  - `POST /api/v1/me/reviews` body `reviewCreateSchema` → 201 `{ review: MyReview }`
    (status `PENDING`); 403 `{ code: 'NOT_ELIGIBLE' }`; 409 `{ code: 'ALREADY_REVIEWED' }`.
  - `PATCH /api/v1/me/reviews/:id` body `reviewPatchSchema` → 200 `{ review }`,
    forces `status: 'PENDING'`, clears `moderatedBy/moderatedAt`; 404 when the
    review is not the caller's.
  - `GET /api/v1/me/reviews` → 200 `{ items: MyReview[] }` (own rows, newest first).
  - Service methods: `createForUser(user, input)`, `updateOwn(user, id, patch)`,
    `listMine(user)`; eligibility helpers `hasCompletedOrderProduct(customerId, productId)`
    and `hasCompletedAppointmentService(customerId, serviceId)` (SQL: `orders.status='COMPLETED'`
    joined `order_items.product_id`, and `appointments.status='COMPLETED'`).
- Consumes: fixtures inserted via `app.get(DB)` — spec-local helpers
  `seedReview(app, { customerId, productId, status })`,
  `seedCompletedOrder(app, customerId, productId)` (insert `orders` with all
  NOT NULL columns from schema — read them from `schema.ts` — plus one `order_items` row),
  `seedCompletedAppointment(app, customerId, serviceId)` (same for `appointments`,
  using an existing seeded staff id and service id).

- [ ] **Step 1: Write the failing tests** (append to `reviews.spec.ts`)

```ts
it('customer can review a product from a completed order', …)        // 201, status PENDING, GET /me/reviews shows it
it('customer cannot review a product they never bought', …)           // 403 code NOT_ELIGIBLE
it('customer cannot review a service they never attended', …)         // 403 code NOT_ELIGIBLE
it('completed appointment makes the service reviewable', …)           // 201
it('second review for the same target returns 409', …)                // 409 code ALREADY_REVIEWED
it('rating outside 1..5 is rejected', …)                              // 400
it('editing own review returns it to PENDING', …)                     // APPROVED fixture → PATCH → PENDING, moderated fields null
it('editing after rejection re-enters moderation and stays off the public list', …) // PATCH → PENDING; public list 404-less empty
it('cannot patch a review owned by someone else', …)                  // 404
```

- [ ] **Step 2: Run to verify they fail**
      Run: `pnpm --filter @serein/api test -- reviews`
      Expected: FAIL with 404 routes.
- [ ] **Step 3: Implement** the three routes + service methods; error style must
      match the module convention (check how `settings.service.ts` throws
      `NotFoundException` with a `code` payload and copy it).
- [ ] **Step 4: Run to green**
      Run: `pnpm --filter @serein/api test -- reviews`
      Expected: all reviews tests PASS.

---

### Task 4: Admin moderation endpoints

**Files:**
- Create: `apps/api/src/modules/reviews/reviews.admin.controller.ts`
- Modify: `apps/api/src/modules/reviews/reviews.service.ts`, `reviews.module.ts`
- Test: `apps/api/test/reviews.spec.ts` (append)

**Interfaces:**
- Produces (guard: existing permission decorator with `'settings:read'` — copy
  the decorator used by `settings.controller.ts` admin routes):
  - `GET /api/v1/admin/reviews?status?&targetType?&page&limit` → 200 `AdminReviewListResponse`
    (join `users.fullName` as `customerName`, order `createdAt DESC`).
  - `PATCH /api/v1/admin/reviews/:id` body `reviewModerationSchema` → 200
    `{ review: AdminReview }`, sets `moderatedBy = user.id`, `moderatedAt = now`.
  - `DELETE /api/v1/admin/reviews/:id` → 204.
  - Service: `listAdmin(query)`, `moderate(user, id, status)`, `remove(id)`.

- [ ] **Step 1: Write the failing tests**

```ts
it('admin lists reviews filtered by status', …)                       // fixture mix → status=PENDING returns only pending
it('admin approves a pending review and it becomes public', …)        // PATCH APPROVED → public list now includes it
it('admin rejection keeps the review off the public list', …)
it('review moderation requires settings:read', …)                     // STAFF-portal role login → 403
it('admin can delete a review', …)                                     // DELETE → 204 → public count unchanged
```

- [ ] **Step 2: Run to verify they fail** → same command, expect 404/403 failures.
- [ ] **Step 3: Implement** controller + service; no audit entry (mirrors
      testimonials moderation, which is not audited — recorded in the design doc).
- [ ] **Step 4: Run to green**, then **Step 5:** full API suite
      Run: `pnpm --filter @serein/api test`
      Expected: all specs PASS (33 existing + new).

---

### Task 5: Storefront review UI (component + PDP integration)

**Files:**
- Create: `apps/web/components/ReviewSection.vue`
- Modify: `apps/web/pages/shop/[slug].vue`, `apps/web/pages/services/[slug].vue`
- Modify: `apps/web/assets/css/atelier.css` (new `── Reviews ──` section)

**Interfaces:**
- Consumes: `useApi()` → `get('/public/reviews', {...})`, `get('/me/reviews')`,
  `post('/me/reviews', …)`, `patch('/me/reviews/:id', …)`; `useAuth()`,
  `useToast()`; types `ReviewListResponse`, `MyReview`.
- Produces: `<ReviewSection target-type="PRODUCT" :target-id="product.id" />`
  (and `SERVICE` on the service page) rendered inside `<div id="reviews">`;
  props exactly `{ targetType: 'PRODUCT' | 'SERVICE'; targetId: string }`.

**Behaviour:**
- Summary block: average (serif, 1dp), star row (existing `.testimonial-stars`
  icon pattern), `count` label, five distribution bars (mono numerals).
- List: approved reviews, masked name + date, "Load more" button (pageSize 10,
  `page` param), empty state copy `Be the first to review this.`.
- Write form: hidden behind `Write a review` button; opens automatically when
  `route.query.review` is truthy (watched, not just read on mount); 1–5 star
  radio group (keyboard operable), textarea `comment` (10–1000 chars with
  counter), submit → success toast + review appears with `PENDING` badge and
  copy `Your review is with the studio team for a quick check.`; 403 → inline
  notice `Reviews open after a completed purchase or visit.`; 409 → inline
  notice `You have already reviewed this.` with an Edit affordance when the
  caller's own review exists (prefilled PATCH).
- Signed out: `Sign in to review` link to `/login`.

- [ ] **Step 1: Build `ReviewSection.vue`** per the behaviour above.
- [ ] **Step 2: Wire both PDPs** — place after the description/specs block on
      `shop/[slug].vue` and after the "what to expect" block on
      `services/[slug].vue`, each wrapped in `<div id="reviews">`.
- [ ] **Step 3: Style in `atelier.css`** using tokens only
      (`--radius`, `--line`, `--mono`, `--serif`, `--dur-*`), 4px grid,
      distribution bars in `--forest` on `--surface-2`, focus rings inherited.
- [ ] **Step 4: Verify**
      Run: `pnpm --filter @serein/web typecheck && pnpm --filter @serein/web lint`
      Expected: exit 0. Then a Playwright probe (script in temp) that opens
      `/shop/renewal-serum`, asserts `#reviews` renders the summary and that the
      form opens with `?review=1`, logs console errors (expect none).

---

### Task 6: Account entry points (parallel subagent)

**Files:**
- Modify: `apps/web/pages/account/orders/[id].vue`, `apps/web/pages/account/appointments/[id].vue`

**Interfaces:**
- Consumes: existing page data (order/appointment with `status`, target ids and
  names), `useApi()` public lists `/public/products?limit=48` and
  `/public/services` for slug resolution (fetch once, cache in a module-level
  `Map` inside a small `composables/useCatalogResolve.ts`).

- [ ] **Step 1:** When `status === 'COMPLETED'`, render a `Write a review`
      `btn-link` per reviewable line: orders → resolve `productId` to
      `/shop/{slug}#reviews?review=1`; appointments → resolve `serviceId` to
      `/services/{slug}#reviews?review=1`. If the slug cannot be resolved, hide
      the link rather than link wrongly.
- [ ] **Step 2:** Verify `pnpm --filter @serein/web typecheck && pnpm --filter @serein/web lint` → exit 0.

---

### Task 7: Admin reviews page and navigation

**Files:**
- Create: `apps/web/pages/admin/reviews.vue`
- Modify: `apps/web/layouts/admin.vue` (nav item)

**Interfaces:**
- Consumes: admin endpoints from Task 4; page follows `pages/admin/promotions.vue`
  structure (head, toolbar, `data-table`, `PaginationBar`, status `badge` classes).
- Produces: nav item in the **Studio** group after Customers:
  `{ to: '/admin/reviews', label: 'Reviews', icon: 'star', permission: 'settings:read' }`
  (`icon: 'star'` exists — used by testimonial stars; verify against `UiIcon`
  during implementation and fall back to `customers` if absent).

- [ ] **Step 1:** Build the page: status filter chips (All / Pending /
      Approved / Rejected), table columns Reviewer · Item · Rating · Status ·
      Date · Comment, row actions Approve / Reject / Delete with the existing
      `ConfirmHost` confirm for Delete, empty state `No reviews match this filter.`,
      `data-reveal` on the table panel only.
- [ ] **Step 2:** Add the nav item; verify `visibleGroups` picks it up.
- [ ] **Step 3:** Verify typecheck + lint; screenshot `/admin/reviews` after
      login (script in temp, output to `docs/screenshots/admin-reviews.png`).

---

### Task 8: Command palette

**Files:**
- Create: `apps/web/components/SearchPalette.vue`
- Modify: `apps/web/components/SiteHeader.vue` (trigger button + ⌘K listener)
- Modify: `apps/web/assets/css/atelier.css` (`── Command palette ──` section)
- Create: `e2e/tests/storefront-tools.spec.ts`

**Interfaces:**
- Produces: component self-contained; opens via header `icon-btn` (aria-label
  `Search`, icon `search`) or `Meta+K`/`Ctrl+K`; emits nothing — navigates with
  `navigateTo` and closes itself.
- Data: on first open, `Promise.all([api.get('/public/products?limit=48&sort=name'),
  api.get('/public/services?sort=name')])` cached in the component; static page
  entries `[{ label: 'Book a treatment', to: '/booking' }, Treatments, Shop,
  About, Visit, Offers, Account]`; filter = case-insensitive substring over
  name + short description, max 8 results in groups `Treatments · Products · Pages`.

- [ ] **Step 1: Implement `SearchPalette.vue`**: `<Teleport to="body">` +
      `v-if` mount; `role="dialog" aria-modal="true" aria-label="Search SEREIN"`;
      input with `role="combobox" aria-expanded aria-controls aria-activedescendant`;
      listbox of buttons with `id` per option; ArrowUp/Down move `activeIndex`
      (preventDefault so the page does not scroll), Enter navigates, Escape
      closes; focus input on open, restore focus to the trigger on close;
      backdrop click closes; `transition` on opacity + 8px rise using `--dur-2`
      / `--ease-out`; results rows: mono group label, serif name, muted
      description; empty copy `Nothing matches “{query}”.`.
- [ ] **Step 2: Wire `SiteHeader.vue`**: trigger in `.header-actions` before
      the account icon (desktop only via existing responsive classes), global
      `keydown` listener added in `onMounted`, removed in `onBeforeUnmount`,
      ignored when the target is an input/textarea/contenteditable.
- [ ] **Step 3: Write the e2e** `e2e/tests/storefront-tools.spec.ts`:

```ts
test('command palette searches, navigates and restores focus', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('combobox').fill('facial');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.getByRole('combobox').press('Enter');
  await expect(page).toHaveURL(/\/services|\/shop/);
  await page.keyboard.press('ControlOrMeta+k');   // opens again after navigation
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
```

- [ ] **Step 4: Run**
      Run: `pnpm --filter @serein/e2e test -- storefront-tools`
      Expected: PASS; then `pnpm test:e2e` full → 3 specs green.

---

### Task 9: Structured data (JSON-LD)

**Files:**
- Modify: `apps/web/layouts/default.vue` (BeautySalon + WebSite)
- Modify: `apps/web/pages/shop/[slug].vue` (Product + Offer + AggregateRating + BreadcrumbList)
- Modify: `apps/web/pages/services/[slug].vue` (Service + BreadcrumbList)

**Interfaces:**
- Consumes: runtime `useRuntimeConfig().public.siteUrl`; PDP data incl. review
  summary from Task 5's fetch (hoist the summary to a prop/slot so JSON-LD can
  read it — pass `summary` into `ReviewSection` via `v-model`-less callback or
  lift the `useAsyncData` call into the page; choose lifting the fetch into the
  page and pass as prop `initialSummary`).

- [ ] **Step 1:** `useHead` with `script: [{ type: 'application/ld+json', innerHTML: JSON.stringify(...) }]`
      — default layout: `BeautySalon` (name, image `${siteUrl}/og-image.jpg`,
      url, telephone, priceRange '฿฿', address from `useSiteBusiness`, openingHours
      `Mo-Su 10:00-20:00`) and `WebSite` with `potentialAction SearchAction`
      targeting `${siteUrl}/shop?search={search_term_string}`.
- [ ] **Step 2:** Product page: `Product` (name, image, description, sku from
      selected variant, brand SEREIN, offers: price from selected variant
      price, priceCurrency THB, availability InStock/OutOfStock), plus
      `AggregateRating` **only when count > 0**, plus `BreadcrumbList`
      (Home › Shop › product).
- [ ] **Step 3:** Service page: `Service` (provider → `BeautySalon` @id,
      name, description, offers from service price, areaServed 'Bangkok') +
      `BreadcrumbList`.
- [ ] **Step 4: Verify** with a Playwright probe: on `/`, `/shop/renewal-serum`,
      `/services/signature-radiance-facial` collect every
      `script[type="application/ld+json"]`, `JSON.parse` each, assert
      `@type` set contains expected types and no parse errors; console clean.

---

### Task 10: PWA (parallel subagent)

**Files:**
- Create: `e2e/scripts/render-icons.mjs` (one-off; Playwright renders
  `public/favicon.svg` on the `--dark` background to `public/icons/icon-192.png`,
  `icon-512.png`, `maskable-512.png` (icon padded to 80% safe zone),
  `apple-touch-180.png` with an opaque background)
- Create: `public/manifest.webmanifest`
- Create: `public/sw.js`, `public/offline.html`
- Create: `apps/web/plugins/pwa.client.ts`
- Modify: `apps/web/nuxt.config.ts` (head links: manifest, apple-touch-icon,
  `application-name`; nothing else)

**Pinned decisions:**
- manifest: `name: 'SEREIN — Beauty & Wellness'`, `short_name: 'SEREIN'`,
  `start_url: '/'`, `scope: '/'`, `display: 'standalone'`,
  `background_color: '#07110d'`, `theme_color: '#07110d'`, icons 192/512 `any`
  + 512 `maskable`.
- `sw.js` rules (in order): non-GET or cross-origin → pass through;
  pathname starts with `/api/` → network only, never cached;
  private prefixes `/account /admin /staff /login /register /cart /checkout`
  → network only (navigation), never cached;
  navigation → network-first, fall back to cached match then `/offline.html`;
  `/_nuxt/` → cache-first (hashed, immutable); other same-origin GET
  (images, fonts, manifest) → stale-while-reactivate; cache name
  `serein-v1`, `skipWaiting` + `clients.claim`, cleanup old caches on activate.
- `pwa.client.ts`: `if (import.meta.PROD) navigator.serviceWorker.register('/sw.js')`
  — never in dev; guard with try/catch.

- [ ] **Step 1:** render icons (script exits 0, four PNGs exist, sizes verified).
- [ ] **Step 2:** write manifest, sw.js, offline.html, plugin, nuxt.config links.
- [ ] **Step 3: Verify:** `node --check public/sw.js`; `pnpm build`; start
      `node apps/web/.output/server/index.mjs` on port 3005, probe with
      Playwright: `link[rel=manifest]` resolves 200 with
      `application/manifest+json`, `navigator.serviceWorker.ready` resolves and
      `controller` is non-null, then shut the preview down.

---

### Task 11: Navigation and focus polish

**Files:**
- Modify: `apps/web/app.vue`
- Create: `apps/web/plugins/route-focus.client.ts`

**Interfaces:**
- `app.vue`: add `<NuxtLoadingBar :height="2" :color="'#d8f26b'" />` above
  `<NuxtLayout>`.
- Plugin: after `page:finish` + 450ms (post-transition), if `route.path` changed
  since the previous navigation, focus `main[tabindex]`
  (`#main-content` / `#admin-content` already exist) with
  `el.focus({ preventScroll: true })`; never on first load; skip when
  `document.activeElement` is already inside `main` and the user just typed
  (activeElement is an input/textarea).

- [ ] **Step 1:** implement both.
- [ ] **Step 2: Verify with a Playwright probe:** navigate home → services by
      link; assert `window.scrollY === 0` after transition,
      `document.activeElement` is the main landmark, and a `progress` element
      from NuxtLoadingBar appeared during navigation; console clean.
- [ ] **Step 3:** re-run the reduced-motion probe from the previous round
      (reveal counts) to confirm nothing regressed.

---

### Task 12: Full verification and documentation

- [ ] **Step 1:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`
      — all exit 0.
- [ ] **Step 2:** `node e2e/scripts/axe-audit.mjs` → 0 violations (add the new
      `/admin/reviews` page to its page list first).
- [ ] **Step 3:** `node e2e/scripts/screenshots.mjs` → regenerate
      `docs/screenshots/*` (adds PDP review sections to captures).
- [ ] **Step 4:** `pnpm build` → exit 0.
- [ ] **Step 5:** Docs: update `docs/product/REQUIREMENTS.md` FR-36 note
      (customer reviews now exist, moderation status), FR-06 (structured data
      emitted), and add a short "Completion systems" section to
      `docs/testing/TEST_RESULTS.md` listing the new tests and probes.

## Execution note

Native execution in this session (owner: "จัดการทำมาเลย"), with two isolated
tasks dispatched in parallel to subagents (Task 6 account entry points, Task 10
PWA) to keep the critical path short. Commits are held for owner review.
