"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowLeft, Plus, Trash2, ExternalLink } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, Field, Input, PageHeader, Select, Spinner, Textarea } from "@/components/ui";
import { useDeadlines } from "@/components/report/Deadlines";
import { daysLabel, daysLeft, fmtDate } from "@/lib/dates";
import type { VideoCheck, VideoInfo, VideoScene } from "@/lib/types";

const MAX_S = 15 * 60;
const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function VideoPage() {
  const sb = supabaseBrowser();
  const { profiles, nameOf } = useApp();
  const deadlines = useDeadlines();
  const [info, setInfo] = useState<VideoInfo | null>(null);
  const [scenes, setScenes] = useState<VideoScene[]>([]);
  const [checks, setChecks] = useState<VideoCheck[]>([]);
  const [newItem, setNewItem] = useState("");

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
    })();
  }, [sb]);

  async function saveInfo(patch: Partial<VideoInfo>) {
    const { data } = await sb.from("video_info").update(patch).eq("id", 1).select().single();
    if (data) setInfo(data as VideoInfo);
  }
  async function saveScene(id: string, patch: Partial<VideoScene>) {
    await sb.from("video_scenes").update(patch).eq("id", id);
  }
  const editScene = (id: string, patch: Partial<VideoScene>) => setScenes((x) => x.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  async function addScene() {
    const n = scenes.length ? Math.max(...scenes.map((s) => s.scene_no)) + 1 : 1;
    const { data } = await sb.from("video_scenes").insert({ scene_no: n, sort_order: n }).select().single();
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

  if (!info || !deadlines) return <div className="flex justify-center p-10"><Spinner /></div>;
  const total = scenes.reduce((n, s) => n + (s.duration_s ?? 0), 0);
  const due = deadlines.find((d) => d.key === "video_due");
  const left = daysLeft(due?.date ?? null);

  const verify = <span className="text-xs text-amber-700">şartnameden doğrula</span>;
  const infoField = (label: string, k: keyof VideoInfo, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input defaultValue={(info[k] as string | null) ?? ""} placeholder="—" onBlur={(e) => { if ((info[k] ?? "") !== e.target.value) saveInfo({ [k]: e.target.value || null }); }} />
      {!info[k] && verify}
    </Field>
  );

  return (
    <div>
      <Link href="/raporlar" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft size={14} /> Raporlar</Link>
      <PageHeader title="Sistem Tanımlama Videosu" subtitle={due?.date ? `Son teslim: ${fmtDate(due.date)}${due.time_text ? ", " + due.time_text : ""} · ${daysLabel(left)}` : undefined} />

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Amaç</h2>
          <Textarea className="min-h-28" defaultValue={info.purpose} onBlur={(e) => { if (e.target.value !== info.purpose) saveInfo({ purpose: e.target.value }); }} />
          {info.notes && <p className="mt-2 text-xs text-slate-500">{info.notes}</p>}
        </Card>
        <Card className="space-y-3 p-4">
          <h2 className="font-semibold">Teslim bilgileri</h2>
          {infoField("Süre", "max_duration")}
          {infoField("Minimum kalite", "min_quality")}
          {infoField("Dosya formatı", "file_format")}
          {infoField("Maksimum boyut", "max_size")}
          <Field label="Gönderim"><Textarea className="min-h-20" defaultValue={info.submission ?? ""} onBlur={(e) => saveInfo({ submission: e.target.value || null })} /></Field>
          <Field label="YouTube linki">
            <div className="flex gap-1.5">
              <Input defaultValue={info.youtube_url ?? ""} placeholder="https://youtu.be/…" onBlur={(e) => saveInfo({ youtube_url: e.target.value.trim() || null })} />
              {info.youtube_url && /^https:\/\//.test(info.youtube_url) && <a href={info.youtube_url} target="_blank" rel="noreferrer" className="flex items-center px-2 text-slate-500"><ExternalLink size={16} /></a>}
            </div>
          </Field>
          {info.updated_by && <p className="text-xs text-slate-400">Son düzenleyen: {nameOf(info.updated_by)}</p>}
        </Card>
      </div>

      <Card className="mt-4 overflow-x-auto">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h2 className="font-semibold">Sahne planı</h2>
          <span className={clsx("text-sm tabular-nums", total > MAX_S ? "font-semibold text-red-600" : "text-slate-600")} data-testid="video-total">
            Toplam {fmtDur(total)} / 15:00{total > MAX_S ? " — süre aşıldı" : ""}
          </span>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr><th className="px-3 py-2 font-medium">No</th><th className="px-2 font-medium">Süre (sn)</th><th className="px-2 font-medium">Ne gösterilir</th><th className="px-2 font-medium">Ne anlatılır</th><th className="px-2 font-medium">Sorumlu</th><th /></tr>
          </thead>
          <tbody className="divide-y divide-slate-100 align-top">
            {scenes.map((s) => (
              <tr key={s.id}>
                <td className="w-16 px-3 py-1.5"><Input className="h-8" inputMode="numeric" value={s.scene_no} onChange={(e) => editScene(s.id, { scene_no: Number(e.target.value.replace(/\D/g, "")) || 0 })} onBlur={() => saveScene(s.id, { scene_no: s.scene_no })} /></td>
                <td className="w-24 px-2 py-1.5"><Input className="h-8" inputMode="numeric" value={s.duration_s ?? ""} onChange={(e) => editScene(s.id, { duration_s: e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")) : null })} onBlur={() => saveScene(s.id, { duration_s: s.duration_s })} /></td>
                <td className="min-w-56 px-2 py-1.5"><Textarea className="min-h-16" value={s.shows} onChange={(e) => editScene(s.id, { shows: e.target.value })} onBlur={() => saveScene(s.id, { shows: s.shows })} /></td>
                <td className="min-w-56 px-2 py-1.5"><Textarea className="min-h-16" value={s.narration} onChange={(e) => editScene(s.id, { narration: e.target.value })} onBlur={() => saveScene(s.id, { narration: s.narration })} /></td>
                <td className="w-40 px-2 py-1.5">
                  <Select className="h-8" value={s.responsible_id ?? ""} onChange={(e) => { editScene(s.id, { responsible_id: e.target.value || null }); saveScene(s.id, { responsible_id: e.target.value || null }); }}>
                    <option value="">—</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                  </Select>
                </td>
                <td className="px-2 py-1.5"><button onClick={() => delScene(s.id)} className="rounded p-1 text-slate-400 hover:text-red-600" aria-label="Sahneyi sil"><Trash2 size={15} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="p-3"><Button size="sm" variant="secondary" onClick={addScene}><Plus size={14} /> Sahne ekle</Button></div>
        <p className="px-4 pb-3 text-xs text-slate-500">Başlangıç planı şartnamedeki puan dağılımına göre (Sistem Özeti %20, Geliştirme Süreci ve Testleri %40, Sistem Seviyesi Testler %40); süreler öneridir.</p>
      </Card>

      <Card className="mt-4 p-4">
        <h2 className="mb-2 font-semibold">Çekim kontrol listesi <span className="text-sm font-normal text-slate-500">({checks.filter((c) => c.done).length}/{checks.length})</span></h2>
        <ul className="space-y-1">
          {checks.map((c) => (
            <li key={c.id} className="group flex items-center gap-2 text-sm">
              <input type="checkbox" checked={c.done} onChange={() => toggle(c)} className="h-4 w-4 accent-teal-700" />
              <span className={clsx(c.done && "text-slate-400 line-through")}>{c.item}</span>
              <button onClick={() => delCheck(c.id)} className="ml-auto hidden text-slate-400 hover:text-red-600 group-hover:block" aria-label="Maddeyi sil"><Trash2 size={13} /></button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex gap-2">
          <Input className="h-8" placeholder="Yeni madde" value={newItem} onChange={(e) => setNewItem(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCheck()} />
          <Button size="sm" variant="secondary" onClick={addCheck}><Plus size={14} /></Button>
        </div>
      </Card>
    </div>
  );
}
