import { uid, type Trip } from "../model";
import { isCurrency, paidMinor, plannedMinor, statusOf, toMajor, toMinor, type Expense } from "../budget";
import { setBooking } from "../bookings/central";
import { saveTransport, transportTitle } from "../journey/transport";
import { saveVehicle } from "../journey/vehicles";
import { setCost } from "../journey/costs";
import type { Transport } from "../journey/types";

/*
 * Planejamento e orçamento da viagem.
 *
 * Tudo fica dentro da viagem (trip.plan), sem tabela nova no banco:
 * - opções: voos, hospedagens, carros e passeios encontrados, ainda não
 *   reservados. Várias opções disputam o mesmo "grupo" (o mesmo trecho, a
 *   mesma cidade e período). Só as escolhidas entram no orçamento.
 * - estimativas: gastos sem valor definitivo (alimentação, combustível...).
 * - cenários: combinações de opções para comparar, sem criar nada de verdade.
 * - cotações: quanto vale cada moeda na moeda principal, com data e origem.
 *
 * Quando uma opção é reservada, ela vira o registro real (transporte,
 * hospedagem, carro ou reserva) com UMA despesa ligada, e a opção passa a ser
 * só histórico: o valor conta pela despesa, nunca duas vezes.
 */

export type OptionKind = "flight" | "stay" | "car" | "tour" | "other";
export type RateSource = "auto" | "manual" | "purchase";
/** 1 unidade da moeda vale `rate` da moeda principal. */
export type Rate = { rate: number; date: string; source: RateSource };

export type FlightLeg = { from: string; to: string; departDate: string; departTime: string; arriveDate: string; arriveTime: string; carrier?: string; number?: string };
export type FlightInfo = { legs: FlightLeg[]; stops?: number; duration?: string; baggage?: string; cabin?: string; passengers?: number; perPerson?: number };
export type StayInfo = {
  name: string;
  city?: string;
  country?: string;
  address?: string;
  coordinates?: { lat: number; lng: number };
  checkIn: string;
  checkOut: string;
  guests?: number;
  rooms?: number;
  perNight?: number;
  breakfast?: boolean;
  parking?: boolean;
  accessible?: boolean;
  freeCancel?: boolean;
  cancelBy?: string;
  platform?: string;
  rating?: string;
};
export type CarInfo = {
  company?: string;
  model?: string;
  vehicles?: number;
  passengers?: number;
  bags?: number;
  pickupPlace?: string;
  dropoffPlace?: string;
  pickupDate?: string;
  pickupTime?: string;
  dropoffDate?: string;
  dropoffTime?: string;
  insurance?: string;
  deductible?: number;
  borderFee?: number;
  driverFee?: number;
  freeCancel?: boolean;
  cancelBy?: string;
};
export type TourInfo = { city?: string; date?: string; tickets?: number; perPerson?: number; discount?: number; free?: boolean };

export type PlanOption = {
  id: string;
  kind: OptionKind;
  /** O que esta opção disputa: o trecho, a cidade e período, o aluguel... */
  group: string;
  title: string;
  /** researching: em pesquisa/comparação · selected: entra no orçamento · booked: virou reserva. */
  status: "researching" | "selected" | "booked";
  /** Preço total da opção (todas as pessoas), sem taxas. Undefined = ainda sem preço. */
  price?: number;
  fees?: number;
  /** Caução ou depósito reembolsável: nunca soma como gasto. */
  deposit?: number;
  currency: string;
  rate?: Rate;
  link?: string;
  notes?: string;
  pros?: string;
  cons?: string;
  flight?: FlightInfo;
  stay?: StayInfo;
  car?: CarInfo;
  tour?: TourInfo;
  /** Registro real criado ao reservar ("t:", "s:", "v:" ou "r:" + id). */
  linkedKey?: string;
  createdAt: string;
};

export type EstimateMode = "total" | "perPersonDay" | "groupDay" | "perPerson" | "fuel";
export type Estimate = {
  id: string;
  category: string;
  title: string;
  mode: EstimateMode;
  /** total: valor total · perPersonDay/groupDay: por dia · perPerson: por pessoa · fuel: preço do litro. */
  value: number;
  currency: string;
  days?: number;
  people?: number;
  fuel?: { km: number; consumption: number; vehicles: number };
  rate?: Rate;
  notes?: string;
};
export type Scenario = { id: string; name: string; picks: Record<string, string[]>; notes?: string; pros?: string; cons?: string };
export type TripPlan = {
  options: PlanOption[];
  estimates: Estimate[];
  emergency?: { mode: "fixed" | "percent"; value: number };
  scenarios?: Scenario[];
  rates?: Record<string, Rate>;
  notes?: string;
};

export const optionKinds: Record<OptionKind, { label: string; category: string }> = {
  flight: { label: "Passagens aéreas", category: "flights" },
  stay: { label: "Hospedagens", category: "lodging" },
  car: { label: "Carros alugados", category: "car_rental" },
  tour: { label: "Passeios e ingressos", category: "tickets" },
  other: { label: "Outros", category: "other" },
};
export const estimateCategories: Record<string, string> = {
  food: "Alimentação",
  fuel: "Combustível",
  tolls: "Pedágios",
  parking: "Estacionamentos",
  transit: "Transporte público",
  trains: "Trens e ônibus",
  tickets: "Passeios e ingressos",
  insurance: "Seguro viagem",
  shopping: "Compras",
  internet: "Internet e telefonia",
  documents: "Documentação",
  other: "Outros gastos",
};

const emptyPlan = (): TripPlan => ({ options: [], estimates: [] });
export const planOf = (trip: Trip): TripPlan => trip.plan ?? emptyPlan();
export const mainCurrency = (trip: Trip) => trip.budget?.currency ?? trip.expenses.find((e) => e.currency)?.currency ?? "BRL";
export const travelers = (trip: Trip) => Math.max(1, (trip.party?.adults ?? 0) + (trip.party?.children ?? 0) || trip.participants?.length || 1);
export function tripDays(trip: Trip): number | undefined {
  if (!trip.start || !trip.end || trip.end < trip.start) return;
  return Math.round((Date.parse(trip.end) - Date.parse(trip.start)) / 86400000) + 1;
}
export function nights(checkIn?: string, checkOut?: string): number | undefined {
  if (!checkIn || !checkOut || checkOut <= checkIn) return;
  return Math.round((Date.parse(checkOut + "T12:00:00Z") - Date.parse(checkIn + "T12:00:00Z")) / 86400000);
}

/* ---------------- Moedas ---------------- */

/** Valor em centavos da moeda principal, ou undefined quando falta cotação. */
export function toMainMinor(amount: number, currency: string, main: string, rate?: Rate): number | undefined {
  if (!(amount >= 0)) return;
  if (currency === main) return toMinor(amount, main);
  if (!rate || !(rate.rate > 0)) return;
  return toMinor(amount * rate.rate, main);
}
export const rateFor = (plan: TripPlan, currency: string, override?: Rate) => override ?? plan.rates?.[currency];

/** Valor de uma despesa na moeda principal: usa a cotação gravada no pagamento; senão a cotação atual do planejamento. */
function expenseMain(x: Expense, minor: number, main: string, plan: TripPlan): { value?: number; historical: boolean } {
  if (x.currency === main) return { value: minor, historical: false };
  if (x.conversion && x.conversion.currency === main && x.conversion.rate > 0) return { value: toMinor(toMajor(minor, x.currency) * x.conversion.rate, main), historical: true };
  const r = plan.rates?.[x.currency];
  return { value: r ? toMinor(toMajor(minor, x.currency) * r.rate, main) : undefined, historical: false };
}

/* ---------------- Valores ---------------- */

/** Total da opção (preço + taxas) na moeda dela; undefined quando não tem preço. */
export const optionTotal = (o: PlanOption) => (o.price === undefined ? undefined : o.price + (o.fees ?? 0));

export function estimateTotal(e: Estimate): number {
  const v = e.value ?? 0;
  if (e.mode === "total") return v;
  if (e.mode === "perPerson") return v * (e.people ?? 1);
  if (e.mode === "groupDay") return v * (e.days ?? 1);
  if (e.mode === "perPersonDay") return v * (e.people ?? 1) * (e.days ?? 1);
  // Combustível: litros = km / (km por litro), vezes o preço do litro, por veículo.
  const f = e.fuel;
  if (!f || !(f.km > 0) || !(f.consumption > 0)) return 0;
  return (f.km / f.consumption) * v * Math.max(1, f.vehicles || 1);
}

export type Group = { key: string; kind: OptionKind; name: string; options: PlanOption[]; chosen: PlanOption[]; booked: PlanOption[]; cheapest?: PlanOption };
export const groupKey = (o: Pick<PlanOption, "kind" | "group">) => `${o.kind}|${o.group.trim().toLowerCase()}`;
export function groupsOf(plan: TripPlan, kind?: OptionKind, main = "BRL"): Group[] {
  const map = new Map<string, Group>();
  for (const o of plan.options) {
    if (kind && o.kind !== kind) continue;
    const k = groupKey(o);
    const g = map.get(k) ?? { key: k, kind: o.kind, name: o.group.trim() || optionKinds[o.kind].label, options: [], chosen: [], booked: [] };
    g.options.push(o);
    if (o.status === "selected") g.chosen.push(o);
    if (o.status === "booked") g.booked.push(o);
    map.set(k, g);
  }
  for (const g of map.values()) {
    const priced = g.options.filter((o) => optionTotal(o) !== undefined && o.status !== "booked");
    g.cheapest = priced.sort((a, b) => (toMainMinor(optionTotal(a)!, a.currency, main, rateFor(plan, a.currency, a.rate)) ?? Infinity) - (toMainMinor(optionTotal(b)!, b.currency, main, rateFor(plan, b.currency, b.rate)) ?? Infinity))[0];
  }
  return [...map.values()];
}

/** Situação mostrada para a opção (separada da situação do pagamento). */
export function optionState(o: PlanOption, g?: Group): "researching" | "comparing" | "planned" | "booked" {
  if (o.status === "booked") return "booked";
  if (o.status === "selected") return "planned";
  return g && g.options.length > 1 ? "comparing" : "researching";
}
export const optionStateLabels = { researching: "Em pesquisa", comparing: "Em comparação", planned: "Planejado", booked: "Reservado" } as const;

export type Line = { id: string; title: string; category: string; source: "option" | "estimate" | "expense" | "emergency"; estimated: number; confirmed: number; paid: number; currency: string; original: number; historical?: boolean };
export type PlanSummary = {
  currency: string;
  budget?: number;
  estimated: number;
  confirmed: number;
  paid: number;
  pending: number;
  remaining?: number;
  perPerson: number;
  perDay?: number;
  people: number;
  days?: number;
  emergency: number;
  byCategory: { category: string; estimated: number; confirmed: number; paid: number }[];
  deposits: number;
  upfront: number;
  lines: Line[];
  /** Itens fora da conta por falta de cotação. */
  unconverted: { title: string; currency: string }[];
  /** Grupos com opções mas nenhuma escolhida (não entram na conta). */
  undecided: Group[];
};

/**
 * Soma tudo na moeda principal (em centavos). `picks` substitui a escolha
 * atual (para cenários). Opções reservadas não entram: quem conta é a despesa.
 */
export function summarizePlan(trip: Trip, picks?: Record<string, string[]>): PlanSummary {
  const plan = planOf(trip);
  const main = mainCurrency(trip);
  const lines: Line[] = [];
  const unconverted: PlanSummary["unconverted"] = [];
  let deposits = 0;
  const groups = groupsOf(plan, undefined, main);
  const undecided: Group[] = [];
  for (const g of groups) {
    const chosen = picks ? g.options.filter((o) => o.status !== "booked" && picks[g.key]?.includes(o.id)) : g.chosen;
    if (!chosen.length && !g.booked.length) undecided.push(g);
    for (const o of chosen) {
      const total = optionTotal(o);
      if (total === undefined) continue;
      const v = toMainMinor(total, o.currency, main, rateFor(plan, o.currency, o.rate));
      if (v === undefined) {
        unconverted.push({ title: o.title, currency: o.currency });
        continue;
      }
      lines.push({ id: o.id, title: o.title, category: optionKinds[o.kind].category, source: "option", estimated: v, confirmed: 0, paid: 0, currency: o.currency, original: total });
      if (o.deposit) deposits += toMainMinor(o.deposit, o.currency, main, rateFor(plan, o.currency, o.rate)) ?? 0;
    }
  }
  for (const e of plan.estimates) {
    const total = estimateTotal(e);
    const v = toMainMinor(total, e.currency, main, rateFor(plan, e.currency, e.rate));
    if (v === undefined) {
      unconverted.push({ title: e.title, currency: e.currency });
      continue;
    }
    lines.push({ id: e.id, title: e.title, category: e.category, source: "estimate", estimated: v, confirmed: 0, paid: 0, currency: e.currency, original: total });
  }
  for (const x of trip.expenses) {
    const st = statusOf(x);
    if (st === "cancelled" || st === "refunded") continue;
    const planned = expenseMain(x, plannedMinor(x), main, plan);
    const paid = expenseMain(x, paidMinor(x), main, plan);
    if (planned.value === undefined || paid.value === undefined) {
      unconverted.push({ title: x.title, currency: x.currency });
      continue;
    }
    const confirmed = st === "reserved" || st === "partial" || st === "paid" ? Math.max(planned.value, paid.value) : 0;
    lines.push({ id: x.id, title: x.title, category: x.category ?? "other", source: "expense", estimated: Math.max(planned.value, paid.value), confirmed, paid: paid.value, currency: x.currency, original: x.estimate ?? x.amount, historical: paid.historical });
  }
  // Cauções dos carros já cadastrados também ficam à parte.
  for (const v of trip.vehicles ?? []) {
    const d = v.rental?.deposit;
    if (d && d > 0) deposits += toMainMinor(d, v.rental?.currency ?? main, main, rateFor(plan, v.rental?.currency ?? main)) ?? 0;
  }
  const base = lines.reduce((s, l) => s + l.estimated, 0);
  const em = plan.emergency;
  const emergency = em && em.value > 0 ? (em.mode === "percent" ? Math.round((base * em.value) / 100) : toMinor(em.value, main)) : 0;
  if (emergency) lines.push({ id: "emergency", title: "Reserva de emergência", category: "emergency", source: "emergency", estimated: emergency, confirmed: 0, paid: 0, currency: main, original: toMajor(emergency, main) });
  const estimated = base + emergency;
  const confirmed = lines.reduce((s, l) => s + l.confirmed, 0);
  const paid = lines.reduce((s, l) => s + l.paid, 0);
  const people = travelers(trip);
  const days = tripDays(trip);
  const cats = new Map<string, { category: string; estimated: number; confirmed: number; paid: number }>();
  for (const l of lines) {
    const c = cats.get(l.category) ?? { category: l.category, estimated: 0, confirmed: 0, paid: 0 };
    c.estimated += l.estimated;
    c.confirmed += l.confirmed;
    c.paid += l.paid;
    cats.set(l.category, c);
  }
  // Desembolso antes da viagem: reservas (voos, hotéis, carros, passeios) ainda não pagas + cauções.
  const bookingCats = new Set(["flights", "lodging", "car_rental", "tickets", "insurance"]);
  const upfront = lines.filter((l) => bookingCats.has(l.category)).reduce((s, l) => s + Math.max(0, l.estimated - l.paid), 0) + deposits;
  const budget = trip.budget && trip.budget.currency === main ? toMinor(trip.budget.amount, main) : undefined;
  return {
    currency: main,
    budget,
    estimated,
    confirmed,
    paid,
    pending: Math.max(0, confirmed - paid),
    remaining: budget === undefined ? undefined : budget - estimated,
    perPerson: Math.round(estimated / people),
    perDay: days ? Math.round(estimated / days) : undefined,
    people,
    days,
    emergency,
    byCategory: [...cats.values()].sort((a, b) => b.estimated - a.estimated),
    deposits,
    upfront,
    lines,
    unconverted,
    undecided,
  };
}

/* ---------------- Ações ---------------- */

const withPlan = (trip: Trip, plan: TripPlan): Trip => ({ ...trip, plan });
const okUrl = (u?: string) => {
  const v = (u ?? "").trim();
  if (!v) return undefined;
  if (!/^https?:\/\//i.test(v)) throw new Error("O link precisa começar com http:// ou https://.");
  return v.slice(0, 500);
};
const okNum = (n?: number) => (n !== undefined && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined);

export function saveOption(trip: Trip, input: Omit<PlanOption, "id" | "createdAt" | "status"> & { id?: string; status?: PlanOption["status"] }): Trip {
  const plan = planOf(trip);
  const title = input.title.trim().slice(0, 120);
  if (!title) throw new Error("Dê um nome para a opção.");
  const currency = input.currency.toUpperCase();
  if (!isCurrency(currency)) throw new Error("Moeda inválida.");
  const existing = input.id ? plan.options.find((o) => o.id === input.id) : undefined;
  if (existing?.status === "booked") throw new Error("Esta opção já virou reserva. Edite a reserva na viagem.");
  const option: PlanOption = {
    ...input,
    id: existing?.id ?? uid(),
    createdAt: existing?.createdAt ?? new Date().toISOString(),
    status: input.status ?? existing?.status ?? "researching",
    title,
    group: (input.group || "").trim().slice(0, 80) || title,
    currency,
    price: okNum(input.price),
    fees: okNum(input.fees),
    deposit: okNum(input.deposit),
    link: okUrl(input.link),
    notes: input.notes?.trim().slice(0, 500) || undefined,
    pros: input.pros?.trim().slice(0, 300) || undefined,
    cons: input.cons?.trim().slice(0, 300) || undefined,
  };
  return withPlan(trip, { ...plan, options: existing ? plan.options.map((o) => (o.id === option.id ? option : o)) : [...plan.options, option] });
}

/** Escolher uma opção. Voos e passeios: uma por grupo. Hospedagens e carros podem ter mais de uma (multiple). */
export function selectOption(trip: Trip, id: string, multiple = false): Trip {
  const plan = planOf(trip);
  const target = plan.options.find((o) => o.id === id);
  if (!target || target.status === "booked") return trip;
  const k = groupKey(target);
  const options = plan.options.map((o): PlanOption => {
    if (o.id === id) return { ...o, status: o.status === "selected" && multiple ? "researching" : "selected" };
    if (!multiple && groupKey(o) === k && o.status === "selected") return { ...o, status: "researching" };
    return o;
  });
  return withPlan(trip, { ...plan, options });
}
export const unselectOption = (trip: Trip, id: string): Trip => {
  const plan = planOf(trip);
  return withPlan(trip, { ...plan, options: plan.options.map((o) => (o.id === id && o.status === "selected" ? { ...o, status: "researching" } : o)) });
};
export const removeOption = (trip: Trip, id: string): Trip => {
  const plan = planOf(trip);
  return withPlan(trip, { ...plan, options: plan.options.filter((o) => o.id !== id || o.status === "booked"), scenarios: plan.scenarios?.map((s) => ({ ...s, picks: Object.fromEntries(Object.entries(s.picks).map(([k, v]) => [k, v.filter((x) => x !== id)])) })) });
};

/**
 * Reservar: transforma a opção no registro real da viagem, aproveitando o que
 * já foi digitado, com uma única despesa (valor previsto = preço da opção).
 */
export function bookOption(trip: Trip, id: string): Trip {
  const plan = planOf(trip);
  const o = plan.options.find((x) => x.id === id);
  if (!o) throw new Error("Opção não encontrada.");
  if (o.status === "booked") return trip;
  const total = optionTotal(o);
  let next = trip;
  let key: string;
  if (o.kind === "flight") {
    const legs = (o.flight?.legs ?? []).filter((l) => l.from && l.to && l.departDate);
    if (!legs.length) throw new Error("Preencha pelo menos um trecho do voo (origem, destino e data).");
    const tid = uid();
    const t: Transport = {
      id: tid,
      kind: "flight",
      legs: legs.map((l) => ({ id: uid(), from: { name: l.from, code: /^[A-Z]{3}$/.test(l.from) ? l.from : undefined }, to: { name: l.to, code: /^[A-Z]{3}$/.test(l.to) ? l.to : undefined }, departDate: l.departDate, departTime: l.departTime, arriveDate: l.arriveDate || l.departDate, arriveTime: l.arriveTime, carrier: l.carrier || undefined, number: l.number || undefined })),
    };
    next = saveTransport(next, t);
    if (total !== undefined) next = setCost(next, { transportId: tid }, "fare", { planned: total, currency: o.currency, title: transportTitle(t), kind: "flight", date: legs[0].departDate });
    key = "t:" + tid;
  } else if (o.kind === "stay") {
    const s = o.stay;
    if (!s?.checkIn || !s.checkOut || s.checkOut <= s.checkIn) throw new Error("Confira as datas de entrada e saída da hospedagem.");
    const sid = uid();
    next = { ...next, stays: [...(next.stays ?? []), { id: sid, name: s.name || o.title, address: s.address ?? "", city: s.city ?? "", start: s.checkIn, end: s.checkOut, checkInTime: "", checkOutTime: "", url: o.link ?? "", confirmation: "", notes: o.notes ?? "", ...(s.coordinates ? { coordinates: s.coordinates } : {}) }] };
    if (total !== undefined) next = { ...next, expenses: [...next.expenses, { id: uid(), title: s.name || o.title, amount: 0, estimate: total, currency: o.currency, status: "reserved", category: "lodging", stayId: sid, date: s.checkIn }] };
    key = "s:" + sid;
  } else if (o.kind === "car") {
    const c = o.car ?? {};
    const vid = uid();
    next = saveVehicle(next, { id: vid, ownership: "rental", label: [c.company, c.model].filter(Boolean).join(" · ") || o.title, category: c.model, seats: c.passengers, bags: c.bags, rental: { company: c.company, pickupPlace: c.pickupPlace, pickupDate: c.pickupDate, pickupTime: c.pickupTime, dropoffPlace: c.dropoffPlace, dropoffDate: c.dropoffDate, dropoffTime: c.dropoffTime, insurance: c.insurance, deductible: c.deductible, deposit: o.deposit, currency: o.currency } });
    if (o.price !== undefined) next = setCost(next, { vehicleId: vid }, "rental", { planned: o.price, currency: o.currency, title: o.title, date: c.pickupDate });
    const extras = (o.fees ?? 0) + (c.borderFee ?? 0) + (c.driverFee ?? 0);
    if (extras > 0) next = setCost(next, { vehicleId: vid }, "other", { planned: extras, currency: o.currency, title: o.title, date: c.pickupDate });
    key = "v:" + vid;
  } else {
    const rid = uid();
    next = { ...next, reservations: [...next.reservations, { id: rid, title: o.title, details: [o.tour?.city, o.tour?.date, o.notes].filter(Boolean).join(" · "), url: o.link ?? "", category: o.kind === "tour" ? "entries" : "other" }] };
    if (total !== undefined) next = { ...next, expenses: [...next.expenses, { id: uid(), title: o.title, amount: 0, estimate: total, currency: o.currency, status: "reserved", category: o.kind === "tour" ? "tickets" : "other", reservationId: rid, date: o.tour?.date }] };
    key = "r:" + rid;
  }
  // Situação da reserva (separada do pagamento) e prazo de cancelamento.
  const cancelBy = o.stay?.cancelBy ?? o.car?.cancelBy;
  next = setBooking(next, key, { status: "reserved", ...(cancelBy ? { cancelBy } : {}) });
  const p2 = planOf(next);
  return withPlan(next, { ...p2, options: p2.options.map((x) => (x.id === id ? { ...x, status: "booked", linkedKey: key } : x)) });
}

/** Despesa ligada a um registro reservado. */
export function expenseOfKey(trip: Trip, key: string): Expense | undefined {
  const id = key.slice(2);
  return trip.expenses.find((e) => (key[0] === "t" && e.transportId === id && e.costKey === "fare") || (key[0] === "v" && e.vehicleId === id && e.costKey === "rental") || (key[0] === "s" && e.stayId === id) || (key[0] === "r" && e.reservationId === id));
}

/**
 * Registrar pagamento: guarda o valor pago com a cotação usada na compra, para
 * que o valor histórico não mude quando a cotação mudar.
 */
export function recordPayment(trip: Trip, expenseId: string, input: { paid: number; date?: string; rate?: number; refunded?: boolean }): Trip {
  const main = mainCurrency(trip);
  return {
    ...trip,
    expenses: trip.expenses.map((x) => {
      if (x.id !== expenseId) return x;
      if (input.refunded) return { ...x, status: "refunded" };
      const paid = okNum(input.paid) ?? 0;
      const planned = x.estimate ?? x.amount;
      const status = paid <= 0 ? x.status : toMinor(paid, x.currency) < toMinor(planned, x.currency) ? "partial" : "paid";
      const conversion = x.currency !== main && input.rate && input.rate > 0 ? { currency: main, rate: input.rate, date: input.date || new Date().toISOString().slice(0, 10), source: "Cotação usada na compra" } : x.conversion;
      return { ...x, amount: paid, status, date: input.date || x.date, conversion };
    }),
  };
}

export function saveEstimate(trip: Trip, input: Omit<Estimate, "id"> & { id?: string }): Trip {
  const plan = planOf(trip);
  const title = input.title.trim().slice(0, 120);
  if (!title) throw new Error("Dê um nome para a estimativa.");
  const currency = input.currency.toUpperCase();
  if (!isCurrency(currency)) throw new Error("Moeda inválida.");
  if (!(input.value >= 0)) throw new Error("Informe um valor.");
  const e: Estimate = { ...input, id: input.id ?? uid(), title, currency, notes: input.notes?.trim().slice(0, 300) || undefined };
  const exists = plan.estimates.some((x) => x.id === e.id);
  return withPlan(trip, { ...plan, estimates: exists ? plan.estimates.map((x) => (x.id === e.id ? e : x)) : [...plan.estimates, e] });
}
export const removeEstimate = (trip: Trip, id: string): Trip => {
  const plan = planOf(trip);
  return withPlan(trip, { ...plan, estimates: plan.estimates.filter((x) => x.id !== id) });
};
export const setEmergency = (trip: Trip, emergency?: TripPlan["emergency"]): Trip => withPlan(trip, { ...planOf(trip), emergency: emergency && emergency.value > 0 ? emergency : undefined });
export function setRate(trip: Trip, currency: string, rate?: Rate): Trip {
  const plan = planOf(trip);
  const rates = { ...(plan.rates ?? {}) };
  if (rate && rate.rate > 0) rates[currency] = rate;
  else delete rates[currency];
  return withPlan(trip, { ...plan, rates });
}
/** Moedas usadas no planejamento e nas despesas que não são a principal. */
export function foreignCurrencies(trip: Trip): string[] {
  const main = mainCurrency(trip);
  const plan = planOf(trip);
  return [...new Set([...plan.options.map((o) => o.currency), ...plan.estimates.map((e) => e.currency), ...trip.expenses.map((x) => x.currency)])].filter((c) => c && c !== main).sort();
}

/* ---------------- Cenários ---------------- */

export function saveScenario(trip: Trip, s: Omit<Scenario, "id"> & { id?: string }): Trip {
  const plan = planOf(trip);
  const name = s.name.trim().slice(0, 60);
  if (!name) throw new Error("Dê um nome ao cenário.");
  const valid = new Set(plan.options.map((o) => o.id));
  const sc: Scenario = { ...s, id: s.id ?? uid(), name, picks: Object.fromEntries(Object.entries(s.picks).map(([k, v]) => [k, v.filter((x) => valid.has(x))])) };
  const list = plan.scenarios ?? [];
  return withPlan(trip, { ...plan, scenarios: list.some((x) => x.id === sc.id) ? list.map((x) => (x.id === sc.id ? sc : x)) : [...list, sc] });
}
export const removeScenario = (trip: Trip, id: string): Trip => {
  const plan = planOf(trip);
  return withPlan(trip, { ...plan, scenarios: (plan.scenarios ?? []).filter((s) => s.id !== id) });
};
/** Escolhas atuais, no formato de um cenário. */
export function currentPicks(trip: Trip): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const g of groupsOf(planOf(trip))) out[g.key] = g.chosen.map((o) => o.id);
  return out;
}
/** Usar o cenário: passa a escolher as opções dele (nada é reservado nem duplicado). */
export function applyScenario(trip: Trip, id: string): Trip {
  const plan = planOf(trip);
  const s = plan.scenarios?.find((x) => x.id === id);
  if (!s) return trip;
  const picked = new Set(Object.values(s.picks).flat());
  return withPlan(trip, { ...plan, options: plan.options.map((o) => (o.status === "booked" ? o : { ...o, status: picked.has(o.id) ? "selected" : "researching" })) });
}

/* ---------------- Backup e conta ---------------- */

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e10 ? v : undefined);
const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const cleanRate = (v: unknown): Rate | undefined => {
  const r = v as Rate;
  return r && typeof r === "object" && num(r.rate) && date(r.date) && ["auto", "manual", "purchase"].includes(r.source) ? { rate: r.rate, date: r.date, source: r.source } : undefined;
};
const keep = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as T;

/** Limpa o planejamento vindo de backup ou da conta. `refs` troca ids antigos de registros reservados. */
export function cleanPlan(v: unknown, refs?: (key: string) => string | undefined): TripPlan | undefined {
  if (!v || typeof v !== "object") return;
  const p = v as Record<string, unknown>;
  const ids = new Map<string, string>();
  const options: PlanOption[] = (Array.isArray(p.options) ? p.options : []).slice(0, 500).flatMap((raw): PlanOption[] => {
    const o = raw as Record<string, unknown>;
    const kind = o.kind as OptionKind;
    if (!o || !(kind in optionKinds) || !str(o.title, 120) || typeof o.currency !== "string" || !isCurrency(o.currency)) return [];
    const id = refs ? uid() : str(o.id, 80) || uid();
    if (typeof o.id === "string") ids.set(o.id, id);
    const linked = str(o.linkedKey, 90);
    const linkedKey = linked && refs ? refs(linked) : linked;
    const status = o.status === "booked" ? (linkedKey ? "booked" : "researching") : o.status === "selected" ? "selected" : "researching";
    const link = str(o.link, 500);
    const f = o.flight as FlightInfo | undefined;
    const st = o.stay as StayInfo | undefined;
    const c = o.car as CarInfo | undefined;
    const t = o.tour as TourInfo | undefined;
    return [
      keep({
        id,
        kind,
        group: str(o.group, 80) || str(o.title, 120)!,
        title: str(o.title, 120)!,
        status,
        price: num(o.price),
        fees: num(o.fees),
        deposit: num(o.deposit),
        currency: o.currency,
        rate: cleanRate(o.rate),
        link: link && /^https?:\/\//i.test(link) ? link : undefined,
        notes: str(o.notes, 500),
        pros: str(o.pros, 300),
        cons: str(o.cons, 300),
        flight: f && Array.isArray(f.legs)
          ? keep({
              legs: f.legs.slice(0, 12).map((l) => ({ from: str(l.from, 60) ?? "", to: str(l.to, 60) ?? "", departDate: date(l.departDate) ?? "", departTime: str(l.departTime, 5) ?? "", arriveDate: date(l.arriveDate) ?? "", arriveTime: str(l.arriveTime, 5) ?? "", carrier: str(l.carrier, 3), number: str(l.number, 6) })),
              stops: num(f.stops),
              duration: str(f.duration, 20),
              baggage: str(f.baggage, 120),
              cabin: str(f.cabin, 30),
              passengers: num(f.passengers),
              perPerson: num(f.perPerson),
            })
          : undefined,
        stay: st && typeof st === "object"
          ? keep({ name: str(st.name, 120) ?? "", city: str(st.city, 80), country: str(st.country, 80), address: str(st.address, 200), coordinates: st.coordinates && Number.isFinite(st.coordinates.lat) && Number.isFinite(st.coordinates.lng) ? { lat: st.coordinates.lat, lng: st.coordinates.lng } : undefined, checkIn: date(st.checkIn) ?? "", checkOut: date(st.checkOut) ?? "", guests: num(st.guests), rooms: num(st.rooms), perNight: num(st.perNight), breakfast: st.breakfast === true || undefined, parking: st.parking === true || undefined, accessible: st.accessible === true || undefined, freeCancel: st.freeCancel === true || undefined, cancelBy: date(st.cancelBy), platform: str(st.platform, 60), rating: str(st.rating, 20) })
          : undefined,
        car: c && typeof c === "object"
          ? keep({ company: str(c.company, 60), model: str(c.model, 80), vehicles: num(c.vehicles), passengers: num(c.passengers), bags: num(c.bags), pickupPlace: str(c.pickupPlace, 120), dropoffPlace: str(c.dropoffPlace, 120), pickupDate: date(c.pickupDate), pickupTime: str(c.pickupTime, 5), dropoffDate: date(c.dropoffDate), dropoffTime: str(c.dropoffTime, 5), insurance: str(c.insurance, 120), deductible: num(c.deductible), borderFee: num(c.borderFee), driverFee: num(c.driverFee), freeCancel: c.freeCancel === true || undefined, cancelBy: date(c.cancelBy) })
          : undefined,
        tour: t && typeof t === "object" ? keep({ city: str(t.city, 80), date: date(t.date), tickets: num(t.tickets), perPerson: num(t.perPerson), discount: num(t.discount), free: t.free === true || undefined }) : undefined,
        linkedKey: status === "booked" ? linkedKey : undefined,
        createdAt: typeof o.createdAt === "string" && !Number.isNaN(Date.parse(o.createdAt)) ? o.createdAt : new Date().toISOString(),
      }) as PlanOption,
    ];
  });
  const modes: EstimateMode[] = ["total", "perPersonDay", "groupDay", "perPerson", "fuel"];
  const estimates: Estimate[] = (Array.isArray(p.estimates) ? p.estimates : []).slice(0, 300).flatMap((raw): Estimate[] => {
    const e = raw as Record<string, unknown>;
    if (!e || !str(e.title, 120) || typeof e.currency !== "string" || !isCurrency(e.currency) || num(e.value) === undefined || !modes.includes(e.mode as EstimateMode)) return [];
    const fu = e.fuel as Estimate["fuel"];
    return [keep({ id: refs ? uid() : str(e.id, 80) || uid(), category: str(e.category, 40) || "other", title: str(e.title, 120)!, mode: e.mode as EstimateMode, value: num(e.value)!, currency: e.currency, days: num(e.days), people: num(e.people), fuel: fu && num(fu.km) !== undefined && num(fu.consumption) ? { km: num(fu.km)!, consumption: num(fu.consumption)!, vehicles: num(fu.vehicles) || 1 } : undefined, rate: cleanRate(e.rate), notes: str(e.notes, 300) }) as Estimate];
  });
  const em = p.emergency as TripPlan["emergency"];
  const rates: Record<string, Rate> = {};
  if (p.rates && typeof p.rates === "object") for (const [k, r] of Object.entries(p.rates as object)) if (isCurrency(k) && cleanRate(r)) rates[k] = cleanRate(r)!;
  const scenarios: Scenario[] = (Array.isArray(p.scenarios) ? p.scenarios : []).slice(0, 20).flatMap((raw): Scenario[] => {
    const s = raw as Record<string, unknown>;
    if (!s || !str(s.name, 60) || !s.picks || typeof s.picks !== "object") return [];
    const picks = Object.fromEntries(Object.entries(s.picks as Record<string, unknown>).map(([k, v]) => [k.slice(0, 120), Array.isArray(v) ? v.map((x) => ids.get(String(x)) ?? (refs ? undefined : String(x))).filter((x): x is string => Boolean(x)) : []]));
    return [keep({ id: refs ? uid() : str(s.id, 80) || uid(), name: str(s.name, 60)!, picks, notes: str(s.notes, 300), pros: str(s.pros, 300), cons: str(s.cons, 300) }) as Scenario];
  });
  const out: TripPlan = keep({
    options,
    estimates,
    emergency: em && (em.mode === "fixed" || em.mode === "percent") && num(em.value) ? { mode: em.mode, value: num(em.value)! } : undefined,
    scenarios: scenarios.length ? scenarios : undefined,
    rates: Object.keys(rates).length ? rates : undefined,
    notes: str(p.notes, 1000),
  });
  return options.length || estimates.length || out.emergency || out.rates || out.notes ? out : undefined;
}
