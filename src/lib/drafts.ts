/** Rapor Taslakları: tipler, sabitler, düz metin ve basit satır farkı. */
export const DRAFT_TARGETS = ["KTR", "TYF", "Video", "Genel"] as const;
export const DRAFT_STATUSES = ["Taslak", "Paylaşıma hazır", "İncelendi"] as const;
export type DraftTarget = (typeof DRAFT_TARGETS)[number];
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export type Draft = {
  id: string;
  owner_id: string | null;
  title: string;
  report_target: DraftTarget;
  section_ref: string | null;
  content_html: string;
  status: DraftStatus;
  word_count: number;
  version: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  updated_by: string | null;
};
export type DraftVersion = { id: string; draft_id: string; version: number; title: string; content_html: string; saved_by: string | null; saved_at: string; note: string | null };
export type DraftComment = { id: string; draft_id: string; author_id: string | null; body: string; created_at: string };

/** Liste sorguları: içerik arama için content_html de gelir (küçük ekip) */
export const DRAFT_LIST_COLUMNS = "id,owner_id,title,report_target,section_ref,content_html,status,word_count,version,archived_at,created_at,updated_at,updated_by";

export const TARGET_STYLE: Record<DraftTarget, string> = {
  KTR: "bg-accent/10 text-accent ring-accent/35",
  TYF: "bg-info/10 text-info ring-info/35",
  Video: "bg-ember/15 text-accent-hover ring-ember/40",
  Genel: "bg-chip text-chip-ink ring-line-strong",
};
export const STATUS_STYLE: Record<DraftStatus, string> = {
  "Taslak": "bg-surface-2 text-ink-muted ring-line-strong",
  "Paylaşıma hazır": "bg-warn/10 text-warn ring-warn/35",
  "İncelendi": "bg-ok/10 text-ok ring-ok/35",
};

export function canEditDraft(d: Pick<Draft, "owner_id">, me: { id: string; role: string }) {
  return me.role === "admin" || d.owner_id === me.id;
}

/** HTML -> okunur düz metin (paragraf/başlık/liste satırları korunur) */
export function htmlToText(html: string): string {
  if (!html) return "";
  if (typeof window === "undefined") return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("br").forEach((b) => b.replaceWith("\n"));
  doc.querySelectorAll("li").forEach((li) => li.prepend("• "));
  doc.querySelectorAll("td,th").forEach((c) => c.append("\t"));
  const blocks = "p,h1,h2,h3,h4,li,blockquote,pre,tr";
  doc.querySelectorAll(blocks).forEach((b) => b.append("\n"));
  return (doc.body.textContent ?? "").replace(/\t\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function wordCount(html: string) {
  const t = htmlToText(html).trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Satır bazlı fark (LCS). Kısa metinler için yeterli. */
export type DiffLine = { type: "same" | "add" | "del"; text: string };
export function lineDiff(a: string, b: string): DiffLine[] {
  const x = a.split("\n"), y = b.split("\n");
  const n = x.length, m = y.length;
  if (n * m > 400_000) return [...x.map((t) => ({ type: "del" as const, text: t })), ...y.map((t) => ({ type: "add" as const, text: t }))];
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push({ type: "same", text: x[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ type: "del", text: x[i++] });
    else out.push({ type: "add", text: y[j++] });
  }
  while (i < n) out.push({ type: "del", text: x[i++] });
  while (j < m) out.push({ type: "add", text: y[j++] });
  return out;
}

export const isMissingTable = (code?: string) => code === "PGRST205" || code === "42P01";
