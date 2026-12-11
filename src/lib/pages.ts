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
