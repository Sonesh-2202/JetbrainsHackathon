// Single source of colour values. CSS custom properties are generated from `palette`
// (see src/styles/tokens.ts). Values are the starting point from FRONTEND_FINAL_PROMPT.md
// section 5.2, tuned in the style tile. Contrast evidence: `npm run contrast` in web/.
//
// Type-only import, so this file has no runtime imports and scripts/contrast.ts can load it.
import type { Oklch, RampStop } from './color';

export const palette = {
  "ink-950": { L: 0.14, C: 0.02, h: 258 },
  "ink-900": { L: 0.18, C: 0.022, h: 258 },
  "ink-800": { L: 0.23, C: 0.025, h: 258 },
  "ink-700": { L: 0.3, C: 0.025, h: 258 },
  rule: { L: 0.42, C: 0.02, h: 258, alpha: 0.55 },
  "bone-100": { L: 0.955, C: 0.014, h: 92 },
  "bone-400": { L: 0.72, C: 0.015, h: 92 },
  signal: { L: 0.67, C: 0.205, h: 38 },
  sky: { L: 0.8, C: 0.11, h: 235 },
  caution: { L: 0.83, C: 0.15, h: 90 },
} as const satisfies Record<string, Oklch>;

export type PaletteName = keyof typeof palette;

/** Opponent heatmap ramp (ember). Transparent at 0, then the stops from section 5.2. */
export const EMBER_RAMP: readonly RampStop[] = [
  { t: 0, color: { L: 0.32, C: 0.09, h: 25, alpha: 0 } },
  { t: 0.2, color: { L: 0.32, C: 0.09, h: 25 } },
  { t: 0.4, color: { L: 0.52, C: 0.17, h: 32 } },
  { t: 0.6, color: { L: 0.7, C: 0.19, h: 48 } },
  { t: 0.8, color: { L: 0.85, C: 0.15, h: 80 } },
  { t: 1, color: { L: 0.97, C: 0.05, h: 100 } },
];

/** Self-scout heatmap ramp (glacier). Proposed values, to be tuned by eye in step 2. */
export const GLACIER_RAMP: readonly RampStop[] = [
  { t: 0, color: { L: 0.3, C: 0.09, h: 258, alpha: 0 } },
  { t: 0.25, color: { L: 0.3, C: 0.09, h: 258 } },
  { t: 0.6, color: { L: 0.8, C: 0.11, h: 235 } },
  { t: 1, color: { L: 0.97, C: 0.02, h: 230 } },
];
