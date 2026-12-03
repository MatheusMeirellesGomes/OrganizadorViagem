import { describe, expect, it } from "vitest";
import { activeFilterCount, categoryOf, clusterPoints, sortResults, travelerCategories } from "./categories";
import { filterNearby } from "./nearby";
import type { Place } from "../places";

const place = (id: string, category: string, tags: Record<string, string> = {}): Place => ({ id, name: id, coordinates: { lat: 0, lng: 0 }, category, address: "", city: "", country: "", source: "", retrievedAt: "", tags });

describe("categorias do modo viajante", () => {
  it("classifica cada lugar numa categoria rápida", () => {
    expect(categoryOf(place("a", "museum"))).toBe("museums");
    expect(categoryOf(place("b", "cafe"))).toBe("cafes");
    expect(categoryOf(place("c", "restaurant"))).toBe("restaurants");
    expect(categoryOf(place("d", "park"))).toBe("nature");
    expect(categoryOf(place("e", "svc:subway"))).toBe("transport");
    expect(categoryOf(place("f", "svc:mall"))).toBe("shopping");
    expect(categoryOf(place("g", "svc:pharmacy"))).toBe("services");
    expect(categoryOf(place("h", "church"))).toBe("attractions");
    const all = travelerCategories.find((c) => c.id === "all")!;
    expect(all.match(place("i", "svc:atm"))).toBe(false);
    expect(all.match(place("j", "cafe"))).toBe(true);
  });

  it("ordena e conta filtros", () => {
    const list = [
      { place: place("Zé", "cafe"), km: 0.2, rank: 2 },
      { place: place("Ana", "cafe"), km: 0.9, rank: 0 },
      { place: place("Bia", "cafe"), km: 0.5, rank: 1 },
    ];
    expect(sortResults(list, "near").map((x) => x.place.id)).toEqual(["Zé", "Bia", "Ana"]);
    expect(sortResults(list, "relevance").map((x) => x.place.id)).toEqual(["Ana", "Bia", "Zé"]);
    expect(sortResults(list, "name").map((x) => x.place.id)).toEqual(["Ana", "Bia", "Zé"]);
    expect(activeFilterCount({ openNow: true, paid: true })).toBe(2);
    expect(activeFilterCount({})).toBe(0);
  });

  it("filtra pagos sem tratar lugares sem informação como pagos", () => {
    const ps = [place("a", "museum", { fee: "yes" }), place("b", "museum", { fee: "no" }), place("c", "museum")];
    expect(filterNearby(ps, { paid: true }, new Set()).map((p) => p.id)).toEqual(["a"]);
    expect(filterNearby(ps, { free: true }, new Set()).map((p) => p.id)).toEqual(["b"]);
  });

  it("agrupa marcadores muito próximos", () => {
    const c = clusterPoints([
      { x: 10, y: 10, item: "a" },
      { x: 20, y: 15, item: "b" },
      { x: 200, y: 200, item: "c" },
    ]);
    expect(c.map((x) => x.items.length).sort()).toEqual([1, 2]);
  });
});
