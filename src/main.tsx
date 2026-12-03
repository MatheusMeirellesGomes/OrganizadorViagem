import { tf } from "./i18n";
import { t as tr, translate as tLabel, useLanguage, getLocale, i18nReady } from "./i18n";
import React, { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CalendarCheck,
  TicketsPlane,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronRight,
  Compass,
  PlaneTakeoff,
  Download,
  ExternalLink,
  Globe2,
  Heart,
  ImagePlus,
  LayoutDashboard,
  Map,
  MapPin,
  Menu,
  Plus,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
  Wallet,
  X,
  Plane,
  BookOpen,
  LogIn,
  LogOut,
  Cloud,
  HardDrive,
  Navigation,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import {
  dateLabel,
  moveActivity,
  newTrip,
  pictures,
  coverLabels,
  statusLabels,
  uid,
  countByScope,
  matchesScope,
  tripScope,
  scopeLabels,
} from "./model";
import type { ScopeFilter, Trip, TripScope } from "./model";
const localModeKey = "gomes-modo-local";
const repository = supabase ? supabaseRepository(supabase) : null;
import { localKey, readLocal, saveLocal, supabase } from "./store";
import "./style.css";
// Shared by the catalog, saved places, itinerary builder and route planner.
// Loaded eagerly so those screens are styled even before the catalog chunk.
import "./catalog.css";
// Chips, labels and dialogs shared by Explorar, the planner and Travel Mode.
import "./explore/explore.css";
import "./etapa16.css";
import "./mobile.css";
import "./theme-dark.css";
import "./theme.css";
import "./nav.css";
import "./space.css";
import "./explore/explore-layout.css";
import "./fase2.css";
import "./profile/character.css";
import { applyTheme, watchSystemTheme } from "./theme";
import { ThemeSetting } from "./ThemeSetting";
import { TourHost, TourSetting } from "./tour/TourHost";
import { downloadOffline, parseBackup } from "./offline";
import { formatMoney, formatNumber } from "./i18n";
import { decor, hideOnError } from "./decor";
import { ConflictError, friendlyError } from "./errors";
import {
  clearAccountCaches,
  persistWithVersion,
  readAccountCache,
  supabaseRepository,
  writeAccountCache,
  type RemoteRow,
} from "./remote";
import { TravelMap, Catalog, TravelerMode, preloadHeavyParts } from "./LazyMaps";
import type { Coordinates } from "./TravelMap";
import { TravelMode } from "./TravelMode";
import { PhotoGallery } from "./PhotoGallery";
import { PrivatePhoto } from "./PrivatePhoto";
import { compressPhoto } from "./photos";
import { blobDataUrl } from "./backup";
import { RoutePlanner } from "./RoutePlanner";
import { DayMeals } from "./DayMeals";
import { BudgetPanel } from "./BudgetPanel";
import { applyOps, diffOps, onlyQueueable, readOutbox, writeOutbox } from "./outbox";
import { SharePanel, AssistantPanel } from "./SharePanel";
import { acceptInvite, takeInviteFromUrl } from "./sharing";
import { MealFinder } from "./LazyMaps";
import type { MealRequest } from "./explore/MealFinder";
import { isMealActivity, mealTime } from "./meals";
import { estimateTravel } from "./planner";
import { SavedPlaces } from "./SavedPlaces";

import { portableTrips } from "./backup";
import { HomeMetrics } from "./home/HomeMetrics";
import { AuthScene } from "./home/AuthScene";
import { TransportPanel } from "./journey/TransportPanel";
import { secretStore } from "./journey/secrets";
import { ProfileAvatar } from "./profile/ProfileAvatar";
import { firstName as profileFirstName, loadProfile, saveProfile, type Profile } from "./profile/profile";
import { readAccountProfile, saveAccountProfile } from "./profile/account";
import { NewTripForm } from "./home/NewTripForm";
import { WalletPanel } from "./journey/WalletPanel";
import { TripMapPanel } from "./journey/TripMapPanel";
import { PreparationPanel } from "./journey/PreparationPanel";
import { ReminderBanner } from "./journey/ReminderBanner";
import { isWalletCategory, walletCategories, type WalletCategory } from "./journey/wallet";
import { migratedElsewhere, pendingLocalTrips, prepareTripAssets, readMigrated } from "./migration";
import { StaysPanel, ReservationLinks } from "./StaysPanel";
import { TripCalendar } from "./TripCalendar";
import { MigrationPanel } from "./MigrationPanel";
import { HomeToday } from "./home/HomeToday";
import { DiaryPanel, GuidePanel, PlanPage, ProfilePage, ReservationsCenter, SearchPage } from "./LazyMaps";
import { loadWishes, mergeWishes, saveWishes } from "./traveler/wishlist";
import { startWishSync } from "./traveler/wishSync";
import type { SearchKind } from "./search/links";
import type { PlanSection } from "./plan/PlanPage";
type Page = "home" | "trips" | "bookings" | "search" | "explore" | "map" | "history" | "profile";
type Modal = "trip" | "activity" | "reservation" | null;
const nav = [
  { id: "home", label: "Visão geral", icon: LayoutDashboard },
  { id: "trips", label: "Minhas viagens", icon: PlaneTakeoff },
  { id: "bookings", label: "Central de Reservas", icon: CalendarCheck },
  { id: "search", label: "Planejar e Reservar", icon: TicketsPlane },
  { id: "explore", label: "Explorar", icon: Search },
  { id: "map", label: "Meu mapa", icon: Globe2 },
  { id: "history", label: "Histórico", icon: BookOpen },
] as const;
const pageTitles = {
  home: "Seu próximo caminho começa aqui.",
  trips: "Todos os seus próximos capítulos.",
  bookings: "Tudo o que você reservou, num lugar só.",
  search: "Quanto vai custar a sua viagem?",
  explore: "Encontre o que faz a viagem valer.",
  map: "O mundo, do seu jeito.",
  history: "Cada viagem tem seu lugar.",
  profile: "Uma experiência com a sua cara.",
};
function App() {
  useLanguage();
  const [travelMode, setTravelMode] = useState(false);
  const [mapTrip, setMapTrip] = useState(""),
    [mapPoint, setMapPoint] = useState<Coordinates | undefined>();
  const [searchKind, setSearchKind] = useState<SearchKind>("flights");
  const [planSection, setPlanSection] = useState<PlanSection>("resumo");
  const [page, setPage] = useState<Page>("home"),
    [trips, setTrips] = useState<Trip[]>(readLocal),
    [localChoice, setLocalChoice] = useState(() => {
      try {
        return localStorage.getItem(localModeKey) === "1";
      } catch {
        return false;
      }
    }),
    // Tela de login aberta a partir do modo visitante: entrar ou criar conta.
    [authIntent, setAuthIntent] = useState<"signin" | "signup" | null>(null),
    [migrationRound, setMigrationRound] = useState(0),
    // Modo Viajante: mapa com a posição ao vivo, aberto por cima do app.
    [traveler, setTraveler] = useState(false),
    [selected, setSelected] = useState<string | null>(null),
    [tab, setTab] = useState("Roteiro"),
    [mealRequest, setMealRequest] = useState<MealRequest>(),
    [modal, setModal] = useState<Modal>(null),
    [notice, setNotice] = useState(""),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all"),
    [day, setDay] = useState(1),
    [menu, setMenu] = useState(false),
    [session, setSession] = useState<Session | null>(null),
    [loading, setLoading] = useState(!!supabase),
    // "live": loaded from the account; "cache": read-only copy on this device.
    [accountSource, setAccountSource] = useState<"live" | "cache">("live"),
    [loadError, setLoadError] = useState(""),
    [staleTrip, setStaleTrip] = useState(false),
    [busy, setBusy] = useState(false),
    [online, setOnline] = useState(navigator.onLine),
    [profile, setProfile] = useState<Profile>(() => loadProfile(localStorage));
  const versions = useRef<Record<string, string>>({});
  // Owner of each account trip (shared trips belong to someone else).
  const owners = useRef<Record<string, string>>({});
  const importRef = useRef<HTMLInputElement>(null);
  const trip = trips.find((t) => t.id === selected);
  const firstName = profileFirstName(profile);
  useEffect(() => {
    // With an account, the profile saved in it wins; without one, this browser's.
    const fromAccount = session ? readAccountProfile(session.user.user_metadata) : undefined;
    setProfile(fromAccount ?? loadProfile(localStorage));
  }, [session?.user.id]);
  async function saveUserProfile(next: Profile): Promise<boolean> {
    try {
      if (session && supabase) await saveAccountProfile(supabase, next);
      else if (!saveProfile(localStorage, next)) throw new Error("O navegador não permitiu salvar. Libere espaço e tente de novo.");
      setProfile(next);
      return true;
    } catch (e) {
      setNotice(tr(e instanceof Error ? e.message : "Não foi possível salvar."));
      return false;
    }
  }
  useEffect(() => {
    if (!supabase) return;
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setNotice(tr("Não foi possível verificar sua sessão.")))
      .finally(() => setLoading(false));
    // Token refreshes also fire this event; only a sign-out swaps the data source.
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === "SIGNED_OUT") {
        setSelected(null);
        setTravelMode(false);
        versions.current = {};
        setLoadError("");
        setStaleTrip(false);
        setTrips(readLocal());
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const applyRows = (rows: RemoteRow[]) => {
    versions.current = Object.fromEntries(
      rows.map((r) => [r.id, r.updated_at]),
    );
    owners.current = Object.fromEntries(rows.map((r) => [r.id, r.user_id ?? ""]));
    setTrips(rows.map((r) => r.data));
  };
  const cacheTrips = (userId: string, list: Trip[]) =>
    writeAccountCache(
      userId,
      list
        .filter((t) => versions.current[t.id])
        .map((t) => ({
          id: t.id,
          data: t,
          updated_at: versions.current[t.id],
        })),
    );
  const loadAccount = useCallback(async (userId: string) => {
    if (!repository) return;
    setLoading(true);
    setLoadError("");
    try {
      let rows = await repository.list();
      // Travel Mode changes made offline: apply on top of the newest version.
      const queued = readOutbox(userId);
      if (queued.length) {
        const conflicts: string[] = [];
        for (const row of rows) {
          const ops = queued.filter((o) => o.tripId === row.id);
          if (!ops.length) continue;
          const result = applyOps(row.data, ops);
          conflicts.push(...result.conflicts.map((c) => c.title));
          if (result.applied) {
            const saved = await repository.update(result.trip, row.updated_at);
            rows = rows.map((r) => (r.id === saved.id ? saved : r));
          }
        }
        writeOutbox(userId, []);
        setNotice(
          conflicts.length
            ? tf("Alterações feitas sem internet foram enviadas. Mantivemos a versão do outro aparelho em: {items}.", { items: [...new Set(conflicts)].join(", ") })
            : tr("Alterações feitas sem internet foram enviadas para a sua conta."),
        );
      }
      applyRows(rows);
      setAccountSource("live");
      setStaleTrip(false);
      writeAccountCache(userId, rows);
    } catch (e) {
      const cache = readAccountCache(userId);
      if (cache) {
        const queued = readOutbox(userId);
        applyRows(cache.rows.map((r) => ({ ...r, data: applyOps(r.data, queued).trip })));
        setAccountSource("cache");
        setNotice(
          tf(
            "Sem conexão com a conta. Mostrando a cópia salva neste aparelho em {date}. Para editar, conecte-se à internet.",
            { date: new Date(cache.savedAt).toLocaleString(getLocale()) },
          ),
        );
      } else
        setLoadError(
          friendlyError(e, "Não foi possível carregar suas viagens da conta."),
        );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (session) {
      setAuthIntent(null);
      loadAccount(session.user.id);
    }
  }, [session?.user.id, loadAccount]);
  // Quero Conhecer na conta (só depois da migração 005; sem ela, fica no aparelho).
  useEffect(() => {
    if (!supabase || !session?.user.id) return;
    return startWishSync(supabase, session.user.id);
  }, [session?.user.id]);
  useEffect(() => {
    // Invite link (?convite=...): kept until the person signs in, then accepted.
    const fromUrl = takeInviteFromUrl();
    if (fromUrl) sessionStorage.setItem("gomes-convite", fromUrl);
    const token = sessionStorage.getItem("gomes-convite");
    if (!token || !session || !supabase) return;
    sessionStorage.removeItem("gomes-convite");
    acceptInvite(supabase, token)
      .then(() => {
        setNotice(tr("Convite aceito. A viagem compartilhada está em Minhas viagens."));
        return loadAccount(session.user.id);
      })
      .catch((e) => setNotice(e instanceof Error ? tr(e.message) : tr("Não foi possível aceitar o convite agora.")));
  }, [session?.user.id]);
  useEffect(() => {
    // Back online after showing the offline copy: refresh from the account.
    if (online && session && (accountSource === "cache" || readOutbox(session.user.id).length))
      loadAccount(session.user.id);
  }, [online]);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!modal) return;
    const before = document.activeElement as HTMLElement;
    const el = document.querySelector<HTMLDialogElement>("dialog");
    el?.showModal();
    el?.querySelector<HTMLInputElement>("input")?.focus();
    return () => before?.focus();
  }, [modal]);
  // Visitante pede para entrar: as viagens locais ficam onde estão.
  const openAuth = (intent: "signin" | "signup") => {
    try {
      localStorage.removeItem(localModeKey);
    } catch {
      // Nothing stored.
    }
    setAuthIntent(intent);
    setLocalChoice(false);
    window.scrollTo({ top: 0 });
  };
  const go = (p: Page) => {
    // Abrir o Meu Espaço pelo menu sempre começa na tela inicial dele.
    if (location.hash.startsWith("#espaco/")) history.replaceState(null, "", location.pathname + location.search);
    setTravelMode(false);
    setPage(p);
    setSelected(null);
    setMenu(false);
    setSearch("");
    setFilter("all");
    setScopeFilter("all");
  };
  /** Travel Mode: without internet in an account, keep the change in a queue. */
  async function saveTravel(t: Trip) {
    const before = trips.find((x) => x.id === t.id);
    if (session && repository && (accountSource === "cache" || !online) && before && onlyQueueable(before, t)) {
      writeOutbox(session.user.id, [...readOutbox(session.user.id), ...diffOps(before, t)]);
      setTrips(trips.map((x) => (x.id === t.id ? t : x)));
      setNotice(tr("Sem internet: alteração guardada neste aparelho. Ela será enviada quando a conexão voltar."));
      return true;
    }
    return save(t);
  }
  async function save(t: Trip) {
    setBusy(true);
    try {
      const next = trips.some((x) => x.id === t.id)
        ? trips.map((x) => (x.id === t.id ? t : x))
        : [t, ...trips];
      if (session && repository) {
        if (accountSource === "cache" || !online)
          throw new Error(
            tr("Sem conexão: esta alteração não foi salva. Conecte-se à internet para editar as viagens da sua conta."),
          );
        const row = await persistWithVersion(
          repository,
          t,
          session.user.id,
          versions.current,
        );
        versions.current[row.id] = row.updated_at;
        const saved = next.map((x) => (x.id === row.id ? row.data : x));
        setTrips(saved);
        cacheTrips(session.user.id, saved);
        return true;
      }
      saveLocal(next);
      setTrips(next);
      return true;
    } catch (e) {
      if (e instanceof ConflictError) setStaleTrip(true);
      setNotice(
        e instanceof Error && e.message.startsWith("Sem conexão:")
          ? e.message
          : friendlyError(e, "Não foi possível salvar. Tente novamente."),
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function remove(t: Trip) {
    if (!confirm(tf("Excluir “{title}”? Esta ação não pode ser desfeita.", { title: t.title })))
      return;
    try {
      const next = trips.filter((x) => x.id !== t.id);
      if (session && repository) {
        if (accountSource === "cache" || !online) throw new Error("offline");
        await repository.remove(t.id, versions.current[t.id]);
        delete versions.current[t.id];
        cacheTrips(session.user.id, next);
      } else saveLocal(next);
      setTrips(next);
      setSelected(null);
      setNotice(tr("Viagem excluída."));
    } catch (e) {
      if (e instanceof ConflictError) setStaleTrip(true);
      setNotice(
        friendlyError(
          e instanceof Error && e.message === "offline"
            ? { message: "Failed to fetch" }
            : e,
          "Não foi possível excluir a viagem.",
        ),
      );
    }
  }
  async function restoreBackup(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 20 * 1024 * 1024)
        throw new Error(tr("O limite de importação é 20 MB."));
      const text = await file.text();
      const imported = parseBackup(text);
      // Quero Conhecer: entra junto, sem duplicar o que já está neste aparelho.
      try {
        const merged = mergeWishes(loadWishes(), (JSON.parse(text) as { wishes?: unknown }).wishes);
        if (merged.added) saveWishes(merged.list);
      } catch {
        // Sem lista no arquivo.
      }
      if (session && repository) {
        if (accountSource === "cache" || !online)
          throw { message: "Failed to fetch" };
        const saved: Trip[] = [];
        let failed = 0;
        for (const t of imported) {
          try {
            const prepared = await prepareTripAssets(
              repository,
              session.user.id,
              t,
            );
            const row = await repository.insert(prepared, session.user.id);
            versions.current[row.id] = row.updated_at;
            saved.push(row.data);
          } catch {
            failed++;
          }
        }
        const next = [...saved, ...trips];
        setTrips(next);
        cacheTrips(session.user.id, next);
        setNotice(
          failed
            ? tf("{saved} viagens importadas para a conta. {failed} não puderam ser salvas; tente importar o arquivo novamente.", { saved: saved.length, failed })
            : tf("{count} viagens importadas para a conta como novas cópias.", { count: saved.length }),
        );
        return;
      }
      const next = [...imported, ...trips];
      saveLocal(next);
      setTrips(next);
      setNotice(tf("{count} viagens importadas como novas cópias.", { count: imported.length }));
    } catch (e) {
      setNotice(
        e instanceof SyntaxError
          ? tr("O arquivo não é um JSON válido.")
          : e instanceof Error && !("code" in e)
            ? e.message
            : friendlyError(e, "Falha na importação."),
      );
    } finally {
      setBusy(false);
      if (importRef.current) importRef.current.value = "";
    }
  }
  async function exportData(includeDocuments = true) {
    if (busy) return;
    setBusy(true);
    try {
      // Files of trips other people shared with you stay private to them; documents only when chosen.
      const me = session?.user.id;
      const source = trips.map((t) => {
        const shared = Boolean(me && owners.current[t.id] && owners.current[t.id] !== me);
        return {
          ...t,
          documents: shared || !includeDocuments ? [] : t.documents,
          photos: shared ? [] : t.photos,
          coverPhotoId: shared ? undefined : t.coverPhotoId,
          expenses: shared || !includeDocuments ? t.expenses.map((x) => ({ ...x, receiptDocumentId: undefined })) : t.expenses,
          transports: shared || !includeDocuments ? t.transports?.map((x) => ({ ...x, documentIds: undefined })) : t.transports,
        };
      });
      const portable = await portableTrips(source, async (bucket, path) => {
        if (!supabase || !session)
          throw new Error(
            tr("Entre na conta de origem para incluir os anexos no backup."),
          );
        const { data, error } = await supabase.storage
          .from(bucket)
          .download(path);
        if (error || !data)
          throw new Error(
            tr("Um anexo não pôde ser baixado. Confira a conexão e tente novamente. Nenhum backup incompleto foi gerado."),
          );
        return data;
      });
      const blob = new Blob(
        [JSON.stringify({ version: 1, trips: portable, ...(loadWishes().length ? { wishes: loadWishes() } : {}) }, null, 2)],
        { type: "application/json" },
      );
      if (blob.size > 20 * 1024 * 1024)
        throw new Error(
          tr("O backup excede o limite atual de 20 MB. Baixe seus anexos separadamente antes de reduzir o conteúdo."),
        );
      const url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download = "gomes-pelo-mundo-viagens.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(
        tr("Backup criado com os anexos. Guarde o arquivo em local privado."),
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : tr("Não foi possível exportar."),
      );
    } finally {
      setBusy(false);
    }
  }
  const pageTrips = trips.filter((t) =>
    page === "history" ? t.status === "past" : t.status !== "past",
  );
  const scopeCounts = countByScope(pageTrips);
  const visible = pageTrips.filter(
    (t) =>
      matchesScope(t, scopeFilter) &&
      (filter === "all" || t.status === filter) &&
      (t.title + " " + t.destination)
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const openTrip = (t: Trip) => {
    setTravelMode(false);
    setSelected(t.id);
    setTab("Roteiro");
    setDay(1);
  };
  const field = (form: FormData, name: string) =>
    String(form.get(name) || "").trim();
  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    let result = false;
    if (modal === "trip") {
      const start = field(f, "start"),
        end = field(f, "end");
      if (start && end && end < start) {
        setNotice(tr("A data final precisa ser igual ou posterior à inicial."));
        return;
      }
      const t = newTrip({
        title:
          field(f, "title") || field(f, "destination") || tr("Nova viagem"),
        destination: field(f, "destination"),
        start,
        end,
        status: field(f, "status") as Trip["status"],
        scope: field(f, "scope") as Trip["scope"],
        cover: field(f, "cover") || "coast",
      });
      result = await save(t);
      if (result) openTrip(t);
    }
    if (modal === "activity" && trip) {
      result = await save({
        ...trip,
        activities: [
          ...trip.activities,
          {
            id: uid(),
            title: field(f, "title") || "Nova atividade",
            day: Number(field(f, "day")) || day,
            time: field(f, "time"),
            address: field(f, "address"),
            kind: field(f, "kind"),
            period: field(f, "period") as import("./calendar").Period,
            done: false,
          },
        ],
      });
    }
    if (modal === "reservation" && trip) {
      const url = field(f, "url");
      if (url && !/^https?:\/\//i.test(url)) {
        setNotice(tr("Use um link começando com https:// ou http://."));
        return;
      }
      result = await save({
        ...trip,
        reservations: [
          ...(trip.reservations || []),
          {
            id: uid(),
            title: field(f, "title") || "Nova reserva",
            details: field(f, "details"),
            url,
            category: isWalletCategory(field(f, "category")) ? (field(f, "category") as WalletCategory) : undefined,
          },
        ],
      });
    }
    if (result) setModal(null);
  }
  async function photos(files: FileList | null) {
    if (!trip || !files) return;
    setBusy(true);
    try {
      const additions = [];
      for (const file of Array.from(files)) {
        const compressed = await compressPhoto(file);
        const id = uid();
        let url = "";
        if (supabase && session) {
          const path = `${session.user.id}/${trip.id}/${id}`;
          const { error } = await supabase.storage
            .from("trip-photos")
            .upload(path, compressed, { contentType: compressed.type });
          if (error) throw error;
          url = path;
        } else {
          url = await blobDataUrl(compressed);
        }
        additions.push({ id, url, name: file.name });
      }
      if (
        await save({ ...trip, photos: [...(trip.photos || []), ...additions] })
      )
        setNotice(tr("Fotos comprimidas e salvas. Guarde os originais com você."));
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : tr("Não foi possível adicionar as fotos."),
      );
    } finally {
      setBusy(false);
    }
  }
  const homeHasTrips = trips.some((t) => t.status !== "past");
  const homeToday = (
    <HomeToday
      trips={trips}
      cover={(t) => pictures[t.cover as keyof typeof pictures] || pictures.coast}
      onOpenTrip={(t, tabName) => {
        openTrip(t);
        if (tabName) setTab(tabName);
      }}
      onTraveler={() => setTraveler(true)}
      onSearch={(k) => {
        setSearchKind(k);
        setPlanSection(k === "flights" ? "voos" : k === "hotels" ? "hospedagens" : k === "cars" ? "carros" : "passeios");
        go("search");
      }}
      onGo={go}
    />
  );
  function card(t: Trip) {
    return (
      <button className="trip-card" key={t.id} onClick={() => openTrip(t)}>
        <div
          className="trip-image"
          style={{
            backgroundImage: `url(${pictures[t.cover as keyof typeof pictures] || pictures.coast})`,
          }}
        >
          {t.photos.find((p) => p.id === t.coverPhotoId) && (
            <PrivatePhoto
              className="personal-cover"
              photo={t.photos.find((p) => p.id === t.coverPhotoId)!}
            />
          )}
          <span className="tag">{tLabel(statusLabels[t.status])}</span>
          {tripScope(t) !== "undecided" && (
            <span className={"tag scope-tag scope-tag-" + tripScope(t)}>
              {tripScope(t) === "national" ? "BR " : ""}
              {tLabel(scopeLabels[tripScope(t)])}
            </span>
          )}
          <span className="card-arrow">
            <ArrowRight size={19} />
          </span>
        </div>
        <div className="trip-info">
          <h3>{t.title}</h3>
          <p>
            <MapPin size={14} />
            {t.destination || tr("Destino em aberto")}
          </p>
          <footer>
            <CalendarDays size={14} />
            {tr(dateLabel(t))}
            <span>{t.activities.length === 1 ? tr("1 lugar") : tf("{count} lugares", { count: t.activities.length })}</span>
          </footer>
        </div>
      </button>
    );
  }
  return (
    <div className={(trip && travelMode ? "app travel-mode-active" : "app") + (supabase && !session && !localChoice && !loading ? " auth-only" : "")}>
      <a className="skip-content" href="#main-content" onClick={(e) => { e.preventDefault(); document.getElementById("main-content")?.focus(); }}>{tr("Pular para o conteúdo")}</a>
      <aside id="main-sidebar" className={"sidebar " + (menu ? "open" : "")}>
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            go("home");
          }}
        >
          <img className="brand-landscape" src="/gomes-landscape-g.png" alt="" width="60" height="60" />
          <span className="brand-words">
            GOMES<span>PELO MUNDO</span>
          </span>
        </a>
        <p className="nav-caption">{tr("SEU ESPAÇO")}</p>
        <nav aria-label={tr("Menu principal")}>
          {nav.map((n) => (
            <button
              key={n.id}
              data-tour={"nav-" + n.id}
              className={"nav-" + n.id + (page === n.id && !selected ? " active" : "")}
              aria-current={page === n.id && !selected ? "page" : undefined}
              onClick={() => go(n.id)}
            >
              <span className="nav-ico" aria-hidden="true">
                <n.icon size={18} strokeWidth={2.2} />
              </span>
              {tr(n.label)}
              {n.id === "trips" &&
                trips.filter((t) => t.status !== "past").length > 0 && (
                  <small>
                    {trips.filter((t) => t.status !== "past").length}
                  </small>
                )}
            </button>
          ))}
        </nav>
        <button type="button" className="sidebar-traveler" data-tour="modo-viajante" onClick={() => { setMenu(false); setTraveler(true); }}>
          <span className="nav-ico nav-traveler" aria-hidden="true">
            <Navigation size={18} strokeWidth={2.2} />
          </span>
          <span>
            <b>{tr("Modo Viajante")}</b>
            <small>{tr("Explore o mundo ao seu redor")}</small>
          </span>
        </button>
        <button
          className={"profile-link " + (page === "profile" ? "active" : "")}
          onClick={() => go("profile")}
        >
          <ProfileAvatar profile={profile} client={supabase} size={38} className="avatar" />
          <span>
            <b>{firstName || tr("Seu espaço pessoal")}</b>
            <small>
              {session ? tr("Conta conectada") : tr("Explorador de possibilidades")}
            </small>
          </span>
          <Settings2 size={16} />
        </button>
      </aside>
      {menu && (
        <button
          className="menu-shade"
          aria-label={tr("Fechar menu")}
          onClick={() => setMenu(false)}
        />
      )}
      <div className="workspace">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            aria-label={menu ? tr("Fechar menu") : tr("Abrir menu")}
            aria-expanded={menu}
            aria-controls="main-sidebar"
            onClick={() => setMenu(!menu)}
          >
            <Menu />
          </button>
          {/* Trilha: Início › seção › viagem. "Meu espaço" fica só para o perfil. */}
          <nav className="breadcrumb" aria-label={tr("Você está em")}>
            {trip ? (
              <>
                <button type="button" className="crumb-link" onClick={() => go("trips")}>
                  {tr("Minhas viagens")}
                </button>
                <ChevronRight size={13} aria-hidden="true" />
                <b>{trip.title}</b>
              </>
            ) : page === "home" ? (
              <b>{tr("Visão geral")}</b>
            ) : (
              <>
                <button type="button" className="crumb-link" onClick={() => go("home")}>
                  {tr("Início")}
                </button>
                <ChevronRight size={13} aria-hidden="true" />
                <b>{page === "profile" ? tr("Meu espaço") : tr(nav.find((n) => n.id === page)?.label || "Meu espaço")}</b>
              </>
            )}
          </nav>
          <div className="top-actions">
            <span className="storage-badge">
              {session ? <Cloud size={14} /> : <HardDrive size={14} />}
              <span>
                {session && accountSource === "cache"
                  ? tr("Cópia offline da conta")
                  : !online
                    ? tr("Sem conexão")
                    : session
                      ? tr("Conta sincronizada")
                      : tr("Salvo neste navegador")}
              </span>
            </span>
            <button
              className="avatar avatar-button"
              data-tour="nav-profile"
              aria-label={tr("Abrir perfil")}
              onClick={() => go("profile")}
            >
              <ProfileAvatar profile={profile} client={supabase} size={34} />
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          <ReminderBanner trips={trips} onOpen={openTrip} onSave={save} />
          {staleTrip && session && !loading && (
            <div className="stale-banner" role="status">
              <Cloud size={18} />
              <p>{tr("Uma viagem foi alterada em outro aparelho. Nada foi sobrescrito. Recarregue para continuar a partir da versão mais recente.")}</p>
              <button
                className="secondary small"
                onClick={() => loadAccount(session.user.id)}
              >
                {tr("Recarregar viagens")}
              </button>
            </div>
          )}
          {session && repository && !loadError && accountSource === "live" && (
            <MigrationPanel
              key={session.user.id + ":" + migrationRound}
              userId={session.user.id}
              repo={repository}
              online={online}
              onSent={() => loadAccount(session.user.id)}
            />
          )}
          {loading ? (
            <div className="empty">
              <Compass className="spin" />
              <h2>{tr("Preparando seus caminhos…")}</h2>
            </div>
          ) : session && loadError ? (
            <section className="panel account-error" role="alert">
              <Empty
                icon={Cloud}
                title={tr("Não conseguimos abrir suas viagens")}
                text={tr(loadError)}
                action={tr("Tentar novamente")}
                photo={decor.window}
                onAction={() => loadAccount(session.user.id)}
              />
            </section>
          ) : supabase && !session && !localChoice ? (
            <Auth
              onNotice={setNotice}
              initialSignup={authIntent === "signup"}
              fromGuest={!!authIntent}
              guestTrips={authIntent ? readLocal().length : 0}
              onContinueLocal={() => {
                setAuthIntent(null);
                try {
                  localStorage.setItem(localModeKey, "1");
                } catch {
                  // Choice lasts only for this visit.
                }
                setLocalChoice(true);
              }}
            />
          ) : trip ? (
            travelMode ? (
              <TravelMode
                trip={trip}
                day={day}
                onDayChange={setDay}
                online={online}
                busy={busy}
                onSave={saveTravel}
                onBack={() => {
                  setTravelMode(false);
                  requestAnimationFrame(() =>
                    document.getElementById("travel-mode-entry")?.focus(),
                  );
                }}
              />
            ) : (
              <>
                <button className="back" onClick={() => setSelected(null)}>
                  <ArrowLeft size={16} />
                  {tr("Todas as viagens")}
                </button>
                <div
                  className="detail-hero"
                  style={{
                    backgroundImage: `linear-gradient(90deg,rgba(15,36,32,.8),rgba(15,36,32,.1)),url(${pictures[trip.cover as keyof typeof pictures] || pictures.coast})`,
                  }}
                >
                  {trip.photos.find((p) => p.id === trip.coverPhotoId) && (
                    <PrivatePhoto
                      className="personal-cover"
                      photo={trip.photos.find(
                        (p) => p.id === trip.coverPhotoId,
                      )!}
                    />
                  )}
                  <span className="eyebrow light">
                    {tr("SEU PRÓXIMO CAPÍTULO")}
                  </span>
                  <h1>{trip.title}</h1>
                  <p>
                    <MapPin size={16} />
                    {trip.destination || tr("Destino em aberto")}
                    <span>·</span>
                    <CalendarDays size={16} />
                    {tr(dateLabel(trip))}
                  </p>
                </div>
                <div className="detail-toolbar">
                  <button
                    id="travel-mode-entry"
                    data-tour="modo-viagem"
                    className="primary travel-mode-entry"
                    onClick={() => setTravelMode(true)}
                  >
                    <Compass size={18} />
                    {tr("Modo Viagem")}
                  </button>
                  <select
                    aria-label={tr("Status da viagem")}
                    value={trip.status}
                    disabled={busy}
                    onChange={(e) =>
                      save({
                        ...trip,
                        status: e.target.value as Trip["status"],
                      })
                    }
                  >
                    {Object.entries(statusLabels).map(([k, v]) => (
                      <option value={k} key={k}>
                        {tr(v)}
                      </option>
                    ))}
                  </select>
                  <button
                    className="text-button"
                    onClick={() => downloadOffline(trip)}
                  >
                    <Download size={16} />
                    {tr("Baixar roteiro offline")}
                  </button>
                </div>
                <div
                  className="tabs detail-tabs"
                  role="tablist"
                  aria-label={tr("Seções da viagem")}
                >
                  {/* Internal tab ids stay in Portuguese; only the label is translated. */}
                  {[
                    "Roteiro",
                    "Calendário",
                    "Lugares",
                    "Mapa",
                    "Informações",
                    "Guia",
                    "Transportes",
                    "Hospedagens",
                    "Reservas",
                    "Carteira",
                    "Preparação",
                    "Fotos",
                    "Diário",
                    ...(trip.budgetEnabled ? ["Despesas"] : []),
                  ].map((v) => (
                    <button
                      key={v}
                      data-tour={"aba-" + v}
                      role="tab"
                      aria-selected={tab === v}
                      className={tab === v ? "selected" : ""}
                      ref={(el) => {
                        if (el && tab === v)
                          el.scrollIntoView({ block: "nearest", inline: "nearest" });
                      }}
                      onClick={() => setTab(v)}
                    >
                      {tr(v)}
                    </button>
                  ))}
                </div>
                {tab === "Lugares" && (
                  <SavedPlaces trip={trip} onSave={save} busy={busy} />
                )}
                {tab === "Calendário" && (
                  <TripCalendar
                    trip={trip}
                    day={day}
                    onDayChange={setDay}
                    onOpenDay={() => setTab("Roteiro")}
                    onSave={save}
                    busy={busy}
                  />
                )}
                {tab === "Roteiro" && (
                  <div className="planner">
                    <section className="panel itinerary">
                      <div className="section-head">
                        <div>
                          <h2>{tr("Um dia de cada vez")}</h2>
                          <p>{tr("Monte seu roteiro no seu ritmo.")}</p>
                        </div>
                        <button
                          className="primary small"
                          onClick={() => setModal("activity")}
                        >
                          <Plus size={16} />
                          {tr("Atividade")}
                        </button>
                      </div>
                      <div className="days" data-tour="roteiro">
                        {Array.from(
                          {
                            length: Math.max(
                              3,
                              day,
                              ...trip.activities.map((a) => a.day),
                            ),
                          },
                          (_, i) => (
                            <button
                              key={i}
                              className={day === i + 1 ? "selected" : ""}
                              onClick={() => setDay(i + 1)}
                            >
                              {tf("Dia {number}", { number: i + 1 })}
                            </button>
                          ),
                        )}
                        <button
                          aria-label={tr("Adicionar dia")}
                          onClick={() =>
                            setDay(
                              Math.max(
                                3,
                                day,
                                ...trip.activities.map((a) => a.day),
                              ) + 1,
                            )
                          }
                        >
                          <Plus size={16} />
                        </button>
                      </div>
                      <div
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          save({
                            ...trip,
                            activities: moveActivity(
                              trip.activities,
                              e.dataTransfer.getData("text/plain"),
                              day,
                            ),
                          });
                        }}
                      >
                        {trip.activities.filter((a) => a.day === day).length ===
                        0 ? (
                          <Empty
                            icon={MapPin}
                            title={tr("O dia está aberto a possibilidades")}
                            text={tr("Adicione um passeio, uma pausa para café ou qualquer lugar que queira conhecer.")}
                            action={tr("Adicionar atividade")}
                            photo={decor.calm}
                            onAction={() => setModal("activity")}
                          />
                        ) : (
                          trip.activities
                            .filter((a) => a.day === day)
                            .map((a, i, list) => (
                              <Fragment key={a.id}>
                              {i > 0 && list[i - 1].coordinates && a.coordinates && (() => {
                                const est = estimateTravel(list[i - 1].coordinates!, a.coordinates!, "transit");
                                return est.minutes > 0 ? (
                                  <p className="activity-travel">
                                    {tf("≈ {minutes} min · {km} km · {mode} (estimativa)", { minutes: est.minutes, km: formatNumber(est.km, 1), mode: tr(est.mode === "walking" ? "A pé" : "Transporte público") })}
                                  </p>
                                ) : null;
                              })()}
                              <article
                                className={"activity " + (a.done ? "done" : "")}
                                key={a.id}
                                draggable
                                onDragStart={(e) =>
                                  e.dataTransfer.setData("text/plain", a.id)
                                }
                              >
                                <button
                                  className="check"
                                  aria-label={
                                    a.done
                                      ? tr("Marcar como não visitado")
                                      : tr("Marcar como visitado")
                                  }
                                  onClick={() =>
                                    save({
                                      ...trip,
                                      activities: trip.activities.map((x) =>
                                        x.id === a.id
                                          ? { ...x, done: !x.done }
                                          : x,
                                      ),
                                    })
                                  }
                                >
                                  {a.done ? (
                                    <Check size={15} />
                                  ) : (
                                    <MapPin size={15} />
                                  )}
                                </button>
                                <div className="activity-content">
                                  <small>
                                    {a.time || tr("Sem horário")} · {tr(a.kind)}
                                  </small>
                                  <h3>{a.title}</h3>
                                  {a.notes && <p className="activity-notes">{a.notes}</p>}
                                  {a.stayId && trip.stays?.some((st) => st.id === a.stayId) && (
                                    <p className="activity-notes">
                                      {tf("Hospedagem: {name}", { name: trip.stays!.find((st) => st.id === a.stayId)!.name })}
                                    </p>
                                  )}
                                  {a.address && (
                                    <a
                                      target="_blank"
                                      rel="noreferrer"
                                      href={
                                        "https://www.google.com/maps/search/?api=1&query=" +
                                        encodeURIComponent(a.address)
                                      }
                                    >
                                      {a.address}
                                      <ExternalLink size={12} />
                                    </a>
                                  )}
                                  <div className="activity-controls">
                                    <select
                                      aria-label={
                                        tf("Mover {title} para dia", { title: a.title })
                                      }
                                      value={a.day}
                                      onChange={(e) =>
                                        save({
                                          ...trip,
                                          activities: moveActivity(
                                            trip.activities,
                                            a.id,
                                            Number(e.target.value),
                                          ),
                                        })
                                      }
                                    >
                                      {Array.from(
                                        {
                                          length: Math.max(
                                            4,
                                            day + 1,
                                            ...trip.activities.map(
                                              (x) => x.day + 1,
                                            ),
                                          ),
                                        },
                                        (_, i) => (
                                          <option key={i} value={i + 1}>
                                            {tf("Dia {number}", { number: i + 1 })}
                                          </option>
                                        ),
                                      )}
                                    </select>
                                    {isMealActivity(a) && a.coordinates && (
                                      <button
                                        className="text-button"
                                        onClick={() =>
                                          setMealRequest({
                                            day: a.day,
                                            meal: a.meal ?? "lunch",
                                            time: a.time || mealTime(trip, a.meal ?? "lunch"),
                                            near: a.coordinates!,
                                            nearName: a.title,
                                            replaceId: a.id,
                                          })
                                        }
                                      >
                                        {tr("Substituir restaurante")}
                                      </button>
                                    )}
                                    <button
                                      aria-label={tr("Mover para cima")}
                                      className="icon-button"
                                      onClick={() => {
                                        const items = [...trip.activities];
                                        const i = items.findIndex(
                                          (x) => x.id === a.id,
                                        );
                                        let prev = -1;
                                        for (let n = 0; n < i; n++) {
                                          if (items[n].day === a.day) prev = n;
                                        }
                                        if (prev >= 0) {
                                          [items[i], items[prev]] = [
                                            items[prev],
                                            items[i],
                                          ];
                                          save({ ...trip, activities: items });
                                        }
                                      }}
                                    >
                                      <ArrowUp size={14} />
                                    </button>
                                    <button
                                      aria-label={tr("Mover para baixo")}
                                      className="icon-button"
                                      onClick={() => {
                                        const items = [...trip.activities];
                                        const i = items.findIndex(
                                          (x) => x.id === a.id,
                                        );
                                        const offset = items
                                          .slice(i + 1)
                                          .findIndex((x) => x.day === a.day);
                                        if (offset >= 0) {
                                          const j = i + 1 + offset;
                                          [items[i], items[j]] = [
                                            items[j],
                                            items[i],
                                          ];
                                          save({ ...trip, activities: items });
                                        }
                                      }}
                                    >
                                      <ArrowDown size={14} />
                                    </button>
                                  </div>
                                </div>
                                <button
                                  className="icon-button"
                                  aria-label={tr("Excluir ") + a.title}
                                  onClick={() =>
                                    save({
                                      ...trip,
                                      activities: trip.activities.filter(
                                        (x) => x.id !== a.id,
                                      ),
                                    })
                                  }
                                >
                                  <X size={16} />
                                </button>
                              </article>
                              </Fragment>
                            ))
                        )}
                      </div>
                      <DayMeals trip={trip} day={day} onSave={save} busy={busy} />
                      {mealRequest && (
                        <MealFinder trip={trip} request={mealRequest} onSave={save} busy={busy} onClose={() => setMealRequest(undefined)} />
                      )}
                    </section>
                    <aside className="panel route-panel">
                      <div className="section-head">
                        <h2>{tr("Seu caminho")}</h2>
                        <Map size={18} />
                      </div>
                      <TravelMap trips={[trip]} />
                      <h3>
                        {trip.destination || tr("O destino é você quem escolhe")}
                      </h3>
                      <p>{tr("Consulte lugares e trajetos no Google Maps.")}</p>
                      <a
                        className="secondary"
                        target="_blank"
                        rel="noreferrer"
                        href={
                          "https://www.google.com/maps/search/?api=1&query=" +
                          encodeURIComponent(trip.destination || "mundo")
                        }
                      >
                        {tr("Abrir mapa")}
                        <ExternalLink size={15} />
                      </a>
                      {trip.activities.filter((a) => a.day === day && a.address)
                        .length >= 2 && (
                        <a
                          className="text-button"
                          target="_blank"
                          rel="noreferrer"
                          href={routeUrl(trip, day)}
                        >{tr("Ver trajeto do dia")}{" "}<ArrowRight size={15} />
                        </a>
                      )}
                      <div className="tip">
                        <Sparkles size={18} />
                        <p>{tr("Deixe espaço para o inesperado. Nem todo momento precisa de horário.")}</p>
                      </div>
                    </aside>
                  </div>
                )}
                {tab === "Mapa" && (
                  <>
                    <TripMapPanel trip={trip} />
                    <RoutePlanner trip={trip} day={day} onDayChange={setDay} />
                    <section className="panel">
                      <div className="section-head">
                        <div>
                          <h2>{tr("O destino no mapa")}</h2>
                          <p>{tr("Toque para marcar a localização principal desta viagem.")}</p>
                        </div>
                      </div>
                      <TravelMap
                        trips={[trip]}
                        selectable
                        onPick={(point) =>
                          save({ ...trip, coordinates: point })
                        }
                      />
                      <p className="subtle">{tr("Os trajetos por ruas continuam disponíveis no Google Maps, pelos endereços das atividades.")}</p>
                    </section>
                  </>
                )}
                {tab === "Informações" && (
                  <form
                    key={trip.id}
                    className="panel settings-form"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      const start = field(f, "start"),
                        end = field(f, "end");
                      if (start && end && end < start) {
                        setNotice(tr("Confira a ordem das datas."));
                        return;
                      }
                      if (
                        await save({
                          ...trip,
                          title: field(f, "title") || tr("Nova viagem"),
                          destination: field(f, "destination"),
                          start,
                          end,
                          scope: field(f, "scope") as Trip["scope"],
                          hotel: field(f, "hotel"),
                          notes: field(f, "notes"),
                          budgetEnabled: f.has("budget"),
                        })
                      )
                        setNotice(tr("Informações atualizadas."));
                    }}
                  >
                    <h2>{tr("Do seu jeito, no seu tempo")}</h2>
                    <p>{tr("Todos os campos são opcionais.")}</p>
                    <label>
                      {tr("Nome da viagem")}
                      <input name="title" defaultValue={trip.title} />
                    </label>
                    <label>
                      {tr("Destino ou destinos")}
                      <input
                        name="destination"
                        defaultValue={trip.destination}
                      />
                    </label>
                    <div className="form-grid">
                      <label>
                        {tr("Ida")}
                        <input
                          type="date"
                          name="start"
                          defaultValue={trip.start}
                        />
                      </label>
                      <label>
                        {tr("Volta")}
                        <input type="date" name="end" defaultValue={trip.end} />
                      </label>
                    </div>
                    <ScopePicker defaultValue={tripScope(trip)} />
                    <label>{tr("Hospedagem e endereço")}<input
                        name="hotel"
                        defaultValue={trip.hotel}
                        placeholder={tr("Adicione quando decidir")}
                      />
                    </label>
                    <label>
                      {tr("Anotações")}
                      <textarea
                        name="notes"
                        defaultValue={trip.notes}
                        rows={4}
                      />
                    </label>
                    <label className="checkbox-label">
                      <input
                        name="budget"
                        type="checkbox"
                        defaultChecked={trip.budgetEnabled}
                      />{tr("Quero usar o controle de despesas nesta viagem")}</label>
                    <div className="section-head">
                      <button disabled={busy} className="primary">
                        {tr("Salvar alterações")}
                      </button>
                      <button
                        className="danger text-button"
                        type="button"
                        onClick={() => remove(trip)}
                      >
                        <Trash2 size={16} />{tr("Excluir viagem")}</button>
                    </div>
                  </form>
                )}
                {tab === "Transportes" && (
                  <TransportPanel trip={trip} store={secretStore(supabase, Boolean(session))} onSave={save} busy={busy} />
                )}
                {tab === "Hospedagens" && (
                  <StaysPanel trip={trip} onSave={save} busy={busy} />
                )}
                {tab === "Carteira" && (
                  <WalletPanel trip={trip} store={secretStore(supabase, Boolean(session))} userId={session?.user.id} onSave={save} busy={busy} />
                )}
                {tab === "Reservas" && (
                  <section className="panel">
                    <div className="section-head">
                      <div>
                        <h2>{tr("Tudo à mão")}</h2>
                        <p>{tr("Hotéis, voos, ingressos e links importantes.")}</p>
                      </div>
                      <button
                        className="primary small"
                        onClick={() => setModal("reservation")}
                      >
                        <Plus size={16} />
                        {tr("Reserva")}
                      </button>
                    </div>
                    {!(trip.reservations || []).length ? (
                      <Empty
                        icon={Plane}
                        title={tr("Uma viagem sem papelada espalhada")}
                        text={tr("Guarde os detalhes e links das suas reservas aqui.")}
                        photo={decor.windowAlt}
                      />
                    ) : (
                      trip.reservations.map((r) => (
                        <article className="list-row" key={r.id}>
                          <Plane size={22} />
                          <div>
                            <h3>{r.title}</h3>
                            <p className="pre-wrap">{r.details}</p>
                            <ReservationLinks
                              trip={trip}
                              reservationId={r.id}
                              onSave={save}
                              busy={busy}
                            />
                            {r.url && (
                              <a href={r.url} target="_blank" rel="noreferrer">
                                {tr("Abrir reserva")}
                                <ExternalLink size={12} />
                              </a>
                            )}
                          </div>
                          <button
                            className="icon-button"
                            aria-label={tr("Excluir reserva")}
                            onClick={() =>
                              confirm(tr("Excluir esta reserva?")) &&
                              save({
                                ...trip,
                                reservations: trip.reservations.filter(
                                  (x) => x.id !== r.id,
                                ),
                              })
                            }
                          >
                            <Trash2 size={16} />
                          </button>
                        </article>
                      ))
                    )}
                  </section>
                )}
                {tab === "Preparação" && (
                  <PreparationPanel trip={trip} trips={trips} onSave={save} busy={busy} />
                )}
                {tab === "Preparação" && (
                  <section className="panel settings-form">
                    <h2>{tr("Uma coisa de cada vez")}</h2>
                    <p>
                      {trip.checklist.filter((x) => x.done).length} de{" "}
                      {trip.checklist.length}{" "}{tr("tarefas concluídas")}</p>
                    <form
                      className="inline-form"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const form = e.currentTarget;
                        const title = field(new FormData(form), "task");
                        if (
                          title &&
                          (await save({
                            ...trip,
                            checklist: [
                              ...trip.checklist,
                              { id: uid(), title, done: false },
                            ],
                          }))
                        )
                          form.reset();
                      }}
                    >
                      <input
                        name="task"
                        placeholder={tr("O que você quer lembrar?")}
                        aria-label={tr("Nova tarefa")}
                      />
                      <button className="primary" disabled={busy}>
                        <Plus size={17} />
                        {tr("Adicionar")}
                      </button>
                    </form>
                    {trip.checklist.map((c) => (
                      <div className="list-row" key={c.id}>
                        <label className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={c.done}
                            onChange={() =>
                              save({
                                ...trip,
                                checklist: trip.checklist.map((x) =>
                                  x.id === c.id ? { ...x, done: !x.done } : x,
                                ),
                              })
                            }
                          />
                          <span className={c.done ? "struck" : ""}>
                            {c.title}
                          </span>
                        </label>
                        <button
                          className="icon-button"
                          aria-label={tr("Excluir tarefa")}
                          onClick={() =>
                            save({
                              ...trip,
                              checklist: trip.checklist.filter(
                                (x) => x.id !== c.id,
                              ),
                            })
                          }
                        >
                          <X size={16} />
                        </button>
                      </div>
                    ))}
                  </section>
                )}
                {tab === "Diário" && <DiaryPanel trip={trip} onSave={save} busy={busy} />}
                {tab === "Guia" && <GuidePanel trip={trip} />}
                {tab === "Fotos" && (
                  <PhotoGallery
                    trip={trip}
                    onSave={save}
                    onFiles={photos}
                    busy={busy}
                    cloud={!!session}
                  />
                )}
                {tab === "Despesas" && <BudgetPanel trip={trip} onSave={save} busy={busy} />}
                {tab === "Informações" && session && supabase && (
                  <SharePanel client={supabase} trip={trip} userId={session.user.id} ownerId={owners.current[trip.id] || undefined} />
                )}
                {tab === "Roteiro" && session && supabase && (
                  <AssistantPanel client={supabase} trip={trip} onSave={save} busy={busy} />
                )}
              </>
            )
          ) : (
            <>
              <div className="page-heading">
                <div>
                  <p className="eyebrow">
                    {page === "home"
                      ? `BEM-VINDO${firstName ? ", " + firstName.toUpperCase() : tr(" À GOMES PELO MUNDO")}`
                      : tr("SEU MUNDO, SEM COMPLICAÇÃO")}
                  </p>
                  <h1>{tr(pageTitles[page])}</h1>
                  <p>
                    {page === "home"
                      ? tr("Planos soltos, destinos dos sonhos e tudo o que vem pelo caminho.")
                      : page === "bookings"
                        ? tr("Voos, hospedagens, carros e ingressos de todas as viagens, com situação, prazos e valores.")
                        : page === "search"
                          ? tr("Compare voos, hotéis, carros e passeios, escolha o que entra no orçamento e acompanhe reservas e pagamentos.")
                        : tr("Cada viagem começa com uma possibilidade. Organize do seu jeito.")}
                  </p>
                </div>
                {page !== "profile" && (
                  <button className="primary" data-tour="criar-viagem" onClick={() => setModal("trip")}>
                    <Plus size={18} />
                    {tr("Nova viagem")}
                  </button>
                )}
              </div>
              {page === "home" && (
                <>
                  {homeHasTrips && homeToday}
                  <section className={"hero" + (homeHasTrips ? " compact" : "")}>
                    <div className="hero-shade" />
                    <div className="hero-content">
                      <span className="hero-pill">
                        <span />{" "}{tr("O MUNDO ESTÁ LÁ FORA")}</span>
                      <h2>{tr("Qual vai ser o seu")}<br />
                        <em>{tr("próximo destino?")}</em>
                      </h2>
                      <p>{tr("Comece com uma ideia.")}<br />{tr("O resto a gente organiza pelo caminho.")}</p>
                      <button
                        className="cream-button"
                        onClick={() => setModal("trip")}
                      >{tr("Planejar uma viagem")}{" "}<ArrowRight size={18} />
                      </button>
                    </div>
                    <div className="hero-location">
                      <MapPin size={15} />
                      <span>{tr("Inspiração para ir além")}<small>{tr("Um pouco de inspiração para começar")}</small>
                      </span>
                    </div>
                  </section>
                  {!homeHasTrips && homeToday}
                  <HomeMetrics trips={trips} onOpen={go} />
                  <div className="section-head">
                    <div>
                      <h2>{tr("Seus próximos caminhos")}</h2>
                      <p>{tr("Uma viagem de cada vez. Todas em um só lugar.")}</p>
                    </div>
                    <button className="text-button" onClick={() => go("trips")}>
                      {tr("Ver todas")}
                      <ArrowRight size={16} />
                    </button>
                  </div>
                  {trips.some((t) => t.status !== "past") ? (
                    <div className="trip-grid">
                      {trips
                        .filter((t) => t.status !== "past")
                        .slice(0, 3)
                        .map(card)}
                    </div>
                  ) : (
                    <div className="onboarding-grid">
                      <button
                        className="create-card"
                        onClick={() => setModal("trip")}
                      >
                        <img
                          className="create-photo"
                          src={decor.family}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          onError={hideOnError}
                        />
                        <span className="dashed-icon">
                          <Plus size={25} />
                        </span>
                        <h3>{tr("Sua primeira viagem começa aqui")}</h3>
                        <p>{tr("Um destino, uma ideia ou só a vontade de ir.")}<br />{tr("Você não precisa ter tudo decidido.")}</p>
                        <span className="green-link">{tr("Criar minha primeira viagem")}{" "}<ArrowRight size={16} />
                        </span>
                      </button>
                      <div className="editorial-card">
                        <div>
                          <span className="eyebrow">{tr("FEITO PARA O SEU RITMO")}</span>
                          <h3>{tr("O melhor plano")}<br />{tr("tem espaço para")}<br />
                            <em>{tr("o inesperado.")}</em>
                          </h3>
                          <p>{tr("Sem formulários intermináveis.")}<br />{tr("Sem orçamento obrigatório.")}<br />{tr("Só o que faz sentido para você.")}</p>
                        </div>
                        <img
                          className="editorial-photo"
                          src={decor.compass}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          onError={hideOnError}
                        />
                      </div>
                    </div>
                  )}
                  <div className="bottom-note">
                    <span>
                      <Heart size={15} />{tr("Planejar também faz parte da viagem.")}</span>
                    <span>{tr("Seu mundo. Seu ritmo. Gomes pelo Mundo.")}</span>
                  </div>
                </>
              )}
              {(page === "trips" || page === "history") && (
                <>
                  <div
                    className="scope-switch"
                    role="group"
                    aria-label={tr("Tipo de viagem")}
                  >
                    {(
                      [
                        ["all", tr("Todas"), tr("Nacionais e internacionais")],
                        ["national", tr("Nacionais"), tr("Pelo Brasil")],
                        ["international", tr("Internacionais"), tr("Pelo mundo")],
                        ["undecided", tr("Sem tipo"), tr("Ainda não definido")],
                      ] as const
                    )
                      .filter(
                        ([k]) =>
                          k !== "undecided" ||
                          scopeCounts.undecided > 0 ||
                          scopeFilter === "undecided",
                      )
                      .map(([k, label, hint]) => (
                        <button
                          key={k}
                          aria-pressed={scopeFilter === k}
                          className={scopeFilter === k ? "selected" : ""}
                          onClick={() => setScopeFilter(k)}
                        >
                          <span className={"scope-mark scope-" + k}>
                            {k === "national" ? (
                              "BR"
                            ) : k === "international" ? (
                              <Globe2 size={17} />
                            ) : k === "undecided" ? (
                              <Compass size={17} />
                            ) : (
                              <Plane size={17} />
                            )}
                          </span>
                          <span className="scope-text">
                            <b>{tr(label)}</b>
                            <small>{tr(hint)}</small>
                          </span>
                          <span className="scope-count">{scopeCounts[k]}</span>
                        </button>
                      ))}
                  </div>
                  <div className="filter-bar">
                    <div className="tabs">
                      {(page === "history"
                        ? [["all", tr("Todas as anteriores")]]
                        : [
                            ["all", tr("Todas")],
                            ["planning", tr("Em planejamento")],
                            ["upcoming", tr("Próximas")],
                            ["active", tr("Em andamento")],
                          ]
                      ).map(([k, v]) => (
                        <button
                          key={k}
                          aria-pressed={filter === k}
                          onClick={() => setFilter(k)}
                          className={filter === k ? "selected" : ""}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                    <label className="search">
                      <Search size={17} />
                      <input
                        aria-label={tr("Buscar viagem")}
                        placeholder={tr("Buscar viagem")}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                  </div>
                  {visible.length ? (
                    <div className="trip-grid">{visible.map(card)}</div>
                  ) : (
                    <section className="panel">
                      <Empty
                        icon={page === "history" ? BookOpen : Compass}
                        photo={page === "history" ? decor.compassAlt : decor.roadAlt}
                        title={
                          search
                            ? tr("Nenhuma viagem encontrada")
                            : scopeFilter === "national"
                              ? tr("Nenhuma viagem nacional por aqui")
                              : scopeFilter === "international"
                                ? tr("Nenhuma viagem internacional por aqui")
                                : page === "history"
                                  ? tr("Seus caminhos anteriores, organizados")
                                  : tr("Espaço para o seu próximo destino")
                        }
                        text={
                          search
                            ? tr("Tente outro nome ou destino.")
                            : scopeFilter === "national" ||
                                scopeFilter === "international"
                              ? tr("Cadastre uma nova ou defina o tipo de uma viagem existente na aba Informações.")
                              : page === "history"
                                ? tr("Quando quiser, cadastre uma viagem antiga ou marque uma viagem como concluída.")
                                : tr("Comece sem datas, sem hotel e sem orçamento. Complete quando quiser.")
                        }
                        action={
                          search
                            ? undefined
                            : page === "history"
                              ? tr("Cadastrar viagem anterior")
                              : tr("Criar viagem")
                        }
                        onAction={() => setModal("trip")}
                      />
                    </section>
                  )}
                </>
              )}
              {page === "search" && (
                <PlanPage
                  trips={trips}
                  onSave={save}
                  busy={busy}
                  initialSection={planSection}
                  onOpen={(t, tabName) => {
                    openTrip(t);
                    setTab(tabName);
                  }}
                  search={(t) => (
                    <SearchPage
                      trips={t ? [t, ...trips.filter((x) => x.id !== t.id)] : trips}
                      onSave={save}
                      busy={busy}
                      initialKind={searchKind}
                      onOpen={(tr2, tabName) => {
                        openTrip(tr2);
                        setTab(tabName);
                      }}
                    />
                  )}
                />
              )}
              {page === "bookings" && (
                <ReservationsCenter
                  trips={trips}
                  onSave={save}
                  busy={busy}
                  onOpen={(t, tabName) => {
                    openTrip(t);
                    setTab(tabName);
                  }}
                />
              )}
              {page === "explore" && (
                <Catalog trips={trips} onSave={save} saving={busy} />
              )}
              {page === "map" && (
                <section className="panel world-panel">
                  <div className="section-head">
                    <div>
                      <h2>{tr("Todos os seus caminhos no mapa")}</h2>
                      <p>{tr("Marque os destinos das suas viagens. Os pontos ficam salvos com cada viagem.")}</p>
                    </div>
                    <img
                      className="head-photo"
                      src={decor.map}
                      alt=""
                      loading="lazy"
                      onError={hideOnError}
                    />
                  </div>
                  <TravelMap
                    trips={trips}
                    selectable={!!mapTrip}
                    onPick={mapTrip ? setMapPoint : undefined}
                    focus={mapPoint}
                  />
                  <div className="map-editor">
                    <label>{tr("Marcar uma viagem")}<select
                        value={mapTrip}
                        onChange={(e) => {
                          setMapTrip(e.target.value);
                          setMapPoint(
                            trips.find((t) => t.id === e.target.value)
                              ?.coordinates,
                          );
                        }}
                      >
                        <option value="">{tr("Selecione uma viagem")}</option>
                        {trips.map((t) => (
                          <option value={t.id} key={t.id}>
                            {t.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p>
                      {mapTrip
                        ? tr("Clique no mapa para escolher o destino e depois salve o ponto.")
                        : tr("Selecione uma viagem para posicionar o destino no mapa.")}
                    </p>
                    <button
                      className="primary"
                      disabled={!mapPoint || !mapTrip || busy}
                      onClick={async () => {
                        const chosen = trips.find((t) => t.id === mapTrip);
                        if (
                          chosen &&
                          mapPoint &&
                          (await save({ ...chosen, coordinates: mapPoint }))
                        ) {
                          setNotice(tr("Destino marcado no mapa."));
                          setMapPoint(undefined);
                          setMapTrip("");
                        }
                      }}
                    >
                      <MapPin size={16} />
                      {tr("Salvar ponto")}
                    </button>
                  </div>
                  <div className="destination-list">
                    {trips
                      .filter((t) => t.destination || t.coordinates)
                      .map((t) => (
                        <button key={t.id} onClick={() => openTrip(t)}>
                          <MapPin size={19} />
                          <span>
                            <b>{t.destination || t.title}</b>
                            <small>{tLabel(statusLabels[t.status])}</small>
                          </span>
                          <ArrowRight size={16} />
                        </button>
                      ))}
                  </div>
                  {!trips.length && (
                    <button
                      className="secondary"
                      onClick={() => setModal("trip")}
                    >
                      <Plus size={17} />{tr("Criar uma viagem")}</button>
                  )}
                  <p className="subtle">{tr("Mapa online · Escolha a viagem e toque no mapa para marcar o destino.")}</p>
                </section>
              )}
              {page === "profile" && (
                <>
                  <input
                    ref={importRef}
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(e) => restoreBackup(e.target.files?.[0])}
                  />
                  <ProfilePage
                    profile={profile}
                    onSave={saveUserProfile}
                    trips={trips}
                    client={supabase}
                    userId={session?.user.id}
                    email={session?.user.email}
                    hasSupabase={!!supabase}
                    busy={busy}
                    sharedWithMe={session ? trips.filter((t) => owners.current[t.id] && owners.current[t.id] !== session.user.id).length : 0}
                    onExport={exportData}
                    onImport={() => importRef.current?.click()}
                    onSignOut={async () => {
                      clearAccountCaches();
                      const { error } = await supabase!.auth.signOut();
                      if (error) setNotice(friendlyError(error, "Não foi possível sair da conta."));
                    }}
                    onSignIn={() => openAuth("signin")}
                    onSignUp={() => openAuth("signup")}
                    localTrips={session ? pendingLocalTrips(readLocal(), readMigrated(session.user.id)).filter((t) => !migratedElsewhere(session.user.id).has(t.id)).length : trips.length}
                    onReviewLocal={() => {
                      if (!session) return;
                      try {
                        sessionStorage.removeItem("gomes-migracao-adiada:" + session.user.id);
                        localStorage.removeItem("gomes-migracao-separada:" + session.user.id);
                      } catch {
                        // Storage blocked: the panel shows anyway.
                      }
                      setMigrationRound((n) => n + 1);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    onOpenTrip={openTrip}
                    onTraveler={() => setTraveler(true)}
                    settings={
                      <>
                        <ThemeSetting />
                        <TourSetting />
                      </>
                    }
                  />
                </>
              )}
            </>
          )}
        </main>
        <nav className="mobile-nav" aria-label={tr("Menu inferior")}>
          {nav
            .filter((n) => n.id !== "history" && n.id !== "bookings" && n.id !== "search")
            .map((n) => (
              <button
                key={n.id}
                data-tour={"nav-" + n.id}
                className={"nav-" + n.id + (page === n.id ? " active" : "")}
                aria-current={page === n.id ? "page" : undefined}
                onClick={() => go(n.id)}
              >
                <span className="nav-ico" aria-hidden="true">
                  <n.icon size={19} strokeWidth={2.2} />
                </span>
                <span>{tr(n.id === "trips" ? "Viagens" : n.label)}</span>
              </button>
            ))}
          <button
            data-tour="nav-profile"
            onClick={() => go("profile")}
            className={"nav-profile" + (page === "profile" ? " active" : "")}
            aria-current={page === "profile" ? "page" : undefined}
          >
            <span className="nav-ico" aria-hidden="true">
              <User size={19} strokeWidth={2.2} />
            </span>
            <span>{tr("Perfil")}</span>
          </button>
        </nav>
      </div>
      {traveler && (
        <TravelerMode
          trips={trips}
          activeTrip={trips.find((t) => t.status === "active") ?? trips.find((t) => t.status !== "past")}
          onSaveTrip={save}
          onClose={() => setTraveler(false)}
        />
      )}
      <TourHost
        onHome={page === "home" && !selected}
        onTrip={!!trip && !travelMode && tab === "Roteiro"}
        blocked={!!modal || loading || (!!supabase && !session && !localChoice)}
        goHome={() => go("home")}
      />
      {notice && (
        <div className="toast" role="status">
          {tr(notice)}
          <button
            className="icon-button"
            aria-label={tr("Fechar mensagem")}
            onClick={() => setNotice("")}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {modal && (
        <dialog
          className={modal === "trip" ? "dialog-trip" : undefined}
          onCancel={() => setModal(null)}
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          {modal === "trip" ? (
            <NewTripForm
              onSubmit={handleSubmit}
              onClose={() => setModal(null)}
              busy={busy}
              scope={scopeFilter === "all" ? "undecided" : scopeFilter}
              status={page === "history" ? "past" : "planning"}
              scopePicker={(v) => <ScopePicker defaultValue={v} />}
            />
          ) : (
          <form onSubmit={handleSubmit}>
            <div className="section-head">
              <span className="modal-icon">
                {modal === "activity" ? <MapPin /> : <Plane />}
              </span>
              <button
                type="button"
                className="icon-button"
                aria-label={tr("Fechar")}
                onClick={() => setModal(null)}
              >
                <X />
              </button>
            </div>
            <h2>
              {modal === "activity"
                ? tr("O que vamos fazer?")
                : tr("Uma reserva, tudo organizado.")}
            </h2>
            <p>
              {tr("Adicione os detalhes que forem úteis para você.")}
            </p>
            <label>
              {tr("Nome")}
              <input
                name="title"
                placeholder={
                  modal === "activity"
                    ? tr("Um café, um museu, uma caminhada…")
                    : tr("Hotel, voo, ingresso…")
                }
              />
            </label>
            {modal === "activity" ? (
              <>
                <div className="form-grid">
                  <label>
                    {tr("Dia")}
                    <input
                      type="number"
                      name="day"
                      min="1"
                      max="365"
                      defaultValue={day}
                    />
                  </label>
                  <label>
                    {tr("Horário")}
                    <input name="time" type="time" />
                  </label>
                </div>
                <label>
                  {tr("Período opcional")}
                  <select name="period">
                    <option value="any">{tr("Sem período")}</option>
                    <option value="morning">{tr("Manhã")}</option>
                    <option value="afternoon">{tr("Tarde")}</option>
                    <option value="evening">{tr("Noite")}</option>
                  </select>
                </label>
                <label>
                  {tr("Categoria")}
                  <select name="kind">
                    <option>{tr("Passeio")}</option>
                    <option>{tr("Restaurante")}</option>
                    <option>{tr("Transporte")}</option>
                    <option>{tr("Tempo livre")}</option>
                    <option>{tr("Outro")}</option>
                  </select>
                </label>
                <label>
                  {tr("Endereço ou lugar")}
                  <input name="address" placeholder={tr("Para abrir no mapa")} />
                </label>
              </>
            ) : (
              <>
                <label>
                  {tr("Detalhes")}
                  <textarea
                    name="details"
                    rows={3}
                    placeholder={tr("Horários, endereço, observações…")}
                  />
                </label>
                <label>{tr("Link")}<input name="url" type="url" placeholder="https://" />
                </label>
                <label>
                  {tr("Categoria na carteira")}
                  <select name="category" defaultValue="">
                    <option value="">{tr("Automática")}</option>
                    {Object.entries(walletCategories).map(([k, v]) => (
                      <option key={k} value={k}>
                        {tr(v)}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="form-footnote">{tr("Localizadores e códigos ficam protegidos em Transportes, fora destes detalhes.")}</p>
              </>
            )}
            <button className="primary full" disabled={busy}>
              {busy ? tr("Salvando…") : tr("Adicionar")}
              <ArrowRight size={17} />
            </button>
            <span className="form-footnote">
              {tr("Você pode reorganizar depois.")}
            </span>
          </form>
          )}
        </dialog>
      )}
    </div>
  );
}
function ScopePicker({ defaultValue }: { defaultValue: TripScope }) {
  const options = [
    ["national", "Nacional", "Pelo Brasil", "BR"],
    ["international", "Internacional", "Fora do Brasil", ""],
    ["undecided", "Ainda não sei", "Defina depois", ""],
  ] as const;
  return (
    <fieldset className="scope-picker">
      <legend>
        {tr("Tipo de viagem")}
        <small>opcional</small>
      </legend>
      {options.map(([value, label, hint, mark]) => (
        <label key={value}>
          <input
            type="radio"
            name="scope"
            value={value}
            defaultChecked={defaultValue === value}
          />
          <span className={"scope-mark scope-" + value} aria-hidden="true">
            {mark ||
              (value === "international" ? (
                <Globe2 size={16} />
              ) : (
                <Compass size={16} />
              ))}
          </span>
          <span className="scope-text">
            <b>{tr(label)}</b>
            <small>{tr(hint)}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
function Empty({
  icon: Icon,
  title,
  text,
  action,
  onAction,
  photo = decor.road,
}: {
  icon: typeof Compass;
  title: string;
  text: string;
  action?: string;
  photo?: string;
  onAction?: () => void;
}) {
  return (
    <div className="empty">
      <span className="empty-photo" aria-hidden="true">
        <img src={photo} alt="" loading="lazy" onError={hideOnError} />
        <span className="empty-badge">
          <Icon size={18} />
        </span>
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      {action && (
        <button className="secondary" onClick={onAction}>
          <Plus size={16} />
          {action}
        </button>
      )}
    </div>
  );
}
function routeUrl(t: Trip, day: number) {
  const stops = t.activities
    .filter((a) => a.day === day && a.address)
    .map((a) => a.address);
  return (
    "https://www.google.com/maps/dir/?api=1&origin=" +
    encodeURIComponent(stops[0]) +
    "&destination=" +
    encodeURIComponent(stops[stops.length - 1]) +
    "&waypoints=" +
    encodeURIComponent(stops.slice(1, -1).join("|"))
  );
}
function Auth({
  onNotice,
  onContinueLocal,
  initialSignup = false,
  fromGuest = false,
  guestTrips = 0,
}: {
  fromGuest?: boolean;
  onNotice: (s: string) => void;
  onContinueLocal: () => void;
  initialSignup?: boolean;
  /** Viagens do modo visitante: quem veio de lá pode voltar sem entrar. */
  guestTrips?: number;
}) {
  const [signup, setSignup] = useState(initialSignup),
    [busy, setBusy] = useState(false);
  return (
    <AuthScene>
    <form
      className="auth-card"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const f = new FormData(e.currentTarget);
        try {
          const credentials = {
            email: String(f.get("email")),
            password: String(f.get("password")),
          };
          const { data, error } = signup
            ? await supabase!.auth.signUp({
                ...credentials,
                options: { emailRedirectTo: window.location.origin },
              })
            : await supabase!.auth.signInWithPassword(credentials);
          if (error) throw error;
          if (signup && !data.session)
            onNotice(
              tr("Conta criada. Confira seu e-mail e abra o link de confirmação para entrar."),
            );
        } catch (e) {
          onNotice(
            friendlyError(
              e,
              signup
                ? tr("Não foi possível criar a conta. Tente novamente.")
                : tr("Não foi possível entrar. Tente novamente."),
            ),
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>{signup ? tr("Criar conta") : tr("Entrar")}</h2>
      <p>
        {signup
          ? tr("Crie sua conta para organizar seus caminhos.")
          : tr("Entre para acessar suas viagens em qualquer aparelho.")}
      </p>
      <label>
        {tr("E-mail")}
        <input name="email" type="email" required autoComplete="email" />
      </label>
      <label>
        {tr("Senha")}
        <input
          name="password"
          type="password"
          minLength={8}
          required
          autoComplete={signup ? "new-password" : "current-password"}
        />
      </label>
      <button className="primary full" disabled={busy}>
        {busy ? tr("Aguarde…") : signup ? tr("Criar conta") : tr("Entrar")}
      </button>
      <button
        className="text-button"
        type="button"
        onClick={() => setSignup(!signup)}
      >
        {signup ? tr("Já tenho uma conta") : tr("Quero criar minha conta")}
      </button>
      <div className="auth-local">
        <button
          className="secondary full"
          type="button"
          onClick={onContinueLocal}
        >
          {fromGuest ? <ArrowLeft size={17} /> : <HardDrive size={17} />}
          {fromGuest ? tr("Voltar sem entrar") : tr("Continuar sem conta")}
        </button>
        <p className="subtle">
          {fromGuest
            ? guestTrips
              ? tf("Suas {count} viagens deste navegador continuam aqui. Depois de entrar, você escolhe se quer enviá-las para a conta; nada é apagado.", { count: guestTrips })
              : tr("Depois de entrar, suas viagens ficam na conta e aparecem em qualquer aparelho.")
            : tr("Suas viagens ficam salvas só neste navegador. Você pode criar a conta depois, pelo Meu espaço, e enviar essas viagens para ela.")}
        </p>
      </div>
    </form>
    </AuthScene>
  );
}
if (
  "serviceWorker" in navigator &&
  (import.meta as unknown as { env: { PROD: boolean } }).env.PROD
) {
  navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
    console.warn("Cache offline indisponível neste navegador:", error);
  });
}
applyTheme();
watchSystemTheme();
// Em inglês ou espanhol, espera as traduções (arquivo à parte) antes de desenhar.
void i18nReady.then(() =>
  createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  ),
);
// Download maps and the catalog in the background while there is a connection,
// so they still open later without internet.
window.setTimeout(preloadHeavyParts, 1500);
