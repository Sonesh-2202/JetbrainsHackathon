// Heatmap colour ramps. Ember (opponent) and glacier (self-scout) are OKLCH ramps from palette.ts.
// Cividis is a colour-blind-safe blue-to-yellow ramp for the colour-blind option. Its ten stops are
// approximate values from the cividis colour map and are listed here so they can be checked against
// the published table before submission (see docs/design/rubric.md).
import { rampAt, type Rgba } from "./color.ts";
import { EMBER_RAMP, GLACIER_RAMP } from "./palette.ts";

export type RampVariant = "ember" | "glacier" | "cividis";

export const CIVIDIS_HEX = [
  "#00204D",
  "#00336F",
  "#39486B",
  "#575C6D",
  "#707173",
  "#8A8779",
  "#A69D75",
  "#C4B56C",
  "#E4CF5B",
  "#FFEA46",
] as const;

const channel = (hex: string, at: number): number => parseInt(hex.slice(at, at + 2), 16) / 255;

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Colour at position t (0..1) on the chosen ramp. */
export function rampColour(variant: RampVariant, t: number): Rgba {
  if (variant !== "cividis") {
    return rampAt(variant === "glacier" ? GLACIER_RAMP : EMBER_RAMP, t);
  }
  const x = Math.min(1, Math.max(0, t));
  const pos = x * (CIVIDIS_HEX.length - 1);
  const i = Math.min(CIVIDIS_HEX.length - 2, Math.floor(pos));
  const u = pos - i;
  const a = CIVIDIS_HEX[i];
  const b = CIVIDIS_HEX[i + 1];
  const mix = (at: number): number => channel(a, at) * (1 - u) + channel(b, at) * u;
  const r = mix(1);
  const g = mix(3);
  const bl = mix(5);
  return {
    r,
    g,
    b: bl,
    alpha: 1,
    lin: [toLinear(r), toLinear(g), toLinear(bl)],
    outOfGamut: false,
  };
}
