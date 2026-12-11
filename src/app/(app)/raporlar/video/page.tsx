"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowLeft, Plus, Trash2, ExternalLink, ScrollText, AlertTriangle } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, Field, Input, PageHeader, Select, Spinner, Textarea } from "@/components/ui";
import { useDeadlines } from "@/components/report/Deadlines";
import { daysLabel, daysLeft, deadlineText } from "@/lib/dates";
import type { VideoCheck, VideoInfo, VideoScene } from "@/lib/types";

const MAX_S = 15 * 60;
const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** Şartname 6.1.3 puanlama bölümleri */
const SECTIONS: { key: VideoScene["section"]; label: string; pct: number; desc: string; color: string }[] = [
  { key: "ozet", label: "Sistem Özeti", pct: 20, color: "bg-ink-muted",
    desc: "Alt sistemler, temel işlevler, frekans kapsaması, boyut/ağırlık, görseller. Detaylı teknik açıklamadan kaçının." },
  { key: "gelistirme", label: "Geliştirme Süreci ve Testleri", pct: 40, color: "bg-info",
    desc: "Detaylı tasarım; DKB ve YKB'lerin nicelik/niteliği; geliştirme testleri örneklerle; işlevler arayüz üzerinden; performans analizleri; mekanik ve güç tasarımı; prototipe giden süreç; testler veri ve grafiklerle." },
  { key: "sistem_test", label: "Sistem Seviyesi Testler", pct: 40, color: "bg-accent",
    desc: "Her görev için ölçeklendirilmiş senaryoda test; sistemin yarışmaya hazır olduğu test verileriyle gösterilir." },
];
const MAIN_HEADINGS = ["Sistem", "Donanım", "Yazılım", "Mekanik"];
const KYS_STATUSES = ["Gönderilmedi", "Gönderildi"];

export default function VideoPage() {
  const sb = supabaseBrowser();
  const { profiles, nameOf } = useApp();
  const { rows: deadlines } = useDeadlines();
  const [info, setInfo] = useState<VideoInfo | null>(null);
  const [scenes, setScenes] = useState<VideoScene[]>([]);
  const [checks, setChecks] = useState<VideoCheck[]>([]);
  const [newItem, setNewItem] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    (async () => {
      const [a, b, c] = await Promise.all([
        sb.from("video_info").select("*").eq("id", 1).maybeSingle(),
        sb.from("video_scenes").select("*").order("sort_order"),
        sb.from("video_checklist").select("*").order("sort_order"),
      ]);
      setInfo((a.data as VideoInfo) ?? null);
      setScenes((b.data as VideoScene[]) ?? []);
      setChecks((c.data as VideoCheck[]) ?? []);
      setLoaded(true);
    })();
  }, [sb]);

  async function saveInfo(patch: Partial<VideoInfo>) {
    setInfo((x) => (x ? { ...x, ...patch } : x));
    const { data } = await sb.from("video_info").update(patch).eq("id", 1).select().single();
    if (data) setInfo(data as VideoInfo);
  }
  const saveScene = (id: string, patch: Partial<VideoScene>) => sb.from("video_scenes").update(patch).eq("id", id);
  const editScene = (id: string, patch: Partial<VideoScene>) => setScenes((x) => x.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  async function addScene() {
    const n = scenes.length ? Math.max(...scenes.map((s) => s.scene_no)) + 1 : 1;
    const { data } = await sb.from("video_scenes").insert({ scene_no: n, sort_order: n, section: scenes.at(-1)?.section ?? "ozet" }).select().single();
    if (data) setScenes((x) => [...x, data as VideoScene]);
  }
  async function delScene(id: string) {
    if (!confirm("Sahne silinsin mi?")) return;
    await sb.from("video_scenes").delete().eq("id", id);
    setScenes((x) => x.filter((s) => s.id !== id));
  }
  async function toggle(c: VideoCheck) {
    setChecks((x) => x.map((y) => (y.id === c.id ? { ...y, done: !c.done } : y)));
    await sb.from("video_checklist").update({ done: !c.done }).eq("id", c.id);
  }
  async function addCheck() {
    if (!newItem.trim()) return;
    const { data } = await sb.from("video_checklist").insert({ item: newItem.trim(), sort_order: checks.length + 1 }).select().single();
    if (data) setChecks((x) => [...x, data as VideoCheck]);
    setNewItem("");
  }
  async function delCheck(id: string) {
    await sb.from("video_checklist").delete().eq("id", id);
    setChecks((x) => x.filter((c) => c.id !== id));
  }

  if (!loaded || !deadlines) return <div className="flex justify-center p-10"><Spinner /></div>;
  const total = scenes.reduce((n, s) => n + (s.duration_s ?? 0), 0);
  const due = deadlines.find((d) => d.kind === "video_due" && d.date);
  const left = daysLeft(due?.date ?? null);
  const bySection = SECTIONS.map((sec) => ({ ...sec, secs: scenes.filter((s) => s.section === sec.key).reduce((n, s) => n + (s.duration_s ?? 0), 0) }));

  return (
    <div>
      <Link href="/raporlar" className="mb-2 inline-flex items-center gap-1 text-sm text-ink-muted hover:text-ink"><ArrowLeft size={14} /> Raporlar</Link>
      <PageHeader title="Sistem Tanımlama Videosu" subtitle={due ? `Son teslim: ${deadlineText(due)} · ${daysLabel(left)}` : "Takvimde video teslim tarihi yok"} />

      {/* Şartname 6.1.3 kuralları */}
      <Card className="border-l-4 border-l-accent p-4" data-testid="video-rules">
        <h2 className="mb-2 flex items-center gap-2 font-semibold"><ScrollText size={17} className="text-accent" /> Kurallar (şartname 6.1.3)</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
          <li>Video <b>15 dakikayı geçmemeli</b>. Çözünürlük <b>en az 720p</b>.</li>
          <li>Takımın kendi YouTube kanalına yüklenir, link <b>KYS</b>&apos;den gönderilir; herkese açık olması zorunlu değil ama <b>link üzerinden erişilemeyen video değerlendirilmez</b>.</li>
          <li>Videodaki sistem ile yarışma alanına getirilen sistem <b>birebir aynı</b> olmalı (şartnamede belirtilen değişiklikler hariç).</li>
          <li>Gerekirse hakem heyeti çevrim içi sunum isteyebilir.</li>
        </ul>
        <div className="mt-3 rounded-md bg-surface-2 p-3 text-sm">
          <div className="mb-1.5 font-medium text-ink">Zorunlu ana başlıklar</div>
          <div className="flex flex-wrap gap-1.5">
            {MAIN_HEADINGS.map((h) => <span key={h} className="rounded bg-canvas px-2 py-0.5 text-xs font-medium text-accent">{h}</span>)}
          </div>
          <p className="mt-2 text-ink-muted">Video mühendislik hesapları/analizlerini içermeli ve tüm EH işlevlerinin hazır olduğunu göstermeli.</p>
        </div>
      </Card>

      {/* Puanlama bölümleri */}
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {SECTIONS.map((s) => (
          <Card key={s.key} className="p-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="flex items-center gap-2 font-medium"><span className={clsx("h-2.5 w-2.5 rounded-full", s.color)} />{s.label}</h3>
              <span className="text-lg font-semibold text-ink">%{s.pct}</span>
            </div>
            <p className="mt-1 text-sm text-ink-muted">{s.desc}</p>
          </Card>
        ))}
      </div>

      {/* Sahne planı */}
      <Card className="mt-4 overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="font-semibold">Sahne planı</h2>
          <span className={clsx("rounded px-2 py-0.5 text-sm tabular-nums", total > MAX_S ? "bg-err/10 font-semibold text-err" : "text-ink-muted")} data-testid="video-total">
            {total > MAX_S && <AlertTriangle size={14} className="mr-1 inline" />}
            Toplam {fmtDur(total)} / 15:00{total > MAX_S ? ` — ${fmtDur(total - MAX_S)} fazla, video 15 dakikayı geçemez` : ""}
          </span>
        </div>

        {/* Süre dağılımı (öneri) */}
        <div className="border-b border-line px-4 py-3" data-testid="video-distribution">
          <div className="mb-1.5 text-xs font-medium text-ink-muted">Süre dağılımı <span className="font-normal">(puan ağırlığıyla karşılaştırma, sadece öneri)</span></div>
          <div className="flex h-3 overflow-hidden rounded-full bg-surface-2">
            {bySection.map((s) => total > 0 && <div key={s.key} className={s.color} style={{ width: `${(s.secs / total) * 100}%` }} title={s.label} />)}
          </div>
          <div className="mt-2 grid gap-1 text-xs sm:grid-cols-3">
            {bySection.map((s) => {
              const pct = total ? Math.round((s.secs / total) * 100) : 0;
              const diff = pct - s.pct;
              return (
                <div key={s.key} className="flex items-center gap-1.5">
                  <span className={clsx("h-2 w-2 rounded-full", s.color)} />
                  <span className="text-ink">{s.label}:</span>
                  <span className="tabular-nums">{fmtDur(s.secs)} (%{pct})</span>
                  <span className={clsx("tabular-nums", Math.abs(diff) > 10 ? "text-warn" : "text-ink-muted")}>öneri %{s.pct}{Math.abs(diff) > 10 ? (diff > 0 ? " ↓" : " ↑") : ""}</span>
                </div>
              );
            })}
          </div>
        </div>

        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-xs text-ink-muted">
            <tr><th className="px-3 py-2 font-medium">No</th><th className="px-2 font-medium">Süre (sn)</th><th className="px-2 font-medium">Bölüm</th><th className="px-2 font-medium">Ne gösterilir</th><th className="px-2 font-medium">Ne anlatılır</th><th className="px-2 font-medium">Sorumlu</th><th /></tr>
          </thead>
          <tbody className="divide-y divide-line align-top">
            {scenes.map((s) => (
              <tr key={s.id} data-testid="scene-row">
                <td className="w-16 px-3 py-1.5"><Input className="h-8" inputMode="numeric" aria-label="Sahne no" value={s.scene_no} onChange={(e) => editScene(s.id, { scene_no: Number(e.target.value.replace(/\D/g, "")) || 0 })} onBlur={() => saveScene(s.id, { scene_no: s.scene_no })} /></td>
                <td className="w-24 px-2 py-1.5"><Input className="h-8" inputMode="numeric" aria-label="Süre (sn)" value={s.duration_s ?? ""} onChange={(e) => editScene(s.id, { duration_s: e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")) : null })} onBlur={() => saveScene(s.id, { duration_s: s.duration_s })} /></td>
                <td className="w-44 px-2 py-1.5">
                  <Select className="h-8" aria-label="Bölüm" value={s.section} onChange={(e) => { const v = e.target.value as VideoScene["section"]; editScene(s.id, { section: v }); saveScene(s.id, { section: v }); }}>
                    {SECTIONS.map((x) => <option key={x.key} value={x.key}>{x.label} (%{x.pct})</option>)}
                  </Select>
                </td>
                <td className="min-w-56 px-2 py-1.5"><Textarea className="min-h-16" aria-label="Ekranda görünen" value={s.shows} onChange={(e) => editScene(s.id, { shows: e.target.value })} onBlur={() => saveScene(s.id, { shows: s.shows })} /></td>
                <td className="min-w-56 px-2 py-1.5"><Textarea className="min-h-16" aria-label="Anlatım" value={s.narration} onChange={(e) => editScene(s.id, { narration: e.target.value })} onBlur={() => saveScene(s.id, { narration: s.narration })} /></td>
                <td className="w-40 px-2 py-1.5">
                  <Select className="h-8" aria-label="Sorumlu" value={s.responsible_id ?? ""} onChange={(e) => { editScene(s.id, { responsible_id: e.target.value || null }); saveScene(s.id, { responsible_id: e.target.value || null }); }}>
                    <option value="">—</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                  </Select>
                </td>
                <td className="px-2 py-1.5"><button onClick={() => delScene(s.id)} className="rounded p-1 text-ink-muted hover:text-err" aria-label="Sahneyi sil"><Trash2 size={15} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="p-3"><Button size="sm" variant="secondary" onClick={addScene}><Plus size={14} /> Sahne ekle</Button></div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.4fr]">
        {/* Teslim bilgileri */}
        {info ? (
          <Card className="space-y-3 p-4">
            <h2 className="font-semibold">Teslim bilgileri</h2>
            <Field label="YouTube linki">
              <div className="flex gap-1.5">
                <Input defaultValue={info.youtube_url ?? ""} placeholder="https://youtu.be/…" onBlur={(e) => { if ((info.youtube_url ?? "") !== e.target.value.trim()) saveInfo({ youtube_url: e.target.value.trim() || null }); }} />
                {info.youtube_url && /^https:\/\//.test(info.youtube_url) && <a href={info.youtube_url} target="_blank" rel="noreferrer" className="flex items-center px-2 text-ink-muted" aria-label="Videoyu aç"><ExternalLink size={16} /></a>}
              </div>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="KYS gönderim durumu">
                <Select value={info.kys_status ?? "Gönderilmedi"} onChange={(e) => saveInfo({ kys_status: e.target.value, kys_sent_at: e.target.value === "Gönderildi" ? (info.kys_sent_at ?? new Date().toISOString().slice(0, 10)) : null })}>
                  {KYS_STATUSES.map((k) => <option key={k}>{k}</option>)}
                </Select>
              </Field>
              <Field label="Gönderim tarihi"><Input type="date" value={info.kys_sent_at ?? ""} onChange={(e) => saveInfo({ kys_sent_at: e.target.value || null })} disabled={info.kys_status !== "Gönderildi"} /></Field>
            </div>
            <Field label="Amaç / notlar"><Textarea className="min-h-24" defaultValue={info.purpose} onBlur={(e) => { if (e.target.value !== info.purpose) saveInfo({ purpose: e.target.value }); }} /></Field>
            <p className="text-xs text-ink-muted">Dosya formatı ve boyut sınırı şartnamede belirtilmemiş: <span className="text-warn">şartnameden / KYS duyurularından doğrula</span>.</p>
            {info.updated_by && <p className="text-xs text-ink-muted">Son düzenleyen: {nameOf(info.updated_by)}</p>}
          </Card>
        ) : <Card className="p-4 text-sm text-ink-muted">Video bilgileri yüklenemedi (veritabanı güncellemesi çalıştırıldı mı?).</Card>}

        {/* Kontrol listesi */}
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Kontrol listesi <span className="text-sm font-normal text-ink-muted">({checks.filter((c) => c.done).length}/{checks.length})</span></h2>
          <ul className="space-y-1">
            {checks.map((c) => (
              <li key={c.id} className="group flex items-center gap-2 text-sm">
                <input type="checkbox" checked={c.done} onChange={() => toggle(c)} className="h-4 w-4 shrink-0 accent-accent" aria-label={c.item} />
                <span className={clsx(c.done && "text-ink-muted line-through")}>{c.item}</span>
                <button onClick={() => delCheck(c.id)} className="ml-auto hidden text-ink-muted hover:text-err group-hover:block" aria-label="Maddeyi sil"><Trash2 size={13} /></button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <Input className="h-8" aria-label="Yeni madde" placeholder="Yeni madde" value={newItem} onChange={(e) => setNewItem(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCheck()} />
            <Button size="sm" variant="secondary" onClick={addCheck} aria-label="Madde ekle"><Plus size={14} /></Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
