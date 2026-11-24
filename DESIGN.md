# AutoCAM: design system

## Tokens (app/globals.css)
- Surfaces: `--bg` #0a0a0a, `--surface-1` #101010 (sidebar), `--surface-2` #141414 (cards), `--surface-3` #1c1c1c (raised, hover).
- Borders: `--border` #262626, `--border-strong` #383838.
- Text: `--text-strong` #f5f5f5, `--text` #d4d4d4, `--muted` #9a9a9a. All pass 4.5:1 on surfaces.
- Accent: `--accent` #dbc826 (gold). Danger #f0605a, success #3fb950.
- Radius: controls 8px, cards 12px. Spacing on a 4px grid (`--space-1`..`--space-8`).
- Motion: `--ease-out` cubic-bezier(0.22, 1, 0.36, 1); `--dur-fast` 140ms, `--dur-base` 220ms.

## Type
- UI: IBM Plex Sans (`--font-ui`). Measurements and IDs: IBM Plex Mono (`--font-mono`).
- Zalando Sans Expanded (`--font-zalando`) only for the AutoCAM wordmark and landing/auth display headings.
- Scale: 12 meta, 13 secondary, 14 body, 16 section title, 20 dialog title, 24 page title.

## Components (components/ui)
PageHeader, Card, EmptyState, Field/Input, Button (primary, secondary, ghost, danger), Badge, Stepper.

## Buttons (components/Buttons)
- Always use `Button` / `PrimaryButton` / `SecondaryButton` / `GhostButton` / `DangerButton`, or `LinkButton` for navigation. Never hand-style a `<button>`; use `buttonClass()` when a non-button element must look like one.
- Sizes: `sm` 28px (in rows, cards, toolbars), `md` 36px (default, page and form actions), `lg` 44px (landing hero only). `iconOnly` buttons need an `aria-label`.
- One gold primary per view: the action the page exists for. Everything else is secondary or ghost.
- Destructive actions use `danger` and confirm before deleting.
- Labels are sentence case verbs ("Log in", "Add plate", "Use recommended"). No all-caps, no letter-spacing, no gradient text.
- Default `type` is `button`; form submits pass `type="submit"`.
Every page renders in normal flow inside the dashboard shell; no absolutely positioned page roots.
