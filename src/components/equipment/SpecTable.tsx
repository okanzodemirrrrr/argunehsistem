"use client";
import { CARD_PRIORITY, REPORT_USE_LABELS, isStandard, normalizeKey, powerCounterpart, specDisplay, type Spec } from "@/lib/specs";

export function SpecTable({ specs }: { specs: Spec[] }) {
  if (!specs.length) return <p className="text-sm text-slate-500">Teknik değer girilmemiş.</p>;
  return (
    <table className="w-full text-sm" data-testid="spec-table">
      <thead>
        <tr className="text-left text-xs text-slate-500">
          <th className="py-1 font-medium">Anahtar</th>
          <th className="py-1 text-right font-medium">Değer</th>
          <th className="py-1 pl-3 text-right font-medium">Raporda</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {[...specs].sort((a, b) => a.sort_order - b.sort_order).map((s) => {
          const counter = normalizeKey(s.key) === "çıkış gücü" ? powerCounterpart(s.value_text, s.unit) : null;
          return (
            <tr key={s.id}>
              <td className="py-1.5 text-slate-600">
                {s.key}
                {isStandard(s.key) && <span className="ml-1.5 rounded bg-teal-50 px-1 text-[10px] font-medium text-teal-800 ring-1 ring-teal-200">standart</span>}
              </td>
              <td className="py-1.5 text-right font-medium text-slate-800">
                {specDisplay(s)}
                {counter && <div className="text-xs font-normal text-slate-400">{counter}</div>}
              </td>
              <td className="py-1.5 pl-3 text-right text-xs text-slate-500">{s.report_use === "none" ? "—" : REPORT_USE_LABELS[s.report_use]}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Kart için en fazla n satır: önce öncelikli standart anahtarlar, sonra sıradakiler */
export function pickCardSpecs(specs: Spec[], n = 4) {
  const sorted = [...specs].sort((a, b) => a.sort_order - b.sort_order);
  const prio = CARD_PRIORITY.flatMap((k) => sorted.filter((s) => normalizeKey(s.key) === k));
  const rest = sorted.filter((s) => !prio.includes(s));
  const all = [...prio, ...rest];
  return { shown: all.slice(0, n), more: Math.max(0, all.length - n) };
}
