import type { Place } from "../places";
import { serviceKinds, shoppingKinds, transportKinds, type ServiceKind } from "./nearby";

/*
 * Categorias rápidas do Modo Viajante. Cada uma diz de qual busca vem
 * (atrações do Wikidata, comida e serviços do OpenStreetMap) e quais lugares
 * dessa busca entram nela.
 */

export type Source = "attractions" | "food" | "transport" | "services" | "shopping";
export type CategoryId = "all" | "attractions" | "museums" | "restaurants" | "cafes" | "nature" | "shopping" | "transport" | "services";

const NATURE = new Set(["park", "garden", "nature", "beach", "viewpoint", "mountain", "trail", "waterfall", "zoo", "aquarium", "theme_park", "nature_reserve", "peak", "cave_entrance"]);
const MUSEUM = new Set(["museum", "gallery", "art_gallery"]);
const CAFE = new Set(["cafe", "bakery", "pastry", "ice_cream", "coffee_shop", "tea"]);
const FOOD = new Set(["restaurant", "fast_food", "food_court", "pub", "bar", "biergarten", ...CAFE]);
/** Categorias de comida e bebida (para filtrar a busca completa). */
export const isFood = (category: string) => FOOD.has(category);
const kindIds = (list: ServiceKind[]) => new Set(list.map((k) => "svc:" + k.id));
const TRANSPORT = kindIds(transportKinds);
const SERVICES = kindIds(serviceKinds);
const SHOPPING = kindIds(shoppingKinds);

export type Category = { id: CategoryId; label: string; sources: Source[]; color: string; match: (p: Place) => boolean };

/** Categoria de um lugar (para a cor e o ícone do marcador). */
export function categoryOf(p: Place): Exclude<CategoryId, "all"> {
  const c = p.category;
  if (TRANSPORT.has(c)) return "transport";
  if (SHOPPING.has(c)) return "shopping";
  if (SERVICES.has(c) || c.startsWith("svc:")) return "services";
  if (CAFE.has(c)) return "cafes";
  if (FOOD.has(c)) return "restaurants";
  if (NATURE.has(c)) return "nature";
  if (MUSEUM.has(c)) return "museums";
  return "attractions";
}

const is = (id: CategoryId) => (p: Place) => categoryOf(p) === id;
export const travelerCategories: Category[] = [
  { id: "all", label: "Tudo", sources: ["attractions", "food"], color: "#2f6b55", match: (p) => !["transport", "services", "shopping"].includes(categoryOf(p)) },
  { id: "attractions", label: "Atrações", sources: ["attractions"], color: "#2f6b55", match: is("attractions") },
  { id: "restaurants", label: "Restaurantes", sources: ["food"], color: "#c2652f", match: is("restaurants") },
  { id: "cafes", label: "Padarias e cafés", sources: ["food"], color: "#8a5a36", match: is("cafes") },
  { id: "nature", label: "Natureza", sources: ["attractions"], color: "#3f8a4f", match: is("nature") },
  { id: "museums", label: "Museus", sources: ["attractions"], color: "#6a5fb0", match: is("museums") },
  { id: "shopping", label: "Compras", sources: ["shopping"], color: "#b0506a", match: is("shopping") },
  { id: "transport", label: "Transporte", sources: ["transport"], color: "#3e6fb0", match: is("transport") },
  { id: "services", label: "Serviços", sources: ["services"], color: "#7a6a2f", match: is("services") },
];
export const categoryById = (id: CategoryId) => travelerCategories.find((c) => c.id === id)!;
export const colorOf = (p: Place) => categoryById(categoryOf(p)).color;

/** Tipos buscados por padrão em cada categoria do OpenStreetMap (a pessoa pode trocar). */
export const defaultKinds: Record<"transport" | "services" | "shopping", ServiceKind[]> = {
  transport: [transportKinds[0], transportKinds[1], transportKinds[3]],
  services: ["pharmacy", "supermarket", "convenience", "atm", "toilets"].map((id) => serviceKinds.find((k) => k.id === id)!),
  shopping: shoppingKinds,
};

/* ---------- Raio ---------- */

/** Passos do seletor; 20 km é o máximo aceito pelas buscas atuais. */
export const RADIUS_STEPS = [500, 1000, 2000, 5000, 10000, 20000];
export const radiusText = (m: number) => (m < 1000 ? `${m} m` : `${m / 1000} km`);

/* ---------- Ordenação ---------- */

export type Sort = "near" | "relevance" | "name";
export function sortResults<T extends { place: Place; km: number; rank: number }>(list: T[], sort: Sort, locale = "pt-BR"): T[] {
  const out = [...list];
  if (sort === "near") out.sort((a, b) => a.km - b.km);
  else if (sort === "relevance") out.sort((a, b) => a.rank - b.rank || a.km - b.km);
  else out.sort((a, b) => a.place.name.localeCompare(b.place.name, locale));
  return out;
}

/* ---------- Agrupamento de marcadores ---------- */

export type Cluster<T> = { x: number; y: number; items: T[] };
/** Junta pontos que caem na mesma célula da tela (em pixels). Pontos sozinhos ficam como estão. */
export function clusterPoints<T>(items: { x: number; y: number; item: T }[], cell = 52): Cluster<T>[] {
  const cells = new Map<string, Cluster<T>>();
  for (const it of items) {
    const key = Math.floor(it.x / cell) + ":" + Math.floor(it.y / cell);
    const c = cells.get(key);
    if (c) {
      c.items.push(it.item);
      c.x += (it.x - c.x) / c.items.length;
      c.y += (it.y - c.y) / c.items.length;
    } else cells.set(key, { x: it.x, y: it.y, items: [it.item] });
  }
  return [...cells.values()];
}

/** Quantos filtros estão ligados (para o número no botão Filtros). */
export const activeFilterCount = (f: { openNow?: boolean; free?: boolean; paid?: boolean; accessible?: boolean; notVisited?: boolean }) =>
  [f.openNow, f.free || f.paid, f.accessible, f.notVisited].filter(Boolean).length;
