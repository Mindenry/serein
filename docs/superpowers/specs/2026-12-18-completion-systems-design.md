# SEREIN Completion Systems — Design

Date: 2026-12-18 · Status: approved to build (owner opted out of the question round: "จัดการทำมาเลย")

## Intent

Close the gaps a real guest or staff member hits today, using only what the
platform can honestly do (sandbox payments, in-app notifications, English UI):

1. **No social proof.** FR-36 states plainly: "no customer-submitted product
   reviews exist". Trust is the product's core job ("เว็บน่าเชื่อถือ").
2. **No fast way to find things.** The public site has no site-wide search;
   finding a treatment or product means walking the nav.
3. **No structured data.** FR-06: "no structured data is emitted" — search
   engines and link previews get nothing beyond basic OG tags.
4. **Not installable.** No web app manifest, no service worker; the studio's
   regulars cannot keep the storefront one tap away.
5. **Navigation feels blind.** SPA route changes give no loading feedback and
   do not move focus, so keyboard and screen-reader users are left on the old
   page's context.

## Goals

- Reviews with staff moderation, purchase/visit-gated, exposed publicly with
  an average rating that feeds structured data.
- A keyboard-first command palette (⌘K / Ctrl+K) over treatments, products and
  pages, using only existing public endpoints.
- JSON-LD (BeautySalon, WebSite, Product+Offer, Service, BreadcrumbList,
  AggregateRating from real review data).
- PWA manifest + icons + a conservative service worker (production only).
- Loading bar, route focus management, verified scroll-to-top.

## Non-goals

Thai localization, email/SMS delivery, password reset, gift cards, wishlist,
waitlist, multi-branch, real payments. Existing green suites must stay green.

## Approaches considered

**Reviews — where eligibility lives.**
- (a) *Chosen:* server-side eligibility checks in the service: a product review
  requires a `COMPLETED` order containing that product; a service review
  requires a `COMPLETED` appointment for that service. One unique review per
  `(customer, target)`; creation lands in `PENDING`; edits re-enter `PENDING`.
  No new tables beyond `reviews`. Browser never decides anything.
- (b) Trust anyone signed in — rejected: fake reviews are one signup away.
- (c) Link reviews to a specific order line — rejected: over-constrains, and
  the snapshot pattern (order_items) is for money, not for speech.

**Reviews — where the form lives.**
- (a) *Chosen:* the product/service detail page owns the form (`#reviews`
  anchor, `?review=1` opens it). Account order/appointment pages link there and
  resolve the slug from the existing public list endpoints (28 products /
  12 services — one cached fetch, no new endpoint).
- (b) A dedicated "write review" page per order item — rejected: extra routes,
  no context, more to maintain.

**Search — server or client.**
- (a) *Chosen:* fetch all products (`limit=48`, the schema max) and services
  once on first palette open, filter in the browser. Instant results, zero new
  API surface, dataset is a single studio's catalogue.
- (b) Debounced server `?search=` queries — rejected: latency per keystroke for
  no benefit at this catalogue size.

**PWA — library or hand-rolled.**
- (a) *Chosen:* static `manifest.webmanifest`, icons rendered from the existing
  `favicon.svg`, and a ~60-line `public/sw.js` (network-first navigations,
  cache-first hashed `/_nuxt/` assets, stale-while-revalidate same-origin
  static, never `/api/`), registered in a client plugin gated to production.
- (b) `@vite-pwa/nuxt` — rejected: a new dependency and configuration surface
  for what two small files do.

**Moderation permission.** `settings:read` — the same permission that guards
testimonial moderation on `/admin/settings`, held by OWNER/MANAGER (and
RECEPTIONIST where granted), never by STAFF portal roles.

## Constraints

- Server is the source of truth: prices, eligibility, status transitions.
- New review states: `PENDING → APPROVED | REJECTED`; only `APPROVED` is public.
- Admin surface: `/admin/reviews` table with status filter and row actions,
  following the existing admin table pages; nav entry under **Studio**.
- Types live in `@serein/types` (rebuilt after edit); schemas for query/body
  validation live in `@serein/shared`.
- WCAG 2.2 AA: palette follows the dialog/combobox patterns already used by
  `ModalShell`; axe must stay at 0 violations.
- Copy: plain, no exclamation marks, no hype words; masked reviewer names
  ("Pimchanok R.").

## What's left to the builder

Exact endpoint shapes, table DDL, component names and the test list are in
`docs/superpowers/plans/2026-12-18-completion-systems.md`.
