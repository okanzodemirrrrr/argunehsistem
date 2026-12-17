"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { Calendar, LayoutList, Plus, Search, Settings, Users, Zap } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Badge, Button, Card, Empty, ErrorText, Input, Modal, PageHeader, Select, Spinner } from "@/components/ui";
import { TASK_PRIORITIES } from "@/lib/constants";
import { isLate, overallLabel, progress, shortName, undoTask, useTags, useTasks, type Assignee, type TaskFull } from "@/lib/tasks";
import { OVERALL_CLS, PersonChip, StatusIcon, TagBadge } from "@/components/tasks/parts";
import { TaskForm, type Opt, type Saved } from "@/components/tasks/TaskForm";
import { QuickTask } from "@/components/tasks/QuickTask";
import { TaskDetail } from "@/components/tasks/TaskDetail";

const UNDO_MS = 30_000;
type Filters = { mine: boolean; created: boolean; tag: string; person: string; status: string; priority: string; late: boolean; q: string };
const EMPTY: Filters = { mine: false, created: false, tag: "", person: "", status: "aktif", priority: "", late: false, q: "" };

export default function Tasks() {
  const sb = supabaseBrowser();
  const { me, profiles, nameOf } = useApp();
  const isAdmin = me.role === "admin";
  const { tasks, byTask, missing, reload, setAssignees } = useTasks();
  const tagApi = useTags();
  const [eqOpts, setEqOpts] = useState<Opt[]>([]);
  const [secOpts, setSecOpts] = useState<Opt[]>([]);
  const [membersCanAssign, setMembersCanAssign] = useState(false);
  const [f, setF] = useState<Filters>(EMPTY);
  const [view, setView] = useState<"liste" | "kisi">("liste");
  const [editing, setEditing] = useState<TaskFull | "new" | null>(null);
  const [preset, setPreset] = useState<{ equipment_id?: string }>({});
  const [detailId, setDetailId] = useState<string | null>(null);
  const [quick, setQuick] = useState<{ tag: string | null } | null>(null);
  const [settings, setSettings] = useState(false);
  const [undo, setUndo] = useState<{ batch: string; text: string; until: number } | null>(null);
  const [undoErr, setUndoErr] = useState("");
  const canOthers = isAdmin || membersCanAssign;

  useEffect(() => {
    sb.from("equipment").select("id,name").order("name").then(({ data }) => setEqOpts((data ?? []).map((e) => ({ id: e.id, label: e.name }))));
    sb.from("report_sections").select("id,number,title,reports(code)").order("sort_order").then(({ data }) =>
      setSecOpts((data ?? []).map((s) => ({ id: s.id, label: `${(s.reports as unknown as { code: string } | null)?.code ?? ""} ${s.number} ${s.title}` })))
    );
    sb.from("app_settings").select("members_can_assign").eq("id", 1).maybeSingle().then(({ data }) => setMembersCanAssign(!!(data as { members_can_assign?: boolean } | null)?.members_can_assign));
    // Derin bağlantılar: ?gorev=ID (bildirim), ?hizli=ETİKET (Üyeler kısayolu), ?ekipman=ID (ekipman sayfası)
    const sp = new URLSearchParams(window.location.search);
    const g = sp.get("gorev"), h = sp.get("hizli"), eq = sp.get("ekipman");
    if (g) setDetailId(g); // eslint-disable-line react-hooks/set-state-in-effect
    if (h !== null) setQuick({ tag: h || null });
    if (eq) { setPreset({ equipment_id: eq }); setEditing("new"); }
  }, [sb]);

  // Bildirim zilinden aynı sayfadayken gelen geçişler
  useEffect(() => {
    const h = (e: Event) => setDetailId((e as CustomEvent<string>).detail);
    window.addEventListener("argun:open-task", h);
    return () => window.removeEventListener("argun:open-task", h);
  }, []);

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), Math.max(0, undo.until - Date.now()));
    return () => clearTimeout(t);
  }, [undo]);

  const listOf = useCallback((t: TaskFull) => byTask.get(t.id) ?? [], [byTask]);
  const holderSet = useMemo(() => new Map(tagApi.tags.map((t) => [t.id, new Set(tagApi.holders(t.id))])), [tagApi]);

  const visible = useMemo(() => (tasks ?? []).filter((t) => {
    const list = listOf(t);
    const ov = overallLabel(t, list);
    if (f.mine && !list.some((a) => a.user_id === me.id)) return false;
    if (f.created && t.created_by !== me.id) return false;
    if (f.person && !list.some((a) => a.user_id === f.person)) return false;
    if (f.tag && !list.some((a) => a.assigned_via_tag_id === f.tag || holderSet.get(f.tag)?.has(a.user_id))) return false;
    if (f.status === "aktif" && ov === "Tamamlandı") return false;
    if (f.status && f.status !== "aktif" && ov !== f.status) return false;
    if (f.priority && t.priority !== f.priority) return false;
    if (f.late && !isLate(t)) return false;
    if (f.q.trim()) {
      const s = f.q.trim().toLocaleLowerCase("tr");
      if (!`${t.title} ${t.description ?? ""}`.toLocaleLowerCase("tr").includes(s)) return false;
    }
    return true;
  }), [tasks, listOf, f, me.id, holderSet]);

  function saved(s: Saved) {
    setEditing(null);
    setQuick(null);
    setPreset({});
    void reload();
    if (s.added > 0 || s.isNew) {
      const text = s.added > 0 ? `“${s.title}” ${s.added} kişiye atandı` : `“${s.title}” oluşturuldu`;
      setUndo({ batch: s.batch, text, until: Date.now() + UNDO_MS });
      setUndoErr("");
    }
  }
  async function doUndo() {
    if (!undo) return;
    try { await undoTask(undo.batch); setUndo(null); setDetailId(null); void reload(); }
    catch (e) { setUndoErr((e as Error).message); }
  }
  /** Görevi siler; hata metni döner (null = başarılı). Atamalar ve bildirimler veritabanında cascade ile silinir. */
  async function deleteTask(t: TaskFull): Promise<string | null> {
    const { data, error } = await sb.from("tasks").delete().eq("id", t.id).select("id");
    if (error) return error.message;
    if (!data?.length) return "Görev silinemedi: bu görevi silme yetkin yok ya da görev zaten silinmiş.";
    setEditing(null); setDetailId(null); setUndo(null); void reload();
    return null;
  }
  async function remove(t: TaskFull) {
    if (!confirm("Görev ve tüm atamaları kalıcı olarak silinsin mi?")) return;
    const err = await deleteTask(t);
    if (err) alert(err);
  }
  async function toggleSetting(v: boolean) {
    const { error } = await sb.from("app_settings").update({ members_can_assign: v }).eq("id", 1);
    if (error) return alert(error.message);
    setMembersCanAssign(v);
  }

  const detail = detailId ? (tasks ?? []).find((t) => t.id === detailId) : null;
  const canEdit = (t: TaskFull) => isAdmin || t.created_by === me.id;

  // Etiket bazlı özet
  const tagStats = useMemo(() => tagApi.active.map((tag) => {
    const ts = (tasks ?? []).filter((t) => listOf(t).some((a) => a.assigned_via_tag_id === tag.id));
    const open = ts.filter((t) => t.status !== "Tamamlandı");
    return { tag, open: open.length, late: open.filter(isLate).length, total: ts.length, done: ts.length - open.length };
  }), [tagApi.active, tasks, listOf]);

  if (missing || tagApi.missing) {
    return (
      <div>
        <PageHeader title="Görevler" />
        <ErrorText>Görev atama sistemi için Supabase SQL Editor&apos;de <b>supabase/migrations/009_task_assignment.sql</b> çalıştırılmalı.</ErrorText>
      </div>
    );
  }

  const chip = (on: boolean) => clsx("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm sm:min-h-9", on ? "border-accent bg-accent/15 text-accent" : "border-line-strong text-ink-muted hover:text-ink");

  return (
    <div>
      <PageHeader
        title="Görevler"
        actions={
          <>
            {isAdmin && <Button variant="ghost" onClick={() => setSettings(true)} className="min-h-11 sm:min-h-0" aria-label="Görev ayarları" data-testid="task-settings"><Settings size={16} /></Button>}
            {canOthers && <Button variant="secondary" onClick={() => setQuick({ tag: null })} className="min-h-11 sm:min-h-0" data-testid="quick-open"><Zap size={16} /> Hızlı görev</Button>}
            <Button onClick={() => { setPreset({}); setEditing("new"); }} className="min-h-11 sm:min-h-0" data-testid="task-new"><Plus size={16} /> Yeni görev</Button>
          </>
        }
      />

      {tagStats.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" data-testid="tag-stats">
          {tagStats.map(({ tag, open, late, total, done }) => (
            <Card key={tag.id} className="p-3" data-tag-stat={tag.name}>
              <TagBadge name={tag.name} token={tag.color_token} />
              <div className="mt-2 flex items-baseline gap-1.5"><span className="text-xl font-semibold text-ink">{open}</span><span className="text-xs text-ink-muted">açık görev</span></div>
              <div className="mt-0.5 text-xs text-ink-muted">
                <span className={clsx(late > 0 && "font-medium text-err")}>{late} geciken</span> · {total ? `%${Math.round((done / total) * 100)} tamamlandı` : "görev yok"}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Card className="mb-4 space-y-3 p-3" data-testid="task-filters">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={f.mine} className={chip(f.mine)} onClick={() => setF({ ...f, mine: !f.mine })} data-testid="f-mine">Bana atananlar</button>
          <button type="button" aria-pressed={f.created} className={chip(f.created)} onClick={() => setF({ ...f, created: !f.created })}>Benim oluşturduklarım</button>
          <button type="button" aria-pressed={f.late} className={chip(f.late)} onClick={() => setF({ ...f, late: !f.late })}>Gecikenler</button>
          <div className="ml-auto flex rounded-md border border-line-strong p-0.5" role="group" aria-label="Görünüm">
            <button type="button" aria-pressed={view === "liste"} onClick={() => setView("liste")} className={clsx("inline-flex min-h-11 items-center gap-1 rounded px-2.5 text-sm sm:min-h-8", view === "liste" ? "bg-surface-2 text-ink" : "text-ink-muted")}><LayoutList size={15} /> Liste</button>
            <button type="button" aria-pressed={view === "kisi"} onClick={() => setView("kisi")} className={clsx("inline-flex min-h-11 items-center gap-1 rounded px-2.5 text-sm sm:min-h-8", view === "kisi" ? "bg-surface-2 text-ink" : "text-ink-muted")} data-testid="view-person"><Users size={15} /> Kişiye göre</button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          <label className="col-span-2 flex items-center gap-2 rounded-md border border-line-strong bg-field px-3 md:col-span-1">
            <Search size={14} className="text-ink-muted" aria-hidden />
            <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Ara" aria-label="Görev ara" className="h-11 w-full bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none sm:h-9" />
          </label>
          <Select aria-label="Etikete göre" value={f.tag} onChange={(e) => setF({ ...f, tag: e.target.value })} className="h-11 sm:h-9" data-testid="f-tag"><option value="">Tüm etiketler</option>{tagApi.tags.map((t) => <option key={t.id} value={t.id}>{t.name}{t.archived_at ? " (arşiv)" : ""}</option>)}</Select>
          <Select aria-label="Kişiye göre" value={f.person} onChange={(e) => setF({ ...f, person: e.target.value })} className="h-11 sm:h-9"><option value="">Tüm kişiler</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</Select>
          <Select aria-label="Durum" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} className="h-11 sm:h-9" data-testid="f-status">
            <option value="aktif">Bitmemiş</option><option value="">Tüm durumlar</option><option>Atanmadı</option><option>Açık</option><option>Devam ediyor</option><option>Tamamlandı</option>
          </Select>
          <Select aria-label="Öncelik" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })} className="h-11 sm:h-9"><option value="">Tüm öncelikler</option>{TASK_PRIORITIES.map((p) => <option key={p}>{p}</option>)}</Select>
        </div>
      </Card>

      {!tasks ? <div className="flex justify-center p-10"><Spinner /></div>
        : !tasks.length ? <Empty>Henüz görev yok.</Empty>
        : view === "liste" ? (
          !visible.length ? <Empty>Bu filtrelere uyan görev yok.</Empty> : (
            <div className="grid gap-3 lg:grid-cols-2" data-testid="task-list">
              {visible.map((t) => <TaskCard key={t.id} t={t} list={listOf(t)} meId={me.id} nameOf={nameOf} tagApi={tagApi} onOpen={() => setDetailId(t.id)} />)}
            </div>
          )
        ) : (
          <PersonView profiles={profiles} tasks={visible} listOf={listOf} tagsOf={tagApi.tagsOf} meId={me.id} onOpen={setDetailId} />
        )}

      {detail && (
        <TaskDetail task={detail} list={listOf(detail)} meId={me.id} isAdmin={isAdmin} nameOf={nameOf} tagById={tagApi.tagById}
          eqLabel={eqOpts.find((o) => o.id === detail.equipment_id)?.label} secLabel={secOpts.find((o) => o.id === detail.section_id)?.label}
          onClose={() => setDetailId(null)} onEdit={canEdit(detail) ? () => { setEditing(detail); setDetailId(null); } : undefined}
          onDelete={canEdit(detail) ? () => deleteTask(detail) : undefined}
          onChanged={(a: Assignee) => { setAssignees((l) => l.map((x) => (x.id === a.id ? a : x))); void reload(); }} />
      )}
      {editing && (
        <TaskForm task={editing} current={editing === "new" ? [] : listOf(editing)} preset={preset} profiles={profiles} tagApi={tagApi}
          canOthers={canOthers} me={me} eqOpts={eqOpts} secOpts={secOpts} onClose={() => setEditing(null)} onSaved={saved}
          onDelete={editing !== "new" && canEdit(editing) ? () => void remove(editing) : undefined} />
      )}
      {quick && <QuickTask profiles={profiles} tagApi={tagApi} presetTag={quick.tag} onClose={() => setQuick(null)} onSaved={saved} />}
      {settings && (
        <Modal open onClose={() => setSettings(false)} title="Görev ayarları">
          <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-accent" checked={membersCanAssign} onChange={(e) => void toggleSetting(e.target.checked)} data-testid="setting-members-assign" />
            <span><span className="block text-ink">Üyeler başkalarına görev atayabilir</span><span className="block text-xs text-ink-muted">Kapalıyken üyeler sadece kendilerine görev oluşturur. Açıkken atama yapabilirler; etiketleri yine sadece admin yönetir.</span></span>
          </label>
        </Modal>
      )}
      {undo && (
        <div className="fixed inset-x-3 bottom-3 z-[80] mx-auto flex max-w-md flex-wrap items-center gap-3 rounded-lg border border-line-strong bg-surface-2 px-4 py-3 shadow-2xl shadow-black/60 sm:inset-x-auto sm:right-4" role="status" data-testid="undo-toast">
          <span className="min-w-0 flex-1 text-sm text-ink">{undo.text}</span>
          <Button size="sm" variant="secondary" onClick={() => void doUndo()} className="min-h-11 sm:min-h-0" data-testid="undo-btn">Geri al</Button>
          {undoErr && <span className="w-full text-xs text-err">{undoErr}</span>}
        </div>
      )}
    </div>
  );
}

function TaskCard({ t, list, meId, nameOf, tagApi, onOpen }: {
  t: TaskFull; list: Assignee[]; meId: string; nameOf: (id: string | null | undefined) => string;
  tagApi: ReturnType<typeof useTags>; onOpen: () => void;
}) {
  const ov = overallLabel(t, list);
  const { done, total } = progress(list);
  const late = isLate(t);
  const viaTags = Array.from(new Map(list.filter((a) => a.assigned_via_tag_name).map((a) => [a.assigned_via_tag_name!, a.assigned_via_tag_id])).entries());
  return (
    <button type="button" onClick={onOpen} data-task-card={t.id} data-overall={ov}
      className="block w-full rounded-lg border border-line bg-surface p-3 text-left shadow-sm transition-colors hover:border-accent focus-visible:border-accent">
      <div className="flex items-start justify-between gap-2">
        <span className={clsx("min-w-0 break-words text-sm font-medium", ov === "Tamamlandı" ? "text-ink-muted line-through" : "text-ink")}>{t.title}</span>
        <span className="flex shrink-0 gap-1">
          {t.priority === "Yüksek" && <Badge className="bg-err/10 text-err ring-err/35">Yüksek</Badge>}
          <Badge className={OVERALL_CLS[ov]}>{ov}</Badge>
        </span>
      </div>
      {viaTags.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">{viaTags.map(([name, id]) => { const tg = tagApi.tagById(id); return <TagBadge key={name} small name={name} token={tg?.color_token} archived={!tg || !!tg.archived_at} />; })}</div>
      )}
      {list.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {list.slice(0, 8).map((a) => <PersonChip key={a.id} name={shortName(nameOf(a.user_id))} status={a.status} me={a.user_id === meId} />)}
          {list.length > 8 && <span className="text-xs text-ink-muted">+{list.length - 8}</span>}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
        {total > 0 && <span data-testid="card-progress">{done}/{total} tamamladı</span>}
        {t.due_date && <span className={clsx("inline-flex items-center gap-1", late && "font-medium text-err")}><Calendar size={11} />{new Date(t.due_date).toLocaleDateString("tr-TR")}</span>}
        {late && <Badge className="bg-err/10 text-err ring-err/35">Gecikti</Badge>}
      </div>
    </button>
  );
}

function PersonView({ profiles, tasks, listOf, tagsOf, meId, onOpen }: {
  profiles: { id: string; full_name: string; email: string }[]; tasks: TaskFull[]; listOf: (t: TaskFull) => Assignee[];
  tagsOf: ReturnType<typeof useTags>["tagsOf"]; meId: string; onOpen: (id: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="person-view">
      {profiles.map((p) => {
        const mine = tasks.map((t) => ({ t, a: listOf(t).find((x) => x.user_id === p.id) })).filter((x) => x.a) as { t: TaskFull; a: Assignee }[];
        const waiting = mine.filter((x) => x.a.status !== "Bitti").length;
        return (
          <Card key={p.id} className="p-3" data-person-col={p.id}>
            <div className="flex items-start justify-between gap-2">
              <span className="font-medium text-ink">{p.full_name || p.email}{p.id === meId && <span className="text-ink-muted"> (sen)</span>}</span>
              <span className="shrink-0 text-xs text-ink-muted" data-testid="person-counts">{waiting} bekleyen · {mine.length - waiting} biten</span>
            </div>
            {tagsOf(p.id).length > 0 && <div className="mt-1 flex flex-wrap gap-1">{tagsOf(p.id).map((t) => <TagBadge key={t.id} small name={t.name} token={t.color_token} />)}</div>}
            <ul className="mt-2 space-y-1">
              {mine.map(({ t, a }) => (
                <li key={t.id}>
                  <button type="button" onClick={() => onOpen(t.id)} className="flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-surface-2 sm:min-h-9">
                    <StatusIcon status={a.status} /> <span className={clsx("min-w-0 flex-1 truncate", a.status === "Bitti" ? "text-ink-muted line-through" : "text-ink")}>{t.title}</span>
                    {isLate(t) && <span className="text-xs text-err">gecikti</span>}
                  </button>
                </li>
              ))}
              {!mine.length && <li className="px-2 py-2 text-xs text-ink-muted">Görev yok</li>}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}
