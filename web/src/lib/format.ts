// Number and date formats used across the app. Formats follow the brief: 0:24, 14 / 18, 78%, n = 18.

export const fmtInt = (n: number): string => n.toLocaleString("en-US");

export const pct = (x: number | null | undefined): string => (x === null || x === undefined ? "n/a" : `${Math.round(x * 100)}%`);

/** A 0 to 1 interval as "54-70%". */
export const pctRange = (wilson: readonly [number, number]): string =>
  `${Math.round(wilson[0] * 100)}-${Math.round(wilson[1] * 100)}%`;

/** Seconds as game clock, e.g. 24 becomes "0:24". */
export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export const shortDate = (iso: string): string =>
  new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

export const dateRange = (from: string, to: string): string => `${shortDate(from)} to ${shortDate(to)}`;

const monthYear = (iso: string): string =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** Month and year range for the scout list, e.g. Jan 2025 to Aug 2025. */
export const monthRange = (from: string, to: string): string => `${monthYear(from)} to ${monthYear(to)}`;
