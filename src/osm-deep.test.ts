import { describe, expect, it } from "vitest";
import { deepComplete, deepPlaces, deepState, nextStream, searchNominatimDeep, type NominatimItem } from "./osm-places";

/* Busca completa do Modo Viajante: pagina cada frase até o fim, perto primeiro. */

const at = { lat: 38.71, lng: -9.14 };
const item = (id: number, type = "restaurant", dLat = 0): NominatimItem => ({
  place_id: id, osm_type: "node", osm_id: id, lat: String(at.lat + dLat), lon: String(at.lng), name: "Lugar " + id, category: type === "bakery" ? "shop" : "amenity", type,
});

/** Servidor falso: "restaurant" tem 75 lugares (40 + 35 + 0), "bakery" tem 3. */
function fakeServer(log: string[]) {
  const db: Record<string, NominatimItem[]> = {
    restaurant: Array.from({ length: 75 }, (_, i) => item(i + 1)),
    bakery: [item(900, "bakery"), item(901, "bakery"), item(902, "bakery")],
  };
  return (async (url: string) => {
    const u = new URL(url);
    const ex = new Set((u.searchParams.get("exclude_place_ids") ?? "").split(",").filter(Boolean).map(Number));
    log.push(`${u.searchParams.get("q")}|${u.searchParams.get("viewbox")}|${ex.size}`);
    const page = (db[u.searchParams.get("q")!] ?? []).filter((x) => !ex.has(x.place_id!)).slice(0, 40);
    return new Response(JSON.stringify(page), { status: 200 });
  }) as unknown as typeof fetch;
}

describe("busca completa no OpenStreetMap", () => {
  it("pagina com exclude_place_ids até acabar e não repete lugares", async () => {
    const log: string[] = [];
    const state = deepState(["restaurant", "bakery"], 800);
    let updates = 0;
    await searchNominatimDeep(at, state, { budget: 20, gapMs: 0, fetcher: fakeServer(log), onItems: () => updates++ });
    expect(deepComplete(state)).toBe(true);
    expect(state.items).toHaveLength(78);
    // round robin: as duas frases primeiro, depois a segunda página dos restaurantes
    expect(log.map((l) => l.split("|")[0])).toEqual(["restaurant", "bakery", "restaurant", "restaurant"]);
    expect(log[2].endsWith("|40")).toBe(true);
    expect(updates).toBe(4);
    const places = deepPlaces(state.items, at, 800, (p) => p.category === "bakery");
    expect(places.map((p) => p.name)).toEqual(["Lugar 900", "Lugar 901", "Lugar 902"]);
  });

  it("raio grande: esgota primeiro 1 km em volta e depois o raio inteiro, sem pedir de novo o que já veio", async () => {
    const log: string[] = [];
    const state = deepState(["bakery"], 5000);
    expect(state.streams.map((s) => s.box)).toEqual([1000, 5000]);
    expect(nextStream(state)?.box).toBe(1000);
    await searchNominatimDeep(at, state, { budget: 1, gapMs: 0, fetcher: fakeServer(log) });
    expect(deepComplete(state)).toBe(false);
    await searchNominatimDeep(at, state, { budget: 5, gapMs: 0, fetcher: fakeServer(log) });
    expect(deepComplete(state)).toBe(true);
    expect(log).toHaveLength(2);
    expect(log[1].endsWith("|3")).toBe(true);
    expect(state.items).toHaveLength(3);
  });

  it("respeita o limite da rodada e para quando o serviço pede calma (429)", async () => {
    const state = deepState(["restaurant"], 800);
    await searchNominatimDeep(at, state, { budget: 1, gapMs: 0, fetcher: fakeServer([]) });
    expect(state.requests).toBe(1);
    expect(deepComplete(state)).toBe(false);
    let calls = 0;
    const busy = (async () => (calls++, new Response("", { status: 429 }))) as unknown as typeof fetch;
    await searchNominatimDeep(at, state, { budget: 10, gapMs: 0, fetcher: busy });
    expect(calls).toBe(1);
    expect(state.items).toHaveLength(40);
    await expect(searchNominatimDeep(at, deepState(["x"], 800), { budget: 3, gapMs: 0, fetcher: (async () => { throw new Error("off"); }) as unknown as typeof fetch })).rejects.toThrow("OpenStreetMap unavailable");
  });
});
