# AsphaltBurner — redesign brief

## Product in one line

**AsphaltBurner** is a personal endurance training web app: import runs (and swim/ride), see them on a calendar, track training load and physiology, plan weeks, sync a profile to Google Drive. French-first. Serious athlete tool, not a social feed.

Brand: flame + angled running shoe mark. Name reads as asphalt + burner (road heat / effort). Tagline tone: direct, coaching, metric-literate — not hype.

---

## Why redesign

The current UI feels **flat, gloomy, and dashboard-generic**:

- Near-black `#05060a` canvas with weak atmospheric gradient
- Default “dark SaaS” glass header + sky-300 active nav
- Too many low-contrast `white/10` borders and `white/[0.03]` cards
- Space Grotesk + Inter Tight is fine technically but the overall look lacks energy, place, and brand
- Charts and dense data are readable, but the shell around them feels lifeless

**Goal:** a new visual system that feels alive, athletic, and distinctive — without sacrificing density, numbers, or mobile usability. Keep the product; replace the mood.

---

## What the app must still do (do not drop features)

### Shell
- Sticky top header: brand mark + **AsphaltBurner**, main nav (desktop), Drive sync badge, profile button
- Bottom tab bar on phone (5 tabs); top horizontal nav from `md` up
- Safe-area insets (notch / home indicator)
- Language: French UI strings (English keys in code)

### Pages (5)

| Route | Role |
|-------|------|
| `/` Calendar | Month grid of sessions; day intensity (easy / medium / hard from HR zones); week totals; sport filter; open a day → session detail |
| `/load` Load | Weekly volume / hours / elevation bars stacked by HR zones (3-band or 5-zone); polar/share of time in zones; range selectors |
| `/planner` Planner | Multi-week plan editor: planned sessions (EF, VMA, long, threshold, climb), week tags/blocks, race week, link completed runs, stats pane |
| `/profile` Profile | Physiology: pace-vs-HR cost, HR histogram, speed/records curves; HR method (Karvonen / %max), zone edges, max/rest HR |
| `/activities` Activities | Filterable list + volume chart + map; open full session (map, streams, splits by zone) |

### Cross-cutting
- Import Strava/Garmin zip or live Garmin connector; optional Google Drive backup
- Sports: `run` (primary), `swim`, `ride`, `other`
- HR zones Z1–Z5 (default edges 60/70/80/90 % of max or Karvonen); day intensity from zone time
- Session detail: map (Leaflet), pace/HR/cadence charts, km splits colored by zone
- Modals: centered card on desktop, bottom sheet on phone
- Dense charts (Recharts today): keep clarity of axes, tooltips, legends

---

## Screen inventory (what to redesign)

### 1. App chrome
- Logo lockup, sticky blur header, Drive badge states (`Saved` / `Saving…` / `Not saved`), profile chip
- Desktop nav underline / active color; mobile icon+label tabs with top active bar

### 2. Calendar
- Month title + prev / Today / next control
- Sport multi-select
- Week rows: 7 day cells (km + sport icons + intensity fill) + optional week totals column
- Selected day panel / session list
- Mobile: compressed cells (day + icons row, km below)

### 3. Session detail
- Back link, title, meta chips (distance, duration, pace, HR)
- Map
- Stream charts + split bars by zone color

### 4. Load
- Page title with LED-style accent icon (today sky glow — replace with new accent language)
- Segmented controls: range, metric, 3 vs 5 zones
- Stacked bar chart + zone share visualization
- Empty / loading copy

### 5. Planner
- Sub-tabs (week view / stats) — phone = pill track; desktop = text tabs
- Week list with planned vs done chips, stretchable block tags
- Session editor modal (steps, tags, pace targets)
- Primary CTA today is light-on-dark pill (`bg #E8EAF0` on `#0B0D12`) — redefine primary actions

### 6. Profile / Activities
- Card sections with charts
- Sub-navigation for profile sections
- Activity list rows + filters + map panel

### 7. Connectors / Drive welcome
- Onboarding and import drop zones; status messaging (success / warn / error)

---

## Current visual summary (to escape)

| Token | Current value | Problem |
|-------|---------------|---------|
| Page bg | `#05060a` + weak teal radial | Muddy black, little atmosphere |
| Surface | `#10131A`, `#12161E`, `#0B0E14` | Flat charcoal stack |
| Text | `#E7EDF5` / `#E8EAF0`, muted `#9AA3B5` | OK hierarchy, cold |
| Accent | Tailwind sky (`#38bdf8`, sky-300) | Generic “AI dashboard blue” |
| Brand heat | Flame orange/yellow only in logo | Not carried into UI |
| Radius | 12–22px cards, full pills on mobile | Slightly soft-generic |
| Fonts | Space Grotesk (UI), Inter Tight (titles) | Competent, not memorable enough alone |
| Cards | `border-white/10` + `bg-white/[0.03]` | Invisible structure |

Zone / intensity palette (keep meaning, can refine hues):

- Easy / Z1: `#1F6F8B`
- Z2: `#5EB0C8`
- Medium / Z3: `#FACC15`
- Z4: `#FB923C`
- Hard / Z5: `#DC2626`

Sports: run `#38bdf8`, swim `#2dd4bf`, ride `#fbbf24`, other `#94a3b8`

Planner tags (StrideSky): EF Breeze Sky, Threshold Morning Sun, VMA Runner's Coral; long teal + climb violet extend the set. Use chart/badge/text tones from `TAG_PALETTE`.

Full token dump: `CURRENT_DESIGN_SYSTEM.md` + `tokens.json`.

---

## Redesign direction (creative brief)

**Feel:** early morning road, heat after intervals, stopwatch precision — not crypto dashboard, not purple AI gradient, not cream lifestyle magazine.

**Principles**
1. **Brand first in chrome** — mark + wordmark should feel intentional; pull flame heat (amber / orange / lime) into accents, not only sky blue.
2. **One composition per page** — avoid “dashboard of cards.” Calendar board and charts can be strong surfaces; don’t nest card-in-card.
3. **Atmosphere without mud** — real background treatment (gradient, texture, subtle track/asphalt cue) with readable contrast.
4. **Numbers are the heroes** — tabular nums, clear hierarchy: big km / pace, quiet labels.
5. **Motion with purpose** — month slide already exists; add 2–3 intentional transitions (tab change, modal sheet, chart enter). Respect `prefers-reduced-motion`.
6. **Mobile equal citizen** — bottom nav, 44px targets, 16px inputs, bottom sheets.
7. **Avoid clichés** — no purple-on-white, no terracotta-on-cream broadsheet, no neon glow spam, no emoji decoration.

**Deliverables expected from a redesign AI**
1. New design tokens (color, type, radius, elevation, spacing) as CSS variables or Tailwind theme
2. Component recipes: button, segment, chip, modal/sheet, page title, nav, chart frame, calendar cell
3. Restyled key screens (at least shell + calendar + one chart page + modal)
4. Short rationale (5–10 lines) for the new look vs the old one

**Out of scope unless asked**
- Rewriting training math / import pipelines
- Changing route structure or feature set
- Marketing landing page (app is authenticated/tool-first)

---

## Tech constraints (if implementing in this repo)

- React 18 + Vite + TypeScript + Tailwind 3
- Charts: Recharts; maps: Leaflet
- Layout constants live in `src/components/layout.ts` (`PAGE_BOX` max ~1264px, `TITLE`, subtabs)
- Global CSS: `src/index.css`; calendar-specific classes prefixed `cal-`
- Fonts loaded from Google Fonts in `index.html` — may replace
- PWA icons under `public/icons/`

Prefer updating tokens + shared layout/components first, then page chrome — avoid one-off magic colors scattered in pages.

---

## Copy / tone notes

- UI is French in production (`lang="fr"`); source strings are English keys with FR dictionary
- Coaching clarity over marketing fluff
- Status colors: success green, sync sky, danger red — keep semantic, restyle hues to match new system

---

## Acceptance checks

- [ ] First glance does not look like a generic dark admin template
- [ ] Brand mark/wordmark readable and distinctive in header
- [ ] Calendar month usable on a phone
- [ ] Zone colors still distinguishable (colorblind-ish: don’t rely on red/green alone for the only cue — intensity also has structure)
- [ ] Charts remain legible on dark or light surfaces you choose
- [ ] Primary actions obvious; Drive “Not saved” still alarming
- [ ] Desktop and mobile nav both work
