/**
 * OKLCH to sRGB conversion and WCAG 2 contrast ratios.
 *
 * Pure functions with no imports, so the same file runs in the app (Vite) and in
 * scripts/contrast.ts (Node type stripping).
 */

export interface Oklch {
  readonly L: number;
  readonly C: number;
  readonly h: number;
  readonly alpha?: number;
}

export interface Rgba {
  /** Gamma-encoded sRGB channels, clamped to 0..1. */
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly alpha: number;
  /** Linear-light channels, clamped to 0..1. Used for luminance. */
  readonly lin: readonly [number, number, number];
  /** True when the colour lies outside the sRGB gamut before clamping. */
  readonly outOfGamut: boolean;
}

export interface RampStop {
  readonly t: number;
  readonly color: Oklch;
}

interface Oklab {
  readonly L: number;
  readonly a: number;
  readonly b: number;
  readonly alpha: number;
}

const DEG = Math.PI / 180;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const lerp = (x: number, y: number, u: number): number => x + (y - x) * u;

function toOklab(c: Oklch): Oklab {
  return {
    L: c.L,
    a: c.C * Math.cos(c.h * DEG),
    b: c.C * Math.sin(c.h * DEG),
    alpha: c.alpha ?? 1,
  };
}

// Oklab to linear sRGB (Björn Ottosson's matrices, as published in the CSS Color 4 spec).
function linearFromOklab(lab: Oklab): [number, number, number] {
  const lp = lab.L + 0.3963377774 * lab.a + 0.2158037573 * lab.b;
  const mp = lab.L - 0.1055613458 * lab.a - 0.0638541728 * lab.b;
  const sp = lab.L - 0.0894841775 * lab.a - 1.291485548 * lab.b;
  const l = lp * lp * lp;
  const m = mp * mp * mp;
  const s = sp * sp * sp;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function encode(x: number): number {
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function fromOklab(lab: Oklab): Rgba {
  const lin = linearFromOklab(lab);
  const outOfGamut = lin.some((v) => v < -1e-6 || v > 1 + 1e-6);
  const linC: [number, number, number] = [clamp01(lin[0]), clamp01(lin[1]), clamp01(lin[2])];
  return {
    r: clamp01(encode(linC[0])),
    g: clamp01(encode(linC[1])),
    b: clamp01(encode(linC[2])),
    alpha: clamp01(lab.alpha),
    lin: linC,
    outOfGamut,
  };
}

export function oklchToRgba(c: Oklch): Rgba {
  return fromOklab(toOklab(c));
}

export function relativeLuminance(c: Rgba): number {
  const [r, g, b] = c.lin;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two colours. Use opaque colours; alpha is ignored. */
export function contrastRatio(x: Rgba, y: Rgba): number {
  const lx = relativeLuminance(x);
  const ly = relativeLuminance(y);
  const hi = Math.max(lx, ly);
  const lo = Math.min(lx, ly);
  return (hi + 0.05) / (lo + 0.05);
}

export function toHex(c: Rgba): string {
  const part = (v: number): string => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${part(c.r)}${part(c.g)}${part(c.b)}`;
}

export function rgbaCss(c: Rgba): string {
  const ch = (v: number): number => Math.round(v * 255);
  return `rgba(${ch(c.r)}, ${ch(c.g)}, ${ch(c.b)}, ${c.alpha.toFixed(3)})`;
}

/** The CSS oklch() string for a colour, for use in custom properties. */
export function cssOklch(c: Oklch): string {
  const alpha = c.alpha !== undefined && c.alpha < 1 ? ` / ${c.alpha}` : "";
  return `oklch(${c.L} ${c.C} ${c.h}${alpha})`;
}

/**
 * Colour at position t (0..1) on a ramp. Stops are blended in Oklab, and alpha is blended
 * linearly, so a ramp can start transparent.
 */
export function rampAt(stops: readonly RampStop[], t: number): Rgba {
  const x = clamp01(t);
  let i = 0;
  while (i < stops.length - 2 && x > stops[i + 1].t) {
    i += 1;
  }
  const s0 = stops[i];
  const s1 = stops[i + 1];
  const span = s1.t - s0.t;
  const u = span > 0 ? clamp01((x - s0.t) / span) : 0;
  const a0 = toOklab(s0.color);
  const a1 = toOklab(s1.color);
  return fromOklab({
    L: lerp(a0.L, a1.L, u),
    a: lerp(a0.a, a1.a, u),
    b: lerp(a0.b, a1.b, u),
    alpha: lerp(a0.alpha, a1.alpha, u),
  });
}
