"use client";
import { useState } from "react";
import clsx from "clsx";
import { Send, X } from "lucide-react";
import { Button, ErrorText, Field, Input, Modal, Select, Textarea } from "@/components/ui";
import { TASK_PRIORITIES } from "@/lib/constants";
import type { Profile } from "@/lib/types";
import { COMPLETION_MODES, saveTask, type TeamTag } from "@/lib/tasks";
import { CONFIRM_AT, ConfirmAssign, type Saved } from "./TaskForm";

type TagApi = { active: TeamTag[]; holders: (id: string) => string[] };

/** Hızlı görev: etiketi (veya kişiyi) seç, başlık yaz, gönder — etiketteki herkese tek seferde */
export function QuickTask({ profiles, tagApi, presetTag, onClose, onSaved }: {
  profiles: Profile[]; tagApi: TagApi; presetTag?: string | null; onClose: () => void; onSaved: (s: Saved) => void;
}) {
  const [mode, setMode] = useState<"etiket" | "kisi">("etiket");
  const [tagId, setTagId] = useState(presetTag ?? tagApi.active[0]?.id ?? "");
  const [personId, setPersonId] = useState("");
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [form, setForm] = useState({ title: "", description: "", due_date: "", priority: "Normal", completion_mode: "herkes" as "herkes" | "biri" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const exists = new Set(profiles.map((p) => p.id));
  const tagMembers = tagId ? tagApi.holders(tagId).filter((id) => exists.has(id)) : [];
  const recipients = mode === "etiket" ? tagMembers.filter((id) => !removed.has(id)) : personId ? [personId] : [];
  const nameOf = (id: string) => { const p = profiles.find((x) => x.id === id); return p ? p.full_name || p.email : "—"; };

  async function send() {
    setBusy(true); setError("");
    try {
      const picks = recipients.map((user_id) => ({ user_id, tag_id: mode === "etiket" ? tagId : null }));
      const r = await saveTask(null, form, picks);
      onSaved({ ...r, title: form.title.trim(), added: picks.length, isNew: true });
    } catch (e) { setError((e as Error).message); setConfirm(false); }
    setBusy(false);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) return setError("Başlık gerekli");
    if (!recipients.length) return setError("Alıcı yok");
    if (recipients.length >= CONFIRM_AT) return setConfirm(true);
    void send();
  }

  return (
    <>
      <Modal open onClose={onClose} title="Hızlı görev">
        <form onSubmit={submit} className="space-y-3" data-testid="quick-task">
          <div className="grid grid-cols-2 gap-1 rounded-md bg-surface-2 p-1" role="radiogroup" aria-label="Alıcı türü">
            {(["etiket", "kisi"] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
                className={clsx("min-h-11 rounded text-sm sm:min-h-9", mode === m ? "bg-surface text-ink shadow" : "text-ink-muted")}>{m === "etiket" ? "Etikete" : "Kişiye"}</button>
            ))}
          </div>
          {mode === "etiket" ? (
            <Field label="Etiket">
              <Select value={tagId} onChange={(e) => { setTagId(e.target.value); setRemoved(new Set()); }} data-testid="quick-tag">
                {tagApi.active.map((t) => { const n = tagApi.holders(t.id).filter((id) => exists.has(id)).length; return <option key={t.id} value={t.id}>{t.name} · {n ? `${n} kişi` : "üye yok"}</option>; })}
              </Select>
            </Field>
          ) : (
            <Field label="Kişi">
              <Select value={personId} onChange={(e) => setPersonId(e.target.value)}><option value="">Seçin</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</Select>
            </Field>
          )}
          <div>
            <div className="mb-1 text-xs font-medium text-ink-muted">Alıcılar · {recipients.length}</div>
            <div className="flex flex-wrap gap-1.5" data-testid="quick-recipients">
              {recipients.map((id) => (
                <span key={id} data-recipient={id} className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-surface-2 py-0.5 pl-2.5 pr-0.5 text-sm text-ink">
                  {nameOf(id)}
                  {mode === "etiket" && (
                    <button type="button" aria-label={`Çıkar: ${nameOf(id)}`} onClick={() => setRemoved(new Set([...removed, id]))} className="flex h-11 w-11 items-center justify-center rounded-full text-ink-muted hover:bg-err/10 hover:text-err sm:h-7 sm:w-7"><X size={14} /></button>
                  )}
                </span>
              ))}
              {!recipients.length && <span className="text-sm text-ink-muted">{mode === "etiket" ? "Bu etikete sahip üye yok" : "Kişi seçin"}</span>}
            </div>
            {mode === "etiket" && <p className="mt-1 text-xs text-ink-muted">Etiketi sonradan alan üye bu görevi otomatik almaz.</p>}
          </div>
          <Field label="Başlık"><Input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="quick-title" /></Field>
          <Field label="Açıklama"><Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bitiş tarihi"><Input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} /></Field>
            <Field label="Öncelik"><Select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{TASK_PRIORITIES.map((s) => <option key={s}>{s}</option>)}</Select></Field>
          </div>
          <Field label="Tamamlanma şekli" hint={COMPLETION_MODES.find((m) => m.value === form.completion_mode)?.hint}>
            <Select value={form.completion_mode} onChange={(e) => setForm({ ...form, completion_mode: e.target.value as "herkes" | "biri" })}>
              {COMPLETION_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </Select>
          </Field>
          <ErrorText>{error}</ErrorText>
          <Button type="submit" disabled={busy || !recipients.length} className="min-h-11 w-full sm:min-h-0 sm:w-auto" data-testid="quick-send"><Send size={15} /> Gönder</Button>
        </form>
      </Modal>
      {confirm && <ConfirmAssign names={recipients.map(nameOf)} busy={busy} onNo={() => setConfirm(false)} onYes={() => void send()} />}
    </>
  );
}
