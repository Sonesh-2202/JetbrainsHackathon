import { useEffect, useState, type ReactNode } from "react";
import { tick } from "../lib/sound";
import styles from "./HitMarker.module.css";

interface HitMarkerProps {
  /** Change this value to play the flash once (for example a counter). */
  trigger: number;
  children: ReactNode;
}

/** Four-tick X that flashes for 180 ms when a pin or show-on-map action runs. Reduced motion skips it. */
export function HitMarker({ trigger, children }: HitMarkerProps) {
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (trigger === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }
    setFlash(true);
    tick();
    const t = window.setTimeout(() => setFlash(false), 180);
    return () => window.clearTimeout(t);
  }, [trigger]);
  return (
    <span className={styles.wrap}>
      {children}
      {flash ? (
        <svg className={styles.x} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M5 5 L9 9 M19 5 L15 9 M5 19 L9 15 M19 19 L15 15" />
        </svg>
      ) : null}
    </span>
  );
}
