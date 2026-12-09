// Persistent coach display preferences (colour-blind ramp and 1 Hz filter).
// URL query params always override stored prefs when explicitly set.

const CB_KEY = "skyline-cb";
const EXCL_KEY = "skyline-excl1hz";
const TARGET_KEY = "skyline-last-target";
const DEFAULT_TARGET = { team: "52324", map: "haven" };

function hasStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function prefColourBlind(): boolean {
  return hasStorage() && window.localStorage.getItem(CB_KEY) === "1";
}

export function setPrefColourBlind(on: boolean): void {
  if (hasStorage()) {
    window.localStorage.setItem(CB_KEY, on ? "1" : "0");
  }
}

export function prefExcl1Hz(): boolean {
  return hasStorage() && window.localStorage.getItem(EXCL_KEY) === "1";
}

export function setPrefExcl1Hz(on: boolean): void {
  if (hasStorage()) {
    window.localStorage.setItem(EXCL_KEY, on ? "1" : "0");
  }
}

export function resolveBoolPref(param: string | null, stored: boolean): boolean {
  if (param === "1") return true;
  if (param === "0") return false;
  return stored;
}

export function getLastTarget(): { team: string; map: string } {
  if (!hasStorage()) return DEFAULT_TARGET;
  try {
    const raw = window.sessionStorage.getItem(TARGET_KEY);
    if (!raw) return DEFAULT_TARGET;
    const parsed = JSON.parse(raw) as { team?: unknown; map?: unknown };
    if (typeof parsed.team === "string" && parsed.team && typeof parsed.map === "string" && parsed.map) {
      return { team: parsed.team, map: parsed.map };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TARGET;
}

export function setLastTarget(team: string, map: string): void {
  if (!hasStorage() || !team || !map) return;
  try {
    window.sessionStorage.setItem(TARGET_KEY, JSON.stringify({ team, map }));
  } catch {
    // ignore storage errors
  }
}
