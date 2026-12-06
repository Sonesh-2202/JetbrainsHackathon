import { cssOklch } from "../lib/color";
import { palette } from "../lib/palette";

/** CSS custom properties for every colour in the palette, e.g. `--ink-950: oklch(...)`. */
export function colorTokensCss(): string {
  const lines = Object.entries(palette).map(([name, c]) => `  --${name}: ${cssOklch(c)};`);
  return `:root {\n${lines.join("\n")}\n}\n`;
}

export function injectColorTokens(): void {
  const style = document.createElement("style");
  style.setAttribute("data-source", "palette.ts");
  style.textContent = colorTokensCss();
  document.head.append(style);
}
