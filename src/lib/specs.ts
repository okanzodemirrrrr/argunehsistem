/** Ekipman teknik değerleri (dinamik anahtar-değer) için yardımcılar. */

export type ReportUse = "none" | "tyf" | "ktr" | "both";

export type Spec = {
  id: string;
  equipment_id: string;
  key: string;
  key_normalized: string;
  value_text: string;
  value_number: number | null;
  unit: string | null;
  report_use: ReportUse;
  sort_order: number;
  updated_at?: string;
};

export const REPORT_USE_LABELS: Record<ReportUse, string> = { none: "Hayır", tyf: "TYF", ktr: "KTR", both: "İkisi de" };

/** Postgres'teki key_normalized ile aynı kural: trim + tek boşluk + küçük harf */
export function normalizeKey(k: string) {
  return k.trim().replace(/\s+/g, " ").toLowerCase().replace(/i̇/g, "i");
}

/** "2,4" / "2.4" / " 1e3 " -> sayı; değilse null */
export function parseNumber(s: string): number | null {
  const t = s.trim().replace(",", ".");
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export const SUGGESTED_UNITS = [
  "MHz", "GHz", "kHz", "Hz", "W", "mW", "dBm", "dB", "dBi", "mm", "cm", "m", "kg", "g", "V", "A", "Ah", "Wh",
  "°", "°C", "Nm", "adet", "bit", "MS/s", "dB/m", "Ω",
];

export const KEY_POOL = [
  "Frekans aralığı", "Frekans min", "Frekans maks", "Anlık bant genişliği", "Kanal sayısı", "Örnekleme hızı",
  "ADC çözünürlüğü", "Gürültü katsayısı", "Çıkış gücü", "Kazanç", "Anten kazancı", "Polarizasyon", "Yönlülük",
  "Empedans", "Bağlantı tipi", "Boyut", "Ağırlık", "Güç çekimi", "Besleme", "Gerilim", "Akım", "Kapasite",
  "Çalışma süresi", "Uzunluk", "Malzeme", "Tork", "Adım açısı", "Dönme hızı", "Hassasiyet", "IP sınıfı",
];

const SWAP = ["Boyut", "Ağırlık", "Güç çekimi"];
export const CATEGORY_KEYS: Record<string, string[]> = {
  ED: ["Frekans aralığı", "Anlık bant genişliği", "Kanal sayısı", "Örnekleme hızı", "ADC çözünürlüğü", "Gürültü katsayısı", ...SWAP],
  ET: ["Frekans aralığı", "Çıkış gücü", "Kazanç", "Anten kazancı", ...SWAP],
  Ortak: ["Boyut", "Ağırlık", "Güç çekimi", "Besleme"],
  Mekanik: ["Boyut", "Ağırlık", "Malzeme", "Taşıma kapasitesi", "Güç çekimi"],
  Güç: ["Gerilim", "Akım", "Kapasite", "Çalışma süresi", ...SWAP],
  "Test aleti": ["Frekans aralığı", "Ölçüm hassasiyeti", ...SWAP],
  Yazılım: ["Sürüm", "Lisans", "Çalıştığı platform", ...SWAP],
};

/** Standart anahtarlar: sistem işlevleri (SWaP, TYF önerileri) bunları kullanır */
export type StandardMeta = { unit: string | null; reportUse: ReportUse; hint?: string };
export const STANDARD_KEYS: Record<string, StandardMeta> = {
  "boyut": { unit: "mm", reportUse: "ktr", hint: "en x boy x yükseklik, ör. 120 x 80 x 30" },
  "ağırlık": { unit: "kg", reportUse: "ktr", hint: "sayı; g girilirse kg'a çevrilerek hesaplanır" },
  "güç çekimi": { unit: "W", reportUse: "ktr", hint: "sayı (W)" },
  "besleme": { unit: null, reportUse: "ktr", hint: "AC veya DC" },
  "çıkış gücü": { unit: "W", reportUse: "both", hint: "W veya dBm; diğeri otomatik gösterilir" },
  "frekans aralığı": { unit: "MHz", reportUse: "both", hint: "min-maks, ör. 1-6000" },
  "frekans min": { unit: "MHz", reportUse: "both" },
  "frekans maks": { unit: "MHz", reportUse: "both" },
  "anlık bant genişliği": { unit: "MHz", reportUse: "tyf" },
  "kanal sayısı": { unit: "adet", reportUse: "tyf" },
  "anten kazancı": { unit: "dBi", reportUse: "tyf" },
};
export const isStandard = (key: string) => normalizeKey(key) in STANDARD_KEYS;
export const standardMeta = (key: string) => STANDARD_KEYS[normalizeKey(key)];

/** Kart görünümünde öncelikli anahtarlar */
export const CARD_PRIORITY = ["çıkış gücü", "frekans aralığı", "ağırlık", "güç çekimi"];

const SIZE_RE = /^\s*\d+([.,]\d+)?\s*[x×*]\s*\d+([.,]\d+)?\s*[x×*]\s*\d+([.,]\d+)?\s*$/i;
const FREQ_RE = /^\s*(\d+([.,]\d+)?)\s*[-–]\s*(\d+([.,]\d+)?)\s*$/;

/** Kullanıcıya gösterilecek uyarı (kaydı engellemez) */
export function specWarning(key: string, value: string, unit: string | null): string | null {
  const k = normalizeKey(key);
  const v = value.trim();
  if (!v) return null;
  if (k === "boyut" && !SIZE_RE.test(v)) return "Biçim: en x boy x yükseklik (ör. 120 x 80 x 30)";
  if (k === "frekans aralığı" && !FREQ_RE.test(v)) return "Biçim: min-maks (ör. 1-6000)";
  if ((k === "ağırlık" || k === "güç çekimi" || k === "anlık bant genişliği" || k === "kanal sayısı" || k === "anten kazancı") && parseNumber(v) === null)
    return "Sayı bekleniyor";
  if (k === "ağırlık" && unit && !["kg", "g"].includes(unit)) return "Birim kg veya g olmalı";
  if (k === "güç çekimi" && unit && unit !== "W") return "Birim W olmalı";
  if (k === "çıkış gücü" && unit && !["W", "mW", "dBm"].includes(unit)) return "Birim W, mW veya dBm olmalı";
  if (k === "besleme" && !["AC", "DC", "AC/DC"].includes(v.toUpperCase())) return "AC veya DC";
  return null;
}

/** Çıkış gücü için karşı birim gösterimi (sadece gösterim) */
export function powerCounterpart(value: string, unit: string | null): string | null {
  const n = parseNumber(value);
  if (n === null) return null;
  if (unit === "W" && n > 0) return `≈ ${(10 * Math.log10(n * 1000)).toFixed(2)} dBm`;
  if (unit === "mW" && n > 0) return `≈ ${(10 * Math.log10(n)).toFixed(2)} dBm`;
  if (unit === "dBm") {
    const w = Math.pow(10, n / 10) / 1000;
    return `≈ ${w >= 1 ? w.toPrecision(4) : w.toPrecision(3)} W`;
  }
  return null;
}

export function toWatts(value: string | number | null, unit: string | null): number | null {
  const n = typeof value === "number" ? value : value === null ? null : parseNumber(value);
  if (n === null) return null;
  if (unit === "W" || !unit) return n;
  if (unit === "mW") return n / 1000;
  if (unit === "kW") return n * 1000;
  if (unit === "dBm") return Math.pow(10, n / 10) / 1000;
  return null;
}

export function toKg(value: string | number | null, unit: string | null): number | null {
  const n = typeof value === "number" ? value : value === null ? null : parseNumber(value);
  if (n === null) return null;
  if (unit === "kg" || !unit) return n;
  if (unit === "g") return n / 1000;
  return null;
}

export function toMHz(n: number, unit: string | null): number | null {
  if (unit === "MHz" || !unit) return n;
  if (unit === "GHz") return n * 1000;
  if (unit === "kHz") return n / 1000;
  if (unit === "Hz") return n / 1e6;
  return null;
}

/** Bir ekipmanın frekans aralığı (MHz): "Frekans aralığı" veya "Frekans min/maks" satırlarından */
export function freqRangeMHz(specs: Spec[]): [number, number] | null {
  const byKey = (k: string) => specs.find((s) => s.key_normalized === k || normalizeKey(s.key) === k);
  const r = byKey("frekans aralığı");
  if (r) {
    const m = r.value_text.match(FREQ_RE);
    if (m) {
      const a = toMHz(Number(m[1].replace(",", ".")), r.unit);
      const b = toMHz(Number(m[3].replace(",", ".")), r.unit);
      if (a !== null && b !== null) return [Math.min(a, b), Math.max(a, b)];
    }
  }
  const mn = byKey("frekans min"), mx = byKey("frekans maks");
  const a = mn ? toMHz(parseNumber(mn.value_text) ?? NaN, mn.unit) : null;
  const b = mx ? toMHz(parseNumber(mx.value_text) ?? NaN, mx.unit) : null;
  if (a !== null && b !== null && !Number.isNaN(a) && !Number.isNaN(b)) return [a, b];
  return null;
}

export function specDisplay(s: Pick<Spec, "value_text" | "unit">) {
  return `${s.value_text}${s.unit ? " " + s.unit : ""}`;
}

export function fmtNumber(n: number, digits = 3) {
  return n.toLocaleString("tr-TR", { maximumFractionDigits: digits });
}
