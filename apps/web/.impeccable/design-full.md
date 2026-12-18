---
name: SEREIN — Nocturne Botanica
description: Calm-light storefront and studio back office for a Bangkok beauty and wellness studio.
colors:
  ink-green: "#0c1712"
  nocturne-dark: "#07110d"
  botanical-forest: "#1b5340"
  forest-deep: "#103a2b"
  after-rain-citron: "#d8f26b"
  warm-limestone: "#f2efe6"
  deep-limestone: "#e9e4d8"
  porcelain: "#fbfaf6"
  sandstone: "#ece7dc"
  moss-grey: "#555e57"
  sage: "#b6c9b5"
  copper: "#b4774a"
  bronze-deep: "#6f512f"
  danger: "#9b2f24"
  success: "#1f5f44"
typography:
  display:
    fontFamily: "Instrument Serif, Times New Roman, Georgia, serif"
    fontSize: "clamp(58px, 8.2vw, 136px)"
    fontWeight: 400
    lineHeight: "0.85"
    letterSpacing: "-0.035em"
  page-title:
    fontFamily: "Instrument Serif, Times New Roman, Georgia, serif"
    fontSize: "clamp(44px, 5.8vw, 88px)"
    fontWeight: 400
    lineHeight: "0.9"
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Instrument Serif, Times New Roman, Georgia, serif"
    fontSize: "clamp(36px, 4.4vw, 64px)"
    fontWeight: 400
    lineHeight: "0.98"
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Instrument Serif, Times New Roman, Georgia, serif"
    fontSize: "28px"
    fontWeight: 400
    lineHeight: "1.05"
    letterSpacing: "-0.015em"
  body:
    fontFamily: "IBM Plex Sans, IBM Plex Sans Thai, system-ui, sans-serif"
    fontSize: "15.5px"
    fontWeight: 400
    lineHeight: "1.65"
  lead:
    fontFamily: "IBM Plex Sans, IBM Plex Sans Thai, system-ui, sans-serif"
    fontSize: "clamp(16px, 1.25vw, 18px)"
    fontWeight: 400
    lineHeight: "1.68"
  label:
    fontFamily: "IBM Plex Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "10px"
    fontWeight: 500
    lineHeight: "1.4"
    letterSpacing: "0.12em"
  data:
    fontFamily: "IBM Plex Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: "1.5"
rounded:
  xs: "4px"
  sm: "8px"
  control: "12px"
  md: "14px"
  lg: "20px"
  xl: "28px"
spacing:
  unit: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  section: "clamp(72px, 9vw, 132px)"
components:
  button-primary:
    backgroundColor: "{colors.ink-green}"
    textColor: "{colors.porcelain}"
    rounded: "{rounded.control}"
    padding: "0 24px"
    height: "46px"
  button-primary-hover:
    backgroundColor: "{colors.forest-deep}"
    textColor: "{colors.porcelain}"
    rounded: "{rounded.control}"
  button-lime:
    backgroundColor: "{colors.after-rain-citron}"
    textColor: "{colors.ink-green}"
    rounded: "{rounded.control}"
    padding: "0 24px"
    height: "46px"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink-green}"
    rounded: "{rounded.control}"
    padding: "0 24px"
    height: "46px"
  input:
    backgroundColor: "{colors.porcelain}"
    textColor: "{colors.ink-green}"
    rounded: "{rounded.control}"
    padding: "11px 15px"
    height: "48px"
  panel:
    backgroundColor: "{colors.porcelain}"
    textColor: "{colors.ink-green}"
    rounded: "{rounded.lg}"
    padding: "clamp(20px, 2.4vw, 32px)"
  badge:
    backgroundColor: "{colors.sandstone}"
    textColor: "{colors.ink-green}"
    rounded: "{rounded.sm}"
    padding: "5px 10px"
---

# Design System: SEREIN — Nocturne Botanica

**Provenance.** Documented 18 December 2026 from the incumbent code at the owner's direction ("จัดการทำมาให้ครบทีเดียว"). No qualitative interview round was run: the Creative North Star name, color names, and mood language below are **derived from the code and from ADR-017 in this repository**, and are marked as such. Tokens in the frontmatter are normative; prose explains how to apply them.

## Overview

**Creative North Star: "The After-Rain Studio"** *(derived from the brand statement "Serein — the calm light that falls after rain" and the Nocturne Botanica direction in ADR-017).*

SEREIN's interface is the moment after rain: deep ink-green surfaces that feel like dusk in a quiet treatment room, warm limestone reading areas that never glare, and one citron bloom of light used where it means something. It is editorial without being loud — Instrument Serif displays set close and tight, body copy set open and calm, and mono labels that behave like room signage or appointment cards. The visual job is trust: the product takes real bookings and real money workflows, so surfaces stay quiet and legible, and the richness comes from the procedure itself (the hero image, the review section, the calendar and revenue chart), not from decoration.

The same world runs through the storefront and the back office. Public pages lean on ink-green bands and large serif statements; account and admin screens switch to warm limestone surfaces with restrained dark chrome (a fixed ink sidebar, a translucent topbar) and compact data tables. One accent, the after-rain citron, carries the primary action on dark, the italic emphasis word in a display headline, a live status dot and the active state — never a whole band, never the nav.

**Key Characteristics:**
- Deep ink-green and nocturne-dark chrome against warm limestone and porcelain reading surfaces.
- One high-energy accent (citron `#d8f26b`) used sparingly; forest green and copper/bronze for supporting details and semantics.
- Editorial serif display faces at 400 weight, IBM Plex Sans for UI and body, IBM Plex Mono for labels, prices and figures.
- Quiet flat cards: hairline borders and soft ambient shadows, no colored glows, no gradient text.
- Motion deliberately small and tokenised: 160 / 260 / 420ms on one ease-out curve, transform and opacity only, case-by-case reduced-motion.
- Compact rhythm: 4px grid, hairline dividers, tight footer and dense admin tables instead of oversized bands.

## Colors

A dark botanical green world lit by warm paper and a single citron spark.

### Primary
- **Ink Green** (`#0c1712`): the primary text color on light surfaces; the background of hero, header, footer, feature bands and the primary button.
- **Botanical Forest** (`#1b5340`): the green used for focus rings, review distribution bars, active emphasis on light and hover text on links.
- **Forest Deep** (`#103a2b`): hover/active state for ink-green buttons and the deep end of dark gradients.

### Secondary
- **After-Rain Citron** (`#d8f26b`): the single high-energy accent. Primary CTA on dark (`button-lime`), italic emphasis word inside a serif headline (`em` in hero/footer/CTA statements), live "open now" status, selected count badges, and the loading bar.
- **Nocturne Dark** (`#07110d`): the darkest chrome — announcement bar, footer background, modal backdrops, admin sidebar base.
- **Copper** (`#b4774a`) and **Bronze Deep** (`#6f512f`): small accents only — review stars, required-field asterisks, bronze badge text, image-stamp details.

### Neutral
- **Warm Limestone** (`#f2efe6`): default page background.
- **Deep Limestone** (`#e9e4d8`): alternate band background (categories, testimonials, CTA rows).
- **Porcelain** (`#fbfaf6`): cards, panels, forms and raised surfaces on light pages.
- **Sandstone** (`#ece7dc`): secondary surface for inputs, media placeholders and quiet pills.
- **Moss Grey** (`#555e57`): secondary text and labels on light surfaces (contrast-checked against porcelain and limestone).
- **Sage** (`#b6c9b5` / `#e7ede3`): soft semantic band and selection tint.

### Semantic
- **Danger** (`#9b2f24` on `#f7e6e2`), **Success** (`#1f5f44` on `#e3eee7`), **Warning** (`#7a5418` on `#f5ebd7`), **Info** (`#2d5060` on `#e3ebee`): status badges, notices and form feedback only.

On dark surfaces, body text is `#f4f0e5` at 0.72–1 opacity; secondary text is the same tint at 0.55–0.68; hairlines are `rgba(244,240,229,0.14)` (`--line-light`). On light surfaces, hairlines are `rgba(12,23,18,0.12)` (`--line`) and stronger borders `0.24` (`--line-strong`).

### Named Rules
**The One Bloom Rule.** Citron is light, not paint. It appears on the primary action over dark, the italic word inside a serif statement, the live status dot and the current selection — at most a couple of places per screen. Large surfaces never take citron.

**The Paper Rule.** Reading surfaces are warm paper (`--bg`, `--surface`) and text is ink-green; never pure white or pure black, and never a tinted background behind body copy.

## Typography

**Display Font:** Instrument Serif (with Times New Roman, Georgia fallbacks) — editorial, calm, set 400 only with tight tracking on large sizes.
**Body Font:** IBM Plex Sans, with IBM Plex Sans Thai for Thai script — humanist, legible at 13–16px.
**Label / Mono Font:** IBM Plex Mono — small uppercase labels, prices, dates, table numerics and meta rows.

### Hierarchy
- **Display** (400, `clamp(58px, 8.2vw, 136px)`, line-height 0.85, tracking -0.035em): home hero headline only, max-width around 11ch, one italic citron word.
- **Page title** (400, `clamp(44px, 5.8vw, 88px)`, line-height 0.9, tracking -0.03em): interior page heroes (`page-hero h1`).
- **Headline** (400, `clamp(36px, 4.4vw, 64px)`, line-height 0.98, tracking -0.025em): section and CTA headings; `text-wrap: balance`.
- **Title** (400 serif, 26–28px, line-height 1.05): card, panel and list-card headings; product and service card names use the serif at 22–34px.
- **Lead** (400 sans, `clamp(16px, 1.25vw, 18px)`, line-height 1.68, max 44–46ch): hero lead and section intros, moss grey.
- **Body** (400 sans, 15.5px, line-height 1.65): paragraphs, tables, UI copy. `copy` is never set in serif below title sizes.
- **Label** (500 mono, 10px, uppercase, tracking 0.12em, moss grey): form labels, eyebrows, table headers, meta groups. Sentence case is preferred in prose; the uppercase mono label is reserved for short structural labels.
- **Data** (500 mono, 11.5–12px, `tabular-nums`): prices (฿ with two decimals from `useFormat`), order numbers, dates, KPI figures and chart axes.
- **Hint / small** (400 sans, 12.5px, line-height 1.5, moss grey): helper text under inputs and cards.

Headlines never go below 400 weight; there is no 600+ serif. Interface emphasis uses 600 sans (`btn`, `label` exceptions, small strongs). No gradient text, no all-caps body copy.

## Layout

- **Container:** `.wrap` max-width 1360px, centered, inline padding `clamp(20px, 4vw, 56px)` (`--gutter`).
- **Grid:** CSS Grid throughout. Common splits: editorial 2-col hero `1.04fr 0.96fr`, story `0.9fr 1.1fr`, card grids 4-up product / 3-up service, admin sidebar 264px + fluid content.
- **Vertical rhythm:** sections `clamp(72px, 9vw, 132px)`; tight sections `clamp(52px, 6.5vw, 92px)`; card padding 20–32px; mobile stacks to one column at 1180/1020/860/760/640/480px breakpoints.
- **Chrome:** sticky site header 78px (`--header-h`) with `scroll-padding-top: calc(var(--header-h) + 16px)`; admin uses fixed 264px sidebar and sticky 70px topbar; footer is a compact dark band (main grid `1.35fr` + 3 link columns, then hairline meta row) about 450px tall on desktop.
- **Density:** public pages breathe; account and admin screens are denser (tables 13px, rows 14px vertical padding, cards 18–24px padding). Everything sits on a 4px grid; spacing tokens `8 / 12 / 16 / 24 / 32`.
- **Content width:** body copy stays within 44–48ch; display headlines are capped at 11–16ch via `max-width`.

## Elevation & Depth

Surfaces are mostly flat, layered by tone (limestone → porcelain) and a 1px hairline border. Depth appears only on raised interactive surfaces and overlays, always as a soft, dark, neutral shadow — never colored glows.

**Shadow Vocabulary**
- `--shadow-card`: `0 1px 0 rgba(12,23,18,0.04), 0 18px 46px rgba(12,23,18,0.06)` — panels, cards, review cards, sticky summary cards on light.
- `--shadow-soft`: `0 28px 80px rgba(7,17,13,0.16)` — large dark CTA bands, promo band, footer-adjacent media and hero-level containers.
- Palette / dialog shadow: `0 40px 100px rgba(7,17,13,0.45)` (palette), `0 32px 90px rgba(7,17,13,0.28)` (modal).
- Button hover: `0 12px 28px rgba(12,23,18,0.22)` for primary; `0 12px 30px rgba(7,17,13,0.28)` for lime — neutral, never colored.
- Focus: a 2px forest outline at 3px offset (`:focus-visible`), plus a `4px` forest-tinted input ring.

## Shapes

- **Radius scale:** `xs 4px`, `sm 8px`, `control 12px` (buttons, inputs, selects, small chips), `md 14px` (cards, review items, product media), `lg 20px` (panels, modals, large media, palette), `xl 28px` (rare hero/auth blocks).
- **Nested radii** follow outer = inner + padding (e.g. 20px panel with 10px padding contains 10px controls; 14px media holds 8px inner).
- **Pills** are reserved for true pills: badges, chips, status dots, quantity steppers and the cart count — buttons and inputs are 12px-radius controls, not pills. (Legacy `main.css` may still show pill fallbacks; new work in `atelier.css` uses `--radius-control`.)
- **Borders:** 1px hairlines (`--line` light, `--line-light` dark). No thick side accent borders.
- **Clipping:** media is clipped to its radius with `overflow: hidden`; images zoom ~1.05–1.07 on card hover (disabled under reduced motion).

## Components

**Buttons** — quiet, confident controls on a 12px radius. Base `.btn`: min-height 46px, inline padding 24px, font 600 13px sans, inline-flex with 8px gap, transitions on background/color/border/transform. Sizes: `btn-sm` 38px/18px/12.5px, `btn-lg` 54px/30px/14px, `btn-xs` 32px/13px/11.5px. Variants: `btn-primary` ink-green → forest-deep hover with neutral lift; `btn-lime` citron with ink text, hover `#e6fb90`; `btn-outline` (ink border, fills ink on hover); `btn-outline-light` for dark surfaces (lime text/border on hover); `btn-ghost`; `btn-danger`; `btn-bronze`; `btn-link` underlined 12.5px 600 text link with 4px arrow gap. Press state scales to `0.96`; disabled drops to 50% opacity and never scales. Every button shows `:focus-visible` outline in forest (lime on dark).

**Icon buttons** — 42px circles, transparent, text-contrast color, subtle hover surface (`rgba(12,23,18,0.07)` light / `rgba(244,240,229,0.10)` dark) with a 1px border option; used in the header (search, account, bag, menu), modal close and palette close.

**Inputs & forms** — `.input`, `.select`, `.textarea`: min-height 48px, padding 11px 15px, 12px radius, white/porcelain background, 1px `--line-strong` border, 14px sans; hover darkens the border; focus turns the border forest and adds a `0 0 0 4px rgba(27,83,64,0.12)` ring. `.label` is mono 10px uppercase 0.12em moss grey; required asterisks copper; `.field` stacks label over control with 7px gap; `.form-grid` is a 2-column grid (16px gap). Errors use `.form-error` (danger on `--danger-bg`, 12px radius).

**Chips & badges** — `.chip`: pill (999px), 40px min-height, 16px inline padding, 12.5px sans, 1px `--line-strong` border; active state fills ink-green with cream text; count sub-pill sits inside. `.badge` pill, 5px 10px padding, 9.5px mono uppercase 0.06em on `--surface-2`; `.badge.brass` and `.badge.bronze` on `--bronze-soft`; `.badge.plain` outlined. Status badges never stretch.

**Panels & cards** — `.panel`, `.list-card`: porcelain surface, 1px `--line` border, 20px radius, `--shadow-card`, 20–32px padding (`.panel-pad`). List cards have a 20–30px header row separated by a hairline. Product and service cards are media-first: 4:5 (product) or 4:3 (service) image with 14px radius, serif name below, mono category line, mono price; media image scales to 1.055 on hover. Review cards use 14px radius, 20px 22px padding, serif quote 18–22px, mono date.

**Navigation** — Site header: sticky ink-green at 90% opacity with `backdrop-filter: blur(18px) saturate(125%)`, 78px tall, serif wordmark 32px, nav links 13px 500 at cream 0.74, active/hover as a subtle surface step (`rgba(244,240,229,0.13)` + inset 1px highlight) — never citron. A dark announcement bar with mono 10.5px uppercase sits above. Mobile: full-screen ink overlay with serif 34–48px links; the menu button carries `aria-expanded`. Admin navigation: fixed 264px dark sidebar (collapsible), lime-tinted radial at top-left, mono section labels, active row gets a soft `--lime` tint; sticky translucent topbar 70px with breadcrumbs, module jump-search and notification bell.

**Command palette** — 640px dialog on a dark blurred backdrop (`rgba(7,17,13,0.62)`, blur 6px), 20px radius, porcelain surface, top search row with mono `esc` keycaps, option rows with mono group label + serif name + muted detail, active row fills forest green with cream text. Enters with fade + 8px rise on `--dur-2`.

**Footer** — compact dark band (~450px desktop) on `--dark #07110d`: brand block with a 36×2px citron rule, serif wordmark 30–38px, one-line tagline, live open/closed status dot (citron when open, muted when closed); three link columns (`Shop`, `Studio`, `Visit`) with 14px links and a citron underline that scales in on hover; hairline meta row with copyright, legal links, sandbox note and a bordered "Back to top" button (arrow nudges up 2px on hover).

**Data viz & tables** — revenue chart on `--surface` with one lead series in forest and a quiet secondary in bronze; bars neutral, no rainbow. Tables: 13px, mono uppercase headers (9.5px, 0.1em), row hover `rgba(27,83,64,0.04)`, numerics right-aligned in mono with `tabular-nums`.

**Overlays** — `<dialog class="modal">` on porcelain with 20px radius, 1px border, modal shadow and `rgba(7,17,13,0.58)` backdrop. Toasts: dark surface, 10px radius, type-colored left rule.

## Do's and Don'ts

### Do:
- **Do** use citron (`#d8f26b`) only for the primary action on dark, the italic emphasis word in a serif statement, the live status, and selection; keep the rest neutral.
- **Do** set display and section headings in Instrument Serif at 400 with the token sizes and tracking; keep UI and body text in IBM Plex Sans (and Thai) and labels/prices/dates in IBM Plex Mono with `tabular-nums`.
- **Do** put new CSS in `apps/web/assets/css/atelier.css` and use the existing custom properties (`--bg`, `--surface`, `--ink`, `--forest`, `--lime`, `--radius-*`, `--dur-*`, `--ease-out`, `--gutter`, `--wrap`).
- **Do** keep cards flat with 1px hairlines and the neutral `--shadow-card` / `--shadow-soft` vocabulary; keep controls at 12px radius, cards at 14–20px, and nest radii as outer = inner + padding.
- **Do** keep motion tokenised (`--dur-1` 160ms, `--dur-2` 260ms, `--dur-3` 420ms, `--ease-out`), transform/opacity only, and gate spatial motion behind case-by-case `prefers-reduced-motion` rules.
- **Do** check contrast against the exact surface a component sits on (moss grey on porcelain, cream at 0.72+ on ink) and keep focus-visible outlines in forest on light, citron on dark.
- **Do** label sandbox behaviour and synthetic content in the interface (ASCII "DEMO / SANDBOX", "Demonstration build"), matching the honesty principle in PRODUCT.md.

### Don't:
- **Don't** reintroduce citron as a background band, active nav fill, glow or gradient; one accent, used as a bloom.
- **Don't** use gradient text, colored glows or colored drop shadows, radial color washes behind content, or glass cards with white inner highlights.
- **Don't** turn every control into a pill: buttons and inputs use `--radius-control` (12px); pills are for badges, chips and steppers only.
- **Don't** add thick `border-left` accent bars above 1px on cards, alerts or table rows, and don't add a border to a card that already carries a drop shadow (ghost-card pattern).
- **Don't** use `transition: all`, springs with bounce, `hover:scale` on cards, or looping animation on things that are not live; never animate width/height/top/left.
- **Don't** use uppercase letterspaced mono for sentences, italic for emphasis in UI copy, or serif below title sizes.
- **Don't** introduce pure white `#fff` page backgrounds, pure black text, or a second accent hue; if a new semantic color is needed, tone it to sit inside the existing semantic tokens.
- **Don't** ship a raw new hex, radius or shadow: add or reuse a token in `:root` first.
