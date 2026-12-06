import type { ReactNode } from "react";
import styles from "./EvidenceMeter.module.css";

interface EvidenceMeterProps {
  /** What is counted, in plain words. */
  label: string;
  /** Rounds (or other units) with the pattern. */
  count: number;
  /** Denominator: complete rounds the pattern could have happened in. */
  of: number;
  /** Unit word shown under the numeral, e.g. "rounds with at least one cast". */
  unit: string;
  share: number;
  /** 95% Wilson interval as [low, high], both 0..1. */
  wilson: readonly [number, number];
  lowSampleBelow: number;
  notes: ReactNode[];
}

const pct = (x: number): number => Math.round(x * 100);

/** "14 / 18 rounds, 78 percent, 95 percent interval". Every statistic shows its denominator. */
export function EvidenceMeter({ label, count, of, unit, share, wilson, lowSampleBelow, notes }: EvidenceMeterProps) {
  const [lo, hi] = wilson;
  const sharePct = pct(share);
  const loPct = pct(lo);
  const hiPct = pct(hi);
  const lowSample = of < lowSampleBelow;
  return (
    <div className={styles.meter}>
      <p className="label">{label}</p>
      <p className={styles.numeral}>
        <span className={`display ${styles.count}`}>{count}</span>
        <span className={`${styles.of} mono`}> / {of}</span>
      </p>
      <p className={styles.unit}>{unit}</p>

      <div className={styles.stat}>
        <span className={`${styles.share} mono`}>{sharePct}%</span>
        <span className={`${styles.ci} mono`}>
          95% CI {loPct}–{hiPct}%
        </span>
      </div>

      <div
        className={styles.axis}
        role="img"
        aria-label={`${sharePct} percent. 95 percent interval ${loPct} to ${hiPct} percent.`}
      >
        <div className={styles.track} />
        <div className={styles.interval} style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />
        <div className={styles.point} style={{ left: `${share * 100}%` }} />
        <div className={`${styles.ticks} mono`} aria-hidden="true">
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </div>
      </div>

      <ul className={`${styles.notes} mono`}>
        <li>
          Low-sample flag below {lowSampleBelow} rounds: {lowSample ? "shown" : "not triggered"} (n = {of}).
        </li>
        {notes.map((note, i) => (
          <li key={i}>{note}</li>
        ))}
      </ul>
    </div>
  );
}
