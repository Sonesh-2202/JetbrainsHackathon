import { cssOklch } from "../lib/color";
import { palette } from "../lib/palette";

/** Injects CSS custom properties for every colour in `palette` (e.g., `--ink-950: oklch(...)`). */
export function injectColorTokens(): void {
  const lines = Object.entries(palette).map(([name, c]) => `  --${name}: ${cssOklch(c)};`);
  const style = document.createElement("style");
  style.setAttribute("data-source", "palette.ts");
  style.textContent = `:root {\n${lines.join("\n")}\n}\n`;
  document.head.append(style);
}
