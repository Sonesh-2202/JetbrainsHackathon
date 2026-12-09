import type { ReactNode } from "react";
import { pct } from "../lib/format";
import { SIDE_LABEL, type WindowKey, WINDOW_LABEL, WINDOWS, type WindowFilter } from "../lib/selectors";
import type { Side } from "../lib/data";
import styles from "./Chips.module.css";

/** Always-visible 1 Hz chip. Shows how many of the rounds come from 1 Hz series. */
export function RateChip({ oneHz, of, excluded }: { oneHz: number; of: number; excluded: boolean }) {
  if (excluded) {
    return <span className={`${styles.chip} ${styles.hatchChip} mono`}>1 Hz excluded</span>;
  }
  const share = of > 0 ? pct(oneHz / of) : "n/a";
  return (
    <span
      className={`${styles.chip} ${styles.hatchChip} mono`}
      title="Pattern rounds whose series is sampled at 1 Hz, out of the pattern rounds shown"
    >
      1 Hz: {oneHz} of {of} pattern rounds ({share})
    </span>
  );
}

interface ToggleProps {
  pressed: boolean;
  onPress: () => void;
  children: ReactNode;
  disabled?: boolean;
  icon?: ReactNode;
}

export function ToggleChip({ pressed, onPress, children, disabled = false, icon }: ToggleProps) {
  return (
    <button
      type="button"
      className={`${styles.toggle} mono`}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onPress}
    >
      {icon ? <span className={styles.icon} aria-hidden="true">{icon}</span> : null}
      {children}
    </button>
  );
}

export function SideToggle({ side, onChange }: { side: Side; onChange: (s: Side) => void }) {
  return (
    <div className={styles.segmented} role="group" aria-label="Side">
      {(["attacker", "defender"] as Side[]).map((s) => (
        <button
          key={s}
          type="button"
          className={`${styles.segment} mono`}
          aria-pressed={side === s}
          onClick={() => onChange(s)}
        >
          {SIDE_LABEL[s]}
        </button>
      ))}
    </div>
  );
}

interface WindowScrubberProps {
  value: WindowFilter;
  totals: Record<WindowKey, number>;
  onChange: (w: WindowFilter) => void;
  playing: boolean;
  onTogglePlay: () => void;
}

/** Time-window scrubber. Each step is one window; the replay button steps through them in order. */
export function WindowScrubber({ value, totals, onChange, playing, onTogglePlay }: WindowScrubberProps) {
  const index = value === "all" ? -1 : WINDOWS.indexOf(value);
  return (
    <div className={styles.scrubber}>
      <div className={styles.scrubRow}>
        <button type="button" className={`${styles.toggle} mono`} aria-pressed={playing} onClick={onTogglePlay}>
          {playing ? "Pause replay" : "Play replay"} (Space)
        </button>
        <button type="button" className={`${styles.toggle} mono`} aria-pressed={value === "all"} onClick={() => onChange("all")}>
          All windows
        </button>
      </div>
      <label className={styles.rangeLabel}>
        <span className="label">Time in round</span>
        <input
          type="range"
          min={0}
          max={WINDOWS.length - 1}
          step={1}
          value={index < 0 ? 0 : index}
          aria-valuetext={value === "all" ? "all windows" : WINDOW_LABEL[WINDOWS[index] as WindowKey]}
          onChange={(e) => onChange(WINDOWS[Number(e.target.value)])}
          className={styles.range}
        />
      </label>
      <ol className={`${styles.ticks} mono`}>
        {WINDOWS.map((w) => (
          <li key={w} aria-current={value === w ? "step" : undefined} className={value === w ? styles.tickOn : undefined}>
            <span>{WINDOW_LABEL[w]}</span>
            <span className={styles.tickCount}>{totals[w]} casts</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
