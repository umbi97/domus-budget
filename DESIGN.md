---
name: DOMUS
description: The household's own ledger — a counter slip you can file in four seconds, on hardware the family owns.
colors:
  slip-cyan: "#00a0b8"
  slip-cyan-deep: "#00707e"
  slip-cyan-press: "#005a66"
  slip-cyan-dark: "#00272e"
  slip-cyan-field: "#c6e6ec"
  slip-cyan-wash: "#e6f4f7"
  giro-green: "#6e9200"
  giro-green-deep: "#3f5600"
  giro-green-wash: "#f0f5e2"
  stamp-violet: "#5a3fa0"
  stamp-violet-wash: "#efecf8"
  stamp-red: "#c8102e"
  stamp-red-deep: "#8d0b20"
  stamp-red-wash: "#fbecef"
  printed-stock: "#f1f2ef"
  stock-raised: "#ffffff"
  stock-sunken: "#e3e6e1"
  panel-grey: "#e7eae4"
  code-ink: "#12140f"
  ink-secondary: "#4b5148"
  ink-tertiary: "#5f655b"
  ink-disabled: "#969c92"
  hairline: "#c6cbc2"
  hairline-faint: "#dde1d9"
  hairline-strong: "#9aa096"
typography:
  amount:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "3.75rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.035em"
    fontVariation: "'wdth' 92"
    fontFeature: "'tnum' 1, 'lnum' 1"
  title:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "normal"
    fontFeature: "'tnum' 1, 'lnum' 1"
  legend:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.13em"
    fontVariation: "'wdth' 88"
  nano:
    fontFamily: "Archivo Variable, Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.625rem"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.04em"
    fontVariation: "'wdth' 84"
  code:
    fontFamily: "Martian Mono, ui-monospace, SFMono-Regular, menlo, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0.02em"
    fontFeature: "'tnum' 1, 'lnum' 1"
rounded:
  square: "0px"
  hair: "2px"
  soft: "3px"
  data-end: "4px"
spacing:
  s1: "0.25rem"
  s2: "0.5rem"
  s3: "0.75rem"
  s4: "1rem"
  s5: "1.25rem"
  s6: "1.5rem"
  s8: "2rem"
  s10: "2.5rem"
  s12: "3rem"
  s16: "4rem"
components:
  button-primary:
    backgroundColor: "{colors.slip-cyan-deep}"
    textColor: "#ffffff"
    rounded: "{rounded.hair}"
    padding: "0 1rem"
    height: "2.75rem"
    typography: "{typography.body}"
  button-primary-hover:
    backgroundColor: "{colors.slip-cyan-press}"
    textColor: "#ffffff"
  button-default:
    backgroundColor: "{colors.stock-raised}"
    textColor: "{colors.code-ink}"
    rounded: "{rounded.hair}"
    padding: "0 1rem"
    height: "2.75rem"
  button-disabled:
    backgroundColor: "{colors.stock-sunken}"
    textColor: "{colors.ink-disabled}"
  input:
    backgroundColor: "{colors.stock-raised}"
    textColor: "{colors.code-ink}"
    rounded: "{rounded.hair}"
    padding: "0 0.75rem"
    height: "2.75rem"
  input-focus:
    backgroundColor: "{colors.stock-raised}"
    textColor: "{colors.code-ink}"
  chip-filter:
    backgroundColor: "{colors.slip-cyan-wash}"
    textColor: "{colors.slip-cyan-dark}"
    rounded: "{rounded.hair}"
    padding: "0 0.25rem 0 0.5rem"
    height: "1.875rem"
  key-numeric:
    backgroundColor: "{colors.stock-raised}"
    textColor: "{colors.code-ink}"
    rounded: "{rounded.square}"
    height: "3.5rem"
    typography: "{typography.title}"
  key-commit:
    backgroundColor: "{colors.slip-cyan-deep}"
    textColor: "#ffffff"
    rounded: "{rounded.square}"
    height: "3.25rem"
  panel:
    backgroundColor: "{colors.stock-raised}"
    textColor: "{colors.code-ink}"
    rounded: "{rounded.hair}"
  slip-value-field:
    backgroundColor: "{colors.slip-cyan-field}"
    textColor: "{colors.slip-cyan-dark}"
    rounded: "{rounded.square}"
    padding: "1rem 1rem 1.25rem"
---

# Design System: DOMUS

## Overview

**Creative North Star: "The Counter Slip"**

DOMUS is built from the paper instruments households used for money before software: the giro slip, the paying-in book, the passbook counterfoil. Not the aged, sepia version — the *fresh* one, ink still wet. Process-ink fields at full strength, stark black code lines, hairline rules, square corners, and a real perforation where a record tears from its stub. The system's job is to make a figure legible in a second and a record feel filed.

The composition follows from the product's own truth: entry is the highest-frequency act in the app, so the app opens as a number rather than a page. The amount owns the first viewport; everything else appears only once the figure exists. Every screen after that inherits the same grammar — one ruled document per screen, a running column, a stub, a stamp.

The explicit anti-reference is the mainstream finance dashboard: a grid of equal rounded cards on light grey with an indigo accent, a donut chart, and pastel category pills. DOMUS refuses that arrangement everywhere. Summaries are ruled bands, not tiles. Magnitude is a ranked bar in one hue, never an angle to judge. There is no donut anywhere in the product, and no gamification, congratulation, or streak of any kind — the brief's tone is calm and utilitarian and the system enforces it.

**Key Characteristics:**
- Square corners (≤3px) and 1px hairlines carry all structure; shadows are almost absent.
- Four process inks, each with exactly one job, and never more than one job.
- Tabular lining numerals by default — prose is what opts out, not data.
- Light and dark are two different materials, not an inversion of each other.
- State is always named in words, never carried by colour alone.

## Colors

Process inks on cool printed stock. Colour is *committed* — the composer is a full field of slip-cyan, not an accent scattered on neutral — but each ink is bound to one meaning and is never used decoratively.

### Primary
- **Slip Cyan** (`#00a0b8`): the instrument itself. Primary actions, the active field, the running rail, the app's own voice. Its 25% tint **Slip Cyan Field** (`#c6e6ec`) is the committed ground of the entry composer's value area, printed under a guilloche security tint. White on Slip Cyan is only 3.1:1, so nothing is written on it: every filled control — primary button, commit key, selected segment, count badge — is printed in **Slip Cyan Deep** (`#00707e`, 5.8:1), and Slip Cyan itself stays for rules, lamps, bars and fields.

### Secondary
- **Giro Green** (`#6e9200`, text `#3f5600`): money *in*. Income figures above zero, cleared invoices, the paid stamp, the synced lamp. Never used for a zero and never for a decorative "positive".

### Tertiary
- **Stamp Violet** (`#5a3fa0`): pending. A record entered on this device but not yet on the household's server — the WAITING stamp, the pending lamp, the view-only badge.
- **Stamp Red** (`#c8102e`, text `#8d0b20`): *needs a decision*. Unpaid invoices, entries the server refused, a recurrence about to lapse. Nothing else.

### Neutral
- **Printed Stock** (`#f1f2ef`): the page ground. Cool, not cream — the calibration trap for this kind of product is a warm paper ground, and the system deliberately avoids it.
- **Stock Raised** (`#ffffff`) / **Stock Sunken** (`#e3e6e1`): a slip laid on the desk, and the desk under it.
- **Panel Grey** (`#e7eae4`): the second neutral layer for rails, toolbars and headers, so chrome is distinguishable from content.
- **Code Ink** (`#12140f`) with secondary `#4b5148` and tertiary `#5f655b`, which is also the placeholder: at least 4.5:1 on every stock and on the cyan field. Disabled text alone is `#969c92`.
- **Hairline** (`#c6cbc2`), faint `#dde1d9`, strong `#9aa096`: the rules that do the structural work shadows would otherwise do.

### Dark mode
Dark is **re-inked, not inverted**. The stock becomes carbon (`#101310` / `#191d19`) and every process ink is re-mixed for a dark ground so it holds the same saturation on screen: cyan `#2cc5de`, field `#06323a`, green `#a3cc33`, violet `#a98cf0`, red `#ff6072`. The tertiary ink is `#939a8f`, and a filled control is Slip Cyan at its dark step with `#06232a` written on it (7.9:1). The full light palette is declared on bare `:root`; dark is declared twice, once under `prefers-color-scheme` guarded by `:root:not([data-theme="light"])` and once under `:root[data-theme="dark"]`, so the in-app toggle wins in **both** directions.

### Chart series
A separate categorical set exists for identity-in-time only, validated to pass lightness-band, chroma-floor, CVD-separation, normal-vision and contrast checks against each mode's own surface. Light: `#0f7bc4 · #c97a00 · #b0176b · #4ca300 · #6b4bd6 · #00958c`. Dark has its own steps: `#3e9be6 · #bf841b · #e45296 · #5fa82c · #8e6fe0 · #17a092`. Assigned in fixed order, never cycled.

### Named Rules
**The One Job Rule.** Each process ink has exactly one meaning and never borrows another's. Cyan is the instrument, green is money-in and cleared, violet is pending, red is *needs a decision*. A holding that is down, an ordinary monthly deficit, and a rise in spending are all **ink**, not red — red is reserved for things the household must actually act on, and spending more than you earned in a given month is not an alarm.

**The Screen-Not-Hue Rule.** Household members are told apart by a printer's screen (solid / hatch / dot / cross / open) inside a monogram square, never by colour. The four inks are already spoken for, and a screen survives greyscale, printing, and colour-blindness.

**The Named State Rule.** Connection state is a formally ordered ladder — Offline, or Server not reachable → Waiting → Sending → Up to date — and every rung ships a word, a lamp fill, and an icon. Outside the ladder stand the states that need somebody: entries the server refused, a code that was revoked, a code still to be entered. Colour is never the only signal.

**The Readable Ink Rule.** Text has at least 4.5:1 against the stock it is printed on, in both themes, whatever its size. A paler ink is for rules and for controls that are switched off.

## Typography

**UI + numerals:** Archivo Variable (`wdth` 62–125, `wght` 100–900), self-hosted, falling back to `ui-sans-serif, system-ui`.
**Code lines:** Martian Mono 400/600, self-hosted, falling back to `ui-monospace`.

**Character:** A grotesque cut for legible small print, with a width axis that gives the tracked condensed capitals a printed form uses for its field legends — all from one family. The mono is not a costume for "technical": it appears only where the content is genuinely a code or a measurement.

Fonts are bundled with the app, never fetched from a CDN. An offline-first ledger that asks a font host for permission to render is not offline-first.

### Hierarchy
Fixed rem steps at roughly a 1.15 ratio — never fluid. Product UI is read at consistent DPI, and a heading that shrinks inside a narrow column looks worse, not better.

- **Amount** (600, 3.75rem, `wdth` 92, `-0.035em`, tabular): the entry composer's figure and record-detail totals. The single element permitted past the scale ceiling; responsive steps at 2.75rem and 4.75rem.
- **Title** (650, 1.5rem, 1.2, `-0.02em`): page titles.
- **Headline** (600, 1.3125rem / 1.125rem): panel and dialog headings.
- **Body** (400, 0.875rem UI / 1rem reading, 1.45): default. Prose is capped at 68ch via `.prose`.
- **Legend** (600, 0.6875rem, `0.13em`, uppercase, `wdth` 88): the tracked condensed capitals printed beside a field on a slip. Field labels, panel headings, table headers, meta.
- **Nano** (700, 0.625rem, `0.04em`, `wdth` 84): the smallest step in the system, and the floor. Member initials inside a monogram square, the rail's number hints, and secondary code references. Never used for anything a person has to read as a sentence.
- **Code** (400/600, 0.75rem, `0.02em`, tabular): reference numbers, invoice numbers, pairing codes, server names, the resolving arithmetic expression, day subtotals.

### Named Rules
**The Tabular Default Rule.** `font-variant-numeric: tabular-nums lining-nums` is set on `body`. Every figure in this app is money in a column, so data does not opt *in* — prose opts *out*, via `.prose`.

**The Two Register Rule.** Archivo carries everything. Martian Mono appears only where the content is a code or a measurement. A monospace face used to make something merely feel technical is a costume and is banned.

## Layout

A three-region shell — counter header, navigation, content — driven by CSS grid and re-composed structurally at each breakpoint rather than by fluid type.

- **Mobile (base, < 48rem).** The app **opens on Entry**: it is the highest-frequency action, so it is the home screen, not a modal behind a `+`. A five-item bottom tab bar; a sticky counter header carrying budget name, role and sync state.
- **Tablet (≥ 48rem).** The tab bar is replaced by a collapsed icon rail. Rail items keep an `aria-label` and `title`, because a rail with labels hidden by CSS otherwise has no accessible name at all.
- **Desktop (≥ 64rem).** The rail expands to 15rem with number hints (1–5 switch sections). Entry becomes two columns: the slip fills the viewport height on the left, the day's filed stubs on the right.
- **Wide (≥ 90rem).** Content caps rather than stretching.

Spacing is a 4px base scale. One rhythm throughout, with more space above a heading than below it. Grid and flex chains that can contain a nowrap control declare `minmax(0, 1fr)` or `min-width: 0` — an `auto` track takes its child's min-content width, and one unbreakable control will otherwise drag a whole page wider than the phone.

Wide content — data tables, charts, long control strips — scrolls inside its own `overflow-x: auto` container. The page body never scrolls horizontally at any width.

## Elevation & Depth

Structure comes from hairline rules and tonal layering, not from shadows. The stack is `printed stock → stock-raised panels → panel-grey chrome`, separated by 1px rules.

One scrim exists: `--scrim`, behind modal dialogs, at `rgb(8 10 7 / 0.42)` in light and `rgb(0 0 0 / 0.62)` in dark. It is one of the few values that does **not** invert between themes — a scrim's job is to sink the page behind it, and a light scrim in dark mode would raise it instead.

Three lifts exist, each with a real offset *and* blur, and each is a slip physically laid on a desk: `--lift-1` for a selected segment, `--lift-2` for the desktop composer and popovers, `--lift-3` for dialogs and toasts. There are no zero-offset colored halos and no hard offset block shadows — the world is printed paper, not neobrutalism.

## Shapes

Printed forms have square corners. `--r-1` is 2px, `--r-2` is 3px, and most edges are 0. Nothing in the product is a pill or a large-radius card.

The world's own devices carry the form language:
- **The perforation** — a run of punched holes with a half-notch biting in from each edge, used as a real structural tear line: across the composer between the value area and the pad, and vertically down each ledger row separating the counterfoil stub from the record.
- **The guilloche tint** — two opposed fine repeating gradients printed under the value area, the way a real slip protects a figure from alteration.
- **The stamp** — an off-square rubber impression at `rotate(-1.4deg)` in tracked capitals: FILED, WAITING, REFUSED, PAID, UNPAID.
- **The screen** — solid / hatch / dot / cross fills at 24px for member identity.

The single exception is `data-end` (4px), and it exists for exactly one element: the terminating edge of a magnitude bar. It comes from the data-visualisation mark spec, where a rounded data end helps the eye find where a bar stops. It is a token so the exception is legible and bounded — it is not a licence to round anything else, and nothing in the chrome may use it.

## Components

Every interactive component ships default, hover, focus-visible, active, disabled, loading and error states. Overlays use the real `<dialog>` element, so they escape every `overflow` ancestor, trap focus and close on Escape without reimplementation.

**A window never throws typing away.** The close button, a press outside, Escape and going back all do the same thing: they close it at once if nothing in it was changed, and ask otherwise (*Keep writing* / *Discard*). Going back closes the window on top and leaves the page where it was. Windows that only choose what is shown, such as the filters, never ask. A new form gets this by passing what it holds to `useForm`; one that draws its own window also hands `changed` to its `Dialog`.

- **Button** — square, 1px rule, 2.75rem tall. `primary` is a solid field of deep cyan; `quiet` is chrome-less; `danger` carries red ink and a red rule but never a red fill.
- **Input / Select / Textarea** — 1px `hairline-strong` rule, focus adds an inset cyan ring rather than the browser's blue.
- **Keypad** — a 4×4 grid of keys separated by 1px rules over a hairline ground, with a full-width commit bar. Digits, four operators, backspace.
- **Segmented control** — the record-type and period switcher. Wraps rather than clipping when the option set is too wide for the viewport; a silently-clipped tab strip reads as broken.
- **Statement band** — the summary form that replaces the dashboard's tile row: one ruled band with hairline dividers and a 2px cyan cap rule. Stacked label-over-figure below 48rem, shared-baseline row above it.
- **Ledger row** — a stub column (glyph or invoice number) and the record, separated by a vertical perforation. Carries subject, reference code, category, member marks, sync stamp, amount.
- **Ranked bar** — magnitude in a single hue with share, count and a neutral period delta. There is no donut in this system. A monthly target is the same bar, as long as the target; once more was spent it is as long as that, cut where the target was, and the rest of it is ink. Going over is said in words, not in red: what to do about it, if anything, is the household's to say.
- **Stamp / Status lamp** — the state vocabulary; both always pair colour with a word.
- **Empty state** — draws the *structure* of what will fill it as dashed rules and outlines. It never uses shimmer skeletons, which mean "loading", not "empty".

## Do's and Don'ts

**Do** open a task on the thing the user came to do — for entry, that is a figure, not a page.
**Do** give every state a name, an icon and a fill, so colour is never the only carrier.
**Do** keep figures tabular and right-aligned in any column that is read down.
**Do** let the page ground carry leftover space; a bordered panel stretched past its content reads as a list that failed to load.
**Do** re-ink for dark rather than inverting; sample the result rather than trusting the token name.

**Don't** build a page as a grid of equal cards, or a summary as a row of stat tiles. That is the arrangement this system exists to refuse.
**Don't** use red for anything the household does not have to act on.
**Don't** put a kicker or eyebrow above a heading.
**Don't** use a shimmer skeleton as an empty state, or a sparkline/progress ring as a stand-in for content.
**Don't** animate layout properties; motion conveys state in 120–240ms or it does not happen.
**Don't** label the same thing twice on one screen.
**Don't** reach for a modal where an inline or progressive alternative works.
