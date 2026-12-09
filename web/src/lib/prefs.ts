// Persistent coach display preferences (colour-blind ramp and 1 Hz filter).
// URL query params always override stored prefs when explicitly set.

const CB_KEY = "skyline-cb";
const EXCL_KEY = "skyline-excl1hz";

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
