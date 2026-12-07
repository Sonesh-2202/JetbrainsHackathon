// Hash router. Route state (team, map, side, filters, toggles) lives in the URL, so views can be
// shared and the keyboard can change them. Example: #/app/79/lotus/utility?side=defender&excl1hz=1
import { useSyncExternalStore } from "react";

export interface Route {
  path: string[];
  query: URLSearchParams;
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, "") || "/";
  const [pathPart, queryPart = ""] = raw.split("?");
  return {
    path: pathPart
      .split("/")
      .filter(Boolean)
      .map((p) => decodeURIComponent(p)),
    query: new URLSearchParams(queryPart),
  };
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const snapshot = (): string => window.location.hash;

/** The current route. Re-renders when the hash changes. */
export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, snapshot, () => "");
  return parseHash(hash);
}

/** Changes the query string of the current path. A null value removes the key. */
export function setQuery(updates: Record<string, string | null>): void {
  const { path, query } = parseHash(window.location.hash);
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) {
      query.delete(key);
    } else {
      query.set(key, value);
    }
  }
  const qs = query.toString();
  window.location.hash = `/${path.map(encodeURIComponent).join("/")}${qs ? `?${qs}` : ""}`;
}

/** Goes to a path, with an optional query string. */
export function navigate(path: string): void {
  window.location.hash = path;
}
