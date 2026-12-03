import { describe, expect, it } from "vitest";
import { newTrip, type Trip } from "../model";
import { applyScenario, bookOption, cleanPlan, currentPicks, estimateTotal, expenseOfKey, groupsOf, nights, optionState, planOf, recordPayment, removeOption, saveEstimate, saveOption, saveScenario, selectOption, setEmergency, setRate, summarizePlan } from "./plan";
import { parseBackup } from "../offline";
import { centralItems } from "../bookings/central";

const base = (): Trip => newTrip({ title: "Portugal e Espanha", destination: "Lisboa", start: "2027-01-23", end: "2027-01-29", budget: { amount: 30000, currency: "BRL" }, party: { adults: 2, children: 1 } });
const leg = { from: "GRU", to: "LIS", departDate: "2027-01-23", departTime: "22:00", arriveDate: "2027-01-24", arriveTime: "11:00", carrier: "TP", number: "88" };

function withOptions() {
  let t = base();
  t = saveOption(t, { kind: "flight", group: "Ida", title: "TAP direto", price: 9000, currency: "BRL", flight: { legs: [leg], stops: 0 } });
  t = saveOption(t, { kind: "flight", group: "Ida", title: "Iberia 1 conexão", price: 7000, currency: "BRL", flight: { legs: [leg], stops: 1 } });
  t = saveOption(t, { kind: "stay", group: "Lisboa 23–25 jan", title: "Hotel A", price: 300, currency: "EUR", stay: { name: "Hotel A", city: "Lisboa", checkIn: "2027-01-24", checkOut: "2027-01-26", freeCancel: true, cancelBy: "2027-01-20" } });
  t = saveOption(t, { kind: "car", group: "Carro na Espanha", title: "Localiza compacto", price: 200, deposit: 1000, currency: "EUR", car: { company: "Localiza", model: "Compacto", pickupDate: "2027-01-26" } });
  return t;
}

describe("planejamento: opções e escolhas", () => {
  it("só a opção escolhida entra no orçamento, uma por grupo de voo", () => {
    let t = withOptions();
    const ida = planOf(t).options.filter((o) => o.kind === "flight");
    expect(optionState(ida[0], groupsOf(planOf(t))[0])).toBe("comparing");
    t = selectOption(t, ida[0].id);
    t = selectOption(t, ida[1].id);
    expect(planOf(t).options.filter((o) => o.status === "selected").map((o) => o.title)).toEqual(["Iberia 1 conexão"]);
    const s = summarizePlan(t);
    expect(s.estimated).toBe(700000);
    expect(s.undecided.map((g) => g.name)).toEqual(["Lisboa 23–25 jan", "Carro na Espanha"]);
  });

  it("converte moedas pela cotação, deixa de fora sem cotação e separa a caução", () => {
    let t = withOptions();
    const [, , hotel, car] = planOf(t).options;
    t = selectOption(selectOption(t, hotel.id, true), car.id, true);
    let s = summarizePlan(t);
    expect(s.unconverted.map((u) => u.title).sort()).toEqual(["Hotel A", "Localiza compacto"]);
    t = setRate(t, "EUR", { rate: 6, date: "2027-01-01", source: "manual" });
    s = summarizePlan(t);
    expect(s.estimated).toBe((300 + 200) * 6 * 100);
    expect(s.deposits).toBe(6000 * 100);
    expect(s.estimated).not.toBe(s.estimated + s.deposits);
    expect(s.upfront).toBe((300 + 200) * 6 * 100 + 6000 * 100);
    expect(s.perPerson).toBe(Math.round(s.estimated / 3));
    expect(s.perDay).toBe(Math.round(s.estimated / 7));
  });

  it("estimativas: por pessoa por dia, combustível e reserva de emergência", () => {
    expect(estimateTotal({ id: "a", category: "food", title: "Comida", mode: "perPersonDay", value: 80, people: 3, days: 7, currency: "BRL" })).toBe(1680);
    expect(estimateTotal({ id: "b", category: "fuel", title: "Gasolina", mode: "fuel", value: 1.8, currency: "EUR", fuel: { km: 600, consumption: 15, vehicles: 2 } })).toBeCloseTo(144);
    let t = base();
    t = saveEstimate(t, { category: "food", title: "Comida", mode: "groupDay", value: 300, days: 7, currency: "BRL" });
    t = setEmergency(t, { mode: "percent", value: 10 });
    const s = summarizePlan(t);
    expect(s.estimated).toBe(210000 + 21000);
    expect(s.emergency).toBe(21000);
    expect(s.remaining).toBe(3000000 - 231000);
  });
});

describe("planejamento: reservar sem duplicar", () => {
  it("reservar um voo cria o transporte com uma despesa e a opção deixa de contar", () => {
    let t = withOptions();
    const tap = planOf(t).options[0];
    t = selectOption(t, tap.id);
    const before = summarizePlan(t).estimated;
    t = bookOption(t, tap.id);
    const o = planOf(t).options.find((x) => x.id === tap.id)!;
    expect(o.status).toBe("booked");
    expect(t.transports).toHaveLength(1);
    expect(t.expenses).toHaveLength(1);
    const s = summarizePlan(t);
    expect(s.estimated).toBe(before);
    expect(s.confirmed).toBe(0);
    expect(centralItems([t])[0].status).toBe("reserved");
    // A outra opção do mesmo trecho continua só como histórico de comparação.
    expect(groupsOf(planOf(t))[0].booked).toHaveLength(1);
    // Pagar com cotação: o valor pago fica guardado.
    const x = expenseOfKey(t, o.linkedKey!)!;
    t = recordPayment(t, x.id, { paid: 4000, date: "2026-12-10" });
    expect(t.expenses[0].status).toBe("partial");
    const s2 = summarizePlan(t);
    expect(s2.paid).toBe(400000);
    expect(s2.pending).toBe(500000);
    t = recordPayment(t, x.id, { paid: 9000 });
    expect(t.expenses[0].status).toBe("paid");
  });

  it("pagamento em outra moeda guarda a cotação da compra e não muda depois", () => {
    let t = withOptions();
    const hotel = planOf(t).options[2];
    t = bookOption(t, hotel.id);
    expect(t.stays).toHaveLength(1);
    expect(t.bookings?.["s:" + t.stays![0].id]).toEqual({ status: "reserved", cancelBy: "2027-01-20" });
    const x = expenseOfKey(t, "s:" + t.stays![0].id)!;
    t = recordPayment(t, x.id, { paid: 300, rate: 5.5, date: "2026-12-01" });
    t = setRate(t, "EUR", { rate: 7, date: "2027-01-01", source: "auto" });
    const s = summarizePlan(t);
    expect(s.paid).toBe(300 * 5.5 * 100);
    expect(s.lines.find((l) => l.id === x.id)?.historical).toBe(true);
  });

  it("carro reservado leva a caução ao veículo e taxas como custo separado", () => {
    let t = withOptions();
    const car = planOf(t).options[3];
    t = saveOption(t, { ...car, fees: 30, car: { ...car.car, borderFee: 50 } });
    t = bookOption(t, car.id);
    expect(t.vehicles?.[0].rental?.deposit).toBe(1000);
    expect(t.expenses.map((e) => [e.costKey, e.estimate])).toEqual([
      ["rental", 200],
      ["other", 80],
    ]);
    t = setRate(t, "EUR", { rate: 6, date: "2027-01-01", source: "manual" });
    expect(summarizePlan(t).deposits).toBe(600000);
  });
});

describe("cenários e backup", () => {
  it("cenários comparam escolhas sem criar reservas", () => {
    let t = withOptions();
    const [tap, iberia] = planOf(t).options;
    t = saveScenario(t, { name: "Econômico", picks: { [groupsOf(planOf(t))[0].key]: [iberia.id] } });
    t = saveScenario(t, { name: "Confortável", picks: { [groupsOf(planOf(t))[0].key]: [tap.id] } });
    const [eco, comf] = planOf(t).scenarios!;
    expect(summarizePlan(t, eco.picks).estimated).toBe(700000);
    expect(summarizePlan(t, comf.picks).estimated).toBe(900000);
    t = applyScenario(t, comf.id);
    expect(currentPicks(t)[groupsOf(planOf(t))[0].key]).toEqual([tap.id]);
    expect(t.transports ?? []).toHaveLength(0);
    t = removeOption(t, tap.id);
    expect(planOf(t).scenarios![1].picks[groupsOf(planOf(t))[0].key]).toEqual([]);
  });

  it("entra no backup e religa as opções reservadas", () => {
    let t = withOptions();
    t = saveEstimate(t, { category: "food", title: "Comida", mode: "total", value: 900, currency: "BRL" });
    t = bookOption(t, planOf(t).options[2].id);
    const [copy] = parseBackup(JSON.stringify({ version: 1, trips: [t] }));
    const booked = planOf(copy).options.find((o) => o.status === "booked")!;
    expect(booked.linkedKey).toBe("s:" + copy.stays![0].id);
    expect(planOf(copy).estimates).toHaveLength(1);
    expect(cleanPlan({ options: [{ kind: "x", title: "a", currency: "BRL" }] })).toBeUndefined();
    expect(nights("2027-01-24", "2027-01-26")).toBe(2);
  });
});
