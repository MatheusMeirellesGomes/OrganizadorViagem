import { distanceKm, normalizePlaces, type Place, type Point } from "./places";

/*
 * OpenStreetMap places through Nominatim (restaurants, and extra attractions
 * for towns with few Wikipedia articles).
 *
 * Usage policy: https://operations.osmfoundation.org/policies/nominatim/
 * - at most 1 request per second (we wait 1.1 s between requests);
 * - only searches the person starts by clicking; never autocomplete;
 * - results are cached for 24 h by catalog-service.ts;
 * - the browser sends the site's Referer, which identifies the app;
 * - the service can be switched off (VITE_NOMINATIM_URL="off") or replaced
 *   by an own/commercial Nominatim-compatible server, as the policy asks for
 *   applications with more traffic.
 */

const env =
  (import.meta as unknown as { env?: Record<string, string | boolean> }).env ||
  {};
const configured =
  typeof env.VITE_NOMINATIM_URL === "string" ? env.VITE_NOMINATIM_URL.trim() : "";
export const nominatimEndpoint =
  configured === "off"
    ? ""
    : /^https:\/\//.test(configured)
      ? configured.replace(/\/+$/, "")
      : "https://nominatim.openstreetmap.org";

/** Search phrases (Nominatim "special phrases") per kind of place. */
export const foodPhrases = ["restaurant", "cafe", "fast food"];
export const attractionPhrases = [
  "attraction",
  "museum",
  "viewpoint",
  "theme park",
  "waterfall",
  "park",
];

export type NominatimItem = {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  category?: string;
  type?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string> | null;
};

/** Turns a Nominatim answer into the element format normalizePlaces reads. */
export function toOsmElements(items: NominatimItem[]) {
  return items.map((item) => {
    const a = item.address ?? {};
    const tags: Record<string, string> = { ...(item.extratags ?? {}) };
    if (item.name) tags.name = item.name;
    if (item.category && item.type) tags[item.category] = item.type;
    const street = a.road ?? a.pedestrian ?? a.footway;
    if (street) tags["addr:street"] = street;
    if (a.house_number) tags["addr:housenumber"] = a.house_number;
    if (a.suburb ?? a.neighbourhood) tags["addr:suburb"] = (a.suburb ?? a.neighbourhood)!;
    const city = a.city ?? a.town ?? a.village ?? a.municipality;
    if (city) tags["addr:city"] = city;
    if (a.country) tags["addr:country"] = a.country;
    if (item.place_id) tags.nominatim_place_id = String(item.place_id);
    if (a.country_code) tags.country_code = a.country_code.toUpperCase();
    return {
      type: item.osm_type,
      id: item.osm_id,
      lat: Number(item.lat),
      lon: Number(item.lon),
      tags,
    };
  });
}

export function viewbox(point: Point, radius: number) {
  const dLat = radius / 111320;
  const dLng = radius / (111320 * Math.max(0.01, Math.cos((point.lat * Math.PI) / 180)));
  return [point.lng - dLng, point.lat + dLat, point.lng + dLng, point.lat - dLat]
    .map((n) => n.toFixed(5))
    .join(",");
}

let lastRequest = 0;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One shared queue for every Nominatim request in the app: each caller books
 * the next free slot, so two searches running together still respect the
 * 1 request per second rule.
 */
export async function nominatimTurn(gapMs = 1100, signal?: AbortSignal) {
  const slot = Math.max(Date.now(), lastRequest + gapMs);
  lastRequest = slot;
  const pause = slot - Date.now();
  if (pause > 0) await wait(pause);
  if (signal?.aborted) throw new Error("cancelled");
}

export async function searchNominatim(
  point: Point,
  radius: number,
  phrases: string[],
  options: {
    fetcher?: typeof fetch;
    endpoint?: string;
    language?: string;
    gapMs?: number;
    onProgress?: (done: number, total: number) => void;
    /** Nominatim place_ids already shown, to load the next results ("carregar mais"). */
    exclude?: string[];
    signal?: AbortSignal;
  } = {},
): Promise<Place[]> {
  const {
    fetcher = fetch,
    endpoint = nominatimEndpoint,
    language = "pt",
    gapMs = 1100,
    onProgress,
    exclude = [],
    signal,
  } = options;
  if (!endpoint) throw new Error("OpenStreetMap search is switched off.");
  const items: NominatimItem[] = [];
  let failures = 0;
  for (const [i, phrase] of phrases.entries()) {
    await nominatimTurn(gapMs, signal);
    const params = new URLSearchParams({
      q: phrase,
      format: "jsonv2",
      viewbox: viewbox(point, radius),
      bounded: "1",
      limit: "40",
      extratags: "1",
      addressdetails: "1",
      "accept-language": language,
    });
    if (exclude.length) params.set("exclude_place_ids", exclude.slice(-400).join(","));
    try {
      const response = await fetcher(`${endpoint}/search?${params}`, {
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const json = await response.json();
      if (Array.isArray(json)) items.push(...json);
    } catch {
      if (signal?.aborted) throw new Error("cancelled");
      failures++;
    }
    onProgress?.(i + 1, phrases.length);
  }
  if (failures === phrases.length) throw new Error("OpenStreetMap unavailable");
  const retrievedAt = new Date().toISOString();
  const places = normalizePlaces({ elements: toOsmElements(items) }, retrievedAt)
    .filter((p) => distanceKm(point, p.coordinates) * 1000 <= radius)
    .map((p) => ({ ...p, tags: { ...p.tags, provider: "openstreetmap" } }));
  return withoutParkExhibits(places);
}

/**
 * Theme parks such as Mini Mundo map each miniature as tourism=attraction
 * ("Castelo de Neuschwanstein" in Gramado). Generic attractions very close to
 * a theme park are treated as part of it and hidden.
 */
export function withoutParkExhibits(places: Place[]): Place[] {
  const parks = places.filter((p) => p.category === "theme_park");
  return places.filter(
    (p) =>
      p.category !== "attraction" ||
      !parks.some((park) => distanceKm(park.coordinates, p.coordinates) < 0.15),
  );
}

const simple = (name: string) =>
  name
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Adds OSM places that are not already in the list (same Wikidata item or same name nearby). */
export function mergePlaces(base: Place[], extra: Place[]): Place[] {
  const result = [...base];
  for (const p of extra) {
    const duplicate = result.some(
      (q) =>
        q.id === p.id ||
        (p.tags.wikidata && q.tags.wikidata === p.tags.wikidata) ||
        (simple(q.name) === simple(p.name) &&
          distanceKm(q.coordinates, p.coordinates) < 0.3),
    );
    if (!duplicate) result.push(p);
  }
  return result;
}

/* ---------- Complete search (Traveler Mode) ----------
 *
 * Nominatim answers at most 40 places per request, ordered by importance, so
 * one request per phrase misses most neighbourhood bakeries and restaurants.
 * The complete search pages through every phrase with exclude_place_ids until
 * a page comes back (nearly) empty. For big radii it first exhausts a 1 km box
 * around the person, so the nearest places arrive first. Requests go one per
 * second through the shared queue, within a budget per call; the caller can
 * continue later with the same state.
 */

export type DeepStream = { phrase: string; box: number; exclude: number[]; pages: number; failures: number; done: boolean };
export type DeepState = { streams: DeepStream[]; items: NominatimItem[]; requests: number; failures: number };

const INNER = 1000;
const MAX_EXCLUDE = 700;

export function deepState(phrases: string[], radius: number): DeepState {
  const boxes = radius > INNER * 1.5 ? [INNER, radius] : [radius];
  return {
    streams: boxes.flatMap((box) => phrases.map((phrase) => ({ phrase, box, exclude: [], pages: 0, failures: 0, done: false }))),
    items: [],
    requests: 0,
    failures: 0,
  };
}

export const deepComplete = (state: DeepState) => state.streams.every((s) => s.done);

/** Next stream to ask: the smallest box first, then the phrase with fewer pages (round robin). */
export function nextStream(state: DeepState): DeepStream | undefined {
  let best: DeepStream | undefined;
  for (const s of state.streams) {
    if (s.done) continue;
    if (!best || s.box < best.box || (s.box === best.box && s.pages < best.pages)) best = s;
  }
  return best;
}

export async function searchNominatimDeep(
  point: Point,
  state: DeepState,
  options: {
    budget: number;
    maxPages?: number;
    onItems?: (items: NominatimItem[]) => void;
    fetcher?: typeof fetch;
    endpoint?: string;
    language?: string;
    gapMs?: number;
    signal?: AbortSignal;
  },
): Promise<DeepState> {
  const { budget, maxPages = 10, onItems, fetcher = fetch, endpoint = nominatimEndpoint, language = "pt", gapMs = 1100, signal } = options;
  if (!endpoint) throw new Error("OpenStreetMap search is switched off.");
  const known = new Set(state.items.map((i) => i.place_id));
  let ok = 0;
  for (let n = 0; n < budget; n++) {
    const stream = nextStream(state);
    if (!stream) break;
    // A bigger box already contains what the smaller one found for the same phrase.
    if (stream.pages === 0 && !stream.exclude.length) {
      const inner = state.streams.find((s) => s.phrase === stream.phrase && s.box < stream.box);
      if (inner) stream.exclude = [...inner.exclude];
    }
    await nominatimTurn(gapMs, signal);
    const params = new URLSearchParams({
      q: stream.phrase,
      format: "jsonv2",
      viewbox: viewbox(point, stream.box),
      bounded: "1",
      limit: "40",
      extratags: "1",
      addressdetails: "1",
      "accept-language": language,
    });
    if (stream.exclude.length) params.set("exclude_place_ids", stream.exclude.join(","));
    state.requests++;
    try {
      const response = await fetcher(`${endpoint}/search?${params}`, {
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
      });
      if (response.status === 429) {
        // Too many requests: stop this round; the person can try again later.
        state.failures++;
        break;
      }
      if (!response.ok) throw new Error("HTTP " + response.status);
      const json = await response.json();
      const page: NominatimItem[] = Array.isArray(json) ? json : [];
      ok++;
      stream.pages++;
      for (const item of page) {
        if (typeof item.place_id === "number") stream.exclude.push(item.place_id);
        if (!known.has(item.place_id)) {
          known.add(item.place_id);
          state.items.push(item);
        }
      }
      // Pages of 30–40 continue; a short page means the list is over.
      if (page.length < 10 || stream.pages >= maxPages || stream.exclude.length > MAX_EXCLUDE) stream.done = true;
      onItems?.(state.items);
    } catch {
      if (signal?.aborted) throw new Error("cancelled");
      state.failures++;
      stream.failures++;
      if (stream.failures >= 2) stream.done = true;
    }
  }
  if (!ok && !state.items.length && state.failures) throw new Error("OpenStreetMap unavailable");
  return state;
}

/** Nominatim items → named places inside the radius (attractions, food). */
export function deepPlaces(items: NominatimItem[], point: Point, radius: number, keep: (p: Place) => boolean, retrievedAt = new Date().toISOString()): Place[] {
  return withoutParkExhibits(
    normalizePlaces({ elements: toOsmElements(items) }, retrievedAt)
      .filter((p) => keep(p) && distanceKm(point, p.coordinates) * 1000 <= radius)
      .map((p) => ({ ...p, tags: { ...p.tags, provider: "openstreetmap" } })),
  );
}
