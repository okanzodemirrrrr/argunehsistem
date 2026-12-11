/** TYF şablonu: alan tanımları, doluluk, KYS'ye kopyalanacak metin ve ekipman önerileri. */
import type { Equipment } from "./types";
import { fmtNumber, freqRangeMHz, normalizeKey, powerCounterpart, type Spec } from "./specs";
import { swapSummary } from "./swap";

export type ShowIf = { key: string; equals?: string; includes?: string };
export type TyfField =
  | { key: string; type: "radio"; label?: string; options: string[]; showIf?: ShowIf }
  | { key: string; type: "checkbox"; label?: string; options: string[]; showIf?: ShowIf }
  | { key: string; type: "text"; label?: string; max?: number | null; primary?: boolean; internal?: boolean; note?: string; showIf?: ShowIf }
  | { key: string; type: "number"; label: string; unit?: string; showIf?: ShowIf }
  | { key: string; type: "image"; label: string; optional?: boolean; showIf?: ShowIf };

export type TyfQuestion = {
  id: string;
  question_no: number;
  grp: "Genel" | "ED" | "ET";
  title: string;
  help: string | null;
  fields: TyfField[];
  char_limit: number | null;
  warning: string | null;
  suggest: string | null;
  template: string | null;
  updated_by?: string | null;
  updated_at?: string;
};

export type TyfValues = Record<string, string | string[] | undefined>;
export type TyfAnswerRow = {
  id?: string;
  question_no: number;
  question_id: string | null;
  values: TyfValues;
  ready: boolean;
  updated_by: string | null;
  updated_at: string | null;
};

export const GROUPS: { key: TyfQuestion["grp"]; label: string }[] = [
  { key: "Genel", label: "Genel" },
  { key: "ED", label: "Elektronik Destek" },
  { key: "ET", label: "Elektronik Taarruz" },
];

/** Metin alanının sınırı: ana alan sorunun limitini (admin düzenleyebilir), diğerleri kendi "max"ını kullanır */
export function fieldMax(q: TyfQuestion, f: TyfField): number | null {
  if (f.type !== "text") return null;
  if (f.primary) return q.char_limit ?? f.max ?? null;
  return f.max ?? null;
}

export function isVisible(f: TyfField, v: TyfValues) {
  if (!f.showIf) return true;
  const cur = v[f.showIf.key];
  if (f.showIf.equals !== undefined) return cur === f.showIf.equals;
  if (f.showIf.includes !== undefined) return Array.isArray(cur) && cur.includes(f.showIf.includes);
  return true;
}

const filled = (x: unknown) => (Array.isArray(x) ? x.length > 0 : typeof x === "string" && x.trim() !== "");

/** KYS'ye giden (ekip içi olmayan) görünür alanlardan en az biri dolu mu */
export function hasContent(q: TyfQuestion, v: TyfValues) {
  return q.fields.some((f) => !(f.type === "text" && f.internal) && isVisible(f, v) && filled(v[f.key])) || filled(v._eski);
}

export type TyfStatus = "Boş" | "Taslak" | "Hazır";
export function statusOf(q: TyfQuestion, a: Pick<TyfAnswerRow, "values" | "ready"> | undefined): TyfStatus {
  if (a?.ready) return "Hazır";
  return a && hasContent(q, a.values) ? "Taslak" : "Boş";
}

/** Limit aşımları: [alan etiketi, fazla karakter] */
export function overLimits(q: TyfQuestion, v: TyfValues): [string, number][] {
  return q.fields.flatMap((f) => {
    const max = fieldMax(q, f);
    const s = v[f.key];
    if (!max || typeof s !== "string" || !isVisible(f, v)) return [];
    return s.length > max ? [[f.label ?? "Cevap", s.length - max] as [string, number]] : [];
  });
}

const imgName = (p: string) => p.split("/").pop()?.replace(/^\d+_/, "") ?? p;

/** Bir alanın KYS metni (ekip içi alanlar ve görünmeyenler hariç) */
export function fieldText(f: TyfField, v: TyfValues): string | null {
  const x = v[f.key];
  if (!isVisible(f, v) || (f.type === "text" && f.internal) || !filled(x)) return null;
  if (f.type === "checkbox") return (x as string[]).join(", ");
  if (f.type === "number") return `${x}${f.unit && f.unit !== "adet" ? " " + f.unit : ""}`;
  if (f.type === "image") return `[Görsel: ${imgName(String(x))} — KYS'ye ayrıca yükleyin]`;
  return String(x);
}

/** Bir sorunun KYS'ye yapıştırılacak düz metni */
export function questionText(q: TyfQuestion, v: TyfValues): string {
  const parts = q.fields
    .map((f) => ({ f, t: fieldText(f, v) }))
    .filter((p) => p.t !== null)
    .map(({ f, t }) => (q.fields.length > 1 && (f.label || f.type === "checkbox") ? `${f.label}: ${t}` : t!));
  return parts.join("\n");
}

export function allText(qs: TyfQuestion[], answers: Map<number, TyfAnswerRow>): string {
  return qs.map((q) => `Soru ${q.question_no} - ${q.title}\n${questionText(q, answers.get(q.question_no)?.values ?? {}) || "(boş)"}`).join("\n\n");
}

// ----------------------------------------------------------------- öneriler
export type Suggestion = { text: string; target: string | null } | null;
const find = (specs: Spec[], k: string) => specs.find((s) => (s.key_normalized || normalizeKey(s.key)) === k);
const fmtMHz = (n: number) => `${fmtNumber(n)} MHz`;

/**
 * Ekipman teknik değerlerinden taslak üretir. Veri yoksa null (uydurma değer yazılmaz).
 * target: metnin ekleneceği alan; sayısal sorularda ekip içi not alanı.
 */
export function buildTyfSuggestion(q: TyfQuestion, equipment: Equipment[], specsByEq: Map<string, Spec[]>): Suggestion {
  const kind = q.suggest;
  if (!kind) return null;
  const side = kind.endsWith("_ET") ? "ET" : "ED";
  const eqs = (s: string) => equipment.filter((e) => e.category === s);
  const textTarget = q.fields.find((f) => f.type === "text" && f.primary && !f.internal)?.key
    ?? q.fields.find((f) => f.type === "text" && f.internal)?.key ?? null;
  const lines: string[] = [];

  if (kind === "ozet_sistem" || kind === "ozet_islev" || kind === "ozet_tanitim") {
    (["ED", "ET"] as const).forEach((s) => {
      const list = eqs(s);
      if (!list.length) return;
      const items = list.map((e) => `${e.name}${e.brand_model ? ` (${e.brand_model})` : ""}${Number(e.quantity) > 1 ? ` × ${e.quantity}` : ""}`);
      lines.push(`${s === "ED" ? "Elektronik Destek" : "Elektronik Taarruz"} ekipmanları: ${items.join(", ")}`);
    });
  }
  if (kind === "band_ED" || kind === "band_ET") {
    eqs(side).forEach((e) => {
      const r = freqRangeMHz(specsByEq.get(e.id) ?? []);
      if (r) lines.push(`${e.name}: ${fmtMHz(r[0])} – ${fmtMHz(r[1])}`);
    });
    if (lines.length) lines.unshift("Ekipmanlardan frekans aralıkları:");
  }
  if (kind === "kanal_ED") {
    eqs("ED").forEach((e) => {
      const sp = specsByEq.get(e.id) ?? [];
      const ch = find(sp, "kanal sayısı"), bw = find(sp, "anlık bant genişliği");
      if (!ch && !bw) return;
      lines.push(`${e.name}: ${[ch && `${ch.value_text} kanal`, bw && `${bw.value_text} ${bw.unit ?? ""} anlık bant genişliği`.trim()].filter(Boolean).join(", ")}`);
    });
  }
  if (kind === "guc_ET") {
    eqs("ET").forEach((e) => {
      const sp = specsByEq.get(e.id) ?? [];
      const pw = find(sp, "çıkış gücü"), g = find(sp, "anten kazancı");
      if (!pw && !g) return;
      const r = freqRangeMHz(sp);
      const p: string[] = [];
      if (r) p.push(`${fmtMHz(r[0])} – ${fmtMHz(r[1])}`);
      if (pw) { const o = powerCounterpart(pw.value_text, pw.unit); p.push(`çıkış gücü ${pw.value_text} ${pw.unit ?? ""}${o ? ` (${o})` : ""}`.trim()); }
      if (g) p.push(`anten kazancı ${g.value_text} ${g.unit ?? "dBi"}`);
      lines.push(`${e.name}: ${p.join(", ")}`);
    });
  }
  if (kind === "swap_ED" || kind === "swap_ET") {
    const sum = swapSummary(equipment, specsByEq)[side];
    if (sum.lines.length && sum.lines.some((l) => l.weightKg !== null || l.powerW !== null || l.size)) {
      const sizes = sum.lines.filter((l) => l.size).map((l) => `${l.eq.name}: ${l.size}`);
      const supply = Array.from(new Set(sum.lines.flatMap((l) => { const b = find(specsByEq.get(l.eq.id) ?? [], "besleme"); return b ? [b.value_text] : []; })));
      if (sizes.length) lines.push(`Boyutlar (En x Boy x Yükseklik): ${sizes.join("; ")}`);
      lines.push(`Toplam ağırlık: ${fmtNumber(sum.weightKg, 2)} kg`);
      lines.push(`Toplam çekilen güç: ${fmtNumber(sum.powerW, 1)} W${supply.length ? ` (${supply.join("/")})` : ""}`);
      if (sum.missing.length) lines.push(`Eksik veri: ${sum.missing.map((m) => `${m.eq.name} (${m.what.join(", ")})`).join("; ")}`);
    }
  }
  if (!lines.length) return null;
  // Sayısal sorularda metin ekip içi nota; metin alanı yoksa sadece gösterilir
  const target = kind === "kanal_ED" || kind === "ozet_islev" ? null : kind === "guc_ET" ? "kar_guc" : textTarget;
  return { text: lines.join("\n"), target };
}
