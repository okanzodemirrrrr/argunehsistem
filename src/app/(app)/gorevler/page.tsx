"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Plus, Calendar, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Badge, Button, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner, Textarea } from "@/components/ui";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/constants";
import type { Task } from "@/lib/types";

type Opt = { id: string; label: string };
const empty = { title: "", description: "", status: "Açık", priority: "Normal", assignee_id: "", due_date: "", equipment_id: "", section_id: "" };

export default function Tasks() {
  const sb = supabaseBrowser();
  const { me, profiles, nameOf } = useApp();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [eqOpts, setEqOpts] = useState<Opt[]>([]);
  const [secOpts, setSecOpts] = useState<Opt[]>([]);
  const [mine, setMine] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<Task | "new" | null>(null);
  const [form, setForm] = useState(empty);
  const [error, setError] = useState("");

  const load = () => sb.from("tasks").select("*").order("created_at", { ascending: false }).then(({ data }) => setTasks((data as Task[]) ?? []));

  useEffect(() => {
    load();
    sb.from("equipment").select("id,name").order("name").then(({ data }) => setEqOpts((data ?? []).map((e) => ({ id: e.id, label: e.name }))));
    sb.from("report_sections").select("id,number,title,reports(code)").order("sort_order").then(({ data }) =>
      setSecOpts((data ?? []).map((s) => ({ id: s.id, label: `${(s.reports as unknown as { code: string } | null)?.code ?? ""} ${s.number} ${s.title}` })))
    );
    const ch = sb.channel("tasks-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, load)
      .subscribe();
    // /gorevler?ekipman=ID ile gelindiyse yeni görev formunu o ekipmanla aç
    const eq = new URLSearchParams(window.location.search).get("ekipman");
    if (eq) { setForm({ ...empty, equipment_id: eq }); setEditing("new"); }
    return () => { sb.removeChannel(ch); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const visible = useMemo(() => (tasks ?? []).filter((t) => (!mine || t.assignee_id === me.id)), [tasks, mine, me.id]);

  function openEdit(t: Task | "new") {
    setError("");
    setEditing(t);
    if (t === "new") setForm(empty);
    else setForm({
      title: t.title, description: t.description ?? "", status: t.status, priority: t.priority,
      assignee_id: t.assignee_id ?? "", due_date: t.due_date ?? "", equipment_id: t.equipment_id ?? "", section_id: t.section_id ?? "",
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const row = {
      ...form,
      title: form.title.trim(),
      description: form.description.trim() || null,
      assignee_id: form.assignee_id || null,
      due_date: form.due_date || null,
      equipment_id: form.equipment_id || null,
      section_id: form.section_id || null,
    };
    const res = editing === "new" ? await sb.from("tasks").insert(row) : await sb.from("tasks").update(row).eq("id", (editing as Task).id);
    if (res.error) return setError(res.error.message);
    setEditing(null);
    load();
  }

  async function setStatus(t: Task, status: string) {
    setTasks((l) => l?.map((x) => (x.id === t.id ? { ...x, status } : x)) ?? null);
    await sb.from("tasks").update({ status }).eq("id", t.id);
  }

  async function remove() {
    if (editing === "new" || !editing || !confirm("Görev silinsin mi?")) return;
    await sb.from("tasks").delete().eq("id", editing.id);
    setEditing(null);
    load();
  }

  const today = new Date(new Date().toDateString());
  const columns = TASK_STATUSES.filter((s) => showDone || s !== "Tamamlandı");

  return (
    <div>
      <PageHeader
        title="Görevler"
        actions={
          <>
            <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Sadece benimkiler</label>
            <label className="flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Tamamlananlar</label>
            <Button onClick={() => openEdit("new")}><Plus size={16} /> Yeni görev</Button>
          </>
        }
      />
      {!tasks ? <div className="flex justify-center p-10"><Spinner /></div> : (
        <div className={clsx("grid gap-4", showDone ? "md:grid-cols-3" : "md:grid-cols-2")}>
          {columns.map((col) => {
            const list = visible.filter((t) => t.status === col);
            return (
              <div key={col} className="rounded-lg bg-slate-100 p-2">
                <div className="mb-2 flex items-center justify-between px-1 text-sm font-semibold text-slate-700">{col} <span className="font-normal text-slate-500">{list.length}</span></div>
                <div className="space-y-2">
                  {list.map((t) => {
                    const late = t.due_date && new Date(t.due_date) < today && t.status !== "Tamamlandı";
                    return (
                      <div key={t.id} className="cursor-pointer rounded-md border border-slate-200 bg-white p-3 shadow-sm hover:border-teal-400" onClick={() => openEdit(t)}>
                        <div className="flex items-start justify-between gap-2">
                          <span className={clsx("text-sm font-medium", t.status === "Tamamlandı" && "text-slate-400 line-through")}>{t.title}</span>
                          {t.priority === "Yüksek" && <Badge className="bg-red-50 text-red-700 ring-red-200">Yüksek</Badge>}
                        </div>
                        {t.description && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{t.description}</p>}
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span>{t.assignee_id ? nameOf(t.assignee_id) : "Atanmadı"}</span>
                          {t.due_date && <span className={clsx("inline-flex items-center gap-1", late && "font-medium text-red-600")}><Calendar size={11} />{new Date(t.due_date).toLocaleDateString("tr-TR")}</span>}
                          {t.equipment_id && <Link onClick={(e) => e.stopPropagation()} href={`/ekipmanlar/${t.equipment_id}`} className="text-teal-700 hover:underline">{eqOpts.find((o) => o.id === t.equipment_id)?.label ?? "ekipman"}</Link>}
                          {t.section_id && <Link onClick={(e) => e.stopPropagation()} href={`/api/go/section/${t.section_id}`} className="text-teal-700 hover:underline">{secOpts.find((o) => o.id === t.section_id)?.label ?? "bölüm"}</Link>}
                        </div>
                        <div className="mt-2 flex gap-1" onClick={(e) => e.stopPropagation()}>
                          {TASK_STATUSES.filter((s) => s !== t.status).map((s) => (
                            <button key={s} onClick={() => setStatus(t, s)} className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50">→ {s}</button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                  {!list.length && <p className="px-1 py-3 text-center text-xs text-slate-400">Boş</p>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Yeni görev" : "Görevi düzenle"}>
        <form onSubmit={save} className="space-y-3">
          <Field label="Başlık"><Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Açıklama"><Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Durum"><Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{TASK_STATUSES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
            <Field label="Öncelik"><Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{TASK_PRIORITIES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
            <Field label="Sorumlu"><Select value={form.assignee_id} onChange={(e) => setForm({ ...form, assignee_id: e.target.value })}><option value="">—</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</Select></Field>
            <Field label="Son tarih"><Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
            <Field label="İlgili ekipman"><Select value={form.equipment_id} onChange={(e) => setForm({ ...form, equipment_id: e.target.value })}><option value="">—</option>{eqOpts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>
            <Field label="İlgili rapor bölümü"><Select value={form.section_id} onChange={(e) => setForm({ ...form, section_id: e.target.value })}><option value="">—</option>{secOpts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>
          </div>
          <ErrorText>{error}</ErrorText>
          <div className="flex justify-between">
            <Button type="submit">Kaydet</Button>
            {editing !== "new" && <Button type="button" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={remove}><Trash2 size={15} /> Sil</Button>}
          </div>
        </form>
      </Modal>
    </div>
  );
}
