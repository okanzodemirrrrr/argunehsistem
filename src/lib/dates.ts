import type { Deadline, DeadlineKind } from "./types";

/** Takvim yardımcıları (yerel saatle gün farkı) */
export function daysLeft(date: string | null): number | null {
  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const target = new Date(y, m - 1, d).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target - today) / 86400000);
}

export function fmtDate(date: string | null) {
  if (!date) return "—";
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("tr-TR", { day: "2-digit", month: "long", year: "numeric" });
}

export function daysLabel(n: number | null) {
  if (n === null) return "tarih yok";
  if (n < 0) return "Geçti";
  if (n === 0) return "bugün";
  return `${n} gün kaldı`;
}


export const DEADLINE_KINDS: Record<DeadlineKind, string> = {
  basvuru: "Başvuru",
  tyf_due: "TYF teslim",
  tyf_result: "TYF sonuç",
  ktr_due: "KTR teslim",
  ktr_result: "KTR sonuç",
  video_due: "Video teslim",
  finalist: "Finalist açıklama",
  yarisma: "Yarışma",
  teknofest: "TEKNOFEST",
  diger: "Diğer",
};

/** Bir satırın "bitiş" günü (aralıklarda son gün) */
export const endOf = (d: Pick<Deadline, "date" | "date_end">) => d.date_end ?? d.date;

/** Gösterim: serbest metin varsa o, yoksa tarih (aralık) + saat */
export function deadlineText(d: Pick<Deadline, "date" | "date_end" | "date_text" | "time_text">) {
  if (d.date_text) return d.date_text;
  const base = `${fmtDate(d.date)}${d.date_end ? ` – ${fmtDate(d.date_end)}` : ""}`;
  return d.time_text ? `${base}, ${d.time_text}` : base;
}

/** Takvimi tarihe göre sıralar (tarihsizler sonda, eşitlikte sort_order) */
export function sortDeadlines<T extends Pick<Deadline, "date" | "sort_order">>(rows: T[]) {
  return [...rows].sort((a, b) => {
    if (a.date && b.date && a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (!a.date !== !b.date) return a.date ? -1 : 1;
    return a.sort_order - b.sort_order;
  });
}

/** Bugünden itibaren ilk yaklaşan (veya devam eden) satır */
export function nextDeadline<T extends Pick<Deadline, "id" | "date" | "date_end" | "sort_order">>(rows: T[]) {
  return sortDeadlines(rows).find((d) => { const n = daysLeft(endOf(d)); return n !== null && n >= 0; }) ?? null;
}

/** Teslim kartları: varsayılan sıra TYF → KTR → Video; asıl sıra takvimdeki teslim tarihine göre */
export type DocKey = "TYF" | "KTR" | "Video";
export const DOC_KIND: Record<DocKey, DeadlineKind> = { TYF: "tyf_due", KTR: "ktr_due", Video: "video_due" };
export const DEFAULT_ORDER: DocKey[] = ["TYF", "KTR", "Video"];

export function orderDocs(deadlines: Pick<Deadline, "kind" | "date">[]): DocKey[] {
  const dateOf = (k: DocKey) => deadlines.filter((d) => d.kind === DOC_KIND[k] && d.date).map((d) => d.date!).sort()[0] ?? null;
  return [...DEFAULT_ORDER].sort((a, b) => {
    const da = dateOf(a), db = dateOf(b);
    if (da && db && da !== db) return da < db ? -1 : 1;
    if (!da !== !db) return da ? -1 : 1;
    return DEFAULT_ORDER.indexOf(a) - DEFAULT_ORDER.indexOf(b);
  });
}

