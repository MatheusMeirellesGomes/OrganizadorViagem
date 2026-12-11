import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  Accessibility,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bike,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  CalendarClock,
  Camera,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Coffee,
  Compass,
  ExternalLink,
  Footprints,
  Globe,
  Hotel,
  ImageOff,
  Info,
  Landmark,
  LayoutGrid,
  Loader2,
  LocateFixed,
  MapPin,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Ticket,
  Train,
  TramFront,
  Trees,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { t as tr, tf, formatNumber, getLocale, useLanguage } from "../i18n";
import { categories, distanceKm, validPoint, type Place, type Point } from "../places";
import type { Trip } from "../model";
import { searchAttractions } from "../explore/service";
import { verifiedPhoto } from "../explore/photos";
import { suggest as suggestPlaces, geocodeAddress, type Suggestion as SearchHit } from "../explore/search";
import { addToItinerary } from "../explore/trip";
import { wikiLanguage } from "../catalog-service";
import { deepComplete, deepPlaces, deepState, mergePlaces, nominatimEndpoint, searchNominatimDeep, toOsmElements, type DeepState, type NominatimItem } from "../osm-places";
import { accessibilityOf, addressOf, attractionDeepPhrases, filterNearby, foodDeepPhrases, openNow, servicePlaces, serviceKinds, serviceLabel, shoppingKinds, transportKinds, walkMinutes, type NearbyFilters, type ServiceKind } from "./nearby";
import { activeFilterCount, categoryById, categoryOf, clusterPoints, colorOf, defaultKinds, isFood, RADIUS_STEPS, radiusText, sortResults, travelerCategories, type CategoryId, type Sort, type Source } from "./categories";
import { markerSvg, svgIcon } from "./markerIcons";
import { planWalk, presets, removeStop, reorder, suggestNow, type Preset, type WalkPlan } from "./suggest";
import { externalRoutes, travelRoute, type Mode, type TravelRoute } from "./routes";
import { addWish, collections, defaultCollection, loadWishes, markVisited, removeWish, saveWishes, toSaved, visitedIds, type WishItem } from "./wishlist";
import { nextActivity } from "../home/today";
import { centralItems, nextBooking } from "../bookings/central";
import "./traveler.css";

/*
 * Modo Viajante: mapa com a posição ao vivo (só com o app aberto e com a sua
 * permissão), lugares perto, o que fazer agora, roteiro a pé e Quero Conhecer.
 * A posição nunca é salva nem enviada a ninguém; o GPS para ao sair daqui.
 * No computador: painel à esquerda (pode ser recolhido) e mapa à direita.
 * No celular: mapa na tela toda e painel inferior com três alturas.
 */

type Fix = { lat: number; lng: number; accuracy?: number; heading?: number | null; manual?: boolean };
type Tab = "near" | "now" | "walk" | "wish";
type SheetState = "peek" | "half" | "full";
type OsmSource = "transport" | "services" | "shopping";
const categoryIcons: Record<CategoryId, typeof Camera> = {
  all: LayoutGrid,
  attractions: Camera,
  restaurants: UtensilsCrossed,
  cafes: Coffee,
  nature: Trees,
  museums: Landmark,
  shopping: ShoppingBag,
  transport: TramFront,
  services: Info,
};
const kindLists: Record<OsmSource, ServiceKind[]> = { transport: transportKinds, services: serviceKinds, shopping: shoppingKinds };
const isOsm = (s: Source): s is OsmSource => s === "transport" || s === "services" || s === "shopping";
const pointKey = (p: Point) => `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;

/* Busca completa: estado de cada fonte, para continuar depois, e cache de 24 h. */
type DeepRun = { source: Source; key: string; at: Point; radius: number; state: DeepState; wiki?: Place[] };
const CACHE_KEY = "gomes-perto-cache-v1";
const DAY = 86400000;
function readNearCache(key: string): Place[] | undefined {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") as Record<string, { at: number; places: Place[] }>;
    const hit = all[key];
    return hit && Date.now() - hit.at < DAY && Array.isArray(hit.places) ? hit.places : undefined;
  } catch {
    return undefined;
  }
}
function writeNearCache(key: string, places: Place[]) {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}") as Record<string, { at: number; places: Place[] }>;
    all[key] = { at: Date.now(), places };
    const keep = Object.entries(all)
      .filter(([, v]) => Date.now() - v.at < DAY)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, 6);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    try {
      localStorage.removeItem(CACHE_KEY);
    } catch {
      /* sem armazenamento: só não guarda */
    }
  }
}
const deepPhrases = (s: Source, k: Record<OsmSource, ServiceKind[]>) => (s === "food" ? foodDeepPhrases : s === "attractions" ? attractionDeepPhrases : k[s].map((x) => x.phrase));
function placesOf(run: DeepRun, items: NominatimItem[] = run.state.items): Place[] {
  const { source: s, at, radius: r } = run;
  if (s === "food") return deepPlaces(items, at, r, (p) => isFood(p.category));
  if (s === "attractions") return mergePlaces(run.wiki ?? [], deepPlaces(items, at, r, (p) => !isFood(p.category) && p.category !== "other"));
  return servicePlaces(toOsmElements(items) as Parameters<typeof servicePlaces>[0], at, r);
}

function useWide() {
  const query = "(min-width: 900px)";
  const [wide, setWide] = useState(() => typeof matchMedia !== "undefined" && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

export function TravelerMode({ trips, activeTrip, onSaveTrip, onClose }: { trips: Trip[]; activeTrip?: Trip; onSaveTrip: (t: Trip) => Promise<boolean>; onClose: () => void }) {
  useLanguage();
  const lang = wikiLanguage(getLocale());
  const wide = useWide();
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const me = useRef<L.LayerGroup | null>(null);
  const pins = useRef<L.LayerGroup | null>(null);
  const line = useRef<L.LayerGroup | null>(null);
  const area = useRef<L.LayerGroup | null>(null);
  const listEl = useRef<HTMLUListElement>(null);
  const follow = useRef(true);
  const [fix, setFix] = useState<Fix>();
  const [gps, setGps] = useState<"asking" | "on" | "denied" | "unavailable" | "off">("asking");
  const [choosing, setChoosing] = useState(false);
  const [following, setFollowing] = useState(true);
  const [sheet, setSheet] = useState<SheetState>("half");
  const [panelOpen, setPanelOpen] = useState(true);
  const [tab, setTab] = useState<Tab>("near");
  const [category, setCategory] = useState<CategoryId>("all");
  const [kinds, setKinds] = useState<Record<OsmSource, ServiceKind[]>>(defaultKinds);
  const [radius, setRadius] = useState(1000);
  const [radiusDraft, setRadiusDraft] = useState(1000);
  const [filters, setFilters] = useState<NearbyFilters>({});
  const [sort, setSort] = useState<Sort>("near");
  const [showFilters, setShowFilters] = useState(false);
  const [places, setPlaces] = useState<Record<Source, Place[]>>({ attractions: [], food: [], transport: [], services: [], shopping: [] });
  const [loadedFor, setLoadedFor] = useState<Partial<Record<Source, string>>>({});
  const [searchAt, setSearchAt] = useState<Point>();
  const [mapCenter, setMapCenter] = useState<Point>();
  const [view, setView] = useState(0);
  const [region, setRegion] = useState<string>();
  const [loading, setLoading] = useState<string>();
  const [growing, setGrowing] = useState(false);
  const [incomplete, setIncomplete] = useState<Partial<Record<Source, boolean>>>({});
  const [shownCount, setShownCount] = useState(60);
  const runs = useRef<Partial<Record<Source, DeepRun>>>({});
  const [error, setError] = useState<string>();
  const [selected, setSelected] = useState<Place>();
  const [hovered, setHovered] = useState<string>();
  const [route, setRoute] = useState<TravelRoute>();
  const [routing, setRouting] = useState<Mode>();
  const [routeError, setRouteError] = useState<string>();
  const [wishes, setWishes] = useState<WishItem[]>(() => loadWishes());
  const [preset, setPreset] = useState<Preset>();
  const [walkTime, setWalkTime] = useState(180);
  const [endWithFood, setEndWithFood] = useState(true);
  const [plan, setPlan] = useState<WalkPlan>();
  const [notice, setNotice] = useState<string>();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const searchAbort = useRef<AbortController | null>(null);
  const loadAbort = useRef<AbortController | null>(null);
  const visited = useMemo(() => visitedIds(wishes), [wishes]);
  const wishedIds = useMemo(() => new Set(wishes.map((w) => w.place.id)), [wishes]);
  const origin: Point | undefined = fix ? { lat: fix.lat, lng: fix.lng } : undefined;
  const center = searchAt ?? origin;
  const cat = categoryById(category);

  // Mapa
  useEffect(() => {
    if (!mapEl.current) return;
    const m = L.map(mapEl.current, { zoomControl: false, attributionControl: true }).setView(activeTrip?.coordinates ? [activeTrip.coordinates.lat, activeTrip.coordinates.lng] : [-15.8, -47.9], activeTrip?.coordinates ? 13 : 4);
    L.control.zoom({ position: "bottomright" }).addTo(m);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
    area.current = L.layerGroup().addTo(m);
    me.current = L.layerGroup().addTo(m);
    line.current = L.layerGroup().addTo(m);
    pins.current = L.layerGroup().addTo(m);
    m.on("dragstart", () => {
      follow.current = false;
      setFollowing(false);
    });
    m.on("moveend zoomend", () => {
      const c = m.getCenter();
      setMapCenter({ lat: c.lat, lng: c.lng });
      setView((v) => v + 1);
    });
    map.current = m;
    const o = new ResizeObserver(() => m.invalidateSize());
    o.observe(mapEl.current);
    return () => {
      o.disconnect();
      m.remove();
      map.current = null;
    };
  }, []);

  // GPS: só enquanto esta tela estiver aberta.
  useEffect(() => {
    if (!("geolocation" in navigator)) {
      setGps("unavailable");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (p) => {
        setGps("on");
        setFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, heading: p.coords.heading });
      },
      (e) => setGps(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);
  function refreshLocation() {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGps("on");
        follow.current = true;
        setFollowing(true);
        setFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, heading: p.coords.heading });
        setSearchAt(undefined);
      },
      (e) => setGps(e.code === e.PERMISSION_DENIED ? "denied" : "unavailable"),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  }

  // Cidade ou região atual (OpenStreetMap), só quando a posição muda bastante.
  const regionAt = useRef<Point | undefined>(undefined);
  useEffect(() => {
    if (!origin || !nominatimEndpoint) return;
    if (regionAt.current && distanceKm(regionAt.current, origin) < 3) return;
    regionAt.current = origin;
    const stop = new AbortController();
    const params = new URLSearchParams({ format: "jsonv2", lat: origin.lat.toFixed(4), lon: origin.lng.toFixed(4), zoom: "10", "accept-language": lang });
    fetch(`${nominatimEndpoint}/reverse?${params}`, { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(15000)]) })
      .then((r) => (r.ok ? r.json() : undefined))
      .then((j: { address?: Record<string, string> } | undefined) => {
        const a = j?.address;
        setRegion(a ? [a.city || a.town || a.village || a.municipality || a.county, a.state && !(a.city || a.town) ? a.state : undefined, a.country].filter(Boolean).join(", ") : "");
      })
      .catch(() => setRegion((r) => r ?? ""));
    return () => stop.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin?.lat, origin?.lng, lang]);

  // Escolher a posição tocando no mapa (sem GPS ou por escolha).
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const pick = (e: L.LeafletMouseEvent) => {
      if (!choosing && gps === "on") return;
      setFix({ lat: e.latlng.lat, lng: e.latlng.lng, manual: true });
      setSearchAt(undefined);
      setChoosing(false);
    };
    m.on("click", pick);
    return () => {
      m.off("click", pick);
    };
  }, [choosing, gps]);

  // Marcador azul, precisão e direção.
  useEffect(() => {
    const m = map.current,
      layer = me.current;
    if (!m || !layer || !fix) return;
    layer.clearLayers();
    if (fix.accuracy && fix.accuracy < 2000) L.circle([fix.lat, fix.lng], { radius: fix.accuracy, color: "#2f80ed", weight: 1, fillColor: "#2f80ed", fillOpacity: 0.12, interactive: false }).addTo(layer);
    if (typeof fix.heading === "number" && !Number.isNaN(fix.heading))
      L.marker([fix.lat, fix.lng], {
        interactive: false,
        icon: L.divIcon({ className: "traveler-heading", html: `<span style="transform:rotate(${fix.heading}deg)"></span>`, iconSize: [44, 44] }),
      }).addTo(layer);
    L.circleMarker([fix.lat, fix.lng], { radius: 8, color: "#fff", weight: 3, fillColor: fix.manual ? "#7a5a36" : "#2f80ed", fillOpacity: 1, className: "traveler-me" })
      .bindTooltip(fix.manual ? tr("Local escolhido") : tr("Você está aqui"))
      .addTo(layer);
    if (follow.current) m.setView([fix.lat, fix.lng], Math.max(m.getZoom(), 15), { animate: true });
  }, [fix]);

  // Buscas: cada fonte é baixada uma vez por ponto + raio (+ tipos, no OpenStreetMap).
  const keyFor = (s: Source, at: Point, r: number, k = kinds) => `${pointKey(at)}|${r}${isOsm(s) ? "|" + k[s].map((x) => x.id).join(",") : ""}`;
  /** Continua a busca completa das fontes, aos poucos, até acabar ou até o limite desta rodada. */
  const grow = useCallback(
    async (list: DeepRun[], stop: AbortController, budget = 60) => {
      if (!list.length) return;
      setGrowing(true);
      setIncomplete((o) => ({ ...o, ...Object.fromEntries(list.map((r) => [r.source, true])) }));
      try {
        while (budget > 0 && list.some((r) => !deepComplete(r.state))) {
          for (const run of list) {
            if (deepComplete(run.state) || budget <= 0) continue;
            const before = run.state.requests;
            await searchNominatimDeep(run.at, run.state, {
              budget: Math.min(3, budget),
              language: lang,
              signal: stop.signal,
              onItems: (items) => !stop.signal.aborted && setPlaces((o) => ({ ...o, [run.source]: placesOf(run, items) })),
            }).catch((e) => {
              if (stop.signal.aborted) throw e;
            });
            budget -= Math.max(1, run.state.requests - before);
            if (run.state.failures > 6) budget = 0;
          }
        }
        for (const run of list) {
          const done = deepComplete(run.state);
          if (done) writeNearCache(run.source + "|" + lang + "|" + run.key, placesOf(run));
          setIncomplete((o) => ({ ...o, [run.source]: !done }));
        }
      } catch {
        /* cancelada: o que já chegou continua na tela */
      } finally {
        if (loadAbort.current === stop) setGrowing(false);
      }
    },
    [lang],
  );

  const load = useCallback(
    async (sources: Source[], at: Point, r: number, k = kinds, force = false) => {
      const todo = sources.filter((s) => force || loadedFor[s] !== keyFor(s, at, r, k));
      if (!todo.length) return;
      loadAbort.current?.abort();
      const stop = new AbortController();
      loadAbort.current = stop;
      setError(undefined);
      setGrowing(false);
      const started: DeepRun[] = [];
      try {
        for (const s of todo) {
          const key = keyFor(s, at, r, k);
          const hit = force ? undefined : readNearCache(s + "|" + lang + "|" + key);
          if (hit) {
            setPlaces((old) => ({ ...old, [s]: hit }));
            setLoadedFor((o) => ({ ...o, [s]: key }));
            setIncomplete((o) => ({ ...o, [s]: false }));
            continue;
          }
          setLoading(s === "food" ? tr("Procurando onde comer…") : isOsm(s) ? tr("Consultando o OpenStreetMap…") : tr("Procurando lugares por perto…"));
          const run: DeepRun = { source: s, key, at, radius: r, state: deepState(deepPhrases(s, k), r) };
          if (s === "attractions") {
            try {
              run.wiki = (await searchAttractions(at, r, { lang, signal: stop.signal, storage: localStorage })).places;
              setPlaces((old) => ({ ...old, [s]: run.wiki! }));
            } catch (e) {
              if (stop.signal.aborted) return;
              run.wiki = [];
              void e;
            }
          }
          if (stop.signal.aborted) return;
          runs.current[s] = run;
          // Atrações já têm o Wikidata na tela; comida e serviços mostram a primeira página e seguem aos poucos.
          const first = s === "attractions" ? 0 : 1;
          try {
            await searchNominatimDeep(at, run.state, {
              budget: first,
              language: lang,
              signal: stop.signal,
              onItems: (items) => !stop.signal.aborted && setPlaces((old) => ({ ...old, [s]: placesOf(run, items) })),
            });
          } catch (e) {
            if (stop.signal.aborted) return;
            if (!run.wiki?.length) throw e instanceof Error && e.message === "OpenStreetMap unavailable" ? new Error("Não foi possível consultar o OpenStreetMap agora.") : e;
          }
          if (stop.signal.aborted) return;
          setPlaces((old) => ({ ...old, [s]: placesOf(run) }));
          setLoadedFor((o) => ({ ...o, [s]: key }));
          started.push(run);
        }
      } catch (e) {
        if (!stop.signal.aborted) setError(e instanceof Error ? tr(e.message) : tr("Não foi possível buscar agora."));
        return;
      } finally {
        if (loadAbort.current === stop) setLoading(undefined);
      }
      // Primeira página de cada tipo já na tela; o resto chega aos poucos.
      await grow(started, stop);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kinds, lang, loadedFor, grow],
  );

  /** "Buscar mais lugares": continua de onde a busca completa parou. */
  function continueSearch() {
    const list = cat.sources.map((s) => runs.current[s]).filter((r): r is DeepRun => !!r && r.key === loadedFor[r.source] && !deepComplete(r.state));
    if (!list.length) return;
    loadAbort.current?.abort();
    const stop = new AbortController();
    loadAbort.current = stop;
    list.forEach((r) => {
      r.state.failures = 0;
      r.state.streams.forEach((x) => (x.failures = 0));
    });
    void grow(list, stop);
  }
  const canGrow = !growing && !loading && cat.sources.some((s) => incomplete[s] && runs.current[s]?.key === loadedFor[s]);
  useEffect(() => setShownCount(60), [category, center?.lat, center?.lng, radius]);

  // Busca automática: ao ter posição, ao trocar de categoria ou de raio (OpenStreetMap só ao tocar em Buscar).
  useEffect(() => {
    if (!center || tab !== "near") return;
    const auto = cat.sources.filter((s) => !isOsm(s) || !loadedFor[s]);
    if (auto.length) void load(auto, center, radius);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center?.lat, center?.lng, category, radius, tab]);

  // Raio: o seletor só busca depois que a pessoa para de mexer.
  useEffect(() => {
    if (radiusDraft === radius) return;
    const t = setTimeout(() => setRadius(radiusDraft), 600);
    return () => clearTimeout(t);
  }, [radiusDraft, radius]);

  const results = useMemo(() => {
    if (!center) return [];
    const pool = cat.sources.flatMap((s) => places[s].map((place, rank) => ({ place, rank })));
    const seen = new Set<string>();
    const from = origin ?? center;
    const inside = pool.filter(({ place }) => cat.match(place) && !seen.has(place.id) && (seen.add(place.id), true) && distanceKm(center, place.coordinates) * 1000 <= radius * 1.05);
    const kept = new Set(filterNearby(inside.map((x) => x.place), filters, visited).map((p) => p.id));
    return sortResults(
      inside.filter((x) => kept.has(x.place.id)).map((x) => ({ ...x, km: distanceKm(from, x.place.coordinates) })),
      sort,
      getLocale(),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, category, filters, visited, center?.lat, center?.lng, origin?.lat, origin?.lng, radius, sort]);

  // Área da busca no mapa (raio).
  useEffect(() => {
    const layer = area.current;
    if (!layer) return;
    layer.clearLayers();
    if (center && tab === "near" && !selected) L.circle([center.lat, center.lng], { radius: radiusDraft, color: "#2f6b55", weight: 1.5, dashArray: "6 6", fillColor: "#2f6b55", fillOpacity: 0.04, interactive: false }).addTo(layer);
  }, [center?.lat, center?.lng, radiusDraft, tab, selected]);

  // Marcadores, com ícone da categoria e agrupados quando ficam muito juntos.
  useEffect(() => {
    const layer = pins.current;
    const m = map.current;
    if (!layer || !m) return;
    layer.clearLayers();
    const shown =
      tab === "walk" && plan ? plan.stops.map((s) => s.place) : tab === "wish" ? wishes.map((w) => w.place as Place).filter((p) => p.coordinates) : selected && !results.some((r) => r.place.id === selected.id) ? [...results.map((x) => x.place), selected] : results.map((x) => x.place);
    const pin = (p: Place) => {
      const on = selected?.id === p.id || hovered === p.id;
      const c = categoryOf(p);
      return L.marker([p.coordinates.lat, p.coordinates.lng], {
        icon: L.divIcon({ className: "tv-pin-wrap", html: `<span class="tv-pin${on ? " is-on" : ""}" style="--c:${colorOf(p)}">${svgIcon(markerSvg[c], on ? 16 : 13)}</span>`, iconSize: on ? [38, 38] : [28, 28], iconAnchor: on ? [19, 19] : [14, 14] }),
        title: p.name,
        alt: p.name,
        keyboard: true,
        zIndexOffset: on ? 1000 : 0,
      })
        .on("click", () => openPlace(p, "map"))
        .addTo(layer);
    };
    const bounds = m.getBounds().pad(0.3);
    const list = shown.length > 300 ? shown.filter((p) => bounds.contains([p.coordinates.lat, p.coordinates.lng]) || p.id === selected?.id) : shown;
    if (list.length > 25 && m.getZoom() < 17) {
      const items = list.map((p) => ({ ...m.latLngToLayerPoint([p.coordinates.lat, p.coordinates.lng]), item: p }));
      for (const c of clusterPoints(items)) {
        if (c.items.length === 1 || c.items.some((p) => p.id === selected?.id)) c.items.forEach(pin);
        else {
          const ll = m.layerPointToLatLng([c.x, c.y]);
          L.marker(ll, { icon: L.divIcon({ className: "tv-pin-wrap", html: `<span class="tv-cluster">${c.items.length}</span>`, iconSize: [36, 36] }), title: tf("{n} lugares", { n: c.items.length }), keyboard: true })
            .on("click", () => m.fitBounds(L.latLngBounds(c.items.map((p) => [p.coordinates.lat, p.coordinates.lng] as [number, number])), { padding: [60, 60], maxZoom: 17 }))
            .addTo(layer);
        }
      }
    } else list.forEach(pin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results, tab, plan, wishes, selected, hovered, view]);

  // Linha do trajeto (rota calculada ou roteiro a pé em linha reta).
  useEffect(() => {
    const layer = line.current;
    if (!layer) return;
    layer.clearLayers();
    if (route) L.polyline(route.line, { color: "#2f80ed", weight: 5, opacity: 0.85 }).addTo(layer);
    else if (tab === "walk" && plan && origin && plan.stops.length)
      L.polyline([[origin.lat, origin.lng], ...plan.stops.map((s) => [s.place.coordinates.lat, s.place.coordinates.lng] as [number, number])], { color: "#2f6b55", weight: 3, dashArray: "6 8" }).addTo(layer);
  }, [route, plan, tab, origin]);

  function recenter() {
    follow.current = true;
    setFollowing(true);
    if (fix) map.current?.setView([fix.lat, fix.lng], Math.max(map.current.getZoom(), 16));
  }
  function openPlace(p: Place, from: "list" | "map" | "other" = "other") {
    setSelected(p);
    setRoute(undefined);
    setRouteError(undefined);
    follow.current = false;
    setFollowing(false);
    map.current?.setView([p.coordinates.lat, p.coordinates.lng], Math.max(map.current.getZoom(), 16));
    if (!wide) setSheet(from === "map" ? "half" : "full");
    if (!panelOpen) setPanelOpen(true);
  }
  function backToList() {
    const id = selected?.id;
    setSelected(undefined);
    setRoute(undefined);
    // Volta com o cartão do lugar à vista e destacado.
    requestAnimationFrame(() => listEl.current?.querySelector<HTMLElement>(`[data-place="${CSS.escape(id ?? "")}"]`)?.scrollIntoView({ block: "nearest" }));
  }
  async function go(mode: Mode, p: Place) {
    if (!origin) return setRouteError(tr("Ative a localização ou escolha onde você está no mapa."));
    setRouting(mode);
    setRouteError(undefined);
    try {
      const r = await travelRoute(mode, origin, p.coordinates);
      setRoute(r);
      map.current?.fitBounds(L.latLngBounds(r.line.map(([a, b]) => [a, b] as [number, number])), { padding: [40, 40] });
    } catch (e) {
      setRouteError(e instanceof Error ? tr(e.message) : tr("Não foi possível calcular agora."));
    } finally {
      setRouting(undefined);
    }
  }
  function saveWish(p: Place, collection = defaultCollection) {
    const { list: next, added } = addWish(wishes, toSaved(p), collection);
    setWishes(next);
    saveWishes(next);
    setNotice(added ? tf("Salvo em {name}.", { name: tr(collection) }) : tr("Este lugar já está salvo."));
  }
  function toggleVisited(p: Place) {
    let next = wishes;
    if (!next.some((w) => w.place.id === p.id)) next = addWish(next, toSaved(p)).list;
    const was = visited.has(p.id);
    next = markVisited(next, p.id, !was);
    setWishes(next);
    saveWishes(next);
    setNotice(was ? tr("Marcação de visitado removida.") : tr("Marcado como visitado."));
  }
  function chooseCategory(id: CategoryId) {
    setCategory(id);
    setSelected(undefined);
  }
  const osmSource = cat.sources.find(isOsm);
  const areaMoved = !!(mapCenter && center && tab === "near" && distanceKm(mapCenter, center) * 1000 > Math.max(400, radius * 0.5));
  const filterCount = activeFilterCount(filters);

  // Busca de destino
  useEffect(() => {
    searchAbort.current?.abort();
    if (query.trim().length < 3) {
      setSearching(false);
      return setHits([]);
    }
    const stop = new AbortController();
    searchAbort.current = stop;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const [named, addresses] = await Promise.all([suggestPlaces(query, lang, { signal: stop.signal }).catch(() => []), geocodeAddress(query, lang, { signal: stop.signal }).catch(() => [])]);
        if (!stop.signal.aborted) setHits([...named, ...addresses].slice(0, 8));
      } catch {
        /* sem sugestões */
      } finally {
        if (!stop.signal.aborted) setSearching(false);
      }
    }, 450);
    return () => clearTimeout(t);
  }, [query, lang]);

  const stay = activeTrip?.stays?.find((s) => s.coordinates && validPoint(s.coordinates));
  // Hoje na viagem: a próxima atividade do roteiro e a próxima reserva.
  const todayInfo = useMemo(() => {
    if (!activeTrip) return undefined;
    const d = new Date();
    const today = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const activity = nextActivity(activeTrip, today, d.toTimeString().slice(0, 5));
    const booking = nextBooking(centralItems([activeTrip]));
    return activity || booking ? { activity, booking } : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTrip, tab]);
  const pool = [...places.attractions, ...places.food];
  const nowSuggestions = useMemo(() => {
    if (!origin || !preset) return [];
    return suggestNow(pool, origin, preset, visited);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, preset, places, visited]);
  const needsFood = preset?.id === "eat" && !places.food.length;

  const searchBox = (
    <div className="traveler-search">
      {searching ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Search size={16} aria-hidden="true" />}
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={tr("Buscar atração, restaurante ou endereço")}
        aria-label={tr("Buscar atração, restaurante ou endereço")}
        aria-busy={searching}
      />
      {query && (
        <button className="icon-button" aria-label={tr("Limpar busca")} onClick={() => setQuery("")}>
          <X size={16} />
        </button>
      )}
      {!!hits.length && (
        <ul className="traveler-hits">
          {hits.map((h, i) => (
            <li key={i}>
              <button
                onClick={() => {
                  setQuery("");
                  setHits([]);
                  if (!h.point) return;
                  const p: Place = { id: "busca:" + h.point.lat.toFixed(5) + "," + h.point.lng.toFixed(5), name: h.name, coordinates: h.point, category: "other", address: h.context ?? "", city: "", country: "", source: "", retrievedAt: new Date().toISOString(), tags: {} };
                  openPlace(p);
                }}
              >
                <b>{h.name}</b>
                {h.context && <small>{h.context}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const details = selected && (
    <PlaceDetails
      place={selected}
      origin={origin}
      visited={visited.has(selected.id)}
      wished={wishedIds.has(selected.id)}
      collections={collections(wishes).map((c) => c.name)}
      route={route}
      routing={routing}
      routeError={routeError}
      trips={trips}
      onBack={backToList}
      onRoute={(m) => go(m, selected)}
      onWish={(c) => saveWish(selected, c)}
      onVisited={() => toggleVisited(selected)}
      onAddToTrip={async (trip, day) => {
        try {
          const next = addToItinerary(trip, toSaved(selected), { day });
          if (await onSaveTrip(next)) setNotice(tf("Adicionado ao dia {day} de {trip}.", { day, trip: trip.title }));
        } catch (e) {
          setNotice(e instanceof Error ? tr(e.message) : tr("Não foi possível adicionar."));
        }
      }}
    />
  );

  const tabs = (
    <div className="traveler-tabs" role="tablist" aria-label={tr("Modo Viajante")}>
      {(
        [
          ["near", "Perto de mim", MapPin],
          ["now", "O que fazer agora?", Sparkles],
          ["walk", "Roteiro a pé", RouteIcon],
          ["wish", "Quero conhecer", BookmarkPlus],
        ] as const
      ).map(([id, label, Icon]) => (
        <button
          key={id}
          role="tab"
          aria-selected={tab === id}
          className={tab === id ? "is-on" : ""}
          onClick={() => {
            setTab(id);
            setSelected(undefined);
          }}
        >
          <Icon size={15} aria-hidden="true" /> {tr(label)}
        </button>
      ))}
    </div>
  );

  const today = todayInfo && (
    <div className="traveler-today" aria-label={tr("Hoje na viagem")}>
      {todayInfo.activity && (
        <div>
          <CalendarClock size={16} aria-hidden="true" />
          <span>
            <small>{tr("Próxima atividade")}</small>
            <b>
              {todayInfo.activity.title}
              {/^\d{2}:\d{2}$/.test(todayInfo.activity.time) ? ` · ${todayInfo.activity.time}` : ""}
            </b>
          </span>
          {todayInfo.activity.coordinates && validPoint(todayInfo.activity.coordinates) && (
            <button className="secondary small" onClick={() => openPlace(activityPlace(todayInfo.activity!))}>
              {tr("Como chegar")}
            </button>
          )}
        </div>
      )}
      {todayInfo.booking && (
        <div>
          <Ticket size={16} aria-hidden="true" />
          <span>
            <small>{tr("Próxima reserva")}</small>
            <b>
              {todayInfo.booking.title}
              {todayInfo.booking.date ? ` · ${new Date(todayInfo.booking.date + "T12:00:00Z").toLocaleDateString(getLocale(), { day: "numeric", month: "short", timeZone: "UTC" })}` : ""}
              {todayInfo.booking.time ? ` ${todayInfo.booking.time}` : ""}
            </b>
          </span>
        </div>
      )}
      {stay?.coordinates && (
        <div>
          <Hotel size={16} aria-hidden="true" />
          <span>
            <small>{tr("Hospedagem")}</small>
            <b>{stay.name}</b>
          </span>
          <button className="secondary small" onClick={() => openPlace(stayPlace(stay))}>
            {tr("Voltar")}
          </button>
        </div>
      )}
    </div>
  );

  const radiusIndex = Math.max(0, RADIUS_STEPS.findIndex((r) => r >= radiusDraft));
  const nearControls = (
    <div className="traveler-controls">
      <section className="tv-section-card"><h3>{tr("Categorias")}</h3>
      <div className="traveler-cats" role="group" aria-label={tr("Categorias")}>
        {travelerCategories.map((c) => {
          const Icon = categoryIcons[c.id];
          return (
            <button key={c.id} aria-pressed={category === c.id} className={"tv-cat" + (category === c.id ? " is-on" : "")} style={{ ["--c" as string]: c.color }} onClick={() => chooseCategory(c.id)}>
              <Icon size={15} aria-hidden="true" /> {tr(c.label)}
            </button>
          );
        })}
      </div>
      </section>
      {osmSource && (
        <details className="tv-section-card tv-options" key={osmSource}><summary>{tr("O que procurar")}</summary><div className="traveler-kinds" role="group" aria-label={tr("O que procurar")}>
          {kindLists[osmSource].map((k) => {
            const on = kinds[osmSource].includes(k);
            return (
              <button key={k.id} aria-pressed={on} className={"chip small" + (on ? " is-on" : "")} onClick={() => setKinds({ ...kinds, [osmSource]: on ? kinds[osmSource].filter((x) => x !== k) : [...kinds[osmSource], k] })}>
                {tr(k.label)}
              </button>
            );
          })}
          <button className="primary small" disabled={!center || !kinds[osmSource].length || !!loading} onClick={() => center && load([osmSource], center, radius, kinds, true)}>
            <Search size={14} /> {tr("Buscar")}
          </button>
        </div></details>
      )}
      <section className="tv-section-card"><h3>{tr("Filtros")}</h3>
      <div className="traveler-quick" role="group" aria-label={tr("Filtros")}>
        <button aria-pressed={!!filters.openNow} className={"chip small" + (filters.openNow ? " is-on" : "")} onClick={() => setFilters({ ...filters, openNow: !filters.openNow })}>
          <Clock size={14} aria-hidden="true" /> {tr("Aberto agora")}
        </button>
        <button aria-pressed={!!filters.free} className={"chip small" + (filters.free ? " is-on" : "")} onClick={() => setFilters({ ...filters, free: !filters.free, paid: false })}>
          {tr("Gratuito")}
        </button>
        <button aria-expanded={showFilters} className={"chip small" + (showFilters ? " is-on" : "")} onClick={() => setShowFilters(!showFilters)}>
          {tf("Até {r}", { r: radiusText(radiusDraft) })}
        </button>
        <button aria-expanded={showFilters} aria-controls="tv-filters" className={"chip small tv-filter-btn" + (filterCount ? " has-count" : "")} onClick={() => setShowFilters(!showFilters)}>
          <SlidersHorizontal size={14} aria-hidden="true" /> {tr("Filtros")}
          {filterCount > 0 && <span className="tv-count">{filterCount}</span>}
        </button>
      </div>
      {showFilters && (
        <div className="traveler-filter-panel" id="tv-filters">
          <label className="tv-radius">
            <span>
              {tr("Buscar em até")} <b>{radiusText(radiusDraft)}</b>
            </span>
            <input
              type="range"
              min={0}
              max={RADIUS_STEPS.length - 1}
              step={1}
              value={radiusIndex}
              onChange={(e) => setRadiusDraft(RADIUS_STEPS[Number(e.target.value)])}
              aria-valuetext={radiusText(radiusDraft)}
            />
            <span className="tv-radius-scale" aria-hidden="true">
              {RADIUS_STEPS.map((r) => (
                <small key={r}>{radiusText(r)}</small>
              ))}
            </span>
          </label>
          <fieldset className="tv-seg">
            <legend>{tr("Preço")}</legend>
            {(
              [
                ["all", "Todos"],
                ["free", "Gratuitos"],
                ["paid", "Pagos"],
              ] as const
            ).map(([k, label]) => {
              const on = k === "all" ? !filters.free && !filters.paid : !!filters[k];
              return (
                <button key={k} type="button" aria-pressed={on} className={on ? "is-on" : ""} onClick={() => setFilters({ ...filters, free: k === "free", paid: k === "paid" })}>
                  {tr(label)}
                </button>
              );
            })}
          </fieldset>
          <div className="tv-toggles">
            {(
              [
                ["openNow", "Aberto agora (com horário registrado)"],
                ["accessible", "Acessível para cadeira de rodas"],
                ["notVisited", "Esconder os que já visitei"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="check">
                <input type="checkbox" checked={!!filters[k]} onChange={(e) => setFilters({ ...filters, [k]: e.target.checked })} /> {tr(label)}
              </label>
            ))}
          </div>
          <label className="tv-sort">
            {tr("Ordenar por")}
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="near">{tr("Mais próximos")}</option>
              <option value="relevance">{tr("Relevância")}</option>
              <option value="name">{tr("Ordem alfabética")}</option>
            </select>
          </label>
          <div className="tv-filter-actions">
            <button className="text-button small" disabled={!filterCount && radiusDraft === 1000 && sort === "near"} onClick={() => { setFilters({}); setRadiusDraft(1000); setSort("near"); }}>
              {tr("Limpar filtros")}
            </button>
            <button className="secondary small" onClick={() => setShowFilters(false)}>
              {tr("Pronto")}
            </button>
          </div>
        </div>
      )}
      </section>
      <div className="traveler-results-head">
        <p role="status">
          {loading ? (
            <>
              <Loader2 size={14} className="spin" aria-hidden="true" /> {loading}
            </>
          ) : (
            <>
              <b>{results.length === 1 ? tr("1 lugar") : tf("{n} lugares", { n: results.length })}</b> · {tr(cat.label)}
              {growing && (
                <span className="tv-growing">
                  {" · "}
                  <Loader2 size={12} className="spin" aria-hidden="true" /> {tr("buscando mais…")}
                </span>
              )}
            </>
          )}
        </p>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={tr("Ordenar por")}>
          <option value="near">{tr("Mais próximos")}</option>
          <option value="relevance">{tr("Relevância")}</option>
          <option value="name">{tr("Ordem alfabética")}</option>
        </select>
      </div>
      {areaMoved && (
        <button
          className="secondary small tv-area"
          onClick={() => {
            if (!mapCenter) return;
            setSearchAt(mapCenter);
            void load(cat.sources, mapCenter, radius, kinds, true);
          }}
        >
          <Search size={14} /> {tr("Buscar nesta área do mapa")}
        </button>
      )}
    </div>
  );

  const nearList = !center ? (
    <p className="traveler-empty">{tr("Aguardando sua localização. Você também pode tocar no mapa para escolher onde está.")}</p>
  ) : error ? (
    <div className="traveler-empty" role="alert">
      <p>{error}</p>
      <button className="secondary small" onClick={() => load(cat.sources, center, radius, kinds, true)}>
        {tr("Tentar de novo")}
      </button>
    </div>
  ) : !results.length && !loading ? (
    <p className="traveler-empty">
      {cat.sources.every((s) => loadedFor[s]) ? tr("Nada encontrado com esses filtros neste raio. Aumente o raio ou tire um filtro.") : osmSource ? tr("Escolha o que procurar e toque em Buscar.") : tr("Procurando lugares por perto…")}
    </p>
  ) : (
    <ul className="traveler-cards" ref={listEl}>
      {results.slice(0, shownCount).map(({ place: p, km }) => (
        <PlaceCard
          key={p.id}
          place={p}
          km={km}
          visited={visited.has(p.id)}
          saved={wishedIds.has(p.id)}
          active={hovered === p.id}
          onOpen={() => openPlace(p, "list")}
          onHover={(on) => setHovered(on ? p.id : undefined)}
          onRoute={() => {
            openPlace(p, "list");
            void go("foot", p);
          }}
          onSave={() => saveWish(p)}
        />
      ))}
      {(results.length > shownCount || canGrow) && (
        <li className="tv-more">
          {results.length > shownCount ? (
            <button className="secondary small" onClick={() => setShownCount((n) => n + 60)}>
              {tf("Mostrar mais {n}", { n: Math.min(60, results.length - shownCount) })}
            </button>
          ) : (
            <>
              <span>{tr("Ainda há lugares do OpenStreetMap neste raio.")}</span>
              <button className="secondary small" onClick={continueSearch}>
                <RefreshCw size={14} /> {tr("Buscar mais lugares")}
              </button>
            </>
          )}
        </li>
      )}
    </ul>
  );

  let body: React.ReactNode;
  if (selected) body = <div className="traveler-scroll">{details}</div>;
  else if (tab === "near")
    body = (
      <div className="traveler-near">
        {nearControls}
        <div className="traveler-scroll traveler-results">
          {today}
          {nearList}
          <details className="tv-section-card tv-options"><summary>{tr("Sobre os dados")}</summary><p className="traveler-source">{tr("Dados: OpenStreetMap, Wikidata e Wikipédia. Horários, preços e acessibilidade só aparecem quando registrados. Avaliações não são exibidas porque essas fontes não as têm.")}</p></details>
        </div>
      </div>
    );
  else if (tab === "now")
    body = (
      <div className="traveler-scroll traveler-pane">
        <div className="traveler-groups" role="group" aria-label={tr("O que você quer agora?")}>
          {presets.map((p) => (
            <button
              key={p.id}
              aria-pressed={preset?.id === p.id}
              className={"chip" + (preset?.id === p.id ? " is-on" : "")}
              onClick={() => {
                setPreset(p);
                if (origin) void load(p.id === "eat" ? ["food"] : ["attractions"], origin, radius);
              }}
            >
              {tr(p.label)}
            </button>
          ))}
        </div>
        {!preset ? (
          <p className="traveler-empty">{tr("Escolha uma opção. As sugestões usam a distância a pé, o horário registrado e o que você já visitou.")}</p>
        ) : loading ? (
          <p className="traveler-empty" role="status">
            <Loader2 size={16} className="spin" /> {loading}
          </p>
        ) : !nowSuggestions.length ? (
          <p className="traveler-empty">{needsFood ? tr("Buscando lugares para comer…") : tr("Nenhuma sugestão cabe nessa opção aqui perto. Tente outra ou aumente o raio em Perto de mim.")}</p>
        ) : (
          <ul className="traveler-cards">
            {nowSuggestions.map((s) => (
              <PlaceCard
                key={s.place.id}
                place={s.place}
                km={s.km}
                visited={false}
                saved={wishedIds.has(s.place.id)}
                extra={[...s.why.map((w) => tr(w)), tf("~{min} min de visita", { min: s.visit })]}
                onOpen={() => openPlace(s.place, "list")}
                onHover={(on) => setHovered(on ? s.place.id : undefined)}
                onRoute={() => {
                  openPlace(s.place, "list");
                  void go("foot", s.place);
                }}
                onSave={() => saveWish(s.place)}
              />
            ))}
          </ul>
        )}
        <p className="traveler-source">{tr("Tempos de caminhada e de visita são estimativas.")}</p>
      </div>
    );
  else if (tab === "walk")
    body = (
      <div className="traveler-scroll traveler-pane">
        <div className="traveler-filters">
          <label>
            {tr("Tempo disponível")}
            <select value={walkTime} onChange={(e) => setWalkTime(Number(e.target.value))}>
              {[60, 120, 180, 240, 360].map((m) => (
                <option key={m} value={m}>
                  {tf("{h} h", { h: m / 60 })}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={endWithFood} onChange={(e) => setEndWithFood(e.target.checked)} /> {tr("Terminar num café ou restaurante")}
          </label>
          <button
            className="primary small"
            disabled={!origin || !!loading}
            onClick={async () => {
              if (!origin) return;
              await load(endWithFood ? ["attractions", "food"] : ["attractions"], origin, radius);
              setPlan(undefined);
            }}
          >
            <Sparkles size={14} /> {tr("Montar roteiro")}
          </button>
        </div>
        <WalkPlanView
          origin={origin}
          pool={pool}
          minutes={walkTime}
          endWithFood={endWithFood}
          visited={visited}
          plan={plan}
          setPlan={setPlan}
          loading={!!loading}
          trips={trips}
          onOpen={(p) => openPlace(p, "list")}
          onSaveCollection={(name) => {
            let next = wishes;
            for (const s of plan?.stops ?? []) next = addWish(next, toSaved(s.place), name).list;
            setWishes(next);
            saveWishes(next);
            setNotice(tf("Roteiro salvo em {name}.", { name }));
          }}
          onAddToTrip={async (trip, day) => {
            let next = trip;
            let added = 0;
            for (const s of plan?.stops ?? []) {
              try {
                next = addToItinerary(next, toSaved(s.place), { day });
                added++;
              } catch {
                /* já estava no roteiro */
              }
            }
            if (added && (await onSaveTrip(next))) setNotice(tf("{count} lugares adicionados ao dia {day} de {trip}.", { count: added, day, trip: trip.title }));
            else if (!added) setNotice(tr("Esses lugares já estavam no roteiro."));
          }}
        />
      </div>
    );
  else
    body = (
      <div className="traveler-scroll">
        <WishList
          wishes={wishes}
          origin={origin}
          onOpen={(p) => openPlace(p, "list")}
          onRemove={(id, c) => {
            const next = removeWish(wishes, id, c);
            setWishes(next);
            saveWishes(next);
          }}
          onVisited={(id, v) => {
            const next = markVisited(wishes, id, v);
            setWishes(next);
            saveWishes(next);
          }}
        />
      </div>
    );

  const noticeBar = notice && (
    <p className="traveler-notice" role="status">
      <Check size={14} /> {notice}
      <button className="icon-button" aria-label={tr("Fechar aviso")} onClick={() => setNotice(undefined)}>
        <X size={14} />
      </button>
    </p>
  );
  const summary = selected ? selected.name : tab === "near" ? (loading ? loading : `${results.length === 1 ? tr("1 lugar") : tf("{n} lugares", { n: results.length })} · ${tr(cat.label)}`) : tr(tab === "now" ? "O que fazer agora?" : tab === "walk" ? "Roteiro a pé" : "Quero conhecer");

  // Painel do celular: arrastar a alça muda a altura (recolhido, meio, cheio).
  const drag = useRef<{ y: number; h: number } | null>(null);
  const sheetEl = useRef<HTMLElement>(null);
  const [dragH, setDragH] = useState<number>();
  const onHandleDown = (e: ReactPointerEvent) => {
    if (!sheetEl.current) return;
    drag.current = { y: e.clientY, h: sheetEl.current.getBoundingClientRect().height };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onHandleMove = (e: ReactPointerEvent) => {
    if (!drag.current) return;
    const h = Math.min(innerHeight - 70, Math.max(120, drag.current.h - (e.clientY - drag.current.y)));
    if (Math.abs(e.clientY - drag.current.y) > 6) setDragH(h);
  };
  const onHandleUp = () => {
    const d = drag.current;
    drag.current = null;
    if (dragH === undefined) {
      if (d) setSheet(sheet === "peek" ? "half" : sheet === "half" ? "full" : "peek");
      return;
    }
    const snaps: [SheetState, number][] = [
      ["peek", 150],
      ["half", innerHeight * 0.52],
      ["full", innerHeight - 76],
    ];
    setSheet(snaps.reduce((best, s) => (Math.abs(s[1] - dragH) < Math.abs(best[1] - dragH) ? s : best))[0]);
    setDragH(undefined);
  };

  const status = <GpsStatus gps={gps} fix={fix} choosing={choosing} />;

  return (
    <div className={"traveler" + (wide && !panelOpen ? " is-collapsed" : "")} role="dialog" aria-modal="true" aria-label={tr("Modo Viajante")}>
      <div ref={mapEl} className="traveler-map" aria-label={tr("Mapa")} />

      {wide ? (
        <aside className="traveler-panel" aria-label={tr("Lugares e ações")} hidden={!panelOpen}>
          <header className="traveler-head">
            <div>
              <h2>{tr("Modo Viajante")}</h2>
              {(region || (region === undefined && origin)) && (
                <p className="traveler-region">
                  <MapPin size={13} aria-hidden="true" /> {region || tr("Localizando a cidade…")}
                </p>
              )}
            </div>
            <button className="icon-button" aria-label={tr("Atualizar localização")} title={tr("Atualizar localização")} onClick={refreshLocation}>
              <RefreshCw size={17} />
            </button>
            <button className="icon-button" aria-label={tr("Recolher painel")} title={tr("Recolher painel")} onClick={() => setPanelOpen(false)}>
              <PanelLeftClose size={18} />
            </button>
            <button className="traveler-exit" onClick={onClose}>
              <X size={16} /> <span>{tr("Encerrar")}</span>
            </button>
          </header>
          {status}
          {searchBox}
          {tabs}
          {noticeBar}
          <div className="traveler-body">{body}</div>
        </aside>
      ) : (
        <div className="traveler-top">
          <button className="traveler-exit" onClick={onClose} aria-label={tr("Encerrar")}>
            <ArrowLeft size={18} /> <span>{tr("Encerrar")}</span>
          </button>
          {searchBox}
        </div>
      )}

      <div className="traveler-fabs">
        {wide && !panelOpen && (
          <button className="traveler-fab" aria-label={tr("Mostrar painel")} title={tr("Mostrar painel")} onClick={() => setPanelOpen(true)}>
            <PanelLeftOpen size={20} />
          </button>
        )}
        <button className={"traveler-fab" + (following && gps === "on" ? " is-on" : "")} aria-label={tr("Minha localização")} title={tr("Minha localização")} onClick={recenter} disabled={!fix}>
          {following && gps === "on" ? <Navigation size={20} /> : <LocateFixed size={20} />}
        </button>
        <button className={"traveler-fab" + (choosing ? " is-on" : "")} aria-pressed={choosing} aria-label={tr("Escolher minha posição no mapa")} title={tr("Escolher minha posição no mapa")} onClick={() => setChoosing(!choosing)}>
          <MapPin size={20} />
        </button>
      </div>

      {!wide && (
        <section ref={sheetEl} className={"traveler-sheet is-" + sheet + (dragH !== undefined ? " is-dragging" : "")} style={dragH !== undefined ? { height: dragH } : undefined} aria-label={tr("Lugares e ações")}>
          <button
            className="traveler-handle"
            aria-label={sheet === "full" ? tr("Recolher painel") : tr("Expandir painel")}
            onPointerDown={onHandleDown}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleUp}
            onPointerCancel={() => {
              drag.current = null;
              setDragH(undefined);
            }}
          >
            <span aria-hidden="true" />
            {sheet === "full" ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
          </button>
          <div className="traveler-peek">
            <b>{summary}</b>
            {status}
          </div>
          {sheet !== "peek" && tabs}
          {noticeBar}
          <div className="traveler-body" hidden={sheet === "peek"}>
            {body}
          </div>
        </section>
      )}
    </div>
  );
}

const categoryText = (p: Place) => serviceLabel(p.category) ?? categories[p.category] ?? "Lugar";
const distanceText = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${formatNumber(km, 1)} km`);
const activityPlace = (a: Trip["activities"][number]): Place => ({
  id: a.placeId || "activity:" + a.id, name: a.title, coordinates: a.coordinates!, category: "other", address: a.address, city: "", country: "", source: "", retrievedAt: "", tags: {},
});
const stayPlace = (s: NonNullable<Trip["stays"]>[number]): Place => ({
  id: "stay:" + s.id, name: s.name, coordinates: s.coordinates!, category: "other", address: s.address, city: s.city, country: "", source: "", retrievedAt: "", tags: { stay: "yes" },
});

function GpsStatus({ gps, fix, choosing }: { gps: string; fix?: Fix; choosing: boolean }) {
  useLanguage();
  if (choosing) return <p className="traveler-gps is-choose">{tr("Toque no mapa no lugar onde você está.")}</p>;
  if (fix?.manual) return <p className="traveler-gps">{tr("Posição escolhida no mapa. O GPS não está sendo usado.")}</p>;
  if (gps === "on" && fix)
    return (
      <p className="traveler-gps is-on">
        <span className="traveler-live" aria-hidden="true" /> {tf("Localização ao vivo · precisão de cerca de {m} m", { m: Math.round(fix.accuracy ?? 0) })}
      </p>
    );
  if (gps === "asking") return <p className="traveler-gps">{tr("Pedindo sua localização ao navegador…")}</p>;
  if (gps === "denied") return <p className="traveler-gps is-warn">{tr("Localização negada. Toque no mapa ou busque um endereço para escolher onde você está.")}</p>;
  return <p className="traveler-gps is-warn">{tr("Localização indisponível neste aparelho. Toque no mapa ou busque um endereço.")}</p>;
}

function PlaceCard(props: { place: Place; km: number; visited: boolean; saved: boolean; active?: boolean; extra?: string[]; onOpen: () => void; onHover: (on: boolean) => void; onRoute: () => void; onSave: () => void }) {
  useLanguage();
  const { place: p, km } = props;
  const open = openNow(p);
  const photo = verifiedPhoto(p, 160);
  const [failed, setFailed] = useState(false);
  const c = categoryOf(p);
  const Icon = categoryIcons[c];
  return (
    <li className={"tv-card" + (props.active ? " is-active" : "")} data-place={p.id} onMouseEnter={() => props.onHover(true)} onMouseLeave={() => props.onHover(false)}>
      <button className="tv-card-main" onClick={props.onOpen} onFocus={() => props.onHover(true)} onBlur={() => props.onHover(false)}>
        <span className="tv-thumb" style={{ ["--c" as string]: colorOf(p) }}>
          {photo && !failed ? <img src={photo.url} alt="" loading="lazy" onError={() => setFailed(true)} /> : <Icon size={20} aria-hidden="true" />}
        </span>
        <span className="tv-card-text">
          <b>{p.name}</b>
          <small>
            {tr(categoryText(p))} · {distanceText(km)} · {tf("{min} min a pé", { min: walkMinutes(km) })}
          </small>
          <span className="tv-badges">
            {open === true && <em className="is-open">{tr("Aberto agora")}</em>}
            {open === false && <em className="is-closed">{tr("Fechado agora")}</em>}
            {p.tags.fee === "no" && !props.extra?.length && <em>{tr("Gratuito")}</em>}
            {props.visited && <em>{tr("Visitado")}</em>}
          </span>
          {!!props.extra?.length && <small className="traveler-why">{props.extra.join(" · ")}</small>}
        </span>
      </button>
      <span className="tv-card-actions">
        <button className="icon-button" aria-label={tf("Como chegar a {name}", { name: p.name })} title={tr("Como chegar")} onClick={props.onRoute}>
          <Navigation size={16} />
        </button>
        <button className={"icon-button" + (props.saved ? " is-saved" : "")} aria-pressed={props.saved} aria-label={props.saved ? tf("{name} está salvo", { name: p.name }) : tf("Salvar {name}", { name: p.name })} title={props.saved ? tr("Salvo") : tr("Salvar")} onClick={props.onSave}>
          {props.saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
        </button>
      </span>
    </li>
  );
}

function PlaceDetails(props: {
  place: Place;
  origin?: Point;
  visited: boolean;
  wished: boolean;
  collections: string[];
  route?: TravelRoute;
  routing?: Mode;
  routeError?: string;
  trips: Trip[];
  onBack: () => void;
  onRoute: (m: Mode) => void;
  onWish: (collection: string) => void;
  onVisited: () => void;
  onAddToTrip: (trip: Trip, day: number) => void;
}) {
  useLanguage();
  const { place: p, origin, route } = props;
  const photo = verifiedPhoto(p, 640);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [collection, setCollection] = useState(props.collections[0] ?? defaultCollection);
  const [newCollection, setNewCollection] = useState("");
  const [tripId, setTripId] = useState(props.trips[0]?.id ?? "");
  const [day, setDay] = useState(1);
  const [steps, setSteps] = useState(false);
  const km = origin ? distanceKm(origin, p.coordinates) : undefined;
  const ext = externalRoutes(origin, p.coordinates, p.name);
  const open = openNow(p);
  const access = accessibilityOf(p.tags);
  const trip = props.trips.find((t) => t.id === tripId);
  return (
    <div className="traveler-details">
      <button className="text-button small traveler-back" onClick={props.onBack}>
        <ArrowLeft size={15} /> {tr("Voltar à lista")}
      </button>
      <div className="traveler-photo">
        {photo && !photoFailed ? (
          <img src={photo.url} alt={tf("Foto de {name}", { name: p.name })} loading="lazy" onError={() => setPhotoFailed(true)} />
        ) : (
          <span className="traveler-nophoto">
            <ImageOff size={22} aria-hidden="true" /> {tr("Sem foto verificada deste lugar")}
          </span>
        )}
      </div>
      <h2>{p.name}</h2>
      <p className="traveler-meta">
        {tr(categoryText(p))}
        {km !== undefined && ` · ${distanceText(km)} · ${tf("{min} min a pé", { min: walkMinutes(km) })} (${tr("estimativa")})`}
      </p>
      {p.tags.description && <p className="traveler-desc">{p.tags.description}</p>}
      <ul className="traveler-facts">
        {addressOf(p) && (
          <li>
            <MapPin size={15} aria-hidden="true" /> {addressOf(p)}
          </li>
        )}
        {p.tags.opening_hours && (
          <li>
            <Clock size={15} aria-hidden="true" /> <span>{p.tags.opening_hours}</span>
            {open !== undefined && <b className={open ? "is-open" : "is-closed"}>{open ? tr("Aberto agora") : tr("Fechado agora")}</b>}
          </li>
        )}
        {p.tags.fee && <li>{p.tags.fee === "no" ? tr("Entrada gratuita (segundo o OpenStreetMap)") : tr("Entrada paga (segundo o OpenStreetMap)")}</li>}
        {access.map((a) => (
          <li key={a}>
            <Accessibility size={15} aria-hidden="true" /> {tr(a)}
          </li>
        ))}
        {p.website && (
          <li>
            <Globe size={15} aria-hidden="true" />{" "}
            <a href={p.website} target="_blank" rel="noreferrer">
              {tr("Site oficial")}
            </a>
          </li>
        )}
        {(p.tags.phone || p.tags["contact:phone"]) && (
          <li>
            <Phone size={15} aria-hidden="true" /> <a href={"tel:" + (p.tags.phone || p.tags["contact:phone"]).split(";")[0].replace(/\s/g, "")}>{p.tags.phone || p.tags["contact:phone"]}</a>
          </li>
        )}
      </ul>

      <h3>{tr("Como chegar")}</h3>
      <div className="traveler-modes">
        {(
          [
            ["foot", "A pé", Footprints],
            ["bike", "Bicicleta", Bike],
            ["car", "Carro", Car],
          ] as const
        ).map(([m, label, Icon]) => (
          <button key={m} className={"secondary small" + (route?.mode === m ? " is-on" : "")} disabled={!origin || !!props.routing} onClick={() => props.onRoute(m)}>
            {props.routing === m ? <Loader2 size={15} className="spin" /> : <Icon size={15} />} {tr(label)}
          </button>
        ))}
      </div>
      {!origin && <p className="traveler-empty">{tr("Ative a localização ou escolha onde você está no mapa.")}</p>}
      {props.routeError && <p className="traveler-error" role="alert">{props.routeError}</p>}
      {route && (
        <div className="traveler-route">
          <p>
            <b>{distanceText(route.km)}</b> · <b>{tf("{min} min", { min: route.minutes })}</b> <small>· {route.provider}</small>
          </p>
          {!!route.steps.length && (
            <>
              <button className="text-button small" aria-expanded={steps} onClick={() => setSteps(!steps)}>
                {steps ? tr("Esconder instruções") : tf("Ver {count} instruções", { count: route.steps.length })}
              </button>
              {steps && (
                <ol className="traveler-steps">
                  {route.steps.map((s, i) => (
                    <li key={i}>
                      {s.text}
                      {s.meters > 0 && <small> · {distanceText(s.meters / 1000)}</small>}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      )}
      <div className="traveler-external">
        <a href={ext.googleTransit} target="_blank" rel="noreferrer" className="secondary small">
          <Train size={15} /> {tr("Transporte público")} <ExternalLink size={12} />
        </a>
        <a href={route?.mode === "car" ? ext.googleCar : route?.mode === "bike" ? ext.googleBike : ext.googleWalk} target="_blank" rel="noreferrer" className="secondary small">
          Google Maps <ExternalLink size={12} />
        </a>
        <a href={route?.mode === "car" ? ext.appleCar : ext.appleWalk} target="_blank" rel="noreferrer" className="secondary small">
          Apple Maps <ExternalLink size={12} />
        </a>
        <a href={ext.waze} target="_blank" rel="noreferrer" className="secondary small">
          Waze <ExternalLink size={12} />
        </a>
      </div>
      <p className="traveler-source">{tr("Transporte público com linhas e horários abre no app de mapas: o Gomes pelo Mundo não inventa linhas nem horários.")}</p>

      {!!props.trips.length && <h3>{tr("Adicionar ao roteiro")}</h3>}
      {!!props.trips.length && (
        <div className="traveler-save">
          <select value={tripId} onChange={(e) => setTripId(e.target.value)} aria-label={tr("Viagem")}>
            {props.trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <label>
            {tr("Dia")}
            <input type="number" min={1} max={366} value={day} onChange={(e) => setDay(Math.max(1, Number(e.target.value) || 1))} />
          </label>
          <button className="secondary small" disabled={!trip} onClick={() => trip && props.onAddToTrip(trip, day)}>
            <Plus size={15} /> {tr("Adicionar ao roteiro")}
          </button>
        </div>
      )}
      <h3>{tr("Guardar")}</h3>
      <div className="traveler-save">
        <select value={collection} onChange={(e) => setCollection(e.target.value)} aria-label={tr("Coleção")}>
          {[...new Set([defaultCollection, ...props.collections])].map((c) => (
            <option key={c} value={c}>
              {tr(c)}
            </option>
          ))}
        </select>
        <input value={newCollection} onChange={(e) => setNewCollection(e.target.value)} placeholder={tr("ou nova coleção")} aria-label={tr("Nova coleção")} maxLength={60} />
        <button className="primary small" onClick={() => props.onWish(newCollection.trim() || collection)}>
          <BookmarkPlus size={15} /> {tr("Quero conhecer")}
        </button>
        <button className={"secondary small" + (props.visited ? " is-on" : "")} aria-pressed={props.visited} onClick={props.onVisited}>
          <Check size={15} /> {props.visited ? tr("Visitado") : tr("Marcar como visitado")}
        </button>
      </div>
      {p.source && (
        <p className="traveler-source">
          <a href={p.source} target="_blank" rel="noreferrer">
            {tr("Ver a fonte")}
          </a>
        </p>
      )}
    </div>
  );
}

function WalkPlanView(props: {
  origin?: Point;
  pool: Place[];
  minutes: number;
  endWithFood: boolean;
  visited: Set<string>;
  plan?: WalkPlan;
  setPlan: (p: WalkPlan | undefined) => void;
  loading: boolean;
  trips: Trip[];
  onOpen: (p: Place) => void;
  onSaveCollection: (name: string) => void;
  onAddToTrip: (trip: Trip, day: number) => void;
}) {
  useLanguage();
  const { origin, pool, minutes, endWithFood, visited, plan, setPlan } = props;
  const [tripId, setTripId] = useState(props.trips[0]?.id ?? "");
  const [day, setDay] = useState(1);
  useEffect(() => {
    if (origin && pool.length && !plan) setPlan(planWalk(pool, origin, minutes, { endWithFood, visited }));
  }, [origin, pool.length, minutes, endWithFood, plan]);
  if (!origin) return <p className="traveler-empty">{tr("Ative a localização ou escolha onde você está no mapa.")}</p>;
  if (props.loading) return <p className="traveler-empty">{tr("Procurando lugares por perto…")}</p>;
  if (!plan) return <p className="traveler-empty">{tr("Escolha o tempo e toque em Montar roteiro.")}</p>;
  if (!plan.stops.length) return <p className="traveler-empty">{tr("Não há lugares que caibam nesse tempo aqui perto. Aumente o tempo.")}</p>;
  const trip = props.trips.find((t) => t.id === tripId);
  return (
    <>
      <p className="traveler-summary">
        {tf("{count} paradas · {km} km a pé · cerca de {h} h {m} min", { count: plan.stops.length, km: formatNumber(plan.km, 1), h: Math.floor(plan.totalMinutes / 60), m: plan.totalMinutes % 60 })}
      </p>
      <ol className="traveler-plan">
        {plan.stops.map((s, i) => (
          <li key={s.place.id}>
            <button className="traveler-row" onClick={() => props.onOpen(s.place)}>
              <span className="traveler-step-n">{i + 1}</span>
              <span className="traveler-row-text">
                <b>{s.place.name}</b>
                <small>{tf("{walk} min a pé · ~{visit} min no lugar · chega em ~{at} min", { walk: s.walk, visit: s.visit, at: s.arrive })}</small>
              </span>
            </button>
            <span className="traveler-plan-actions">
              <button className="icon-button" aria-label={tr("Subir")} disabled={i === 0} onClick={() => setPlan(reorder(plan, origin, i, -1))}>
                <ArrowUp size={15} />
              </button>
              <button className="icon-button" aria-label={tr("Descer")} disabled={i === plan.stops.length - 1} onClick={() => setPlan(reorder(plan, origin, i, 1))}>
                <ArrowDown size={15} />
              </button>
              <button className="icon-button" aria-label={tr("Remover parada")} onClick={() => setPlan(removeStop(plan, origin, i))}>
                <X size={15} />
              </button>
            </span>
          </li>
        ))}
      </ol>
      <p className="traveler-source">{tr("Caminho no mapa em linha reta; tempos estimados. Use Como chegar em cada parada para o caminho real.")}</p>
      <div className="traveler-save">
        <button className="secondary small" onClick={() => props.onSaveCollection(tf("Roteiro de {date}", { date: new Date().toLocaleDateString(getLocale()) }))}>
          <BookmarkPlus size={15} /> {tr("Salvar em Quero conhecer")}
        </button>
        <button className="text-button small" onClick={() => setPlan(planWalk(pool, origin, minutes, { endWithFood, visited }))}>
          <Compass size={15} /> {tr("Refazer")}
        </button>
      </div>
      {!!props.trips.length && (
        <div className="traveler-save">
          <select value={tripId} onChange={(e) => setTripId(e.target.value)} aria-label={tr("Viagem")}>
            {props.trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <label>
            {tr("Dia")}
            <input type="number" min={1} max={366} value={day} onChange={(e) => setDay(Math.max(1, Number(e.target.value) || 1))} />
          </label>
          <button className="secondary small" disabled={!trip} onClick={() => trip && props.onAddToTrip(trip, day)}>
            <Plus size={15} /> {tr("Adicionar à viagem")}
          </button>
        </div>
      )}
    </>
  );
}

function WishList({ wishes, origin, onOpen, onRemove, onVisited }: { wishes: WishItem[]; origin?: Point; onOpen: (p: Place) => void; onRemove: (id: string, collection: string) => void; onVisited: (id: string, v: boolean) => void }) {
  useLanguage();
  const groups = collections(wishes);
  if (!wishes.length) return <p className="traveler-empty">{tr("Nada salvo ainda. Abra um lugar e toque em Quero conhecer.")}</p>;
  return (
    <div className="traveler-pane">
      {groups.map((g) => (
        <section key={g.name} className="traveler-wish-group">
          <h3>
            {tr(g.name)} <small>{g.count}</small>
          </h3>
          <ul className="traveler-list">
            {wishes
              .filter((w) => w.collection === g.name)
              .map((w) => {
                const p = w.place as Place;
                const km = origin && p.coordinates ? distanceKm(origin, p.coordinates) : undefined;
                return (
                  <li key={w.place.id + g.name} className="traveler-wish">
                    <button className="traveler-row" disabled={!p.coordinates} onClick={() => onOpen(p)}>
                      <span className="traveler-dot" style={{ background: colorOf(p) }} aria-hidden="true" />
                      <span className="traveler-row-text">
                        <b>{p.name}</b>
                        <small>
                          {tr(categoryText(p))}
                          {km !== undefined ? " · " + distanceText(km) : ""}
                          {w.visitedAt ? " · " + tr("Visitado") : ""}
                        </small>
                      </span>
                    </button>
                    <span className="traveler-plan-actions">
                      <button className="icon-button" aria-pressed={!!w.visitedAt} aria-label={w.visitedAt ? tr("Desmarcar visitado") : tr("Marcar como visitado")} onClick={() => onVisited(w.place.id, !w.visitedAt)}>
                        <Check size={15} />
                      </button>
                      <button className="icon-button" aria-label={tr("Remover")} onClick={() => onRemove(w.place.id, g.name)}>
                        <X size={15} />
                      </button>
                    </span>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}
