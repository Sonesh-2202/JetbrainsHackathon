import { rampAt, rgbaCss } from "../lib/color";
import { EMBER_RAMP, GLACIER_RAMP } from "../lib/palette";
import { fmtInt } from "../lib/format";
import type { Scale } from "./Heatmap";
import styles from "./ScaleLegend.module.css";

interface ScaleLegendProps {
  scale: Scale;
  hottest: number;
  total: number;
  cellsUsed: number;
  bin: { width: number; height: number };
  variant?: "ember" | "glacier";
}

/** Legend with the scale name, the hottest cell's real count, and the bin size in metres. */
export function ScaleLegend({ scale, hottest, total, cellsUsed, bin, variant = "ember" }: ScaleLegendProps) {
  const ramp = variant === "glacier" ? GLACIER_RAMP : EMBER_RAMP;
  const stops = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => rgbaCss(rampAt(ramp, scale === "sqrt" ? Math.sqrt(t) : t)));
  const scaleName = scale === "sqrt" ? "square-root scale" : "linear scale";
  return (
    <div className={styles.legend}>
      <div className={styles.row}>
        <span className="mono">0</span>
        <div className={styles.bar} style={{ background: `linear-gradient(to right, ${stops.join(", ")})` }} aria-hidden="true" />
        <span className="mono">{fmtInt(hottest)} casts in the hottest cell</span>
      </div>
      <p className={`mono ${styles.caption}`}>
        {scaleName}. {fmtInt(total)} casts across {cellsUsed} of 576 cells. Bin: {bin.width.toFixed(1)} x{" "}
        {bin.height.toFixed(1)} m (24 x 24 grid).
      </p>
    </div>
  );
}
