# Skyline Scout: design system

Source: FRONTEND_FINAL_PROMPT.md sections 2 to 6. Tokens live in `web/src/lib/palette.ts` (colour) and
`web/src/styles/global.css` (shape, type, space, motion). The style tile at `web/src/styletile/` is the working
reference. Evidence for the values below: `npm run contrast` (web/) and the browser checks in
`scratch/design/style-tile-report.json`.

## 1. Direction

Tactical Broadcast: a pre-match briefing board with the typography and contrast of an esports broadcast graphic.
Gamer in feel, professional in substance. The look is original. It evokes the genre (condensed caps, restraint,
hard edges, one signal colour) and copies none of Riot's assets.

Avoid these defaults, which read as "gamer slop" and are treated as bugs:

- Orbitron, Rajdhani, Exo, Audiowide, Press Start, Bebas Neue or Barlow Condensed chosen by reflex.
- Purple or blue-to-violet gradients, gradient text, glow on everything, chromatic glitch on headings.
- Scanlines across the page, hexagon wallpaper, particles, floating blobs, decorative HUD clutter.
- HUD numbers not bound to data. Every number on screen comes from the aggregate JSON.
- Screen shake, autoplay sound, strobing above 3 flashes per second.
- Soft shadows, blur, pills, rounded cards, nested cards, eyebrow labels with numbering by reflex.

## 2. Typography

| Role | Face | Licence | Source |
|---|---|---|---|
| Display | Big Shoulders Display 900, all caps, line-height 0.92 | SIL OFL 1.1 | `@fontsource/big-shoulders-display`, Latin subset |
| Text | Schibsted Grotesk 400 and 600 | SIL OFL 1.1 | `@fontsource/schibsted-grotesk`, Latin subset |
| Data and labels | JetBrains Mono 400 and 700, tabular numerals, slashed zero | SIL OFL 1.1 | `@fontsource/jetbrains-mono`, Latin subset |
| Comparison only | Archivo variable, width 62 | SIL OFL 1.1 | `@fontsource-variable/archivo` |

Decision: **Big Shoulders Display 900**. Both candidates were rendered side by side on the style tile, with the same
real string ("88 / 141 rounds"). Archivo at width 62 is close and is the fallback. Big Shoulders is more condensed
at display size, which gives the scoreboard numerals more contrast with the text beside them. That judgment comes
from one render and is not checked at small sizes. The design review gate (step 5) decides it with screenshots at
390, 768, 1280 and 1920 px. Archivo stays in the bundle only until that gate passes.

Scale, from `global.css`:

| Token | Value | Use |
|---|---|---|
| `--fs-micro` | 0.75 rem (12 px) | Mono labels, captions, swatch metadata |
| `--fs-small` | 0.8125 rem | Notes, footnotes |
| `--fs-body` | 1.0625 rem (17 px), line-height 1.6 | Running text, 68ch maximum |
| `--fs-lead` | clamp 1.125 to 1.375 rem | Lede |
| `--fs-h3` | 1.5 rem | Share figure, panel subheads |
| `--fs-h2` | clamp 2 to 2.75 rem | Panel titles |
| `--fs-display` | clamp 3.25 to 7.5 rem | Headline |
| `--fs-numeral` | clamp 4.5 to 8 rem | Scoreboard numeral ("88") |

Numbers in mono use `font-variant-numeric: tabular-nums slashed-zero`.

## 3. Colour

Palette values are OKLCH, defined once in `palette.ts`. The CSS custom properties are generated from that file.

| Token | OKLCH | sRGB hex | Role | Contrast on ink-950 |
|---|---|---|---|---|
| `ink-950` | oklch(0.14 0.02 258) | #050911 | Page background | (surface) |
| `ink-900` | oklch(0.18 0.022 258) | #0b121b | Panel background | (surface) |
| `ink-800` | oklch(0.23 0.025 258) | #161d29 | Raised tone, table header | (surface) |
| `ink-700` | oklch(0.30 0.025 258) | #262e3a | Walkable silhouette fill | (surface) |
| `rule` | oklch(0.42 0.02 258 / 0.55) | #464e58 at 55% | Hairlines and panel frame | decorative |
| `bone-100` | oklch(0.955 0.014 92) | #f3f0e6 | Primary text | 17.47:1, AAA |
| `bone-400` | oklch(0.72 0.015 92) | #a8a49a | Secondary text, labels | 8.03:1, AAA |
| `signal` | oklch(0.67 0.205 38) | #f8591f | Opponent, threat, the one hot accent | 6.10:1, AA |
| `sky` | oklch(0.80 0.11 235) | #71c9fa | Self-scout (Cloud9), sky palette | 10.86:1, AAA |
| `caution` | oklch(0.83 0.15 90) | #edc23e | Low-sample warning, flagged data | 11.75:1, AAA |

Contrast on ink-900 (the panel surface) is also at or above AA for every text role: bone-100 16.51:1, bone-400
7.59:1, signal 5.76:1, sky 10.26:1, caution 11.10:1.

Rules:

- One hot accent (`signal`) and one team colour (`sky`). Opponent views are ink and signal. Self-scout views are ink
  and sky, so the mode is clear at a glance.
- No purple, no gradient text, no glow.
- The Riot check is part of `npm run contrast`. No palette colour matches #ff4655, #ece8e1 or #0f1923.
  `bone-100` is #f3f0e6, not the Riot off-white. `signal` is #f8591f, an orange-vermilion, not #ff4655.
- Colour is never the only signal. Flags use a hatch pattern and a text label as well (hatch is a step 2 component).

Heatmap ramps (in `palette.ts`, separate from brand accents):

- Ember (opponent): transparent at 0, then the stops from FRONTEND section 5.2, evenly spaced.
- Glacier (self-scout): transparent, deep blue, sky, near-white. Proposed values, tuned in step 2.
- Colour-blind alternative (cividis-like, blue to yellow): not yet built. Step 2.

Every heatmap legend shows the real count range, for example "0" to "73 casts per cell".

## 4. Shape, depth and texture

- Radius: 2 px everywhere. No pills.
- One panel style. A 1 px rule frame and a 12 px notch cut at the top-right corner, using `clip-path`. Nothing else.
- Depth comes from rules and rings, not blur. No box shadows. The one exception is modal dialogs (step 2).
- Active panel: corner brackets in `signal`, 2 px thick, 16 px long, placed just outside the top-left and
  bottom-right corners. Brackets mark the view in focus, and they are the only extra mark.
- Focus: 2 px outline with a 3 px offset, using `:focus-visible`.
- Grain: an SVG noise layer at 3.5 percent opacity on the page. It stays under 4 percent and never sits on text.

## 5. Heatmap rules

The data forces these rules. They are not style choices.

- Grids are binned on 24 by 24 cells. Row 0 is the bottom of the map (v near 0). The silhouette is on the 128 grid
  from the pipeline, drawn with the same convention. On FlyQuest Red's cast grids, 87 percent of cast weight falls
  inside the walkable silhouette under this convention. The flipped convention gives 56 percent.
- Scale: square root of count over the hottest cell. Cast counts are very skewed. For Viper placeable on Haven,
  109 casts fall in 21 cells, and the hottest cell holds 73. A linear scale leaves almost every other cell dark. The
  legend states the scale.
- The hottest cell carries its count as a label, so the top value reads without the legend.
- Cast position is the primary view. Landing estimates are secondary and must carry an ESTIMATE tag. Cell mode is the
  default. A smooth (bilinear) mode is planned for step 6 and is labelled cosmetic.
- Sites: `SITE 1` to `SITE n` in plant-count order, drawn as corner brackets. No A/B/C letters until a human verifies
  the mapping (open question 13).
- Orientation footnote on every map: "Orientation: data axes, not checked against the in-game minimap."
- Canvas text equivalent: each canvas has an `aria-label` that states its key figure.

## 6. Evidence meter

The meter appears on every statistic. It shows, in order:

1. The count and the denominator as the scoreboard numeral and a smaller "/ n" ("88 / 141"), with the unit in words
   ("rounds with at least one Viper placeable cast").
2. The share as a percentage, and the 95 percent Wilson interval as "95% CI 54-70%".
3. A 0 to 100 percent axis. The bar is the interval and the mark is the observed share.
4. Notes: the low-sample flag (threshold from `index.json`, 8 rounds), the 1 Hz share for the team, and the
   on-load consistency check (grid total equals row casts; round denominator equals row).

Still to build in step 2: the hatched segment for 1 Hz share, the low-sample state (hatched, caution colour), and the
ESTIMATE tag.

## 7. Glyphs

Original geometry, 24 px grid, 1.5 px stroke, square caps, `currentColor`. Nine glyphs, drawn in `Glyphs.tsx`:
trap (triangle with tick), sensor (ring with three ticks), wall (double line), smoke (dotted circle, zero-length
dashes), flash (eight-point burst), recon (reticle ring with centre square), turret (square with barrel), Operator
(long scope with a centre ring), semi-placeable (dashed trap triangle). Glyphs are filter icons, map markers and
legend items. No emoji, no agent art, no ability icons.

## 8. Layout

- 12-column grid, `minmax(0, 1fr)` tracks. Intentional asymmetry (7 and 5 columns). Hairline dividers, no card boxes.
- Breakpoint at 900 px: columns collapse to one.
- Verified for this step at 390 and 1280 px: no horizontal overflow, and the same numbers appear at both widths. Step 4
  adds 768 and 1920.
- Text left-aligned. Line length at most 68ch for running text.

## 9. Motion

Tokens only in step 1. No motion is built yet.

- Eases: `snap` = cubic-bezier(0.2, 0, 0, 1) (fast in, hard stop); `wipe` = cubic-bezier(0.7, 0, 0.2, 1).
- Durations: tick 120 ms, quick 220 ms, base 420 ms, slow 900 ms, hero 1200 ms. Stagger 30 and 60 ms.
- No bounce, no elastic, no scale pop, no fade-up on everything. Animate transform, opacity and clip-path only.
- Reduced motion: the `prefers-reduced-motion` rule in `global.css` already shortens durations to 0.01 ms. Every
  animation in step 7 gets an explicit reduced-motion branch that shows the final state.
- Lenis and GSAP are not installed in this step. Lenis is off on `/app/*`.

## 10. Components and states (spec for step 2)

Every component documents default, hover, focus-visible, active, disabled, loading, empty, error, low-sample and
flagged. Components: AppShell, TopBar, RailNav, TargetTable, MapSwitcher, SideToggle, FilterDrawer, GlyphChip,
TimeScrubber, HeatmapCanvas, SiteBrackets, ZoneOverlay, EvidenceMeter, SampleBadge, HzFlag, EstimateTag,
IntelPanel, InsightRow, OperatorReticle, HandoffFlow, CoverageStrip, ShortcutOverlay, Toast, EmptyState,
ErrorState, Skeleton (panel-shaped, not a spinner).

The style tile already covers: Panel (default and active), EvidenceMeter (default), Heatmap (cell mode),
Glyph (all nine), and the loading and error states as panel messages.

## 11. Anti-slop checks

Run in step 2 and step 9 (see FRONTEND_FINAL_PROMPT section 12). Step 1 checks, with results recorded in the
checklist:

- Banned phrases and emoji are searched in `web/src` (see checklist section 13 for the output).
- No font other than the three families above, and no Inter, Roboto or system-only display face.
- No gradient text, no box-shadow, no purple value in the palette.
- Impeccable detector: not run yet. It is a step 2 gate, so the install step is not taken without reading it first.

## 12. Known gaps in step 1

- Only 390 and 1280 px are checked. 768 and 1920 come in step 4.
- Hover, focus-visible and the other component states are not built yet.
- The colour-blind ramp is not built.
- The 1 Hz flag is team-level only, because the aggregate has no per-map 1 Hz counts. A hatched per-map flag needs
  a pipeline change (a new open question for the human, see the checklist).
- No motion is built, so motion claims are not verified.

## 13. Status at the end of front-end phase 3

Built and verified (evidence in docs/design/rubric.md and checklist section 13):

- Routes: landing (boot, pinned round replay, operator reticle, evidence, mirror, schematic), scout select, utility map, operator watch, mirror scout, method, one-page print report, style guide, credits.
- Rate handling: every evidence meter shows the 1 Hz chip and a hatched segment. The Exclude 1 Hz toggle reads the export's excl_1hz subset and recomputes n and the Wilson interval.
- Heatmap: square-root scale by default, linear on request. The legend states the scale, the hottest cell's count, the concentration (for example 74 of 489 casts in one cell) and the bin size in metres. Smoothed display changes the rendering only.
- Hatch layer: optional, off by default, shows the 1 Hz share of each cell.

Not built, and why:

- Counter-play plates and the insight list: they depend on Phase 4 content, which does not exist yet.
- Sound: stretch goal, default off.
- Colour-blind ramp: pending.
- Lighthouse gates: not run.
