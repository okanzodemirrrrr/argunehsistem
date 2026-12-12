"use client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea } from "@/components/ui";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/constants";
import type { Profile } from "@/lib/types";
import { COMPLETION_MODES, saveTask, type Assignee, type Pick, type TaskFull, type TeamTag } from "@/lib/tasks";
import { AssigneePicker } from "./AssigneePicker";

export type Opt = { id: string; label: string };
type TagApi = { active: TeamTag[]; holders: (id: string) => string[]; tagsOf: (id: string) => TeamTag[]; tagById: (id: string | null | undefined) => TeamTag | undefined };
export type Saved = { id: string; batch: string; title: string; added: number; isNew: boolean };

export const CONFIRM_AT = 6;

/** Onaylı kaydetme: 6+ kişiye atanıyorsa isim listesiyle sorar */
export function ConfirmAssign({ names, onYes, onNo, busy }: { names: string[]; onYes: () => void; onNo: () => void; busy?: boolean }) {
  return (
    <Modal open onClose={onNo} title={`${names.length} kişiye atanacak`}>
      <div className="space-y-3 text-sm" data-testid="confirm-assign">
        <p className="text-ink-muted">Bu görev aşağıdaki kişilere atanacak ve her birine bildirim gidecek:</p>
        <ul className="max-h-60 list-disc space-y-0.5 overflow-y-auto pl-5 text-ink">{names.map((n, i) => <li key={i}>{n}</li>)}</ul>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" className="min-h-11 sm:min-h-0" onClick={onNo}>Vazgeç</Button>
          <Button type="button" className="min-h-11 sm:min-h-0" onClick={onYes} disabled={busy}>Evet, ata</Button>
        </div>
      </div>
    </Modal>
  );
}

export function TaskForm({ task, current, preset, profiles, tagApi, canOthers, me, eqOpts, secOpts, onClose, onSaved, onDelete }: {
  task: TaskFull | "new";
  current: Assignee[];
  preset?: Partial<{ equipment_id: string }>;
  profiles: Profile[];
  tagApi: TagApi;
  canOthers: boolean;
  me: Profile;
  eqOpts: Opt[];
  secOpts: Opt[];
  onClose: () => void;
  onSaved: (s: Saved) => void;
  onDelete?: () => void;
}) {
  const isNew = task === "new";
  const t = isNew ? null : task;
  const [form, setForm] = useState({
    title: t?.title ?? "", description: t?.description ?? "", priority: t?.priority ?? "Normal", status: t?.status ?? "Açık",
    due_date: t?.due_date ?? "", equipment_id: t?.equipment_id ?? preset?.equipment_id ?? "", section_id: t?.section_id ?? "",
    completion_mode: (t?.completion_mode ?? "herkes") as "herkes" | "biri",
  });
  const [picks, setPicks] = useState<Pick[]>(
    isNew ? (canOthers ? [] : [{ user_id: me.id, tag_id: null }]) : current.map((a) => ({ user_id: a.user_id, tag_id: a.assigned_via_tag_id }))
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const nameOf = (id: string) => { const p = profiles.find((x) => x.id === id); return p ? p.full_name || p.email : "Silinmiş üye"; };
  const added = picks.filter((p) => !current.some((a) => a.user_id === p.user_id));

  async function doSave() {
    setBusy(true);
    setError("");
    try {
      const r = await saveTask(t?.id ?? null, form, picks);
      onSaved({ ...r, title: form.title.trim(), added: added.length, isNew });
    } catch (e) {
      setError((e as Error).message);
      setConfirm(false);
    }
    setBusy(false);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return setError("Başlık gerekli");
    if (picks.length >= CONFIRM_AT && added.length > 0) return setConfirm(true);
    void doSave();
  }

  return (
    <>
      <Modal open onClose={onClose} title={isNew ? "Yeni görev" : "Görevi düzenle"} wide>
        <form onSubmit={submit} className="space-y-3" data-testid="task-form">
          <Field label="Başlık"><Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="task-title" /></Field>
          <Field label="Açıklama"><Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <AssigneePicker profiles={profiles} value={picks} onChange={setPicks} tags={tagApi.active} holders={tagApi.holders} tagsOf={tagApi.tagsOf} tagById={tagApi.tagById} canOthers={canOthers} meId={me.id} />
          <fieldset className="rounded-md border border-line p-3">
            <legend className="px-1 text-xs font-medium text-ink-muted">Tamamlanma şekli</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {COMPLETION_MODES.map((m) => (
                <label key={m.value} className="flex min-h-11 cursor-pointer items-start gap-2 rounded-md p-1.5 hover:bg-surface-2">
                  <input type="radio" name="completion_mode" className="mt-1 h-4 w-4 accent-accent" checked={form.completion_mode === m.value} onChange={() => setForm({ ...form, completion_mode: m.value })} data-mode={m.value} />
                  <span><span className="block text-sm text-ink">{m.label}</span><span className="block text-xs text-ink-muted">{m.hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Öncelik"><Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{TASK_PRIORITIES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
            <Field label="Son tarih"><Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
            {picks.length === 0 && (
              <Field label="Durum (atanmamış görev)"><Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{TASK_STATUSES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
            )}
            <Field label="İlgili ekipman"><Select value={form.equipment_id} onChange={(e) => setForm({ ...form, equipment_id: e.target.value })}><option value="">—</option>{eqOpts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>
            <Field label="İlgili rapor bölümü"><Select value={form.section_id} onChange={(e) => setForm({ ...form, section_id: e.target.value })}><option value="">—</option>{secOpts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</Select></Field>
          </div>
          <ErrorText>{error}</ErrorText>
          <div className="flex justify-between gap-2">
            <Button type="submit" disabled={busy} className="min-h-11 sm:min-h-0" data-testid="task-save">{busy ? "Kaydediliyor…" : "Kaydet"}</Button>
            {onDelete && <Button type="button" variant="ghost" className="min-h-11 text-err hover:bg-err/10 sm:min-h-0" onClick={onDelete}><Trash2 size={15} /> Sil</Button>}
          </div>
        </form>
      </Modal>
      {confirm && <ConfirmAssign names={picks.map((p) => nameOf(p.user_id))} busy={busy} onNo={() => setConfirm(false)} onYes={() => void doSave()} />}
    </>
  );
}
