// Cached loaders. Each file is fetched once per page load. Failures are cached too, so a missing
// build shows the same message everywhere until the page is reloaded after `npm run data:sync`.
import { fetchJson, type IndexFile, type LandingFile, type MapGeo, type MapsFile, type TeamFile, type ValidationFile } from "./data";

const cache = new Map<string, Promise<unknown>>();

function once<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit) {
    return hit as Promise<T>;
  }
  const pending = load();
  cache.set(key, pending);
  return pending;
}

export const loadIndex = (): Promise<IndexFile> => once("index", () => fetchJson<IndexFile>("index.json"));
export const loadMaps = (): Promise<MapsFile> => once("maps", () => fetchJson<MapsFile>("maps.json"));
export const loadMapsMeta = (): Promise<MapsFile> => once("maps_meta", () => fetchJson<MapsFile>("maps_meta.json"));
export const loadMapGeo = (map: string): Promise<MapGeo> => once(`map:${map}`, () => fetchJson<MapGeo>(`maps/${map}.json`));
export const loadLanding = (): Promise<LandingFile> => once("landing", () => fetchJson<LandingFile>("landing.json"));
export const loadTeam = (id: string): Promise<TeamFile> =>
  once(`team:${id}`, () => fetchJson<TeamFile>(`teams/${id}.json`));
export const loadValidation = (): Promise<ValidationFile> =>
  once("validation", () => fetchJson<ValidationFile>("validation_sampling.json"));
