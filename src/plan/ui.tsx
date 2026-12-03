import type { ReactNode } from "react";
import { formatMoney, t as tr } from "../i18n";
import { toMajor } from "../budget";
import { parseAmount } from "../guide/tools";

/* Pequenas peças de interface usadas em todo o planejamento. */

export const money = (minor: number, currency: string) => formatMoney(toMajor(minor, currency), currency);
export const moneyMajor = (major: number, currency: string) => formatMoney(major, currency);
export const CURRENCIES = ["BRL", "EUR", "USD", "GBP", "ARS", "CLP", "UYU", "MXN", "CHF", "JPY", "CAD", "AUD", "CNY", "COP", "PEN", "TRY", "ZAR", "AED"];

/** Lê um número digitado (vírgula ou ponto). Vazio = undefined. */
export const num = (v: FormDataEntryValue | null | undefined) => parseAmount(String(v ?? ""));
export const text = (v: FormDataEntryValue | null | undefined) => String(v ?? "").trim();
export const shortDate = (iso?: string) => (iso ? new Date(iso + "T12:00:00Z").toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" }) : "");

export function Field({ label, children, wide, hint }: { label: string; children: ReactNode; wide?: boolean; hint?: string }) {
  return (
    <label className={"pl-field" + (wide ? " is-wide" : "")}>
      <span>{tr(label)}</span>
      {children}
      {hint && <small>{tr(hint)}</small>}
    </label>
  );
}

export function CurrencySelect({ name, value, onChange, defaultValue }: { name?: string; value?: string; defaultValue?: string; onChange?: (v: string) => void }) {
  const list = [...new Set([...(value ? [value] : []), ...(defaultValue ? [defaultValue] : []), ...CURRENCIES])];
  return (
    <select name={name} value={value} defaultValue={value === undefined ? defaultValue : undefined} onChange={onChange ? (e) => onChange(e.target.value) : undefined} aria-label={tr("Moeda")}>
      {list.map((c) => (
        <option key={c}>{c}</option>
      ))}
    </select>
  );
}

export function Bar({ value, max, tone = "brand", label }: { value: number; max: number; tone?: "brand" | "warn" | "ok"; label?: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <span className={"pl-bar is-" + tone} role="img" aria-label={label ?? `${Math.round(pct)}%`}>
      <i style={{ width: pct + "%" }} />
    </span>
  );
}
