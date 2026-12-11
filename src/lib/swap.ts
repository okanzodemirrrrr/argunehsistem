/** SwaP özetleri — equipment_specs verisinden (TYF önerileri: lib/tyf.ts). */
import type { Equipment } from "./types";
import { normalizeKey, toKg, toWatts, type Spec } from "./specs";

export type Side = "ED" | "ET";
export const SIDES: Side[] = ["ED", "ET"];

const find = (specs: Spec[], k: string) => specs.find((s) => (s.key_normalized || normalizeKey(s.key)) === k);

export type SwapLine = { eq: Equipment; qty: number; weightKg: number | null; powerW: number | null; size: string | null };
export type SwapSide = { lines: SwapLine[]; weightKg: number; powerW: number; missing: { eq: Equipment; what: string[] }[] };

/** Sadece ED ve ET kategorisindeki ekipmanlar ilgili tarafa sayılır; "Ortak" her iki tarafa da eklenmez, ayrıca listelenir. */
export function swapSummary(equipment: Equipment[], specsByEq: Map<string, Spec[]>): Record<Side | "Diğer", SwapSide> {
  const out = {} as Record<Side | "Diğer", SwapSide>;
  (["ED", "ET", "Diğer"] as const).forEach((side) => {
    const eqs = equipment.filter((e) => (side === "Diğer" ? !SIDES.includes(e.category as Side) : e.category === side));
    const lines: SwapLine[] = eqs.map((eq) => {
      const sp = specsByEq.get(eq.id) ?? [];
      const w = find(sp, "ağırlık"), p = find(sp, "güç çekimi"), b = find(sp, "boyut");
      return {
        eq,
        qty: Number(eq.quantity) || 1,
        weightKg: w ? toKg(w.value_number ?? w.value_text, w.unit) : null,
        powerW: p ? toWatts(p.value_number ?? p.value_text, p.unit) : null,
        size: b ? `${b.value_text}${b.unit ? " " + b.unit : ""}` : null,
      };
    });
    out[side] = {
      lines,
      weightKg: lines.reduce((n, l) => n + (l.weightKg ?? 0) * l.qty, 0),
      powerW: lines.reduce((n, l) => n + (l.powerW ?? 0) * l.qty, 0),
      missing: lines
        .map((l) => ({ eq: l.eq, what: [l.weightKg === null && "Ağırlık", l.powerW === null && "Güç çekimi", l.size === null && "Boyut"].filter(Boolean) as string[] }))
        .filter((m) => m.what.length),
    };
  });
  return out;
}
