/**
 * Tahmini sayfa sayısı (A4, 11pt, tek sütun, ~1.15 satır aralığı varsayımı).
 * Kesin değer için "PDF oluştur" gerçek sayfa sayısını pdf-lib ile ölçer.
 */
export const WORDS_PER_PAGE = 450;
export const PAGES_PER_IMAGE = 0.35;
export const PAGES_PER_TABLE_ROW = 0.035;
export const PAGES_PER_CODE_LINE = 0.02;

export function estimatePages(html: string): number {
  if (!html) return 0;
  const text = html
    .replace(/<pre[\s\S]*?<\/pre>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ");
  const words = text.split(/\s+/).filter(Boolean).length;
  const images = (html.match(/<img\b/gi) || []).length;
  const rows = (html.match(/<tr\b/gi) || []).length;
  const codeLines = (html.match(/<pre[\s\S]*?<\/pre>/gi) || [])
    .reduce((n, b) => n + b.split(/\n/).length, 0);
  const headings = (html.match(/<h[1-3]\b/gi) || []).length;
  const pages =
    words / WORDS_PER_PAGE +
    images * PAGES_PER_IMAGE +
    rows * PAGES_PER_TABLE_ROW +
    codeLines * PAGES_PER_CODE_LINE +
    headings * 0.03;
  return Math.round(pages * 100) / 100;
}

/** Alt bölümü olan başlıklar (1, 2 …) tamamlanma hesabına girmez */
export function leafSections<T extends { number: string }>(secs: T[]) {
  return secs.filter((s) => !secs.some((o) => o !== s && o.number.startsWith(s.number + ".")));
}

/** KTR resmî şablonundaki bölüm numaraları (supabase/migrations/002_v2.sql ile aynı) */
export const KTR_TEMPLATE = [
  "1", "1.1", "1.2", "2", "2.1", "2.2", "3", "3.1", "3.2", "3.3",
  "4", "4.1", "4.2", "4.3", "4.4", "4.5", "5", "5.1", "5.2", "5.3", "5.4",
  "6", "6.1", "6.2", "6.3", "7",
];

type SecLike = { id: string; number: string; status: string; sort_order?: number | null };

/**
 * Bir raporun bölüm ilerlemesi: TEK KAYNAK (Panel, Raporlar kartı ve rapor editörü bunu kullanır).
 * - Sayılan bölümler: alt bölümü olmayan bölümler (başlıklar 1, 2 … hariç).
 * - KTR'de şablonda olmayan numaralar ve aynı numaranın tekrarları "yetim" sayılır: sayıma girmez, listelenir, silinmez.
 */
export function sectionProgress<T extends SecLike>(secs: T[], reportCode?: string | null) {
  const sorted = [...secs].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const seen = new Set<string>();
  const valid: T[] = [];
  const orphans: T[] = [];
  for (const s of sorted) {
    const n = s.number.trim();
    if ((reportCode === "KTR" && !KTR_TEMPLATE.includes(n)) || seen.has(n)) orphans.push(s);
    else { seen.add(n); valid.push(s); }
  }
  const counted = leafSections(valid);
  const done = counted.filter((s) => s.status === "Tamamlandı").length;
  const total = counted.length;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0, counted, orphans };
}
