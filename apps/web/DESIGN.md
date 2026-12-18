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

<!-- impeccable:design-map -->
Name: SEREIN — Nocturne Botanica
Colors: primary: ink-green #0c1712; secondary: sage #b6c9b5; tertiary: danger #9b2f24; neutral: warm-limestone #f2efe6; primary: nocturne-dark #07110d; primary: botanical-forest #1b5340 (+9 more in the sidecar)
Fonts: Instrument Serif (display, page-title, headline, title); IBM Plex Sans (body, lead); IBM Plex Mono (label, data)
Type sizes: display clamp(58px, 8.2vw, 136px), page-title clamp(44px, 5.8vw, 88px), headline clamp(36px, 4.4vw, 64px), title 28px, body 15.5px, lead clamp(16px, 1.25vw, 18px), label 10px, data 12px
Spacing: unit 4px, xs 8px, sm 12px, md 16px, lg 24px, xl 32px, section clamp(72px, 9vw, 132px)
Radius: xs 4px, sm 8px, control 12px, md 14px, lg 20px, xl 28px
North Star: "The After-Rain Studio"** *(derived from the brand statement "Serein — the calm light that falls after rain" and the Nocturne Botanica direction in ADR-017).*
Rules:
- The One Bloom Rule. Citron is light, not paint.
- The Paper Rule. Reading surfaces are warm paper (`--bg`, `--surface`) and text is ink-green; never pure white or pure black, and never a tinted background behind body copy.
Don't:
- Don't reintroduce citron as a background band, active nav fill, glow or gradient; one accent, used as a bloom.
- Don't use gradient text, colored glows or colored drop shadows, radial color washes behind content, or glass cards with white inner highlights.
- Don't turn every control into a pill: buttons and inputs use `--radius-control` (12px); pills are for badges, chips and steppers only.
- Don't add thick `border-left` accent bars above 1px on cards, alerts or table rows, and don't add a border to a card that already carries a drop shadow (ghost-card pattern).
- Don't use `transition: all`, springs with bounce, `hover:scale` on cards, or looping animation on things that are not live; never animate width/height/top/left.
- Don't use uppercase letterspaced mono for sentences, italic for emphasis in UI copy, or serif below title sizes.
- Don't introduce pure white `#fff` page backgrounds, pure black text, or a second accent hue; if a new semantic color is needed, tone it to sit inside the existing semantic tokens.
- Don't ship a raw new hex, radius or shadow: add or reuse a token in `:root` first.
Do:
- Do use citron (`#d8f26b`) only for the primary action on dark, the italic emphasis word in a serif statement, the live status, and selection; keep the rest neutral.
- (+6 more)
Components (8): Primary Button, Citron Button, Outline Button, Text Input, Status Badge, Panel, Review Card, Command Palette Option
Full: .impeccable/design-full.md (read a section when you need its detail)
