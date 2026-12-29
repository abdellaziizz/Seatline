---
name: "Seatline Design System"
description: "Calm, trustworthy, light-mode design system for Seatline live event ticketing with deterministic seat-state semantics and monospace telemetry."
---

## Overview

Seatline is a live event ticketing platform built around a single promise: two people can never buy the same seat. The interface conveys calm, operational trustworthiness through a warm off-white canvas (`#F8F7F4`), crisp white card surfaces (`#FFFFFF`), deep charcoal ink (`#1C1B1A`), and a grounded deep teal primary (`#0F766E`). Generous whitespace, subtle 1px hairline borders (`#E4E1DA`), and tabular monospace numerals for IDs, prices, and timers keep high-stakes ticket purchasing composed and legible.

## Colors

The palette anchors on a calm, high-contrast light theme. Deep teal (`#0F766E`) marks primary actions and confirmed seat selections, while warm stone neutrals (`#F8F7F4` canvas, `#FFFFFF` cards, `#E4E1DA` borders) keep the stage clear for event photography and seat-state clarity.

- **Seat-state semantics (multi-channel):** Every seat state pairs color with an icon or pattern—never color alone:
  - **Available:** White (`#FFFFFF`) with `#0F766E` teal outline and open seat indicator.
  - **Selected by me:** Solid teal (`#0F766E`) with white checkmark icon.
  - **Held by someone else:** Amber (`#F59E0B`) with clock/lock indicator.
  - **Sold:** Stone gray (`#A8A29E`) with diagonal hatch or dash/lock indicator.

```yaml
colors:
  primary: "#0F766E"
  on-primary: "#FFFFFF"
  primary-hover: "#00504A"
  primary-container: "#E8F3F0"
  on-primary-container: "#003733"
  surface: "#F8F7F4"
  on-surface: "#1C1B1A"
  surface-card: "#FFFFFF"
  on-surface-card: "#1C1B1A"
  surface-muted: "#F4F0EE"
  on-surface-variant: "#605E5C"
  outline: "#797675"
  outline-variant: "#E4E1DA"
  seat-held: "#F59E0B"
  on-seat-held: "#2A1700"
  seat-held-container: "#FFEEDE"
  on-seat-held-container: "#472A00"
  seat-sold: "#A8A29E"
  on-seat-sold: "#1C1B1A"
  seat-sold-container: "#F4F0EE"
  on-seat-sold-container: "#484645"
  error: "#BA1A1A"
  on-error: "#FFFFFF"
  error-container: "#FFEDEA"
  on-error-container: "#410002"
  success: "#0F766E"
  on-success: "#FFFFFF"
```

## Typography

**Inter** handles all interface headlines, navigation, and body copy for clean, neutral legibility at any scale. **Spline Sans Mono** (with `tabular-nums`) is reserved for ticket IDs, all-in prices, seat counts, and hold timers so numbers align vertically and scan instantly.

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 36px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.4px
  headline-md:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.1px
  body-md:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.2px
  mono-lg:
    fontFamily: "Spline Sans Mono"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.2px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop-first responsive web layout centered in a `1280px` max-width container with generous `32px` outer page padding on desktop (`16px` on mobile). Cards and sections use a strict `4px`/`8px` spacing scale so every grid track and control aligns cleanly.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 32px
```

## Elevation & Depth

Seatline uses **Low-contrast outlines** rather than heavy drop shadows. Elevated cards sit on `#FFFFFF` against the `#F8F7F4` ground with a crisp `1px solid #E4E1DA` border. Interactive cards may use a subtle hover border shift to `#0F766E` or `#797675` without heavy shadow blur.

## Shapes

Every card, button, input field, and container uses a consistent **10px** corner radius (`rounded`), with `6px` for small inner badges/chips and `9999px` for status pills and user avatars.

```yaml
rounded:
  sm: 6px
  DEFAULT: 10px
  md: 10px
  lg: 14px
  full: 9999px
```

## Motion & Micro-interaction

Motion is crisp, calm, and understated. Interactive state transitions resolve in `120ms` with no decorative looping or layout-shifting animations.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone:** Calm, transparent, and reassuring. Never hype-driven or urgent ("Hurry! 2 left!" is replaced with factual live inventory: `14 seats left` in monospace).
- **Capitalisation:** Sentence case for headings, buttons, and labels; Title Case for proper event, venue, and navigation names.
- **Pricing transparency:** Always display all-in pricing ("From $68 incl. fees") so buyers never encounter surprise checkout fees.
- **Error states:** Inline validation messages state exactly what is needed and how to fix it without blaming the user.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
