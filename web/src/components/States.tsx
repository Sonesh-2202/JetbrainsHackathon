import type { ReactNode } from "react";
import styles from "./States.module.css";

/** Panel-shaped placeholder while data loads. No spinner. */
export function Skeleton({ lines = 4, label = "Loading" }: { lines?: number; label?: string }) {
  return (
    <div className={styles.skeleton} role="status" aria-live="polite">
      <p className="label">{label}</p>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className={styles.bar} style={{ width: `${88 - i * 12}%` }} />
      ))}
    </div>
  );
}

/** Empty state with a specific next step. Never "No results". */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={styles.box} role="status">
      <p className="label">{title}</p>
      {children ? <div className={styles.body}>{children}</div> : null}
    </div>
  );
}

export function ErrorState({ title, message }: { title: string; message: string }) {
  return (
    <div className={`${styles.box} ${styles.error}`} role="alert">
      <p className="label">{title}</p>
      <p className={styles.body}>{message}</p>
    </div>
  );
}
