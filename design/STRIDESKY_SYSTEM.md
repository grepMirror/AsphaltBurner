# AsphaltBurner — StrideSky light system (feat/new-design)

Active design system for the redesign trial. See also `CURRENT_DESIGN_SYSTEM.md` for the archived dark UI on `old_design`.

Reference mock: `C:\Users\mroy0\Downloads\redesign\stridesky_running_design_system.html` (Floating Sky-Pill Subtabs §05).

## Tokens

| Role | Hex |
|------|-----|
| Page (Cloud Canvas) | `#F8FCFF` |
| Card | `#FFFFFF` |
| Subtle (Breeze) | `#F0F9FF` |
| Primary | `#0EA5E9` |
| Primary hover | `#0284C7` |
| Gradient | `#38BDF8` → `#0EA5E9` |
| Ink | `#0F172A` |
| Muted | `#475569` / `#94A3B8` |
| Sky shadow | `rgba(14,165,233,0.16)` |

CSS variables live in `src/index.css` (`:root`). Shared recipes in `src/components/ui.ts` and `src/components/layout.ts`.

## Navigation

- **Sidebar / bottom tabs** = destinations (Calendar, Load, Planner, Profile, Activities)
- **Frosted Sky Glass Rail** (`src/components/SkyPillSubtabs.tsx`) = page views (Plan/Stats, Physiology/Speed)
  - Rail: `bg-white/60 backdrop-blur-xl border-white/95 rounded-2xl shadow-sky-sm p-1.5`
  - Active: white thumb + sky border, `text-sky-700`, `rounded-xl`
  - Idle: `font-medium text-slate-600`, hover `bg-white/50`
  - Text only (no icons); page `h1` dropped — name lives in header crumb + sidebar
  - Shared row: `PAGE_TOOLS` (subtabs left, optional actions right)
  - Idle: `text-slate-600 hover:text-sky-700`
- **Segment** = small filters only (range, metric, zones)

## Training session tags

Color-code runs on white surfaces via `TAG_PALETTE` in `src/components/PlanSession.tsx` (`chart` / `badge` / `text`).

| Tag | Chart | Badge fill | Text |
|-----|-------|------------|------|
| EF (Breeze Sky) | `#0EA5E9` | `#E0F2FE` | `#0369A1` |
| Threshold (Morning Sun) | `#F59E0B` | `#FEFCE8` | `#92400E` |
| VMA (Runner's Coral) | `#FB7185` | `#FFF1F2` | `#BE123C` |
| Long | `#2DD4BF` | `#CCFBF1` | `#0F766E` |
| Climb | `#A78BFA` | `#F5F3FF` | `#5B21B6` |

Use **text** for labels, **badge** for pills, **chart** for WorkoutStrip bars and left accents.

## Stacked bar chrome

Visual language from TanStack/shadcn stacked bars, kept on **Recharts** via `chartChrome.ts` + `BaseChart`:

- Horizontal grid, dashed `4 4`, soft sky stroke
- Top stack cap radius `6`; canvas stroke between stack segments (`STACK_GAP_STROKE`)
- Hover dims sibling bars (`BAR_FADE` 0.3)
- Frosted white tooltips (`bg-white/95 backdrop-blur-md`)

## Profile line charts

Physiology (pace / HR) and Speed (records / efforts) share light series tokens in `chartChrome.ts`:

- Crosshair `CROSSHAIR` (soft sky) — never near-white on Cloud Canvas
- Pace: `LINE_NOW` / `LINE_BEFORE` + soft `BAND_IQR`
- Efforts: visible `CRITICAL_LINE` / `CRITICAL_LABEL`; dots stroke `DOT_STROKE`
- Records: soft mint/rose envelope (`FAST`/`SLOW`), sky Riegel curve, white-ringed dots

## Shell

- Desktop: fixed left sidebar (226px) + sticky thin top bar
- Mobile: brand in top bar + bottom tabs
- Wordmark: `asphalt` + bold `burner` + existing flame/shoe icon in sky gradient mark

## In scope pages

- Calendar home (split + right rail)
- Profile modal (+ connectors / import inside)
- Planner (desktop + mobile)
- Load, Activities, Profile page interiors

## Motion

- Modal `arrive` (0.2s ease-out)
- Calendar month slide (kept)
- Button transitions ~180ms
- `prefers-reduced-motion` disables animations
