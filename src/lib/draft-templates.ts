/**
 * Taslak şablonları: hedef rapor seçildiğinde editöre yüklenecek iskelet.
 * KTR bölümleri ve TYF soruları veritabanından okunur (admin düzenlemeleri dahil),
 * video bölümleri şartname 6.1.3 puanlamasından gelir.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DraftTarget } from "./drafts";
import type { TyfField } from "./tyf";
import tyfSeed from "@/content/tyf-2026.json";

/** Şartname 6.1.3 video puanlama bölümleri (video sayfası da buradan okur) */
export const VIDEO_SECTIONS = [
  { key: "ozet", label: "Sistem Özeti", pct: 20, color: "bg-ink-muted",
    desc: "Alt sistemler, temel işlevler, frekans kapsaması, boyut/ağırlık, görseller. Detaylı teknik açıklamadan kaçının." },
  { key: "gelistirme", label: "Geliştirme Süreci ve Testleri", pct: 40, color: "bg-info",
    desc: "Detaylı tasarım; DKB ve YKB'lerin nicelik/niteliği; geliştirme testleri örneklerle; işlevler arayüz üzerinden; performans analizleri; mekanik ve güç tasarımı; prototipe giden süreç; testler veri ve grafiklerle." },
  { key: "sistem_test", label: "Sistem Seviyesi Testler", pct: 40, color: "bg-accent",
    desc: "Her görev için ölçeklendirilmiş senaryoda test; sistemin yarışmaya hazır olduğu test verileriyle gösterilir." },
] as const;

const ED_ET_REMINDER = "Seçilen yöntemi alternatiflerle karşılaştır (avantaj/dezavantaj), akış şeması ve arayüz ekran görüntüsü ekle, yapay zekâ kullanılıyorsa anlat.";

/** Şablonun seçilebilir bir parçası: "Bağlı bölüm" listesinde `ref` görünür */
export type TemplatePart = { ref: string; html: string };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const hint = (s: string) => `<blockquote><p><em>${esc(s)}</em></p></blockquote>`;
const EMPTY = "<p></p>";

async function ktrParts(sb: SupabaseClient): Promise<TemplatePart[]> {
  const { data: r } = await sb.from("reports").select("id").eq("code", "KTR").maybeSingle();
  if (!r) return [];
  const { data } = await sb.from("report_sections").select("number,title,guidance,points").eq("report_id", r.id).order("sort_order");
  const rows = (data ?? []) as { number: string; title: string; guidance: string | null; points: number | null }[];
  const one = (s: (typeof rows)[number]) => {
    const sub = s.number.includes(".");
    const pts = s.points ? ` (${s.points} puan)` : "";
    let h = `<${sub ? "h3" : "h2"}>${esc(`${s.number} ${s.title}`)}</${sub ? "h3" : "h2"}>`;
    if (s.guidance) h += hint(`Ne isteniyor${pts}: ${s.guidance}`);
    else if (pts) h += hint(`Bölüm puanı${pts}`);
    if (/^[45]\.\d+$/.test(s.number)) h += hint(`Hatırlatma: ${ED_ET_REMINDER}`);
    return h + EMPTY;
  };
  // Ana bölüm seçilirse alt bölümleri de gelir
  return rows.map((s) => ({
    ref: `${s.number} ${s.title}`,
    html: rows.filter((x) => x.number === s.number || (!s.number.includes(".") && x.number.startsWith(`${s.number}.`))).map(one).join(""),
  }));
}

type TyfQ = { question_no: number; title: string; help: string | null; char_limit: number | null; fields: TyfField[] };

async function tyfParts(sb: SupabaseClient): Promise<TemplatePart[]> {
  const { data, error } = await sb.from("tyf_questions").select("question_no,title,help,char_limit,fields").order("question_no");
  const qs: TyfQ[] = !error && data?.length ? (data as TyfQ[])
    : (tyfSeed.questions as unknown as { no: number; title: string; help: string | null; char_limit: number | null; fields: TyfField[] }[])
        .map((q) => ({ question_no: q.no, title: q.title, help: q.help, char_limit: q.char_limit, fields: q.fields }));
  return qs.map((q) => {
    let h = `<h3>${esc(`Soru ${q.question_no}. ${q.title}`)}</h3>`;
    if (q.help) h += hint(q.help);
    for (const f of q.fields ?? []) {
      if (f.type === "radio" || f.type === "checkbox") {
        if (f.label) h += `<p><strong>${esc(f.label)}</strong></p>`;
        h += `<ul>${f.options.map((o) => `<li><p>${f.type === "radio" ? "○" : "☐"} ${esc(o)}</p></li>`).join("")}</ul>`;
      } else if (f.type === "number") {
        h += `<p><strong>${esc(f.label)}${f.unit ? ` (${esc(f.unit)})` : ""}:</strong> </p>`;
      } else if (f.type === "image") {
        h += hint(`Görsel: ${f.label}${f.optional ? " (isteğe bağlı)" : ""}`);
      } else if (f.type === "text" && !f.internal) {
        const max = f.max ?? (f.primary ? q.char_limit : null);
        if (f.label || max) h += hint(`${f.label ? f.label : "Cevap"}${max ? ` (en fazla ${max} karakter)` : ""}`);
        h += EMPTY;
      }
    }
    return { ref: `Soru ${q.question_no}`, html: h };
  });
}

function videoParts(): TemplatePart[] {
  const table = `<table><tbody><tr><th><p>Sahne</p></th><th><p>Süre (sn)</p></th><th><p>Ekranda görünen</p></th><th><p>Anlatım</p></th></tr>`
    + `<tr><td><p>1</p></td><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table>`;
  return VIDEO_SECTIONS.map((s) => ({
    ref: s.label,
    html: `<h2>${esc(`${s.label} (%${s.pct})`)}</h2>${hint(s.desc)}${table}${EMPTY}`,
  }));
}

export async function templateParts(sb: SupabaseClient, target: DraftTarget): Promise<TemplatePart[]> {
  if (target === "KTR") return ktrParts(sb);
  if (target === "TYF") return tyfParts(sb);
  if (target === "Video") return videoParts();
  return [];
}

/** Seçilen parça (ref) yoksa raporun tamamı */
export function templateHtml(parts: TemplatePart[], ref: string | null): string {
  if (ref) return parts.find((p) => p.ref === ref)?.html ?? "";
  // Tüm KTR'de alt bölümler ana bölümün parçasında zaten var: sadece ana bölümleri birleştir
  const tops = parts.filter((p) => !/^\d+\.\d/.test(p.ref));
  return (tops.length ? tops : parts).map((p) => p.html).join("");
}
