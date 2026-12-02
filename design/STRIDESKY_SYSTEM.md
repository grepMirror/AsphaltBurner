# AsphaltBurner — StrideSky light system (feat/new-design)

Active design system for the redesign trial. See also `CURRENT_DESIGN_SYSTEM.md` for the archived dark UI on `old_design`.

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

## Training session tags

Color-code runs on white surfaces via `TAG_PALETTE` in `src/components/PlanSession.tsx` (`chart` / `badge` / `text`).

| Tag | Chart | Badge fill | Text |
|-----|-------|------------|------|
| EF (Breeze Sky) | `#0EA5E9` | `#E0F2FE` | `#0369A1` |
| Threshold (Morning Sun) | `#F59E0B` | `#FEFCE8` | `#92400E` |
| VMA (Runner's Coral) | `#FB7185` | `#FFF1F2` | `#BE123C` |
| Long | `#2DD4BF` | `#CCFBF1` | `#0F766E` |
| Climb | `#A78BFA` | `#F5F3FF` | `#5B21B6` |

Use **text** for labels, **badge** for pills, **chart** for WorkoutStrip bars and left accents. Do not paint EF labels in primary chrome sky alone without the darker `#0369A1` text — badges stay scannable on white.

## Shell

- Desktop: fixed left sidebar (226px) + sticky thin top bar
- Mobile: brand in top bar + bottom tabs
- Wordmark: `asphalt` + bold `burner` + existing flame/shoe icon in sky gradient mark

## In scope pages

- Calendar home (split + right rail)
- Profile modal (+ connectors / import inside)
- Planner (desktop + mobile)

## Motion

- Modal `arrive` (0.2s ease-out)
- Calendar month slide (kept)
- Button transitions ~180ms
- `prefers-reduced-motion` disables animations
