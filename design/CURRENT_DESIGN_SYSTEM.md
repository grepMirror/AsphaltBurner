# AsphaltBurner — current design system (as shipped)

Reference dump of the UI before redesign. Source of truth in code: `src/index.css`, `src/components/layout.ts`, `src/components/chartChrome.ts`, Tailwind utilities in pages/components, `index.html` fonts.

---

## Brand

| Item | Value |
|------|--------|
| Name | AsphaltBurner |
| Mark | `public/icons/icon_asphaltbuner.svg` — flame (Z2→Z5 gradient green→yellow→orange→red) + dark running shoe with white midsole |
| Wordmark | `font-display`, bold, tracking `0.1em`, base → `lg:text-xl` |
| Mark frame | 36×36, `rounded-md`, bg `#0B0D12`, glow `rgba(251,146,60,0.4)` + inset yellow ring |

---

## Typography

| Role | Family | Weights | Notes |
|------|--------|---------|--------|
| Body / UI | **Space Grotesk** | 400, 500, 600 | `body`, calendar, most copy |
| Titles / brand | **Inter Tight** | 500, 600, 700 | Tailwind `font-display`; page titles, subtabs, modal titles |
| Fallback | `ui-sans-serif, sans-serif` | | |

### Scale (common)

| Token / use | Classes / size |
|-------------|----------------|
| Page title | `font-display text-2xl font-semibold tracking-tight` (`TITLE`) |
| Sub-tab | `font-display text-xl font-semibold tracking-tight` (`SUBTAB`) |
| Modal title | `font-display text-lg font-semibold` |
| Body | default / `text-sm` |
| Meta / hint | `text-xs`, `text-[11px]`, sometimes `uppercase tracking-[0.12em–0.16em]` muted |
| Calendar km | 20px / 600 desktop; 12px mobile |
| Mobile nav label | `text-[10px]` |
| Numbers | `tabular-nums` widely |

Google Fonts import:

```
Inter+Tight:wght@500;600;700
Space+Grotesk:wght@400;500;600
```

---

## Color

### Foundations

| Name | Hex | Use |
|------|-----|-----|
| Page void | `#05060a` | `body` base |
| Atmosphere | `rgba(36, 92, 120, 0.38)` | radial at bottom of body |
| Calendar page | `#0b0d12` | `.calendar-page` |
| Ink | `#e7edf5` / `#E8EAF0` | primary text |
| Muted | `#9AA3B5` | secondary labels |
| Soft | `#C5CAD3` | tertiary / planner secondary |
| Danger text | `#E7A3A3` / Tailwind `red-400` | destructive hover, not saved |
| Map bg | `#0b0e14` | Leaflet |

### Surfaces

| Name | Hex | Use |
|------|-----|-----|
| Panel | `#10131A` | calendar board, modal, chip tooltip |
| Raised | `#12161E` | week totals, controls, menus |
| Deep | `#0B0E14` / `#0F1218` | tooltips, nested planner blocks |
| Hover fill | `#1C2231` | button hover |
| Borders | `#1E2330`, `#262C3B`, `#2A3140`, `#3A4150` | panels, controls |
| Glass border | `white/10` | header, cards |
| Card fill | `white/[0.03]` | chart cards |

### Accent (UI chrome)

| Name | Value | Use |
|------|--------|-----|
| Active nav | sky-300 / `#38bdf8` | tabs, LED_SKY glow |
| Sync saving | sky-200 | Drive badge |
| Sync saved | emerald-300 | Drive badge |
| Sync fail | red-400 + 6px dot | Drive badge |
| LED green | `#4ade80` + glow | Activities title accent |
| Primary CTA | bg `#E8EAF0` text `#0B0D12` | Save / open activity |
| Focus ring | `#E8EAF0` outline 2px | calendar cells |

### Intensity & zones (semantic — preserve meaning)

| Band | Color |
|------|--------|
| Easy / Z1 | `#1F6F8B` |
| Z2 | `#5EB0C8` |
| Medium / Z3 | `#FACC15` |
| Z4 | `#FB923C` |
| Hard / Z5 | `#DC2626` |

Intensity cell text: easy/hard → white; medium → `#1A1205`.

### Sports

| Sport | Color |
|-------|--------|
| run | `#38bdf8` |
| swim | `#2dd4bf` |
| ride | `#fbbf24` |
| other | `#94a3b8` |

### Charts (`chartChrome.ts` + pages)

| Series | Color |
|--------|--------|
| Grid | `rgba(255,255,255,0.06)` |
| Tick | `rgba(231,237,245,0.45)` |
| Cursor | `rgba(255,255,255,0.75)` |
| Profile / pace | `#cbd5e1` / `#e2e8f0` |
| Gap / HR | `#38bdf8` / `#7dd3fc` |
| Peak | `#fb7185` |
| Cadence | `#fbbf24` |
| Effort curve | `#e0a045` |
| Pace IQR band | `#075985` |
| Compare dashed | `#a8a29e` |

### Planner session tags

| Tag | Color |
|-----|--------|
| ef | `#7DD3C7` |
| vma | `#F07167` |
| long | `#E8C47C` |
| threshold | `#F0A05A` |
| climb | `#9BB8F0` |
| warmup / recover steps | `#5EB0C8` / `#4A5264` |

### Logo flame stops

`#4ADE80` → `#FACC15` → `#FB923C` → `#EF4444`

---

## Layout

| Token | Value |
|-------|--------|
| `PAGE_BOX` | `mx-auto w-full max-w-[1264px] px-4 sm:px-8` |
| `PAGE_INNER` | `mx-auto w-full max-w-[1200px]` |
| Header height | `h-14` (56px) + safe-area top |
| Mobile bottom nav | `h-14` + safe-area bottom; page `pb-[calc(3.5rem+env(safe-area-inset-bottom))]` |
| Calendar board | padding 22px, radius 22px, gap 14–18px |
| Week grid | `1fr + 300px` totals column; collapses &lt;900px |
| Day cell | min-height 96px desktop / 44px mobile; radius 12 → 9 |
| Modal | max-w-md (or lg if wide); radius 22px; bottom sheet on phone |
| Chip tooltip | width 264px |

Breakpoints used: Tailwind `sm` 640, `md` 768, `lg` 1024; custom calendar `@media (max-width: 900px)` and `600px`.

---

## Radius & elevation

| Use | Treatment |
|-----|-----------|
| Soft control | `rounded` / `rounded-md` / `rounded-lg` |
| Cards / panels | `rounded-xl` (12) → `rounded-[22px]` large boards |
| Pills / segments / mobile tabs | `rounded-full` |
| Modal phone | `rounded-t-[22px]`; desktop all corners 22 |
| Shadows | `shadow-xl` / `shadow-2xl`; LED `drop-shadow` glows on icons |
| Header | `bg-black/80 backdrop-blur`, border-b `white/10` |

---

## Components (recipes)

### Nav item
- Desktop: `text-sm`, inactive `white/70`, active `sky-300` + 2px bottom bar
- Mobile tab: icon 20 + label 10px, active bar on top

### Segment control
- Track `bg-white/5 p-0.5 rounded-md`
- Active option `bg-white/15 text-white`; idle `text-white/55`

### Sub-tabs (`layout.ts`)
- Phone: pill row `bg-white/[0.04]`, active `bg-white/12` + soft inset border shadow
- Desktop: plain text gaps, no track

### Info chip
- Pill border; done = filled tint `color + 26` hex alpha; planned = outline
- Checkmark or empty dot

### Modal
- Scrim `bg-black/70`
- Panel `#10131A` border `#1E2330`
- Close 40px hit on phone / 32 desktop

### Chart card
- `rounded-xl border border-white/10 bg-white/[0.03] p-3|p-4`
- Hover `border-white/30`

### Primary button (planner)
- Full width `rounded-2xl bg-[#E8EAF0] py-3 text-sm font-semibold text-[#0B0D12]`

### Secondary / ghost
- Muted text, hover toward white or danger

---

## Motion

| Name | Behavior |
|------|----------|
| `cal-slide-next` | fade + translateX(28px) 0.22s ease-out |
| `cal-slide-prev` | opposite |
| Reduced motion | animations off |
| Hovers | brightness 1.08 on day cells; bg transitions 0.15s |

---

## Iconography

- Inline stroke SVG (1.5–1.8), round caps
- Sport glyphs: PNG masks (`run.png`, `swim.png`, `ride.png`, `other.png`) colored via `bg-current` + CSS mask
- Brand SVG as `<img>` in header mark

---

## Accessibility / mobile rules already in place

- Escape + backdrop click closes modals
- `aria-current`, `aria-pressed`, dialog labelling
- Coarse pointer: inputs forced `font-size: 16px` (iOS zoom)
- Focus-visible outlines on calendar controls
- Long-press chips avoid native callout (`-webkit-touch-callout: none`)

---

## File map

```
index.html                 fonts, theme-color #000000
src/index.css              body, leaflet, calendar layout/animation
src/components/layout.ts   PAGE_*, TITLE, SUBTAB*, LED_*
src/components/chartChrome.ts  TICK, GRID, CURSOR, SERIES
src/components/Modal.tsx
src/components/Segment.tsx
src/components/InfoChips.tsx
src/lib/format.ts          SPORT_COLOR
src/lib/intensity.ts       INTENSITY_COLOR, cell styles
src/lib/load.ts            ZONE_BANDS
src/components/PlanSession.tsx  TAG_COLOR
src/App.tsx                shell, nav, Drive badge, Mark
tailwind.config.js         fontFamily sans + display
```
