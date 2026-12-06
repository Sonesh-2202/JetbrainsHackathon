import type { ReactNode } from "react";
import styles from "./Panel.module.css";

interface PanelProps {
  children: ReactNode;
  /** The selected panel gets corner brackets. Use for the view the user is looking at. */
  active?: boolean;
  className?: string;
  labelledBy?: string;
}

/** The one panel style: 1px rule, 12px notch top-right, no shadow, 2px radius. */
export function Panel({ children, active = false, className, labelledBy }: PanelProps) {
  const classes = [styles.panel, active ? styles.active : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <section className={classes} aria-labelledby={labelledBy}>
      <div className={styles.frame}>
        <div className={styles.inner}>{children}</div>
      </div>
      {active ? (
        <>
          <span className={styles.bracketTopLeft} aria-hidden="true" />
          <span className={styles.bracketBottomRight} aria-hidden="true" />
        </>
      ) : null}
    </section>
  );
}
