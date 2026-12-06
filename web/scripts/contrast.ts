// Contrast evidence for DESIGN.md. Run with: npm run contrast (Node 26 strips TypeScript types).
// Exits with code 1 if a text-role colour fails WCAG AA (4.5:1) on the ink surfaces it sits on,
// or if any palette colour matches a Riot brand hex value named in the brief.
import { contrastRatio, cssOklch, oklchToRgba, toHex } from "../src/lib/color.ts";
import { palette, type PaletteName } from "../src/lib/palette.ts";

const RIOT_HEX_BLOCKLIST = ["#ff4655", "#ece8e1", "#0f1923"];
const TEXT_ROLES: PaletteName[] = ["bone-100", "bone-400", "signal", "sky", "caution"];
const SURFACES: PaletteName[] = ["ink-950", "ink-900"];

let failed = false;

console.log("Palette (OKLCH to sRGB hex)");
for (const name of Object.keys(palette) as PaletteName[]) {
  const c = palette[name];
  const rgba = oklchToRgba(c);
  const blocked = RIOT_HEX_BLOCKLIST.includes(toHex(rgba));
  if (blocked) {
    failed = true;
  }
  const flags = [rgba.outOfGamut ? "out of sRGB, clamped" : "", blocked ? "MATCHES RIOT HEX" : ""]
    .filter(Boolean)
    .join("; ");
  console.log(`  ${name.padEnd(10)} ${cssOklch(c).padEnd(34)} ${toHex(rgba)} ${flags}`);
}

console.log("\nText roles on ink surfaces (WCAG 2 contrast ratio)");
console.log(`  ${"role".padEnd(10)} ${SURFACES.map((s) => s.padEnd(14)).join("")}`);
for (const role of TEXT_ROLES) {
  const fg = oklchToRgba(palette[role]);
  const cells = SURFACES.map((surface) => {
    const ratio = contrastRatio(fg, oklchToRgba(palette[surface]));
    const pass = ratio >= 4.5;
    if (!pass) {
      failed = true;
    }
    return `${ratio.toFixed(2)}:1 ${pass ? "AA" : "FAIL"}`.padEnd(14);
  });
  console.log(`  ${role.padEnd(10)} ${cells.join("")}`);
}

const signalOnInk = contrastRatio(oklchToRgba(palette.signal), oklchToRgba(palette["ink-950"]));
console.log(`\nSignal (ink-950 text on signal fill, for a primary control): ${contrastRatio(oklchToRgba(palette["ink-950"]), oklchToRgba(palette.signal)).toFixed(2)}:1`);
console.log(`Signal on ink-950 as a graphic: ${signalOnInk.toFixed(2)}:1 (WCAG non-text needs 3:1)`);

if (failed) {
  console.error("\nFAILED: a text role is below 4.5:1, or a colour matches a Riot hex.");
  process.exitCode = 1;
} else {
  console.log("\nOK: all text roles pass AA on ink surfaces; no Riot hex matches.");
}
