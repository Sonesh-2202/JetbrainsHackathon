import { useEffect, useRef } from "react";
import styles from "./Shell.module.css";

const KEYS: [string, string][] = [
  ["1 to 6", "Scout select, utility map, operator watch, mirror scout, method, matchup"],
  ["[ and ]", "Previous and next map (utility and operator views)"],
  ["A and D", "Attack and defense side"],
  ["Space", "Play or pause the time-window replay"],
  ["Z", "Switch between cast position and estimated landing (estimates are labelled)"],
  ["?", "Show or hide this list. Escape closes it."],
];

/** Shortcut list. Focus moves into the dialog and returns to the page when it closes. */
export function ShortcutOverlay({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div className={styles.overlay}>
      <div className={styles.dialog} role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" tabIndex={-1} ref={ref}>
        <p className="label">Keyboard</p>
        <dl className={styles.keys}>
          {KEYS.map(([k, v]) => (
            <div key={k}>
              <dt className="mono">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <button type="button" className={`mono ${styles.close}`} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}
