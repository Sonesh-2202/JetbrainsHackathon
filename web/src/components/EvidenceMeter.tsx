import type { ReactNode } from "react";
import { pct, pctRange } from "../lib/format";
import { RateChip } from "./Chips";
import styles from "./EvidenceMeter.module.css";

interface EvidenceMeterProps {
  /** What is counted, in plain words. */
  label: string;
  /** Rounds with the pattern, in the current rate mode. */
  count: number;
  /** Denominator: complete rounds this pattern could have happened in. */
  of: number;
  unit: string;
  share: number | null;
  /** 95% Wilson interval, both 0..1. */
  wilson: readonly [number, number];
  lowSampleBelow: number;
  /** Of `count`, rounds whose series is 1 Hz. Zero when 1 Hz data is excluded. */
  oneHz: number;
  /** Whether the 1 Hz data has been excluded with the toggle. */
  excluded: boolean;
  /** Set for landing points and other estimates. Shows the ESTIMATE tag. */
  estimate?: boolean;
  notes?: ReactNode[];
}

/**
 * "88 / 141 rounds, 62 percent, 95 percent interval 54 to 70 percent". Shows the 1 Hz share as a
 * chip and as a hatched segment on every view. Denominators and the low-sample rule are always shown.
 */
export function EvidenceMeter({
  label,
  count,
  of,
  unit,
  share,
  wilson,
  lowSampleBelow,
  oneHz,
  excluded,
  estimate = false,
  notes = [],
}: EvidenceMeterProps) {
  const [lo, hi] = wilson;
  const lowSample = of < lowSampleBelow;
  const solidWidth = of > 0 ? ((count - oneHz) / of) * 100 : 0;
  const hatchWidth = of > 0 ? (oneHz / of) * 100 : 0;
  const shareText = share === null ? "n/a" : pct(share);
  return (
    <div className={styles.meter}>
      <div className={styles.head}>
        <p className="label">{label}</p>
        <div className={styles.tags}>
          {estimate ? <span className={`${styles.estimate} mono`}>ESTIMATE</span> : null}
          <RateChip oneHz={oneHz} of={count} excluded={excluded} />
        </div>
      </div>

      <p className={styles.numeral}>
        <span className={`display ${styles.count}`}>{count}</span>
        <span className={`${styles.of} mono`}> / {of}</span>
      </p>
      <p className={styles.unit}>{unit}</p>

      <div className={styles.stat}>
        <span className={`${styles.share} mono`}>{shareText}</span>
        <span className={`${styles.ci} mono`}>
          95% CI {pctRange(wilson)}
        </span>
      </div>

      <div
        className={styles.axis}
        role="img"
        aria-label={`${shareText}. 95 percent interval ${Math.round(lo * 100)} to ${Math.round(hi * 100)} percent.`}
      >
        <div className={styles.track} />
        <div className={styles.interval} style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%` }} />
        {share === null ? null : <div className={styles.point} style={{ left: `${share * 100}%` }} />}
        <div className={`${styles.ticks} mono`} aria-hidden="true">
          <span>0%</span>
          <span>50%</span>
          <span>100%</span>
        </div>
      </div>

      <div role="img" className={styles.composition} aria-label={`Rounds with the pattern: ${count - oneHz} at 5 Hz or other, ${oneHz} at 1 Hz, of ${of} complete rounds.`}>
        <div className={styles.solid} style={{ width: `${solidWidth}%` }} />
        <div className={styles.hatched} style={{ width: `${hatchWidth}%` }} />
      </div>
      <p className={`${styles.legend} mono`}>
        Bar = {of} complete rounds. Solid = pattern rounds at 5 Hz or other. Hatched = pattern rounds at 1 Hz.
      </p>

      <ul className={`${styles.notes} mono`}>
        {lowSample ? (
          <li className={styles.warn}>
            Low sample: n = {of}, below {lowSampleBelow} rounds. Read this as one example, not a pattern.
          </li>
        ) : (
          <li>
            n = {of}, above the {lowSampleBelow}-round low-sample line.
          </li>
        )}
        {notes.map((note, i) => (
          <li key={i}>{note}</li>
        ))}
      </ul>
    </div>
  );
}
