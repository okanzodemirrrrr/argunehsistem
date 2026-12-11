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
  if (n < 0) return "geçmiş";
  if (n === 0) return "bugün";
  return `${n} gün kaldı`;
}
