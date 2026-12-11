"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Plus, FileText, ClipboardList, Video, ArrowRight, ArrowDown, Database } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, ErrorText, Field, Input, Modal, PageHeader, Spinner } from "@/components/ui";
import { DeadlinesPanel, useDeadlines } from "@/components/report/Deadlines";
import { DOC_KIND, daysLabel, daysLeft, deadlineText, fmtDate, orderDocs, type DocKey } from "@/lib/dates";
import { sectionProgress } from "@/lib/pages";
import type { Deadline, Report } from "@/lib/types";

type Sec = { id: string; report_id: string; number: string; status: string; sort_order: number; estimated_pages: number; updated_by: string | null; updated_at: string };
type Row = { updated_by: string | null; updated_at: string };

function latest(rows: Row[]) {
  return rows.reduce<Row | null>((a, r) => (!a || r.updated_at > a.updated_at ? r : a), null);
}

export default function Reports() {
  const sb = supabaseBrowser();
  const { rows: deadlines, backup, missing, reload: reloadDeadlines } = useDeadlines();
  const [reports, setReports] = useState<Report[] | null>(null);
  const [secs, setSecs] = useState<Sec[]>([]);
  const [tyf, setTyf] = useState<(Row & { question_no: number; ready: boolean })[]>([]);
  const [tyfTotal, setTyfTotal] = useState(0);
  const [video, setVideo] = useState<(Row & { done: boolean })[]>([]);
  const [videoOther, setVideoOther] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: "", title: "", page_limit: "25", due_date: "" });
  const [error, setError] = useState("");

  const load = async () => {
    const [a, b, c, d, e, f, g] = await Promise.all([
      sb.from("reports").select("*").order("created_at"),
      sb.from("report_sections").select("id,report_id,number,status,sort_order,estimated_pages,updated_by,updated_at"),
      sb.from("tyf_answers").select("question_no,ready,updated_by,updated_at"),
      sb.from("video_checklist").select("done,updated_by,updated_at"),
      sb.from("video_scenes").select("updated_by,updated_at"),
      sb.from("video_info").select("updated_by,updated_at"),
      sb.from("tyf_questions").select("question_no"),
    ]);
    setReports((a.data as Report[]) ?? []);
    setSecs((b.data as Sec[]) ?? []);
    // TYF: "Hazır" işaretli cevaplar / şablondaki soru sayısı (tyf sayfasıyla aynı tanım)
    const qnos = new Set(((g.data as { question_no: number }[]) ?? []).map((x) => x.question_no));
    setTyf(((c.data as (Row & { question_no: number; ready: boolean })[]) ?? []).filter((x) => qnos.has(x.question_no)));
    setTyfTotal(qnos.size);
    setVideo((d.data as (Row & { done: boolean })[]) ?? []);
    setVideoOther([...((e.data as Row[]) ?? []), ...((f.data as Row[]) ?? [])]);
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const { error } = await sb.from("reports").insert({
      code: form.code.trim().toUpperCase(), title: form.title.trim(),
      page_limit: Number(form.page_limit) || 25, due_date: form.due_date || null,
    });
    if (error) return setError(error.code === "23505" ? "Bu kod zaten var" : error.message);
    setOpen(false);
    setForm({ code: "", title: "", page_limit: "25", due_date: "" });
    load();
  }

  if (!reports || !deadlines) return <div className="flex justify-center p-10"><Spinner /></div>;

  const dueOf = (k: DocKey) => deadlines.filter((d) => d.kind === DOC_KIND[k] && d.date).sort((a, b) => (a.date! < b.date! ? -1 : 1))[0];
  const ktr = reports.find((r) => r.code === "KTR");
  const ktrProg = sectionProgress(ktr ? secs.filter((s) => s.report_id === ktr.id) : [], "KTR");
  const ktrPages = ktr ? secs.filter((s) => s.report_id === ktr.id).reduce((n, s) => n + Number(s.estimated_pages || 0), 0) : 0;
  const tyfReady = tyf.filter((t) => t.ready).length;
  const videoDone = video.filter((v) => v.done).length;
  const others = reports.filter((r) => r.code !== "KTR");

  const cards: Record<DocKey, Omit<CardProps, "step" | "next" | "deadline">> = {
    TYF: {
      href: "/raporlar/tyf", icon: ClipboardList, code: "TYF", title: "Teknik Yeterlilik Formu",
      desc: "KYS üzerinde doldurulur, dosya yüklenmez. Sonuç puansız: başarılı/başarısız.",
      pct: tyfTotal ? tyfReady / tyfTotal : 0, detail: <span data-testid="tyf-ready">{tyfReady}/{tyfTotal} soru hazır</span>, last: latest(tyf),
    },
    KTR: {
      href: ktr ? `/raporlar/${ktr.id}` : "#", icon: FileText, code: "KTR", title: "Kritik Tasarım Raporu",
      desc: "Editör + PDF. Resmî şablon: 7 bölüm, 100 puan + 5 puan rapor düzeni.",
      info: "KTR puanı yarışma puanının %15'i, video %15'i, görevler %70'i (rapor + video toplam %30).",
      pct: ktrProg.pct / 100,
      detail: <><span data-testid="section-progress">{ktrProg.done}/{ktrProg.total} bölüm tamam</span> · <span className={clsx(ktr && ktrPages > ktr.page_limit && "font-semibold text-red-600")}>~{ktrPages.toFixed(1)}/{ktr?.page_limit ?? 25} sayfa</span></>,
      last: latest(ktr ? secs.filter((s) => s.report_id === ktr.id) : []),
    },
    Video: {
      href: "/raporlar/video", icon: Video, code: "Video", title: "Sistem Tanımlama Videosu",
      desc: "En fazla 15 dk, en az 720p. YouTube linki KYS üzerinden gönderilir.",
      pct: video.length ? videoDone / video.length : 0, detail: <>{videoDone}/{video.length} kontrol maddesi tamam</>,
      last: latest([...video, ...videoOther]),
    },
  };
  const order = orderDocs(deadlines);

  return (
    <div>
      <PageHeader title="Raporlar" subtitle="TEKNOFEST teslim adımları, teslim tarihine göre sıralı" actions={<Button variant="secondary" onClick={() => setOpen(true)}><Plus size={16} /> Ek rapor</Button>} />

      {missing && (
        <div className="mb-4 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <Database size={16} className="mt-0.5 shrink-0" />
          <span>Veritabanı güncellemesi henüz çalıştırılmamış: takvim, TYF ve video verileri yok. Supabase SQL Editor&apos;de <code>supabase/RUN_v2_hepsi.sql</code> dosyasını çalıştırın.</span>
        </div>
      )}

      <ol className="flex flex-col items-stretch gap-2 lg:flex-row" data-testid="doc-steps">
        {order.map((k, i) => (
          <li key={k} className="flex flex-col items-stretch gap-2 lg:flex-1 lg:flex-row" data-testid="doc-step">
            <div className="lg:flex-1">
              <DocCard {...cards[k]} step={i + 1} deadline={dueOf(k)} next={order[i + 1] ? cards[order[i + 1]].code : null} />
            </div>
            {i < order.length - 1 && (
              <div className="flex shrink-0 items-center justify-center text-teal-500" aria-hidden>
                <ArrowDown size={22} className="lg:hidden" /><ArrowRight size={22} className="hidden lg:block" />
              </div>
            )}
          </li>
        ))}
      </ol>

      <div className={clsx("mt-6 grid gap-6", others.length > 0 && "xl:grid-cols-[1.6fr_1fr]")}>
        <DeadlinesPanel rows={deadlines} backup={backup} reload={reloadDeadlines} />
        {others.length > 0 && (
          <div>
            <h2 className="mb-2 text-sm font-semibold text-slate-700">Ek raporlar</h2>
            <div className="space-y-2">
              {others.map((r) => {
                const prog = sectionProgress(secs.filter((s) => s.report_id === r.id), r.code);
                return (
                  <Link key={r.id} href={`/raporlar/${r.id}`}>
                    <Card className="p-3 hover:border-teal-400">
                      <div className="flex justify-between text-sm"><span className="font-medium">{r.code} · {r.title}</span>{r.due_date && <span className="text-xs text-slate-500">{fmtDate(r.due_date)}</span>}</div>
                      <div className="text-xs text-slate-500">{prog.done}/{prog.total} bölüm tamam</div>
                    </Card>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Ek rapor">
        <form onSubmit={create} className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Kod"><Input required placeholder="ÖN" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
            <Field label="Başlık" className="col-span-2"><Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Sayfa sınırı"><Input inputMode="numeric" value={form.page_limit} onChange={(e) => setForm({ ...form, page_limit: e.target.value })} /></Field>
            <Field label="Teslim tarihi" className="col-span-2"><Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
          </div>
          <ErrorText>{error}</ErrorText>
          <Button type="submit">Oluştur</Button>
        </form>
      </Modal>
    </div>
  );
}

type CardProps = {
  href: string; icon: typeof FileText; code: string; title: string; desc: string; info?: string; pct: number;
  detail: React.ReactNode; last: Row | null; deadline?: Deadline; step: number; next: string | null;
};

function DocCard({ href, icon: Icon, code, title, desc, info, pct, detail, last, deadline, step, next }: CardProps) {
  const { nameOf } = useApp();
  const left = daysLeft(deadline?.date ?? null);
  const past = left !== null && left < 0;
  const status = pct >= 1 ? "Tamamlandı" : pct > 0 ? "Devam ediyor" : "Başlanmadı";
  const p = Math.round(pct * 100);
  return (
    <Link href={href} data-testid={`doc-card-${code}`} className="block h-full">
      <Card className="relative flex h-full flex-col p-4 pt-5 hover:border-teal-400">
        <span className="absolute -left-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-teal-300 ring-4 ring-white" data-testid="step-badge">{step}</span>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-slate-900 p-1.5 text-teal-300"><Icon size={18} /></span>
            <div>
              <div className="font-semibold">{code}</div>
              <div className="text-xs text-slate-500">{title}</div>
            </div>
          </div>
          <span className={clsx("rounded px-1.5 py-0.5 text-xs font-medium",
            status === "Tamamlandı" ? "bg-emerald-50 text-emerald-700" : status === "Devam ediyor" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600")}>{status}</span>
        </div>
        <p className="mt-2 text-sm text-slate-600">{desc}</p>
        {info && <p className="mt-1.5 rounded bg-slate-50 px-2 py-1 text-xs text-slate-600">{info}</p>}

        <div className="mt-3 rounded-md border border-slate-200 px-2.5 py-2" data-testid="due">
          <div className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Teslim</div>
          {deadline?.date ? (
            <>
              <div className={clsx("text-sm font-medium", past ? "text-slate-400" : "text-slate-800")}>{deadlineText(deadline)}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                {past ? (
                  <span className="rounded bg-slate-200 px-1.5 py-0.5 font-medium text-slate-600" data-testid="days">Geçti</span>
                ) : (
                  <span className={clsx("rounded px-1.5 py-0.5 font-medium", left !== null && left <= 14 ? "bg-red-50 text-red-700" : "bg-teal-50 text-teal-800")} data-testid="days">{daysLabel(left)}</span>
                )}
                <span className="text-slate-400">{deadline.date.slice(0, 4)} takvimi</span>
              </div>
            </>
          ) : <div className="text-sm text-slate-400">Takvimde bu tür için tarih yok</div>}
        </div>

        <div className="mt-3">
          <div className="flex justify-between text-xs text-slate-500"><span>{detail}</span><span className="font-medium text-slate-700">%{p}</span></div>
          <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-teal-600" style={{ width: `${p}%` }} /></div>
        </div>
        <div className="mt-2 text-xs text-slate-500">Son düzenleyen: {last?.updated_by ? nameOf(last.updated_by) : "—"}</div>
        <div className="mt-auto flex items-center gap-1 border-t border-slate-100 pt-2 text-xs text-teal-800">
          <ArrowRight size={12} />
          <span>{next ? <>Sonraki adım: <b>{next}</b> · bu aşamada başarılı olmak gerekir</> : "Ardından finalist takımlar açıklanır"}</span>
        </div>
      </Card>
    </Link>
  );
}
