"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Plus, FileText, ClipboardList, Video } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, ErrorText, Field, Input, Modal, PageHeader, Spinner } from "@/components/ui";
import { DeadlinesTable, useDeadlines } from "@/components/report/Deadlines";
import { daysLabel, daysLeft, fmtDate } from "@/lib/dates";
import { leafSections } from "@/lib/pages";
import type { Deadline, Report } from "@/lib/types";

type Sec = { report_id: string; number: string; status: string; estimated_pages: number; updated_by: string | null; updated_at: string };
type Row = { updated_by: string | null; updated_at: string };

function latest(rows: Row[]) {
  return rows.reduce<Row | null>((a, r) => (!a || r.updated_at > a.updated_at ? r : a), null);
}

export default function Reports() {
  const sb = supabaseBrowser();
  const { nameOf } = useApp();
  const deadlines = useDeadlines();
  const [reports, setReports] = useState<Report[] | null>(null);
  const [secs, setSecs] = useState<Sec[]>([]);
  const [tyf, setTyf] = useState<(Row & { answer: string })[]>([]);
  const [video, setVideo] = useState<(Row & { done: boolean })[]>([]);
  const [videoOther, setVideoOther] = useState<Row[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: "", title: "", page_limit: "25", due_date: "" });
  const [error, setError] = useState("");

  const load = async () => {
    const [a, b, c, d, e, f] = await Promise.all([
      sb.from("reports").select("*").order("created_at"),
      sb.from("report_sections").select("report_id,number,status,estimated_pages,updated_by,updated_at"),
      sb.from("tyf_answers").select("answer,updated_by,updated_at"),
      sb.from("video_checklist").select("done,updated_by,updated_at"),
      sb.from("video_scenes").select("updated_by,updated_at"),
      sb.from("video_info").select("updated_by,updated_at"),
    ]);
    setReports((a.data as Report[]) ?? []);
    setSecs((b.data as Sec[]) ?? []);
    setTyf((c.data as (Row & { answer: string })[]) ?? []);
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

  const dl = (key: string) => deadlines.find((d) => d.key === key);
  const ktr = reports.find((r) => r.code === "KTR");
  const ktrSecs = ktr ? leafSections(secs.filter((s) => s.report_id === ktr.id)) : [];
  const ktrDone = ktrSecs.filter((s) => s.status === "Tamamlandı").length;
  const ktrPages = ktr ? secs.filter((s) => s.report_id === ktr.id).reduce((n, s) => n + Number(s.estimated_pages || 0), 0) : 0;
  const tyfAnswered = tyf.filter((t) => t.answer.trim()).length;
  const videoDone = video.filter((v) => v.done).length;
  const others = reports.filter((r) => r.code !== "KTR");

  return (
    <div>
      <PageHeader title="Raporlar" subtitle="TEKNOFEST 2026 teslim dokümanları" actions={<Button variant="secondary" onClick={() => setOpen(true)}><Plus size={16} /> Ek rapor</Button>} />

      <div className="grid gap-4 lg:grid-cols-3">
        <DocCard
          href={ktr ? `/raporlar/${ktr.id}` : "#"} icon={FileText} code="KTR" title="Kritik Tasarım Raporu"
          desc="Editör + PDF. Resmî şablon: 7 bölüm, 100 puan + 5 puan rapor düzeni."
          pct={ktrSecs.length ? ktrDone / ktrSecs.length : 0}
          detail={<>{ktrDone}/{ktrSecs.length} alt bölüm tamam · <span className={clsx(ktr && ktrPages > ktr.page_limit && "font-semibold text-red-600")}>~{ktrPages.toFixed(1)}/{ktr?.page_limit ?? 25} sayfa</span></>}
          last={latest(ktr ? secs.filter((s) => s.report_id === ktr.id) : [])} nameOf={nameOf} deadline={dl("ktr_due")}
        />
        <DocCard
          href="/raporlar/tyf" icon={ClipboardList} code="TYF" title="Teknik Yeterlilik Formu"
          desc="KYS üzerinde doldurulur, dosya yüklenmez. Cevapları burada hazırlayıp kopyalayın."
          pct={tyf.length ? tyfAnswered / tyf.length : 0}
          detail={<>{tyfAnswered}/{tyf.length} soru cevaplandı</>}
          last={latest(tyf)} nameOf={nameOf} deadline={dl("tyf_due")}
        />
        <DocCard
          href="/raporlar/video" icon={Video} code="Video" title="Sistem Tanımlama Videosu"
          desc="En fazla 15 dk, en az 720p. YouTube linki KYS üzerinden gönderilir."
          pct={video.length ? videoDone / video.length : 0}
          detail={<>{videoDone}/{video.length} kontrol maddesi tamam</>}
          last={latest([...video, ...videoOther])} nameOf={nameOf} deadline={dl("video_due")}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <DeadlinesTable rows={deadlines} />
        {others.length > 0 && (
          <div>
            <h2 className="mb-2 text-sm font-semibold text-slate-700">Ek raporlar</h2>
            <div className="space-y-2">
              {others.map((r) => {
                const rs = leafSections(secs.filter((s) => s.report_id === r.id));
                return (
                  <Link key={r.id} href={`/raporlar/${r.id}`}>
                    <Card className="p-3 hover:border-teal-400">
                      <div className="flex justify-between text-sm"><span className="font-medium">{r.code} · {r.title}</span>{r.due_date && <span className="text-xs text-slate-500">{fmtDate(r.due_date)}</span>}</div>
                      <div className="text-xs text-slate-500">{rs.filter((s) => s.status === "Tamamlandı").length}/{rs.length} bölüm tamam</div>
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

function DocCard({
  href, icon: Icon, code, title, desc, pct, detail, last, nameOf, deadline,
}: {
  href: string; icon: typeof FileText; code: string; title: string; desc: string; pct: number;
  detail: React.ReactNode; last: Row | null; nameOf: (id: string | null) => string; deadline?: Deadline;
}) {
  const left = daysLeft(deadline?.date ?? null);
  const past = left !== null && left < 0;
  const status = pct >= 1 ? "Tamamlandı" : pct > 0 ? "Devam ediyor" : "Başlanmadı";
  const p = Math.round(pct * 100);
  return (
    <Link href={href} data-testid={`doc-card-${code}`}>
      <Card className="flex h-full flex-col p-4 hover:border-teal-400">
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
        <div className="mt-3">
          <div className="flex justify-between text-xs text-slate-500"><span>{detail}</span><span className="font-medium text-slate-700">%{p}</span></div>
          <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-teal-600" style={{ width: `${p}%` }} /></div>
        </div>
        <div className="mt-auto flex justify-between gap-2 pt-3 text-xs text-slate-500">
          <span>Son düzenleyen: {last?.updated_by ? nameOf(last.updated_by) : "—"}</span>
          <span className={clsx(past && "text-slate-400")}>
            {deadline?.date ? <>Teslim: {fmtDate(deadline.date)} · <b className={clsx(!past && left !== null && left <= 14 && "text-red-600")}>{daysLabel(left)}</b></> : "Teslim tarihi yok"}
          </span>
        </div>
      </Card>
    </Link>
  );
}
