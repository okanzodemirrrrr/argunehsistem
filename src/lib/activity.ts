/** Üye Hareketleri: biçimlendirme ve etiketler (istemci + sunucu, saf fonksiyonlar). */

export const TZ = "Europe/Istanbul";

/**
 * Süre gösterimi (tüm admin ekranlarında tek kaynak):
 * 0/boş → "—", 1 dk'dan az → "1 dk'dan az", 60 dk'dan az → "45 dk", tam saat → "2 sa", diğer → "1 sa 20 dk"
 */
export function formatDuration(seconds: number | null | undefined): string {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s === 0) return "—";
  if (s < 60) return "1 dk'dan az";
  const totalMin = Math.floor(s / 60);
  if (totalMin < 60) return `${totalMin} dk`;
  const h = Math.floor(totalMin / 60), m = totalMin % 60;
  return m === 0 ? `${h} sa` : `${h} sa ${m} dk`;
}

const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
function parts(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: p.hour === "24" ? "00" : p.hour, mi: p.minute, s: p.second, wd: p.weekday as string };
}
/** "12 Ara 2026, 14:35" (İstanbul saati) */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const p = parts(new Date(iso));
  return `${p.d} ${MONTHS[p.mo - 1]} ${p.y}, ${p.h}:${p.mi}`;
}
export function formatTime(iso: string, withSeconds = false) {
  const p = parts(new Date(iso));
  return withSeconds ? `${p.h}:${p.mi}:${p.s}` : `${p.h}:${p.mi}`;
}
export const formatDay = (ymd: string) => { const [y, m, d] = ymd.split("-").map(Number); return `${d} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ""}`; };
/** İstanbul'a göre YYYY-MM-DD */
export function istanbulDate(d: Date = new Date()): string {
  const p = parts(d);
  return `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}
export const istanbulHour = (iso: string) => Number(parts(new Date(iso)).h);
const WD: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
export const istanbulWeekday = (iso: string) => WD[parts(new Date(iso)).wd] ?? 0;
export const WEEKDAYS = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
export function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Göreli zaman: "2 saat önce" */
export function relative(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (s < 45) return "az önce";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} dakika önce`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} saat önce`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} gün önce`;
  const mo = Math.round(d / 30);
  return mo < 12 ? `${mo} ay önce` : `${Math.round(mo / 12)} yıl önce`;
}

/** IPv4: son iki oktet maskeli (88.230.xxx.xxx); IPv6: ilk 4 grup kalır */
export function maskIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const v4 = ip.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (v4) return `${v4[1]}.${v4[2]}.xxx.xxx`;
  if (ip.includes(":")) return ip.split(":").slice(0, 4).join(":") + ":xxxx:xxxx:xxxx:xxxx";
  return "xxx";
}

export function deviceFromUA(ua: string): "masaüstü" | "telefon" | "tablet" {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(ua)) return "telefon";
  return "masaüstü";
}
export function browserFromUA(ua: string): string {
  if (/Edg\//.test(ua)) return "Edge";
  if (/OPR\/|Opera/.test(ua)) return "Opera";
  if (/SamsungBrowser/.test(ua)) return "Samsung Internet";
  if (/Firefox\/|FxiOS/.test(ua)) return "Firefox";
  if (/CriOS|Chrome\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "Diğer";
}

export const END_REASONS = ["çıkış yaptı", "zaman aşımı", "sekme kapandı", "oturum süresi doldu"] as const;

export const EVENT_LABELS: Record<string, string> = {
  giris: "Giriş yaptı",
  cikis: "Çıkış",
  giris_basarisiz: "Başarısız giriş denemesi",
  sayfa_goruntuleme: "Sayfa görüntüledi",
  belge_acildi: "Belge açtı",
  belge_indirildi: "Belge indirdi",
  belge_duzenlendi: "Belge düzenledi",
  belge_arsivlendi: "Belge arşivledi",
  belge_silindi: "Belge sildi",
  dosya_yuklendi: "Dosya yükledi",
  link_eklendi: "Kaynak linki ekledi",
  taslak_acildi: "Taslak açtı",
  taslak_indirildi: "Taslağı PDF indirdi",
  taslak_olusturuldu: "Taslak oluşturdu",
  taslak_duzenlendi: "Taslak düzenledi",
  taslak_arsivlendi: "Taslak arşivledi",
  taslak_silindi: "Taslak sildi",
  yorum_yazildi: "Yorum yazdı",
  rapor_bolumu_goruntulendi: "Rapor bölümü görüntüledi",
  rapor_bolumu_duzenlendi: "Rapor bölümü düzenledi",
  tyf_cevabi_duzenlendi: "TYF cevabı düzenledi",
  ekipman_olusturuldu: "Ekipman ekledi",
  ekipman_guncellendi: "Ekipman güncelledi",
  ekipman_silindi: "Ekipman sildi",
  gorev_olusturuldu: "Görev oluşturdu",
  gorev_guncellendi: "Görev güncelledi",
  gorev_tamamlandi: "Görev tamamladı",
  gorev_silindi: "Görev sildi",
  gorev_atandi: "Görev atadı",
  gorev_durumu_degisti: "Görev durumunu değiştirdi",
  sistem_ozeti_goruntulendi: "Sistem Özeti'ni görüntüledi",
  quiz_tamamlandi: "Quiz tamamladı",
};
export const EDIT_EVENTS = Object.keys(EVENT_LABELS).filter((k) => /_(duzenlendi|olusturuldu|guncellendi|silindi|arsivlendi|tamamlandi)$/.test(k) || ["yorum_yazildi", "dosya_yuklendi", "link_eklendi"].includes(k));
export const TARGET_LABELS: Record<string, string> = {
  belge: "Belge", taslak: "Taslak", rapor_bolumu: "Rapor bölümü", tyf: "TYF", ekipman: "Ekipman", gorev: "Görev", ek: "Dosya",
};

export type MemberEvent = {
  id: number; user_id: string | null; session_id: string | null; event_type: string; target_type: string | null; target_id: string | null;
  target_owner_id: string | null; target_title: string | null; route: string | null; metadata: Record<string, unknown>;
  repeat_count: number; created_at: string; last_at: string;
};

/** "Belge: Başlık (sahibi: Ad)" gibi hedef metni; bağlantı değildir */
export function describeTarget(e: Pick<MemberEvent, "event_type" | "target_type" | "target_title" | "target_owner_id" | "route" | "metadata">, nameOf: (id: string | null | undefined) => string): string {
  const m = e.metadata ?? {};
  if (e.event_type === "cikis") return m.neden ? `Neden: ${m.neden}` : "";
  if (e.event_type === "giris") return [m.cihaz, m.tarayici].filter(Boolean).join(", ") + (m.kayitli_oturum ? " · kayıtlı oturumla döndü" : "");
  if (e.event_type === "giris_basarisiz") return m.eslesti ? "E-posta bir üyeyle eşleşti" : "E-posta hiçbir üyeyle eşleşmedi";
  if (e.event_type === "sayfa_goruntuleme") return e.route ?? "";
  if (e.event_type === "quiz_tamamlandi") return m.puan != null ? `Puan: ${m.puan} / ${m.toplam}` : "";
  if (!e.target_type) return e.route ?? "";
  const owner = e.target_owner_id ? ` (sahibi: ${nameOf(e.target_owner_id)})` : "";
  return `${TARGET_LABELS[e.target_type] ?? e.target_type}: ${e.target_title ?? "(adsız)"}${owner}${m.kendi ? " · kendi" : ""}`;
}
