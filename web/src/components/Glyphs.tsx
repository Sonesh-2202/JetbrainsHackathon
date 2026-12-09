// Original glyph set: geometry only, 24 px grid, 1.5 px stroke, square caps. No game icons.
// Dashed variants mark semi-placeable items (section 5.4 of FRONTEND_FINAL_PROMPT.md).
import type { ReactNode } from "react";

export type GlyphName = "trap" | "sensor" | "wall" | "smoke" | "flash" | "recon" | "turret" | "operator" | "semi";

export const GLYPH_LABELS: Record<GlyphName, string> = {
  trap: "Trap",
  sensor: "Sensor",
  wall: "Wall",
  smoke: "Smoke",
  flash: "Flash",
  recon: "Recon",
  turret: "Turret",
  operator: "Operator",
  semi: "Semi-placeable",
};

interface GlyphProps {
  name: GlyphName;
  size?: number;
}

export function Glyph({ name, size = 24 }: GlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      {GLYPH_PATHS[name]}
    </svg>
  );
}

const GLYPH_PATHS: Record<GlyphName, ReactNode> = {
  // Triangle with a tick: a tripwire or placed trap.
  trap: (
    <>
      <path d="M12 3.5 L20.5 19.5 H3.5 Z" />
      <path d="M12 9 V14.5" />
    </>
  ),
  // Ring with three ticks: an alarm or sensor.
  sensor: (
    <>
      <circle cx="12" cy="12" r="6" />
      <path d="M12 4 V2 M18.93 16 L20.66 17 M5.07 16 L3.34 17" />
    </>
  ),
  // Double line: a wall.
  wall: <path d="M2 9 H22 M2 15 H22" />,
  // Dotted circle: smoke. Zero-length dashes with square caps give square dots.
  smoke: <circle cx="12" cy="12" r="8" strokeDasharray="0 3" />,
  // Eight-point burst: a flash.
  flash: (
    <path d="M12 9 V2 M14.12 9.88 L19.07 4.93 M15 12 H22 M14.12 14.12 L19.07 19.07 M12 15 V22 M9.88 14.12 L4.93 19.07 M9 12 H2 M9.88 9.88 L4.93 4.93" />
  ),
  // Reticle ring: recon.
  recon: (
    <>
      <circle cx="12" cy="12" r="7" />
      <path d="M12 1.5 V5.5 M12 18.5 V22.5 M1.5 12 H5.5 M18.5 12 H22.5" />
      <path d="M11.25 11.25 H12.75 V12.75 H11.25 Z" fill="currentColor" />
    </>
  ),
  // Square with barrel: a turret.
  turret: (
    <>
      <path d="M6 8 H15 V16 H6 Z" />
      <path d="M15 12 H22" />
    </>
  ),
  // Long scope: a line with end caps and a centre ring.
  operator: (
    <>
      <path d="M2 12 H22 M4 9 V15 M20 9 V15" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  // Dashed triangle: the trap base, dashed for semi-placeable.
  semi: <path d="M12 3.5 L20.5 19.5 H3.5 Z" strokeDasharray="3 2" />,
};

export const GLYPH_NAMES: GlyphName[] = ["trap", "sensor", "wall", "smoke", "flash", "recon", "turret", "operator", "semi"];

/** Pick the matching geometric glyph for an ability class or specific ability slug. */
export function classToGlyph(cls: string, slug?: string): GlyphName {
  if (slug === "turret") return "turret";
  if (slug === "alarmbot" || slug === "sonic-sensor") return "sensor";
  if (slug === "toxic-screen" || slug === "shear" || slug === "barrier-mesh" || slug === "barrier-orb" || slug === "high-tide") {
    return "wall";
  }
  if (slug === "nanoswarm" || slug === "poison-cloud" || cls === "semi-placeable") return "semi";
  if (cls === "placeable") return "trap";
  if (cls === "recon") return "recon";
  if (cls === "smoke") return "smoke";
  if (cls === "flash") return "flash";
  if (cls === "operator") return "operator";
  return "recon";
}
