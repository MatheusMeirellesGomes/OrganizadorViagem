import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { ArrowRight, BedDouble, Car, Check, CheckCircle2, ExternalLink, MapPin, Pencil, Plane, Plus, Scale, Ticket, Trash2, Wallet, X } from "lucide-react";
import type { Trip } from "../model";
import { getLocale, t as tr, tf, formatNumber } from "../i18n";
import { statusLabels, statusOf } from "../budget";
import { bookingStatuses } from "../bookings/central";
import { distanceKm, validPoint } from "../places";
import { geocodeAddress } from "../explore/search";
import { wikiLanguage } from "../catalog-service";
import {
  bookOption,
  expenseOfKey,
  groupsOf,
  mainCurrency,
  nights,
  optionKinds,
  optionState,
  optionStateLabels,
  optionTotal,
  planOf,
  rateFor,
  recordPayment,
  removeOption,
  saveOption,
  selectOption,
  toMainMinor,
  travelers,
  type FlightLeg,
  type Group,
  type OptionKind,
  type PlanOption,
} from "./plan";
import { CurrencySelect, Field, money, moneyMajor, num, shortDate, text } from "./ui";

const icons: Record<OptionKind, typeof Plane> = { flight: Plane, stay: BedDouble, car: Car, tour: Ticket, other: Wallet };
const multi = (k: OptionKind) => k === "stay" || k === "car";
const emptyLeg = (): FlightLeg => ({ from: "", to: "", departDate: "", departTime: "", arriveDate: "", arriveTime: "" });
const addLabel: Record<OptionKind, string> = { flight: "Adicionar voo", stay: "Adicionar hospedagem", car: "Adicionar carro", tour: "Adicionar passeio", other: "Adicionar opção" };
const groupHint: Record<OptionKind, string> = {
  flight: "Ex.: Ida São Paulo → Lisboa",
  stay: "Ex.: Lisboa — 23 a 24 de janeiro",
  car: "Ex.: Carro em Portugal",
  tour: "Ex.: Passeios em Madri",
  other: "Ex.: Seguro viagem",
};
const emptyText: Record<OptionKind, string> = {
  flight: "Pesquisou um voo no Skyscanner, Google Voos ou no site da companhia? Cadastre aqui as opções de cada trecho para comparar. Só a escolhida entra no orçamento.",
  stay: "Cadastre as hospedagens que está considerando, por cidade e período. Dá para comparar e escolher mais de uma quando o grupo não cabe num quarto só.",
  car: "Cadastre as opções de aluguel. A caução fica separada do custo: ela volta no fim da viagem.",
  tour: "Cadastre passeios e ingressos com valor por pessoa, descontos e gratuidades.",
  other: "Cadastre outras opções com preço.",
};

export function PlanOptions({ trip, kind, onSave, onOpen, busy }: { trip: Trip; kind: OptionKind; onSave: (t: Trip) => Promise<boolean | void> | void; onOpen: (t: Trip, tab: string) => void; busy?: boolean }) {
  const main = mainCurrency(trip);
  const plan = planOf(trip);
  const groups = groupsOf(plan, kind, main);
  const [editing, setEditing] = useState<{ option?: PlanOption; group?: string } | null>(null);
  const [compare, setCompare] = useState<string>();
  const [error, setError] = useState("");
  const Icon = icons[kind];

  const run = async (fn: () => Trip, ok?: () => void) => {
    setError("");
    try {
      if ((await onSave(fn())) !== false) ok?.();
    } catch (e) {
      setError(tr((e as Error).message));
    }
  };

  return (
    <div className="pl-options">
      <div className="pl-section-head">
        <div>
          <h2>
            <Icon size={20} aria-hidden="true" /> {tr(optionKinds[kind].label)}
          </h2>
          <p>{tr(emptyText[kind])}</p>
        </div>
        <button type="button" className="primary" onClick={() => setEditing({})}>
          <Plus size={16} /> {tr(addLabel[kind])}
        </button>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {editing && (
        <OptionForm
          trip={trip}
          kind={kind}
          initial={editing.option}
          group={editing.group}
          groups={groups.map((g) => g.name)}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSubmit={(input) => run(() => saveOption(trip, input), () => setEditing(null))}
        />
      )}
      {kind === "stay" && groups.some((g) => g.options.some((o) => o.stay?.coordinates)) && <StaysMap trip={trip} groups={groups} />}
      {!groups.length && !editing && (
        <div className="pl-empty">
          <Icon size={28} aria-hidden="true" />
          <p>{tr("Nenhuma opção cadastrada ainda.")}</p>
        </div>
      )}
      {groups.map((g) => (
        <section key={g.key} className="pl-group" aria-label={g.name}>
          <header className="pl-group-head">
            <div>
              <h3>{g.name}</h3>
              <p>
                {g.options.length === 1 ? tr("1 opção") : tf("{n} opções", { n: g.options.length })}
                {" · "}
                {g.booked.length ? tr("Reservado") : g.chosen.length ? tf("{n} escolhida(s)", { n: g.chosen.length }) : <b className="pl-warn">{tr("Nenhuma escolhida: não entra no orçamento")}</b>}
                {!g.chosen.length && !g.booked.length && g.cheapest && optionTotal(g.cheapest) !== undefined && <> · {tf("a partir de {v}", { v: moneyMajor(optionTotal(g.cheapest)!, g.cheapest.currency) })}</>}
              </p>
            </div>
            <span className="pl-group-actions">
              {g.options.length > 1 && (
                <button type="button" className={"secondary small" + (compare === g.key ? " is-on" : "")} aria-expanded={compare === g.key} onClick={() => setCompare(compare === g.key ? undefined : g.key)}>
                  <Scale size={15} /> {tr("Comparar opções")}
                </button>
              )}
              <button type="button" className="secondary small" onClick={() => setEditing({ group: g.name })}>
                <Plus size={15} /> {tr("Outra opção")}
              </button>
            </span>
          </header>
          {compare === g.key && <CompareTable trip={trip} group={g} />}
          <ul className="pl-cards">
            {g.options.map((o) => (
              <OptionCard
                key={o.id}
                trip={trip}
                option={o}
                group={g}
                busy={busy}
                onSelect={() => run(() => selectOption(trip, o.id, multi(kind)))}
                onEdit={() => setEditing({ option: o })}
                onRemove={() => run(() => removeOption(trip, o.id))}
                onBook={() => run(() => bookOption(trip, o.id))}
                onPay={(expenseId, input) => run(() => recordPayment(trip, expenseId, input))}
                onOpen={(tab) => onOpen(trip, tab)}
              />
            ))}
          </ul>
        </section>
      ))}
      <p className="pl-note">{tr("Os preços são os que você viu e digitou. O Gomes pelo Mundo não busca nem inventa preços.")}</p>
      {travelers(trip) > 1 && <p className="pl-note">{tf("Valores por pessoa consideram {n} viajantes.", { n: travelers(trip) })}</p>}
    </div>
  );
}

/* ---------------- Cartão da opção ---------------- */

function OptionCard(props: {
  trip: Trip;
  option: PlanOption;
  group: Group;
  busy?: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onRemove: () => void;
  onBook: () => void;
  onPay: (expenseId: string, input: { paid: number; date?: string; rate?: number; refunded?: boolean }) => void;
  onOpen: (tab: string) => void;
}) {
  const { trip, option: o, group } = props;
  const main = mainCurrency(trip);
  const plan = planOf(trip);
  const state = optionState(o, group);
  const total = optionTotal(o);
  const mainValue = total === undefined ? undefined : toMainMinor(total, o.currency, main, rateFor(plan, o.currency, o.rate));
  const people = travelers(trip);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [paying, setPaying] = useState(false);
  const expense = o.linkedKey ? expenseOfKey(trip, o.linkedKey) : undefined;
  const booking = o.linkedKey ? trip.bookings?.[o.linkedKey] : undefined;
  const isCheapest = group.cheapest?.id === o.id && group.options.length > 1;
  const tab = o.kind === "flight" || o.kind === "car" ? "Transportes" : o.kind === "stay" ? "Hospedagens" : "Reservas";
  return (
    <li className={"pl-card is-" + state}>
      <div className="pl-card-top">
        <span className={"pl-state is-" + state}>{tr(optionStateLabels[state])}</span>
        {isCheapest && <span className="pl-best">{tr("Menor preço")}</span>}
        {o.kind === "stay" && o.stay?.freeCancel && <span className="pl-tag">{tr("Cancelamento grátis")}</span>}
      </div>
      <h4>{o.title}</h4>
      {o.kind === "flight" && o.flight?.legs.length ? <Boarding legs={o.flight.legs} /> : null}
      <OptionFacts option={o} />
      <div className="pl-price">
        {total === undefined ? (
          <span className="pl-muted">{tr("Sem preço ainda")}</span>
        ) : (
          <>
            <strong>{moneyMajor(total, o.currency)}</strong>
            {o.fees ? <small>{tf("inclui {v} de taxas", { v: moneyMajor(o.fees, o.currency) })}</small> : null}
            {o.currency !== main && <small>{mainValue === undefined ? tr("sem cotação para converter") : "≈ " + money(mainValue, main)}</small>}
            {people > 1 && <small>{tf("{v} por pessoa", { v: moneyMajor(total / people, o.currency) })}</small>}
            {o.kind === "stay" && nights(o.stay?.checkIn, o.stay?.checkOut) ? <small>{tf("{v} por noite", { v: moneyMajor(total / nights(o.stay?.checkIn, o.stay?.checkOut)!, o.currency) })}</small> : null}
          </>
        )}
        {o.deposit ? <small className="pl-deposit">{tf("Caução reembolsável: {v} (fora do custo)", { v: moneyMajor(o.deposit, o.currency) })}</small> : null}
      </div>
      {(o.pros || o.cons) && (
        <ul className="pl-proscons">
          {o.pros && <li className="is-pro">+ {o.pros}</li>}
          {o.cons && <li className="is-con">− {o.cons}</li>}
        </ul>
      )}
      {state === "booked" ? (
        <div className="pl-booked">
          <p>
            <CheckCircle2 size={15} aria-hidden="true" /> {tr("Reserva")}: <b>{tr(bookingStatuses[booking?.status ?? "reserved"])}</b>
            {expense && (
              <>
                {" · "}
                {tr("Pagamento")}: <b>{tr(statusLabels[statusOf(expense)])}</b>
              </>
            )}
          </p>
          <div className="pl-actions">
            {expense && (
              <button type="button" className="secondary small" aria-expanded={paying} onClick={() => setPaying(!paying)}>
                <Wallet size={15} /> {tr("Registrar pagamento")}
              </button>
            )}
            <button type="button" className="secondary small" onClick={() => props.onOpen(tab)}>
              {tr("Abrir na viagem")} <ArrowRight size={14} />
            </button>
            <button type="button" className="text-button small" onClick={() => props.onOpen("Documentos")}>
              {tr("Anexar comprovante")}
            </button>
          </div>
          {paying && expense && (
            <PaymentForm
              currency={expense.currency}
              main={main}
              planned={expense.estimate ?? expense.amount}
              paid={expense.amount}
              busy={props.busy}
              onCancel={() => setPaying(false)}
              onSubmit={(input) => {
                props.onPay(expense.id, input);
                setPaying(false);
              }}
            />
          )}
        </div>
      ) : (
        <div className="pl-actions">
          <button type="button" className={state === "planned" ? "primary small" : "secondary small"} aria-pressed={state === "planned"} disabled={props.busy} onClick={props.onSelect}>
            <Check size={15} /> {state === "planned" ? tr("Escolhida para o orçamento") : tr("Selecionar esta opção")}
          </button>
          <button type="button" className="secondary small" disabled={props.busy} onClick={props.onBook}>
            <CheckCircle2 size={15} /> {tr("Confirmar reserva")}
          </button>
          {o.link && (
            <a className="secondary small" href={o.link} target="_blank" rel="noopener noreferrer">
              {tr("Ver oferta")} <ExternalLink size={13} />
            </a>
          )}
          <button type="button" className="icon-button" aria-label={tf("Editar {name}", { name: o.title })} onClick={props.onEdit}>
            <Pencil size={15} />
          </button>
          {confirmRemove ? (
            <button type="button" className="secondary small danger" onClick={props.onRemove}>
              {tr("Remover mesmo")}
            </button>
          ) : (
            <button type="button" className="icon-button" aria-label={tf("Remover {name}", { name: o.title })} onClick={() => setConfirmRemove(true)}>
              <Trash2 size={15} />
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function Boarding({ legs }: { legs: FlightLeg[] }) {
  return (
    <ol className="pl-boarding">
      {legs.map((l, i) => (
        <li key={i}>
          <span>
            <b>{l.from || "—"}</b>
            <small>{[shortDate(l.departDate), l.departTime].filter(Boolean).join(" ")}</small>
          </span>
          <span className="pl-route" aria-hidden="true">
            <Plane size={14} />
          </span>
          <span>
            <b>{l.to || "—"}</b>
            <small>{[shortDate(l.arriveDate), l.arriveTime].filter(Boolean).join(" ")}</small>
          </span>
          {(l.carrier || l.number) && <em>{[l.carrier, l.number].filter(Boolean).join(" ")}</em>}
        </li>
      ))}
    </ol>
  );
}

function OptionFacts({ option: o }: { option: PlanOption }) {
  const facts: string[] = [];
  if (o.flight) {
    const f = o.flight;
    if (f.stops !== undefined) facts.push(f.stops === 0 ? tr("Voo direto") : f.stops === 1 ? tr("1 escala") : tf("{n} escalas", { n: f.stops }));
    if (f.duration) facts.push(tf("Duração {d}", { d: f.duration }));
    if (f.baggage) facts.push(tf("Bagagem: {b}", { b: f.baggage }));
    if (f.cabin) facts.push(f.cabin);
    if (f.passengers) facts.push(tf("{n} passageiros", { n: f.passengers }));
  }
  if (o.stay) {
    const s = o.stay;
    const n = nights(s.checkIn, s.checkOut);
    if (s.city) facts.push([s.city, s.country].filter(Boolean).join(", "));
    if (s.checkIn) facts.push(`${shortDate(s.checkIn)} → ${shortDate(s.checkOut)}${n ? " · " + (n === 1 ? tr("1 noite") : tf("{n} noites", { n })) : ""}`);
    if (s.guests) facts.push(tf("{n} hóspedes", { n: s.guests }));
    if (s.rooms) facts.push(s.rooms === 1 ? tr("1 quarto") : tf("{n} quartos", { n: s.rooms }));
    if (s.breakfast) facts.push(tr("Café da manhã"));
    if (s.parking) facts.push(tr("Estacionamento"));
    if (s.accessible) facts.push(tr("Acessível"));
    if (s.cancelBy) facts.push(tf("Cancela grátis até {d}", { d: shortDate(s.cancelBy) }));
    if (s.platform) facts.push(s.platform);
    if (s.rating) facts.push(tf("Avaliação {r}", { r: s.rating }));
  }
  if (o.car) {
    const c = o.car;
    if (c.company || c.model) facts.push([c.company, c.model].filter(Boolean).join(" · "));
    if (c.vehicles && c.vehicles > 1) facts.push(tf("{n} veículos", { n: c.vehicles }));
    if (c.passengers) facts.push(tf("{n} lugares", { n: c.passengers }));
    if (c.bags) facts.push(tf("{n} malas", { n: c.bags }));
    if (c.pickupDate) facts.push(`${shortDate(c.pickupDate)} ${c.pickupTime ?? ""} → ${shortDate(c.dropoffDate)} ${c.dropoffTime ?? ""}`.trim());
    if (c.pickupPlace) facts.push(c.pickupPlace + (c.dropoffPlace && c.dropoffPlace !== c.pickupPlace ? " → " + c.dropoffPlace : ""));
    if (c.insurance) facts.push(tf("Seguro: {s}", { s: c.insurance }));
    if (c.deductible) facts.push(tf("Franquia {v}", { v: formatNumber(c.deductible, 2) }));
    if (c.cancelBy) facts.push(tf("Cancela grátis até {d}", { d: shortDate(c.cancelBy) }));
  }
  if (o.tour) {
    const t = o.tour;
    if (t.city) facts.push(t.city);
    if (t.date) facts.push(shortDate(t.date));
    if (t.tickets) facts.push(tf("{n} ingressos", { n: t.tickets }));
    if (t.free) facts.push(tr("Gratuito"));
    if (t.discount) facts.push(tf("Desconto de {v}", { v: formatNumber(t.discount, 2) }));
  }
  if (o.notes) facts.push(o.notes);
  if (!facts.length) return null;
  return <p className="pl-facts">{facts.join(" · ")}</p>;
}

function PaymentForm(props: { currency: string; main: string; planned: number; paid: number; busy?: boolean; onCancel: () => void; onSubmit: (input: { paid: number; date?: string; rate?: number; refunded?: boolean }) => void }) {
  const [error, setError] = useState("");
  return (
    <form
      className="pl-pay"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const paid = num(f.get("paid"));
        if (paid === undefined) return setError(tr("Informe o valor pago."));
        props.onSubmit({ paid, date: text(f.get("date")) || undefined, rate: num(f.get("rate")) });
      }}
    >
      <Field label={tf("Valor pago até agora ({c})", { c: props.currency })} hint={tf("Previsto: {v}", { v: moneyMajor(props.planned, props.currency) })}>
        <input name="paid" inputMode="decimal" defaultValue={props.paid || ""} required />
      </Field>
      <Field label="Data do pagamento">
        <input name="date" type="date" />
      </Field>
      {props.currency !== props.main && (
        <Field label={tf("Cotação usada na compra (1 {c} em {m})", { c: props.currency, m: props.main })} hint="Fica guardada: o valor pago não muda quando a cotação mudar.">
          <input name="rate" inputMode="decimal" placeholder="6,10" />
        </Field>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="pl-actions">
        <button className="primary small" disabled={props.busy}>
          {tr("Salvar pagamento")}
        </button>
        <button type="button" className="text-button small" onClick={() => props.onSubmit({ paid: 0, refunded: true })}>
          {tr("Marcar como reembolsado")}
        </button>
        <button type="button" className="text-button small" onClick={props.onCancel}>
          {tr("Cancelar")}
        </button>
      </div>
    </form>
  );
}

/* ---------------- Comparação ---------------- */

function CompareTable({ trip, group }: { trip: Trip; group: Group }) {
  const main = mainCurrency(trip);
  const plan = planOf(trip);
  const people = travelers(trip);
  const opts = group.options;
  const center = trip.coordinates;
  const mainOf = (o: PlanOption) => {
    const t = optionTotal(o);
    return t === undefined ? undefined : toMainMinor(t, o.currency, main, rateFor(plan, o.currency, o.rate));
  };
  const rows: [string, (o: PlanOption) => string][] = [
    ["Preço total", (o) => (optionTotal(o) === undefined ? "—" : moneyMajor(optionTotal(o)!, o.currency) + (o.currency !== main && mainOf(o) !== undefined ? ` (≈ ${money(mainOf(o)!, main)})` : ""))],
    ["Por pessoa", (o) => (optionTotal(o) === undefined ? "—" : moneyMajor(optionTotal(o)! / people, o.currency))],
  ];
  if (group.kind === "flight")
    rows.push(
      ["Companhia", (o) => [...new Set(o.flight?.legs.map((l) => l.carrier).filter(Boolean))].join(", ") || "—"],
      ["Escalas", (o) => (o.flight?.stops === undefined ? "—" : o.flight.stops === 0 ? tr("Direto") : String(o.flight.stops))],
      ["Duração", (o) => o.flight?.duration || "—"],
      ["Bagagem", (o) => o.flight?.baggage || "—"],
      ["Horários", (o) => o.flight?.legs.map((l) => `${l.departTime || "?"}→${l.arriveTime || "?"}`).join(" · ") || "—"],
    );
  if (group.kind === "stay")
    rows.push(
      ["Por noite", (o) => {
        const n = nights(o.stay?.checkIn, o.stay?.checkOut);
        return optionTotal(o) !== undefined && n ? moneyMajor(optionTotal(o)! / n, o.currency) : "—";
      }],
      ["Distância do centro", (o) => (center && o.stay?.coordinates ? tf("{km} km em linha reta", { km: formatNumber(distanceKm(center, o.stay.coordinates), 1) }) : "—")],
      ["Café da manhã", (o) => (o.stay?.breakfast ? "✓" : "—")],
      ["Estacionamento", (o) => (o.stay?.parking ? "✓" : "—")],
      ["Cancelamento grátis", (o) => (o.stay?.freeCancel ? (o.stay.cancelBy ? tf("até {d}", { d: shortDate(o.stay.cancelBy) }) : "✓") : "—")],
      ["Acessibilidade", (o) => (o.stay?.accessible ? "✓" : "—")],
      ["Avaliação", (o) => o.stay?.rating || "—"],
    );
  if (group.kind === "car")
    rows.push(
      ["Locadora", (o) => o.car?.company || "—"],
      ["Lugares e malas", (o) => [o.car?.passengers && tf("{n} lugares", { n: o.car.passengers }), o.car?.bags && tf("{n} malas", { n: o.car.bags })].filter(Boolean).join(" · ") || "—"],
      ["Seguro", (o) => o.car?.insurance || "—"],
      ["Franquia", (o) => (o.car?.deductible ? moneyMajor(o.car.deductible, o.currency) : "—")],
      ["Caução", (o) => (o.deposit ? moneyMajor(o.deposit, o.currency) : "—")],
      ["Cancelamento grátis", (o) => (o.car?.freeCancel ? "✓" : "—")],
    );
  rows.push(["Prós", (o) => o.pros || "—"], ["Contras", (o) => o.cons || "—"]);
  return (
    <div className="pl-compare" tabIndex={0} aria-label={tf("Comparação de {name}", { name: group.name })}>
      <table>
        <thead>
          <tr>
            <th scope="col">{tr("Opção")}</th>
            {opts.map((o) => (
              <th key={o.id} scope="col" className={o.status === "selected" || o.status === "booked" ? "is-chosen" : ""}>
                {o.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, f]) => (
            <tr key={label}>
              <th scope="row">{tr(label)}</th>
              {opts.map((o) => (
                <td key={o.id} className={group.cheapest?.id === o.id && label === "Preço total" ? "is-best" : ""}>
                  {f(o)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------- Mapa das hospedagens ---------------- */

function StaysMap({ trip, groups }: { trip: Trip; groups: Group[] }) {
  const el = useRef<HTMLDivElement>(null);
  const pts = useMemo(() => groups.flatMap((g) => g.options.filter((o) => o.stay?.coordinates && validPoint(o.stay.coordinates)).map((o) => ({ o, g }))), [groups]);
  useEffect(() => {
    if (!el.current || !pts.length) return;
    const m = L.map(el.current, { scrollWheelZoom: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(m);
    const bounds = L.latLngBounds([]);
    for (const { o, g } of pts) {
      const c = o.stay!.coordinates!;
      const on = o.status !== "researching";
      L.marker([c.lat, c.lng], {
        icon: L.divIcon({ className: "tv-pin-wrap", html: `<span class="pl-map-pin${on ? " is-on" : ""}">${on ? "★" : "•"}</span>`, iconSize: [26, 26] }),
        title: o.title,
        alt: o.title,
      })
        .bindTooltip(`${o.title} · ${g.name}`)
        .addTo(m);
      bounds.extend([c.lat, c.lng]);
    }
    if (trip.coordinates) {
      L.circleMarker([trip.coordinates.lat, trip.coordinates.lng], { radius: 6, color: "#fff", weight: 2, fillColor: "#2f80ed", fillOpacity: 1 }).bindTooltip(tr("Centro do destino")).addTo(m);
      bounds.extend([trip.coordinates.lat, trip.coordinates.lng]);
    }
    m.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
    return () => {
      m.remove();
    };
  }, [pts, trip.coordinates]);
  return (
    <section className="pl-map-wrap" aria-label={tr("Mapa das hospedagens")}>
      <div ref={el} className="pl-map" />
      <p className="pl-note">{tr("Estrela: hospedagem escolhida ou reservada. Distâncias nesta página são em linha reta; para o tempo real de deslocamento, use Como chegar no Modo Viajante ou no mapa da viagem.")}</p>
    </section>
  );
}

/* ---------------- Formulário ---------------- */

function OptionForm(props: {
  trip: Trip;
  kind: OptionKind;
  initial?: PlanOption;
  group?: string;
  groups: string[];
  busy?: boolean;
  onCancel: () => void;
  onSubmit: (o: Omit<PlanOption, "id" | "createdAt" | "status"> & { id?: string }) => void;
}) {
  const { trip, kind, initial } = props;
  const main = mainCurrency(trip);
  const people = travelers(trip);
  const [legs, setLegs] = useState<FlightLeg[]>(initial?.flight?.legs.length ? initial.flight.legs : [emptyLeg()]);
  const [coords, setCoords] = useState(initial?.stay?.coordinates);
  const [locating, setLocating] = useState("");
  const [error, setError] = useState("");
  const [checkIn, setCheckIn] = useState(initial?.stay?.checkIn ?? trip.start ?? "");
  const [checkOut, setCheckOut] = useState(initial?.stay?.checkOut ?? "");
  const n = nights(checkIn, checkOut);
  const formRef = useRef<HTMLFormElement>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  async function locate() {
    const f = new FormData(formRef.current!);
    const q = [text(f.get("name")) || text(f.get("title")), text(f.get("address")), text(f.get("city"))].filter(Boolean).join(", ");
    if (!q) return setLocating(tr("Escreva o nome ou o endereço primeiro."));
    setLocating(tr("Procurando no mapa…"));
    try {
      const hit = (await geocodeAddress(q, wikiLanguage(getLocale()))).find((h) => h.point);
      if (hit?.point) {
        setCoords(hit.point);
        setLocating(tf("Encontrado: {p}", { p: hit.context ? `${hit.name}, ${hit.context}` : hit.name }));
      } else setLocating(tr("Não encontrado no mapa. Confira o endereço."));
    } catch {
      setLocating(tr("Não foi possível procurar agora."));
    }
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    const currency = text(f.get("currency")) || main;
    let price = num(f.get("price"));
    const per = num(f.get("perPerson"));
    const perNight = num(f.get("perNight"));
    if (price === undefined && per !== undefined) price = Math.round(per * (num(f.get("passengers")) ?? num(f.get("tickets")) ?? people) * 100) / 100;
    if (price === undefined && perNight !== undefined && n) price = Math.round(perNight * n * 100) / 100;
    const title = text(f.get("title")) || text(f.get("name")) || [text(f.get("company")), text(f.get("model"))].filter(Boolean).join(" · ");
    const base = {
      id: initial?.id,
      kind,
      group: text(f.get("group")),
      title,
      price,
      fees: num(f.get("fees")),
      deposit: num(f.get("deposit")),
      currency,
      link: text(f.get("link")) || undefined,
      notes: text(f.get("notes")) || undefined,
      pros: text(f.get("pros")) || undefined,
      cons: text(f.get("cons")) || undefined,
    };
    if (kind === "flight") {
      const clean = legs.filter((l) => l.from || l.to || l.departDate);
      props.onSubmit({ ...base, title: title || clean.map((l) => `${l.from}→${l.to}`).join(" · "), flight: { legs: clean, stops: num(f.get("stops")), duration: text(f.get("duration")) || undefined, baggage: text(f.get("baggage")) || undefined, cabin: text(f.get("cabin")) || undefined, passengers: num(f.get("passengers")), perPerson: per } });
    } else if (kind === "stay") {
      if (checkIn && checkOut && checkOut <= checkIn) return setError(tr("A saída precisa ser depois da entrada."));
      props.onSubmit({
        ...base,
        title: title || text(f.get("name")),
        group: base.group || [text(f.get("city")), checkIn && checkOut ? `${shortDate(checkIn)}–${shortDate(checkOut)}` : ""].filter(Boolean).join(" — "),
        stay: {
          name: text(f.get("name")) || title,
          city: text(f.get("city")) || undefined,
          country: text(f.get("country")) || undefined,
          address: text(f.get("address")) || undefined,
          coordinates: coords,
          checkIn,
          checkOut,
          guests: num(f.get("guests")),
          rooms: num(f.get("rooms")),
          perNight,
          breakfast: f.get("breakfast") === "on" || undefined,
          parking: f.get("parking") === "on" || undefined,
          accessible: f.get("accessible") === "on" || undefined,
          freeCancel: f.get("freeCancel") === "on" || undefined,
          cancelBy: text(f.get("cancelBy")) || undefined,
          platform: text(f.get("platform")) || undefined,
          rating: text(f.get("rating")) || undefined,
        },
      });
    } else if (kind === "car") {
      props.onSubmit({
        ...base,
        car: {
          company: text(f.get("company")) || undefined,
          model: text(f.get("model")) || undefined,
          vehicles: num(f.get("vehicles")),
          passengers: num(f.get("passengers")),
          bags: num(f.get("bags")),
          pickupPlace: text(f.get("pickupPlace")) || undefined,
          dropoffPlace: text(f.get("dropoffPlace")) || undefined,
          pickupDate: text(f.get("pickupDate")) || undefined,
          pickupTime: text(f.get("pickupTime")) || undefined,
          dropoffDate: text(f.get("dropoffDate")) || undefined,
          dropoffTime: text(f.get("dropoffTime")) || undefined,
          insurance: text(f.get("insurance")) || undefined,
          deductible: num(f.get("deductible")),
          borderFee: num(f.get("borderFee")),
          driverFee: num(f.get("driverFee")),
          freeCancel: f.get("freeCancel") === "on" || undefined,
          cancelBy: text(f.get("cancelBy")) || undefined,
        },
      });
    } else if (kind === "tour") {
      const tickets = num(f.get("tickets"));
      const discount = num(f.get("discount"));
      if (price !== undefined && discount) price = Math.max(0, price - discount);
      if (f.get("free") === "on") price = 0;
      props.onSubmit({ ...base, tour: { city: text(f.get("city")) || undefined, date: text(f.get("date")) || undefined, tickets, perPerson: per, discount, free: f.get("free") === "on" || undefined } });
    } else props.onSubmit(base);
  }

  const v = initial;
  const priceFields = (
    <>
      <Field label={kind === "stay" ? "Valor total da estadia" : kind === "car" ? "Valor do aluguel" : "Valor total"} hint={kind === "flight" || kind === "tour" ? "Ou preencha só o valor por pessoa." : kind === "stay" ? "Ou preencha só o valor por noite." : undefined}>
        <input name="price" inputMode="decimal" defaultValue={v?.price ?? ""} placeholder="0,00" />
      </Field>
      {(kind === "flight" || kind === "tour") && (
        <Field label="Valor por pessoa">
          <input name="perPerson" inputMode="decimal" defaultValue={v?.flight?.perPerson ?? v?.tour?.perPerson ?? ""} />
        </Field>
      )}
      {kind === "stay" && (
        <Field label="Valor por noite" hint={n ? (n === 1 ? tr("1 noite") : tf("{n} noites", { n })) : undefined}>
          <input name="perNight" inputMode="decimal" defaultValue={v?.stay?.perNight ?? ""} />
        </Field>
      )}
      <Field label="Taxas adicionais">
        <input name="fees" inputMode="decimal" defaultValue={v?.fees ?? ""} />
      </Field>
      <Field label="Moeda">
        <CurrencySelect name="currency" defaultValue={v?.currency ?? main} />
      </Field>
    </>
  );

  return (
    <form ref={formRef} className="pl-form panel" onSubmit={submit} aria-label={v ? tr("Editar opção") : tr(addLabel[kind])}>
      <div className="pl-form-head">
        <h3>{v ? tr("Editar opção") : tr(addLabel[kind])}</h3>
        <button type="button" className="icon-button" aria-label={tr("Fechar")} onClick={props.onCancel}>
          <X size={18} />
        </button>
      </div>
      <div className="pl-grid">
        <Field label={kind === "flight" ? "Trecho ou deslocamento" : kind === "stay" ? "Cidade e período (para comparar)" : "Grupo para comparar"} hint={groupHint[kind]} wide>
          <input name="group" list="pl-groups" defaultValue={v?.group ?? props.group ?? ""} placeholder={tr(groupHint[kind])} />
          <datalist id="pl-groups">
            {props.groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </Field>
        {kind !== "stay" && (
          <Field label={kind === "flight" ? "Nome da opção (ex.: TAP direto)" : kind === "car" ? "Nome da opção (ex.: Localiza SUV)" : "Nome"} wide>
            <input ref={first} name="title" defaultValue={v?.title ?? ""} maxLength={120} />
          </Field>
        )}

        {kind === "flight" && (
          <div className="pl-legs is-wide">
            {legs.map((l, i) => (
              <fieldset key={i} className="pl-leg">
                <legend>{legs.length > 1 ? tf("Trecho {n}", { n: i + 1 }) : tr("Voo")}</legend>
                <div className="pl-grid">
                  {(
                    [
                      ["from", "Origem (aeroporto)", "GRU"],
                      ["to", "Destino (aeroporto)", "LIS"],
                      ["carrier", "Companhia", "TP"],
                      ["number", "Número do voo", "88"],
                    ] as const
                  ).map(([k, label, ph]) => (
                    <Field key={k} label={label}>
                      <input value={l[k] ?? ""} placeholder={ph} maxLength={k === "carrier" ? 3 : 60} onChange={(e) => setLegs(legs.map((x, j) => (j === i ? { ...x, [k]: k === "from" || k === "to" || k === "carrier" ? e.target.value.toUpperCase() : e.target.value } : x)))} />
                    </Field>
                  ))}
                  {(
                    [
                      ["departDate", "Partida", "date"],
                      ["departTime", "Horário de partida", "time"],
                      ["arriveDate", "Chegada", "date"],
                      ["arriveTime", "Horário de chegada", "time"],
                    ] as const
                  ).map(([k, label, type]) => (
                    <Field key={k} label={label}>
                      <input type={type} value={l[k] ?? ""} onChange={(e) => setLegs(legs.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
                    </Field>
                  ))}
                </div>
                {legs.length > 1 && (
                  <button type="button" className="text-button small" onClick={() => setLegs(legs.filter((_, j) => j !== i))}>
                    <Trash2 size={14} /> {tr("Tirar este trecho")}
                  </button>
                )}
              </fieldset>
            ))}
            <button type="button" className="text-button small" onClick={() => setLegs([...legs, { ...emptyLeg(), from: legs[legs.length - 1]?.to ?? "" }])}>
              <Plus size={14} /> {tr("Adicionar trecho (conexão, volta ou multidestino)")}
            </button>
          </div>
        )}
        {kind === "flight" && (
          <>
            <Field label="Escalas">
              <input name="stops" inputMode="numeric" defaultValue={v?.flight?.stops ?? ""} placeholder="0" />
            </Field>
            <Field label="Duração total">
              <input name="duration" defaultValue={v?.flight?.duration ?? ""} placeholder="11h 40min" />
            </Field>
            <Field label="Bagagem">
              <input name="baggage" defaultValue={v?.flight?.baggage ?? ""} placeholder={tr("1 mala de 23 kg")} />
            </Field>
            <Field label="Classe">
              <input name="cabin" defaultValue={v?.flight?.cabin ?? ""} placeholder={tr("Econômica")} />
            </Field>
            <Field label="Passageiros">
              <input name="passengers" inputMode="numeric" defaultValue={v?.flight?.passengers ?? people} />
            </Field>
          </>
        )}

        {kind === "stay" && (
          <>
            <Field label="Nome da hospedagem" wide>
              <input ref={first} name="name" required defaultValue={v?.stay?.name ?? v?.title ?? ""} maxLength={120} />
            </Field>
            <Field label="Cidade">
              <input name="city" defaultValue={v?.stay?.city ?? ""} />
            </Field>
            <Field label="País">
              <input name="country" defaultValue={v?.stay?.country ?? ""} />
            </Field>
            <Field label="Endereço" wide>
              <span className="pl-inline">
                <input name="address" defaultValue={v?.stay?.address ?? ""} />
                <button type="button" className="secondary small" onClick={() => void locate()}>
                  <MapPin size={14} /> {coords ? tr("Achar de novo") : tr("Achar no mapa")}
                </button>
              </span>
              {locating && <small role="status">{locating}</small>}
            </Field>
            <Field label="Check-in">
              <input type="date" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
            </Field>
            <Field label="Check-out">
              <input type="date" value={checkOut} min={checkIn || undefined} onChange={(e) => setCheckOut(e.target.value)} />
            </Field>
            <Field label="Hóspedes">
              <input name="guests" inputMode="numeric" defaultValue={v?.stay?.guests ?? people} />
            </Field>
            <Field label="Quartos">
              <input name="rooms" inputMode="numeric" defaultValue={v?.stay?.rooms ?? 1} />
            </Field>
            <Field label="Plataforma de reserva">
              <input name="platform" defaultValue={v?.stay?.platform ?? ""} placeholder="Booking.com" />
            </Field>
            <Field label="Avaliação (se o site mostrar)">
              <input name="rating" defaultValue={v?.stay?.rating ?? ""} placeholder="8,9" maxLength={20} />
            </Field>
            <div className="pl-checks is-wide">
              {(
                [
                  ["breakfast", "Café da manhã incluso"],
                  ["parking", "Estacionamento"],
                  ["accessible", "Acessível"],
                  ["freeCancel", "Cancelamento grátis"],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="check">
                  <input type="checkbox" name={k} defaultChecked={!!v?.stay?.[k]} /> {tr(label)}
                </label>
              ))}
            </div>
            <Field label="Cancelamento grátis até">
              <input name="cancelBy" type="date" defaultValue={v?.stay?.cancelBy ?? ""} />
            </Field>
          </>
        )}

        {kind === "car" && (
          <>
            <Field label="Locadora">
              <input name="company" defaultValue={v?.car?.company ?? ""} />
            </Field>
            <Field label="Modelo ou categoria">
              <input name="model" defaultValue={v?.car?.model ?? ""} placeholder={tr("SUV automático")} />
            </Field>
            <Field label="Quantidade de veículos">
              <input name="vehicles" inputMode="numeric" defaultValue={v?.car?.vehicles ?? 1} />
            </Field>
            <Field label="Lugares">
              <input name="passengers" inputMode="numeric" defaultValue={v?.car?.passengers ?? ""} />
            </Field>
            <Field label="Malas">
              <input name="bags" inputMode="numeric" defaultValue={v?.car?.bags ?? ""} />
            </Field>
            <Field label="Local de retirada">
              <input name="pickupPlace" defaultValue={v?.car?.pickupPlace ?? ""} />
            </Field>
            <Field label="Local de devolução">
              <input name="dropoffPlace" defaultValue={v?.car?.dropoffPlace ?? ""} />
            </Field>
            <Field label="Retirada">
              <input name="pickupDate" type="date" defaultValue={v?.car?.pickupDate ?? ""} />
            </Field>
            <Field label="Hora da retirada">
              <input name="pickupTime" type="time" defaultValue={v?.car?.pickupTime ?? ""} />
            </Field>
            <Field label="Devolução">
              <input name="dropoffDate" type="date" defaultValue={v?.car?.dropoffDate ?? ""} />
            </Field>
            <Field label="Hora da devolução">
              <input name="dropoffTime" type="time" defaultValue={v?.car?.dropoffTime ?? ""} />
            </Field>
            <Field label="Seguro">
              <input name="insurance" defaultValue={v?.car?.insurance ?? ""} placeholder={tr("Proteção total")} />
            </Field>
            <Field label="Franquia">
              <input name="deductible" inputMode="decimal" defaultValue={v?.car?.deductible ?? ""} />
            </Field>
            <Field label="Caução (reembolsável)" hint="Não entra no custo; aparece como limite do cartão.">
              <input name="deposit" inputMode="decimal" defaultValue={v?.deposit ?? ""} />
            </Field>
            <Field label="Taxa para cruzar fronteiras">
              <input name="borderFee" inputMode="decimal" defaultValue={v?.car?.borderFee ?? ""} />
            </Field>
            <Field label="Motorista adicional">
              <input name="driverFee" inputMode="decimal" defaultValue={v?.car?.driverFee ?? ""} />
            </Field>
            <div className="pl-checks is-wide">
              <label className="check">
                <input type="checkbox" name="freeCancel" defaultChecked={!!v?.car?.freeCancel} /> {tr("Cancelamento grátis")}
              </label>
            </div>
            <Field label="Cancelamento grátis até">
              <input name="cancelBy" type="date" defaultValue={v?.car?.cancelBy ?? ""} />
            </Field>
          </>
        )}

        {kind === "tour" && (
          <>
            <Field label="Cidade">
              <input name="city" defaultValue={v?.tour?.city ?? ""} />
            </Field>
            <Field label="Data prevista">
              <input name="date" type="date" defaultValue={v?.tour?.date ?? ""} />
            </Field>
            <Field label="Ingressos">
              <input name="tickets" inputMode="numeric" defaultValue={v?.tour?.tickets ?? people} />
            </Field>
            <Field label="Desconto total">
              <input name="discount" inputMode="decimal" defaultValue={v?.tour?.discount ?? ""} />
            </Field>
            <div className="pl-checks is-wide">
              <label className="check">
                <input type="checkbox" name="free" defaultChecked={!!v?.tour?.free} /> {tr("Gratuito")}
              </label>
            </div>
          </>
        )}

        {priceFields}
        <Field label="Link da oferta" wide>
          <input name="link" type="url" inputMode="url" defaultValue={v?.link ?? ""} placeholder="https://" />
        </Field>
        <Field label="Vantagens">
          <input name="pros" defaultValue={v?.pros ?? ""} maxLength={300} />
        </Field>
        <Field label="Desvantagens">
          <input name="cons" defaultValue={v?.cons ?? ""} maxLength={300} />
        </Field>
        <Field label="Observações" wide>
          <input name="notes" defaultValue={v?.notes ?? ""} maxLength={500} />
        </Field>
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="pl-actions is-end">
        <button type="button" className="secondary" onClick={props.onCancel}>
          {tr("Cancelar")}
        </button>
        <button className="primary" disabled={props.busy}>
          {tr("Salvar opção")}
        </button>
      </div>
    </form>
  );
}
