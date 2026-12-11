"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, Card, ErrorText, Field, Input, Modal, PageHeader, Spinner } from "@/components/ui";
import type { Report } from "@/lib/types";

type Sec = { report_id: string; status: string; estimated_pages: number };

export default function Reports() {
  const sb = supabaseBrowser();
  const [reports, setReports] = useState<Report[] | null>(null);
  const [secs, setSecs] = useState<Sec[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: "", title: "", page_limit: "25", due_date: "" });
  const [error, setError] = useState("");

  const load = async () => {
    const [a, b] = await Promise.all([
      sb.from("reports").select("*").order("created_at"),
      sb.from("report_sections").select("report_id,status,estimated_pages"),
    ]);
    setReports((a.data as Report[]) ?? []);
    setSecs((b.data as Sec[]) ?? []);
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const { error } = await sb.from("reports").insert({
      code: form.code.trim().toUpperCase(),
      title: form.title.trim(),
      page_limit: Number(form.page_limit) || 25,
      due_date: form.due_date || null,
    });
    if (error) return setError(error.code === "23505" ? "Bu kod zaten var" : error.message);
    setOpen(false);
    setForm({ code: "", title: "", page_limit: "25", due_date: "" });
    load();
  }

  return (
    <div>
      <PageHeader title="Raporlar" subtitle="KTR, TYF ve diğer teslim dokümanları" actions={<Button onClick={() => setOpen(true)}><Plus size={16} /> Yeni rapor</Button>} />
      {!reports ? <div className="flex justify-center p-10"><Spinner /></div> : (
        <div className="grid gap-4 md:grid-cols-2">
          {reports.map((r) => {
            const rs = secs.filter((s) => s.report_id === r.id);
            const done = rs.filter((s) => s.status === "Tamamlandı").length;
            const pages = rs.reduce((n, s) => n + Number(s.estimated_pages || 0), 0);
            return (
              <Link key={r.id} href={`/raporlar/${r.id}`}>
                <Card className="p-4 hover:border-teal-400">
                  <div className="flex items-baseline justify-between">
                    <div className="font-semibold">{r.code}</div>
                    {r.due_date && <div className="text-xs text-slate-500">Teslim: {new Date(r.due_date).toLocaleDateString("tr-TR")}</div>}
                  </div>
                  <div className="text-sm text-slate-600">{r.title}</div>
                  <div className="mt-3 flex gap-4 text-sm text-slate-600">
                    <span>{done}/{rs.length} bölüm tamam</span>
                    <span className={pages > r.page_limit ? "font-semibold text-red-600" : ""}>~{pages.toFixed(1)} / {r.page_limit} sayfa</span>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Yeni rapor">
        <form onSubmit={create} className="space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <Field label="Kod"><Input required placeholder="TYF" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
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
