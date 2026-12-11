/** SwaP özetleri ve TYF "Ekipmanlardan öner" taslakları — equipment_specs verisinden. */
import type { Equipment } from "./types";
import { fmtNumber, freqRangeMHz, normalizeKey, parseNumber, powerCounterpart, toKg, toWatts, type Spec } from "./specs";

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

export type SuggestKind = "none" | "toplam_guc" | "kanal_sayisi" | "calisma_bandi" | "bant_guc_dbi" | "swap";
export const SUGGEST_LABELS: Record<SuggestKind, string> = {
  none: "Öneri yok",
  toplam_guc: "Toplam güç çekimi (W)",
  kanal_sayisi: "Kanal sayısı / anlık bant genişliği",
  calisma_bandi: "Çalışma bandı (frekans aralıkları)",
  bant_guc_dbi: "Bant başına çıkış gücü ve anten kazancı",
  swap: "SwaP özeti",
};

const fmtMHz = (n: number) => (n >= 1000 ? `${fmtNumber(n / 1000)} GHz` : `${fmtNumber(n)} MHz`);

/** Seçilen türe göre cevaba eklenecek taslak metin. Veri yoksa null. */
export function buildSuggestion(kind: SuggestKind, equipment: Equipment[], specsByEq: Map<string, Spec[]>): string | null {
  const bySide = (side: Side) => equipment.filter((e) => e.category === side);
  const lines: string[] = [];
  if (kind === "toplam_guc" || kind === "swap") {
    const s = swapSummary(equipment, specsByEq);
    SIDES.forEach((side) => {
      const x = s[side];
      if (!x.lines.length) return;
      const parts = [`${side}: toplam güç çekimi ${fmtNumber(x.powerW, 1)} W`];
      if (kind === "swap") parts.push(`toplam ağırlık ${fmtNumber(x.weightKg, 2)} kg`);
      if (x.missing.length) parts.push(`(${x.missing.length} ekipmanda eksik veri)`);
      lines.push(parts.join(", "));
    });
  }
  if (kind === "kanal_sayisi") {
    bySide("ED").forEach((e) => {
      const sp = specsByEq.get(e.id) ?? [];
      const ch = find(sp, "kanal sayısı"), bw = find(sp, "anlık bant genişliği");
      if (!ch && !bw) return;
      const p = [ch && `${ch.value_text} kanal`, bw && `${bw.value_text} ${bw.unit ?? ""} anlık bant genişliği`.trim()].filter(Boolean);
      lines.push(`${e.name}${e.brand_model ? ` (${e.brand_model})` : ""}: ${p.join(", ")}`);
    });
  }
  if (kind === "calisma_bandi" || kind === "bant_guc_dbi") {
    SIDES.forEach((side) => {
      bySide(side).forEach((e) => {
        const sp = specsByEq.get(e.id) ?? [];
        const r = freqRangeMHz(sp);
        if (kind === "calisma_bandi") {
          if (r) lines.push(`${side} – ${e.name}: ${fmtMHz(r[0])} – ${fmtMHz(r[1])}`);
          return;
        }
        const pw = find(sp, "çıkış gücü"), g = find(sp, "anten kazancı");
        if (!pw && !g) return;
        const p: string[] = [];
        if (r) p.push(`${fmtMHz(r[0])} – ${fmtMHz(r[1])}`);
        if (pw) {
          const other = powerCounterpart(pw.value_text, pw.unit);
          p.push(`çıkış gücü ${pw.value_text} ${pw.unit ?? ""}${other ? ` (${other.replace("≈ ", "≈")})` : ""}`.trim());
        }
        if (g) p.push(`anten kazancı ${g.value_text} ${g.unit ?? "dBi"}`);
        lines.push(`${side} – ${e.name}: ${p.join(", ")}`);
      });
    });
  }
  if (!lines.length) return null;
  return lines.join("\n");
}

export { parseNumber };
