import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, BedDouble, CalendarCheck, Car, Coins, Layers, LayoutDashboard, Pencil, Plane, Plus, RefreshCw, Search, Ticket, Trash2, Wallet, X } from "lucide-react";
import type { Trip } from "../model";
import { getLocale, t as tr, tf, formatNumber } from "../i18n";
import { expenseCategories, toMajor, toMinor } from "../budget";
import { centralItems } from "../bookings/central";
import { latestRate } from "../guide/services";
import { ecbCurrencies } from "../guide/data";
import {
  applyScenario,
  currentPicks,
  estimateCategories,
  estimateTotal,
  foreignCurrencies,
  groupsOf,
  mainCurrency,
  optionKinds,
  optionTotal,
  planOf,
  removeEstimate,
  removeScenario,
  saveEstimate,
  saveScenario,
  setEmergency,
  setRate,
  summarizePlan,
  travelers,
  tripDays,
  type Estimate,
  type EstimateMode,
  type OptionKind,
} from "./plan";
import { PlanOptions } from "./PlanOptions";
import { Bar, CurrencySelect, Field, money, moneyMajor, num, shortDate, text } from "./ui";
import type { SearchKind } from "../search/links";
import "./plan.css";

export type PlanSection = "resumo" | "voos" | "hospedagens" | "carros" | "passeios" | "gastos" | "cenarios" | "moedas" | "pesquisar";
const sections: { id: PlanSection; label: string; icon: typeof Plane }[] = [
  { id: "resumo", label: "Resumo", icon: LayoutDashboard },
  { id: "voos", label: "Voos", icon: Plane },
  { id: "hospedagens", label: "Hospedagens", icon: BedDouble },
  { id: "carros", label: "Carros", icon: Car },
  { id: "passeios", label: "Passeios", icon: Ticket },
  { id: "gastos", label: "Outros gastos", icon: Wallet },
  { id: "cenarios", label: "Cenários", icon: Layers },
  { id: "moedas", label: "Moedas", icon: Coins },
  { id: "pesquisar", label: "Pesquisar e comparar", icon: Search },
];
const kindOf: Partial<Record<PlanSection, OptionKind>> = { voos: "flight", hospedagens: "stay", carros: "car", passeios: "tour" };
const catLabel = (trip: Trip, c: string) => tr(expenseCategories[c] ?? estimateCategories[c] ?? (c === "emergency" ? "Reserva de emergência" : c));

export function PlanPage(props: {
  trips: Trip[];
  onSave: (t: Trip) => Promise<boolean | void> | void;
  onOpen: (t: Trip, tab: string) => void;
  busy?: boolean;
  initialSection?: PlanSection;
  initialTripId?: string;
  search: (trip: Trip | undefined, onPlan: (kind: SearchKind) => void) => React.ReactNode;
}) {
  const { trips, onSave, busy } = props;
  const upcoming = trips.filter((t) => t.status !== "past");
  const [tripId, setTripId] = useState(props.initialTripId ?? upcoming[0]?.id ?? trips[0]?.id ?? "");
  const [section, setSection] = useState<PlanSection>(props.initialSection ?? "resumo");
  useEffect(() => {
    if (props.initialSection) setSection(props.initialSection);
  }, [props.initialSection]);
  const trip = trips.find((t) => t.id === tripId);

  if (!trip)
    return (
      <section className="panel pl-empty">
        <Wallet size={30} aria-hidden="true" />
        <h2>{tr("Crie uma viagem para começar o planejamento")}</h2>
        <p>{tr("O planejamento junta voos, hospedagens, carros, passeios e outros gastos de uma viagem, compara opções e calcula quanto ela vai custar.")}</p>
        {props.search(undefined, () => undefined)}
      </section>
    );

  const kind = kindOf[section];
  return (
    <div className="pl-page">
      <PlanHeader trip={trip} trips={trips} onTrip={setTripId} onSave={onSave} busy={busy} />
      <nav className="pl-nav" aria-label={tr("Seções do planejamento")}>
        {sections.map((s) => {
          const Icon = s.icon;
          return (
            <button key={s.id} type="button" aria-current={section === s.id ? "page" : undefined} className={section === s.id ? "is-on" : ""} onClick={() => setSection(s.id)}>
              <Icon size={16} aria-hidden="true" /> {tr(s.label)}
            </button>
          );
        })}
      </nav>
      {section === "resumo" && <PlanSummaryView trip={trip} onGo={setSection} onOpen={props.onOpen} />}
      {kind && <PlanOptions trip={trip} kind={kind} onSave={onSave} onOpen={props.onOpen} busy={busy} />}
      {section === "gastos" && <EstimatesView trip={trip} onSave={onSave} busy={busy} />}
      {section === "cenarios" && <ScenariosView trip={trip} onSave={onSave} busy={busy} />}
      {section === "moedas" && <RatesView trip={trip} onSave={onSave} busy={busy} />}
      {section === "pesquisar" && props.search(trip, (k) => setSection(k === "flights" ? "voos" : k === "hotels" ? "hospedagens" : k === "cars" ? "carros" : "passeios"))}
    </div>
  );
}

/* ---------------- Cabeçalho: viagem e configuração ---------------- */

function PlanHeader({ trip, trips, onTrip, onSave, busy }: { trip: Trip; trips: Trip[]; onTrip: (id: string) => void; onSave: (t: Trip) => Promise<boolean | void> | void; busy?: boolean }) {
  const [editing, setEditing] = useState(false);
  const main = mainCurrency(trip);
  const days = tripDays(trip);
  const people = travelers(trip);
  return (
    <section className="pl-header panel">
      <div className="pl-header-main">
        <label className="pl-trip">
          <span>{tr("Viagem")}</span>
          <select value={trip.id} onChange={(e) => onTrip(e.target.value)}>
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
        <ul className="pl-chips" aria-label={tr("Dados da viagem")}>
          <li>{trip.destination || tr("Destino em aberto")}</li>
          <li>{trip.start ? `${shortDate(trip.start)} – ${shortDate(trip.end)}${days ? ` · ${days === 1 ? tr("1 dia") : tf("{n} dias", { n: days })}` : ""}` : tr("Sem datas")}</li>
          <li>{people === 1 ? tr("1 viajante") : tf("{n} viajantes", { n: people })}</li>
          <li>{trip.budget ? tf("Orçamento: {v}", { v: moneyMajor(trip.budget.amount, trip.budget.currency) }) : tf("Moeda principal: {c}", { c: main })}</li>
        </ul>
        <button type="button" className="secondary small" aria-expanded={editing} onClick={() => setEditing(!editing)}>
          <Pencil size={14} /> {tr("Configurar")}
        </button>
      </div>
      {editing && (
        <form
          className="pl-grid pl-settings"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const currency = text(f.get("currency")) || main;
            const amount = num(f.get("budget"));
            const next: Trip = {
              ...trip,
              budget: amount !== undefined ? { amount, currency } : trip.budget ? { ...trip.budget, currency } : { amount: 0, currency },
              party: { ...trip.party, adults: Math.max(1, num(f.get("adults")) ?? 1), children: num(f.get("children")) ?? 0 },
              plan: { ...planOf(trip), notes: text(f.get("notes")) || undefined },
            };
            if ((await onSave(next)) !== false) setEditing(false);
          }}
        >
          <Field label="Adultos">
            <input name="adults" inputMode="numeric" defaultValue={trip.party?.adults ?? Math.max(1, trip.participants?.length ?? 1)} />
          </Field>
          <Field label="Crianças">
            <input name="children" inputMode="numeric" defaultValue={trip.party?.children ?? 0} />
          </Field>
          <Field label="Moeda principal">
            <CurrencySelect name="currency" defaultValue={main} />
          </Field>
          <Field label="Orçamento disponível">
            <input name="budget" inputMode="decimal" defaultValue={trip.budget?.amount || ""} placeholder="0,00" />
          </Field>
          <Field label="Observações" wide>
            <input name="notes" defaultValue={planOf(trip).notes ?? ""} maxLength={1000} />
          </Field>
          <p className="pl-note is-wide">{tr("Nome, destino e datas vêm da própria viagem; mude-os em Minhas viagens.")}</p>
          <div className="pl-actions is-end is-wide">
            <button type="button" className="secondary small" onClick={() => setEditing(false)}>
              {tr("Cancelar")}
            </button>
            <button className="primary small" disabled={busy}>
              {tr("Salvar")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/* ---------------- Resumo financeiro ---------------- */

function PlanSummaryView({ trip, onGo, onOpen }: { trip: Trip; onGo: (s: PlanSection) => void; onOpen: (t: Trip, tab: string) => void }) {
  const s = useMemo(() => summarizePlan(trip), [trip]);
  const cur = s.currency;
  const now = Date.now();
  const next = centralItems([trip]).filter((i) => i.at !== undefined && i.at >= now && i.status !== "cancelled").slice(0, 3);
  const maxCat = Math.max(1, ...s.byCategory.map((c) => c.estimated));
  const over = s.remaining !== undefined && s.remaining < 0;
  const plan = planOf(trip);
  const counts: Record<OptionKind, number> = { flight: 0, stay: 0, car: 0, tour: 0, other: 0 };
  for (const o of plan.options) counts[o.kind]++;
  return (
    <div className="pl-summary">
      <section className="pl-totals" aria-label={tr("Resumo financeiro")}>
        <div className="pl-total is-main">
          <small>{tr("Total estimado da viagem")}</small>
          <strong>{money(s.estimated, cur)}</strong>
          <span>
            {tf("{v} por pessoa", { v: money(s.perPerson, cur) })}
            {s.perDay !== undefined && ` · ${tf("{v} por dia", { v: money(s.perDay, cur) })}`}
          </span>
          <span>{tf("{v} ainda não confirmados (opções escolhidas e estimativas)", { v: money(Math.max(0, s.estimated - s.confirmed), cur) })}</span>
          {s.budget !== undefined && (
            <>
              <Bar value={s.estimated} max={s.budget} tone={over ? "warn" : "brand"} label={tf("{p}% do orçamento", { p: Math.round((s.estimated / Math.max(1, s.budget)) * 100) })} />
              <span className={over ? "pl-warn" : ""}>{over ? tf("Passa do orçamento em {v}", { v: money(-s.remaining!, cur) }) : tf("Sobram {v} do orçamento de {b}", { v: money(s.remaining!, cur), b: money(s.budget, cur) })}</span>
            </>
          )}
        </div>
        <div className="pl-total">
          <small>{tr("Orçamento disponível")}</small>
          <strong>{s.budget !== undefined ? money(s.budget, cur) : "—"}</strong>
        </div>
        <div className="pl-total">
          <small>{tr("Confirmado")}</small>
          <strong>{money(s.confirmed, cur)}</strong>
          <span>{tr("reservas feitas")}</span>
        </div>
        <div className="pl-total">
          <small>{tr("Pago")}</small>
          <strong>{money(s.paid, cur)}</strong>
          <Bar value={s.paid} max={Math.max(1, s.estimated)} tone="ok" label={tf("{p}% pago", { p: Math.round((s.paid / Math.max(1, s.estimated)) * 100) })} />
        </div>
        <div className="pl-total">
          <small>{tr("Falta pagar das reservas")}</small>
          <strong>{money(s.pending, cur)}</strong>
        </div>
      </section>

      {(s.undecided.length > 0 || s.unconverted.length > 0) && (
        <section className="pl-alerts" aria-label={tr("Pendências do orçamento")}>
          {s.undecided.length > 0 && (
            <p>
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                {tf("{n} grupo(s) com opções sem escolha: não entram na conta ainda.", { n: s.undecided.length })} <b>{s.undecided.map((g) => g.name).join(", ")}</b>
              </span>
            </p>
          )}
          {s.unconverted.length > 0 && (
            <p>
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                {tf("{n} item(ns) em outra moeda sem cotação, fora da conta.", { n: s.unconverted.length })}{" "}
                <button type="button" className="text-button small" onClick={() => onGo("moedas")}>
                  {tr("Definir cotações")}
                </button>
              </span>
            </p>
          )}
        </section>
      )}

      <div className="pl-two">
        <section className="panel pl-cats" aria-labelledby="pl-cats-title">
          <h2 id="pl-cats-title">{tr("Distribuição por categoria")}</h2>
          {s.byCategory.length ? (
            <ul>
              {s.byCategory.map((c) => (
                <li key={c.category}>
                  <span>
                    <b>{catLabel(trip, c.category)}</b>
                    <small>
                      {money(c.estimated, cur)}
                      {c.paid > 0 && ` · ${tf("{v} pago", { v: money(c.paid, cur) })}`}
                    </small>
                  </span>
                  <Bar value={c.estimated} max={maxCat} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="pl-note">{tr("Nada no orçamento ainda. Comece pelos voos, hospedagens ou outros gastos.")}</p>
          )}
        </section>
        <div className="pl-side">
          <section className="panel pl-deposit-box" aria-labelledby="pl-dep-title">
            <h2 id="pl-dep-title">{tr("Antes de viajar")}</h2>
            <dl>
              <div>
                <dt>{tr("Desembolso inicial estimado")}</dt>
                <dd>{money(s.upfront, cur)}</dd>
              </div>
              <div>
                <dt>{tr("Cauções reembolsáveis")}</dt>
                <dd>{money(s.deposits, cur)}</dd>
              </div>
              <div>
                <dt>{tr("Limite de cartão necessário")}</dt>
                <dd>{money(s.deposits, cur)}</dd>
              </div>
            </dl>
            <p className="pl-note">{tr("Cauções voltam no fim do aluguel e não entram no custo da viagem.")}</p>
          </section>
          <section className="panel pl-next" aria-labelledby="pl-next-title">
            <h2 id="pl-next-title">
              <CalendarCheck size={17} aria-hidden="true" /> {tr("Próximas reservas")}
            </h2>
            {next.length ? (
              <ul>
                {next.map((i) => (
                  <li key={i.id}>
                    <b>{i.title}</b>
                    <small>
                      {shortDate(i.date)}
                      {i.time ? ` · ${i.time}` : ""}
                    </small>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="pl-note">{tr("Nenhuma reserva com data ainda.")}</p>
            )}
            <button type="button" className="text-button small" onClick={() => onOpen(trip, "Transportes")}>
              {tr("Ver na viagem")} <ArrowRight size={14} />
            </button>
          </section>
        </div>
      </div>

      <section className="pl-tiles" aria-label={tr("Categorias do planejamento")}>
        {(
          [
            ["voos", "flight", Plane],
            ["hospedagens", "stay", BedDouble],
            ["carros", "car", Car],
            ["passeios", "tour", Ticket],
          ] as const
        ).map(([sec, k, Icon]) => (
          <button key={sec} type="button" className={"pl-tile k-" + k} onClick={() => onGo(sec)}>
            <span aria-hidden="true">
              <Icon size={20} />
            </span>
            <b>{tr(optionKinds[k].label)}</b>
            <small>{counts[k] === 0 ? tr("Nada cadastrado") : counts[k] === 1 ? tr("1 opção") : tf("{n} opções", { n: counts[k] })}</small>
          </button>
        ))}
        <button type="button" className="pl-tile k-other" onClick={() => onGo("gastos")}>
          <span aria-hidden="true">
            <Wallet size={20} />
          </span>
          <b>{tr("Outros gastos")}</b>
          <small>{plan.estimates.length === 1 ? tr("1 estimativa") : tf("{n} estimativas", { n: plan.estimates.length })}</small>
        </button>
        <button type="button" className="pl-tile k-scenarios" onClick={() => onGo("cenarios")}>
          <span aria-hidden="true">
            <Layers size={20} />
          </span>
          <b>{tr("Cenários")}</b>
          <small>{tr("Econômico, equilibrado, confortável…")}</small>
        </button>
      </section>
      <p className="pl-note">{tr("Estimativas e opções escolhidas são previsões. Reservas confirmadas e pagamentos vêm das despesas da viagem, sem contar duas vezes.")}</p>
    </div>
  );
}

/* ---------------- Outros gastos e estimativas ---------------- */

const modes: { id: EstimateMode; label: string }[] = [
  { id: "total", label: "Valor total" },
  { id: "perPersonDay", label: "Por pessoa por dia" },
  { id: "groupDay", label: "Por dia para o grupo" },
  { id: "perPerson", label: "Por pessoa" },
  { id: "fuel", label: "Combustível pela distância" },
];

function EstimatesView({ trip, onSave, busy }: { trip: Trip; onSave: (t: Trip) => Promise<boolean | void> | void; busy?: boolean }) {
  const plan = planOf(trip);
  const main = mainCurrency(trip);
  const [editing, setEditing] = useState<Estimate | "new" | null>(null);
  const [mode, setMode] = useState<EstimateMode>("perPersonDay");
  const [category, setCategory] = useState("food");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState("");
  const custom = trip.customExpenseCategories ?? [];
  const cats = { ...estimateCategories, ...Object.fromEntries(custom.map((c) => [c, c])) };
  const s = summarizePlan(trip);
  useEffect(() => {
    if (editing && editing !== "new") {
      setMode(editing.mode);
      setCategory(editing.category);
    }
  }, [editing]);

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    let cat = text(f.get("category")) || "other";
    const newCat = text(f.get("newCategory"));
    let next = trip;
    if (cat === "__new") {
      if (!newCat) return setError(tr("Escreva o nome da nova categoria."));
      cat = newCat.slice(0, 40);
      if (!custom.includes(cat)) next = { ...next, customExpenseCategories: [...custom, cat] };
    }
    try {
      next = saveEstimate(next, {
        id: editing && editing !== "new" ? editing.id : undefined,
        category: cat,
        title: text(f.get("title")) || tr(cats[cat] ?? cat),
        mode,
        value: num(f.get("value")) ?? -1,
        currency: text(f.get("currency")) || main,
        days: num(f.get("days")),
        people: num(f.get("people")),
        fuel: mode === "fuel" ? { km: num(f.get("km")) ?? 0, consumption: num(f.get("consumption")) ?? 0, vehicles: num(f.get("vehicles")) ?? 1 } : undefined,
        notes: text(f.get("notes")) || undefined,
      });
      if ((await onSave(next)) !== false) setEditing(null);
    } catch (err) {
      setError(tr((err as Error).message));
    }
  };
  const days = tripDays(trip);
  const people = travelers(trip);
  const v = editing && editing !== "new" ? editing : undefined;
  return (
    <div className="pl-estimates">
      <div className="pl-section-head">
        <div>
          <h2>
            <Wallet size={20} aria-hidden="true" /> {tr("Outros gastos e estimativas")}
          </h2>
          <p>{tr("Alimentação, combustível, pedágios, estacionamentos, transporte, seguro, compras, internet… Valores estimados ficam marcados como estimativa até virarem despesa.")}</p>
        </div>
        <button type="button" className="primary" onClick={() => setEditing("new")}>
          <Plus size={16} /> {tr("Adicionar estimativa")}
        </button>
      </div>
      {editing && (
        <form className="pl-form panel" onSubmit={submit} key={v?.id ?? "new"}>
          <div className="pl-form-head">
            <h3>{v ? tr("Editar estimativa") : tr("Nova estimativa")}</h3>
            <button type="button" className="icon-button" aria-label={tr("Fechar")} onClick={() => setEditing(null)}>
              <X size={18} />
            </button>
          </div>
          <div className="pl-grid">
            <Field label="Categoria">
              <select name="category" value={category} onChange={(e) => setCategory(e.target.value)}>
                {Object.entries(cats).map(([k, label]) => (
                  <option key={k} value={k}>
                    {tr(label)}
                  </option>
                ))}
                <option value="__new">{tr("Nova categoria…")}</option>
              </select>
            </Field>
            {category === "__new" && (
              <Field label="Nome da nova categoria">
                <input name="newCategory" maxLength={40} />
              </Field>
            )}
            <Field label="Descrição">
              <input name="title" defaultValue={v?.title ?? ""} maxLength={120} placeholder={tr("Ex.: Refeições em Portugal")} />
            </Field>
            <Field label="Como calcular" wide>
              <span className="pl-seg" role="radiogroup" aria-label={tr("Como calcular")}>
                {modes.map((m) => (
                  <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={mode === m.id ? "is-on" : ""} onClick={() => setMode(m.id)}>
                    {tr(m.label)}
                  </button>
                ))}
              </span>
            </Field>
            <Field label={mode === "fuel" ? "Preço do litro" : mode === "perPersonDay" ? "Valor por pessoa por dia" : mode === "groupDay" ? "Valor por dia" : mode === "perPerson" ? "Valor por pessoa" : "Valor total"}>
              <input name="value" inputMode="decimal" required defaultValue={v?.value ?? ""} />
            </Field>
            <Field label="Moeda">
              <CurrencySelect name="currency" defaultValue={v?.currency ?? main} />
            </Field>
            {(mode === "perPersonDay" || mode === "perPerson") && (
              <Field label="Pessoas">
                <input name="people" inputMode="numeric" defaultValue={v?.people ?? people} />
              </Field>
            )}
            {(mode === "perPersonDay" || mode === "groupDay") && (
              <Field label="Dias">
                <input name="days" inputMode="numeric" defaultValue={v?.days ?? days ?? ""} />
              </Field>
            )}
            {mode === "fuel" && (
              <>
                <Field label="Distância estimada (km)" hint="Some os trechos de carro. A aba Transportes da viagem calcula rotas reais.">
                  <input name="km" inputMode="decimal" defaultValue={v?.fuel?.km ?? ""} />
                </Field>
                <Field label="Consumo (km por litro)">
                  <input name="consumption" inputMode="decimal" defaultValue={v?.fuel?.consumption ?? trip.vehicles?.find((x) => x.efficiency)?.efficiency ?? ""} />
                </Field>
                <Field label="Veículos">
                  <input name="vehicles" inputMode="numeric" defaultValue={v?.fuel?.vehicles ?? 1} />
                </Field>
              </>
            )}
            <Field label="Observações" wide>
              <input name="notes" defaultValue={v?.notes ?? ""} maxLength={300} />
            </Field>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="pl-actions is-end">
            <button type="button" className="secondary" onClick={() => setEditing(null)}>
              {tr("Cancelar")}
            </button>
            <button className="primary" disabled={busy}>
              {tr("Salvar estimativa")}
            </button>
          </div>
        </form>
      )}
      {plan.estimates.length ? (
        <ul className="pl-est-list">
          {plan.estimates.map((e) => {
            const total = estimateTotal(e);
            const how =
              e.mode === "perPersonDay"
                ? tf("{v} × {p} pessoas × {d} dias", { v: moneyMajor(e.value, e.currency), p: e.people ?? 1, d: e.days ?? 1 })
                : e.mode === "groupDay"
                  ? tf("{v} × {d} dias", { v: moneyMajor(e.value, e.currency), d: e.days ?? 1 })
                  : e.mode === "perPerson"
                    ? tf("{v} × {p} pessoas", { v: moneyMajor(e.value, e.currency), p: e.people ?? 1 })
                    : e.mode === "fuel" && e.fuel
                      ? tf("{km} km ÷ {c} km/L × {v} × {n} veículo(s)", { km: formatNumber(e.fuel.km, 0), c: formatNumber(e.fuel.consumption, 1), v: moneyMajor(e.value, e.currency), n: e.fuel.vehicles })
                      : tr("Valor informado");
            return (
              <li key={e.id}>
                <span className="pl-est-tag">{tr("Estimativa")}</span>
                <div>
                  <b>{e.title}</b>
                  <small>
                    {catLabel(trip, e.category)} · {how}
                  </small>
                </div>
                <strong>{moneyMajor(total, e.currency)}</strong>
                <span className="pl-actions">
                  <button type="button" className="icon-button" aria-label={tf("Editar {name}", { name: e.title })} onClick={() => setEditing(e)}>
                    <Pencil size={15} />
                  </button>
                  {confirm === e.id ? (
                    <button type="button" className="secondary small danger" onClick={() => void onSave(removeEstimate(trip, e.id))}>
                      {tr("Remover mesmo")}
                    </button>
                  ) : (
                    <button type="button" className="icon-button" aria-label={tf("Remover {name}", { name: e.title })} onClick={() => setConfirm(e.id)}>
                      <Trash2 size={15} />
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        !editing && <p className="pl-note">{tr("Nenhuma estimativa ainda. Comece pela alimentação: por pessoa por dia é o jeito mais simples.")}</p>
      )}
      <EmergencyBox trip={trip} onSave={onSave} base={s.estimated - s.emergency} busy={busy} />
    </div>
  );
}

function EmergencyBox({ trip, onSave, base, busy }: { trip: Trip; onSave: (t: Trip) => Promise<boolean | void> | void; base: number; busy?: boolean }) {
  const em = planOf(trip).emergency;
  const main = mainCurrency(trip);
  const [mode, setMode] = useState<"fixed" | "percent">(em?.mode ?? "percent");
  const [value, setValue] = useState(em ? String(em.value) : "");
  const n = num(value) ?? 0;
  const preview = mode === "percent" ? Math.round((base * n) / 100) : toMinor(n, main);
  return (
    <section className="panel pl-emergency" aria-labelledby="pl-em-title">
      <h3 id="pl-em-title">{tr("Reserva de emergência")}</h3>
      <p className="pl-note">{tr("Uma margem de segurança somada ao total, como valor fixo ou porcentagem.")}</p>
      <div className="pl-inline">
        <span className="pl-seg" role="radiogroup" aria-label={tr("Tipo de reserva")}>
          <button type="button" role="radio" aria-checked={mode === "percent"} className={mode === "percent" ? "is-on" : ""} onClick={() => setMode("percent")}>
            %
          </button>
          <button type="button" role="radio" aria-checked={mode === "fixed"} className={mode === "fixed" ? "is-on" : ""} onClick={() => setMode("fixed")}>
            {main}
          </button>
        </span>
        <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={mode === "percent" ? "10" : "0,00"} aria-label={tr("Valor da reserva")} />
        <button type="button" className="secondary small" disabled={busy} onClick={() => void onSave(setEmergency(trip, n > 0 ? { mode, value: n } : undefined))}>
          {tr("Aplicar")}
        </button>
      </div>
      {n > 0 && <p className="pl-note">{tf("Soma {v} ao total estimado.", { v: money(preview, main) })}</p>}
    </section>
  );
}

/* ---------------- Cenários ---------------- */

function ScenariosView({ trip, onSave, busy }: { trip: Trip; onSave: (t: Trip) => Promise<boolean | void> | void; busy?: boolean }) {
  const plan = planOf(trip);
  const main = mainCurrency(trip);
  const groups = groupsOf(plan, undefined, main).filter((g) => g.options.some((o) => o.status !== "booked"));
  const current = summarizePlan(trip);
  const [draft, setDraft] = useState<{ id?: string; name: string; picks: Record<string, string[]>; pros: string; cons: string } | null>(null);
  const [error, setError] = useState("");
  const scenarios = plan.scenarios ?? [];
  const results = scenarios.map((s) => ({ s, sum: summarizePlan(trip, s.picks) }));
  const save = async () => {
    if (!draft) return;
    setError("");
    try {
      if ((await onSave(saveScenario(trip, draft))) !== false) setDraft(null);
    } catch (e) {
      setError(tr((e as Error).message));
    }
  };
  return (
    <div className="pl-scenarios">
      <div className="pl-section-head">
        <div>
          <h2>
            <Layers size={20} aria-hidden="true" /> {tr("Cenários da viagem")}
          </h2>
          <p>{tr("Monte versões do orçamento com as opções cadastradas (econômica, equilibrada, confortável) e compare. Nada é reservado nem duplicado.")}</p>
        </div>
        <span className="pl-actions">
          <button type="button" className="secondary" disabled={!groups.length} onClick={() => setDraft({ name: tr("Escolhas atuais"), picks: currentPicks(trip), pros: "", cons: "" })}>
            {tr("Salvar escolhas atuais")}
          </button>
          <button type="button" className="primary" disabled={!groups.length} onClick={() => setDraft({ name: "", picks: {}, pros: "", cons: "" })}>
            <Plus size={16} /> {tr("Novo cenário")}
          </button>
        </span>
      </div>
      {!groups.length && <p className="pl-note">{tr("Cadastre opções de voos, hospedagens, carros ou passeios para montar cenários.")}</p>}
      {draft && (
        <section className="pl-form panel" aria-label={tr("Cenário")}>
          <div className="pl-grid">
            <Field label="Nome do cenário" wide>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={tr("Ex.: Econômico")} maxLength={60} />
            </Field>
            {groups.map((g) => {
              const multiple = g.kind === "stay" || g.kind === "car";
              const picked = draft.picks[g.key] ?? [];
              return (
                <fieldset key={g.key} className="pl-pick is-wide">
                  <legend>
                    {g.name} <small>· {tr(optionKinds[g.kind].label)}</small>
                  </legend>
                  {g.options
                    .filter((o) => o.status !== "booked")
                    .map((o) => (
                      <label key={o.id} className="check">
                        <input
                          type={multiple ? "checkbox" : "radio"}
                          name={"pick-" + g.key}
                          checked={picked.includes(o.id)}
                          onChange={(e) => setDraft({ ...draft, picks: { ...draft.picks, [g.key]: multiple ? (e.target.checked ? [...picked, o.id] : picked.filter((x) => x !== o.id)) : [o.id] } })}
                        />
                        {o.title} {optionTotal(o) !== undefined && <small>· {moneyMajor(optionTotal(o)!, o.currency)}</small>}
                      </label>
                    ))}
                  {!multiple && picked.length > 0 && (
                    <button type="button" className="text-button small" onClick={() => setDraft({ ...draft, picks: { ...draft.picks, [g.key]: [] } })}>
                      {tr("Nenhuma")}
                    </button>
                  )}
                </fieldset>
              );
            })}
            <Field label="Vantagens">
              <input value={draft.pros} onChange={(e) => setDraft({ ...draft, pros: e.target.value })} maxLength={300} />
            </Field>
            <Field label="Desvantagens">
              <input value={draft.cons} onChange={(e) => setDraft({ ...draft, cons: e.target.value })} maxLength={300} />
            </Field>
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="pl-actions is-end">
            <button type="button" className="secondary" onClick={() => setDraft(null)}>
              {tr("Cancelar")}
            </button>
            <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
              {tr("Salvar cenário")}
            </button>
          </div>
        </section>
      )}
      {results.length > 0 && (
        <div className="pl-compare" tabIndex={0} aria-label={tr("Comparação de cenários")}>
          <table>
            <thead>
              <tr>
                <th scope="col">{tr("Cenário")}</th>
                <th scope="col">{tr("Custo total")}</th>
                <th scope="col">{tr("Por pessoa")}</th>
                <th scope="col">{tr("Diferença para as escolhas atuais")}</th>
                <th scope="col">{tr("Orçamento")}</th>
                <th scope="col">{tr("Vantagens e desvantagens")}</th>
                <th scope="col">
                  <span className="sr-only">{tr("Ações")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {results.map(({ s, sum }) => {
                const diff = sum.estimated - current.estimated;
                return (
                  <tr key={s.id}>
                    <th scope="row">{s.name}</th>
                    <td>{money(sum.estimated, main)}</td>
                    <td>{money(sum.perPerson, main)}</td>
                    <td className={diff > 0 ? "pl-warn" : diff < 0 ? "pl-good" : ""}>{diff === 0 ? "—" : (diff > 0 ? "+" : "−") + money(Math.abs(diff), main)}</td>
                    <td>{sum.remaining === undefined ? "—" : sum.remaining >= 0 ? tf("sobram {v}", { v: money(sum.remaining, main) }) : tf("passa {v}", { v: money(-sum.remaining, main) })}</td>
                    <td>
                      {s.pros && <span className="is-pro">+ {s.pros}</span>}
                      {s.cons && <span className="is-con">− {s.cons}</span>}
                      {sum.undecided.length > 0 && <small className="pl-muted">{tf("{n} grupo(s) sem escolha", { n: sum.undecided.length })}</small>}
                    </td>
                    <td className="pl-row-actions">
                      <button type="button" className="secondary small" disabled={busy} onClick={() => void onSave(applyScenario(trip, s.id))}>
                        {tr("Usar este cenário")}
                      </button>
                      <button type="button" className="icon-button" aria-label={tf("Editar {name}", { name: s.name })} onClick={() => setDraft({ id: s.id, name: s.name, picks: s.picks, pros: s.pros ?? "", cons: s.cons ?? "" })}>
                        <Pencil size={15} />
                      </button>
                      <button type="button" className="icon-button" aria-label={tf("Remover {name}", { name: s.name })} onClick={() => void onSave(removeScenario(trip, s.id))}>
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="pl-note">{tf("Escolhas atuais: {v}.", { v: money(current.estimated, main) })}</p>
    </div>
  );
}

/* ---------------- Moedas ---------------- */

function RatesView({ trip, onSave, busy }: { trip: Trip; onSave: (t: Trip) => Promise<boolean | void> | void; busy?: boolean }) {
  const main = mainCurrency(trip);
  const plan = planOf(trip);
  const [extra, setExtra] = useState<string[]>([]);
  const list = [...new Set([...foreignCurrencies(trip), ...Object.keys(plan.rates ?? {}), ...extra])].filter((c) => c !== main).sort();
  const [status, setStatus] = useState<Record<string, string>>({});
  const auto = async (c: string) => {
    setStatus((s) => ({ ...s, [c]: tr("Buscando…") }));
    try {
      const r = await latestRate(c, main);
      await onSave(setRate(trip, c, { rate: r.rate, date: r.date, source: "auto" }));
      setStatus((s) => ({ ...s, [c]: "" }));
    } catch {
      setStatus((s) => ({ ...s, [c]: tr("Não foi possível buscar agora.") }));
    }
  };
  return (
    <div className="pl-rates">
      <div className="pl-section-head">
        <div>
          <h2>
            <Coins size={20} aria-hidden="true" /> {tr("Moedas e cotações")}
          </h2>
          <p>{tf("Tudo é convertido para {c}, a moeda principal da viagem. Pagamentos guardam a cotação usada na compra e não mudam depois.", { c: main })}</p>
        </div>
      </div>
      {list.length ? (
        <ul className="pl-rate-list">
          {list.map((c) => {
            const r = plan.rates?.[c];
            const supported = ecbCurrencies.includes(c) && ecbCurrencies.includes(main);
            return (
              <li key={c}>
                <b className="pl-cur">{c}</b>
                <div>
                  {r ? (
                    <>
                      <span>
                        1 {c} = <b>{formatNumber(r.rate, 4)}</b> {main}
                      </span>
                      <small>
                        {r.source === "auto" ? tr("Banco Central Europeu (Frankfurter)") : r.source === "manual" ? tr("Informada por você") : tr("Usada na compra")} · {new Date(r.date + "T12:00:00Z").toLocaleDateString(getLocale(), { timeZone: "UTC" })}
                      </small>
                    </>
                  ) : (
                    <small className="pl-warn">{tr("Sem cotação: itens nesta moeda ficam fora do total.")}</small>
                  )}
                  {status[c] && <small role="status">{status[c]}</small>}
                </div>
                <form
                  className="pl-inline"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = num(new FormData(e.currentTarget).get("rate"));
                    if (v && v > 0) void onSave(setRate(trip, c, { rate: v, date: new Date().toISOString().slice(0, 10), source: "manual" }));
                  }}
                >
                  <input name="rate" inputMode="decimal" placeholder={r ? formatNumber(r.rate, 4) : tr("Cotação")} aria-label={tf("Cotação manual de {c}", { c })} />
                  <button className="secondary small" disabled={busy}>
                    {tr("Usar esta")}
                  </button>
                  {supported && (
                    <button type="button" className="text-button small" onClick={() => void auto(c)}>
                      <RefreshCw size={14} /> {tr("Cotação automática")}
                    </button>
                  )}
                </form>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="pl-note">{tr("Nenhum gasto em outra moeda ainda.")}</p>
      )}
      <label className="pl-inline pl-add-cur">
        <span>{tr("Adicionar moeda")}</span>
        <CurrencySelect value="" onChange={(c) => c && c !== main && setExtra([...extra, c])} />
      </label>
      <p className="pl-note">{tr("A cotação automática é a de referência do Banco Central Europeu; bancos e cartões cobram taxas e IOF à parte. Moedas que o BCE não publica precisam de cotação manual.")}</p>
    </div>
  );
}

export { toMajor };
