"use client";
import { useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Calendar, Pencil, Trash2 } from "lucide-react";
import { Badge, Button, ErrorText, Modal, Select } from "@/components/ui";
import { ASSIGNEE_STATUSES, COMPLETION_MODES, isLate, overallLabel, progress, setAssigneeStatus, type Assignee, type AssigneeStatus, type TaskFull, type TeamTag } from "@/lib/tasks";
import { OVERALL_CLS, StatusIcon, TagBadge } from "./parts";

export function TaskDetail({ task, list, meId, isAdmin, nameOf, tagById, eqLabel, secLabel, onEdit, onDelete, onClose, onChanged }: {
  task: TaskFull; list: Assignee[]; meId: string; isAdmin: boolean;
  nameOf: (id: string | null | undefined) => string; tagById: (id: string | null | undefined) => TeamTag | undefined;
  eqLabel?: string; secLabel?: string; onEdit?: () => void; onDelete?: () => Promise<string | null>; onClose: () => void; onChanged: (a: Assignee) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const overall = overallLabel(task, list);
  const { done, total } = progress(list);
  const late = isLate(task);

  async function change(a: Assignee, status: AssigneeStatus) {
    setBusy(a.id); setError("");
    try {
      await setAssigneeStatus(a.id, status);
      onChanged({ ...a, status, completed_at: status === "Bitti" ? new Date().toISOString() : null });
    } catch (e) { setError((e as Error).message); }
    setBusy(null);
  }

  async function del() {
    if (!onDelete) return;
    setDeleting(true); setError("");
    const err = await onDelete();
    if (err) { setError(err); setDeleting(false); setConfirmDel(false); }
  }

  const tagOf = (a: Assignee) => {
    if (!a.assigned_via_tag_name) return null;
    const t = tagById(a.assigned_via_tag_id);
    return <TagBadge small name={a.assigned_via_tag_name} token={t?.color_token} archived={!!t?.archived_at || !t} />;
  };
  const statusCell = (a: Assignee) => (a.user_id === meId || isAdmin) ? (
    <Select aria-label={`${nameOf(a.user_id)} durumu`} value={a.status} disabled={busy === a.id} onChange={(e) => void change(a, e.target.value as AssigneeStatus)} className="h-11 w-40 sm:h-9" data-assignee-status={a.user_id}>
      {ASSIGNEE_STATUSES.map((s) => <option key={s}>{s}</option>)}
    </Select>
  ) : <span className="inline-flex items-center gap-1 text-sm text-ink"><StatusIcon status={a.status} /> {a.status}</span>;
  const when = (a: Assignee) => a.completed_at ? new Date(a.completed_at).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

  return (
    <Modal open onClose={onClose} title={task.title} wide>
      <div className="space-y-4" data-testid="task-detail" data-task={task.id}>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge className={OVERALL_CLS[overall]} >{overall}</Badge>
          {total > 0 && <span className="text-ink-muted" data-testid="detail-progress">{done}/{total} tamamladı</span>}
          <span className="text-ink-muted">· {COMPLETION_MODES.find((m) => m.value === task.completion_mode)?.label}</span>
          {task.priority === "Yüksek" && <Badge className="bg-err/10 text-err ring-err/35">Yüksek öncelik</Badge>}
          {task.due_date && <span className={clsx("inline-flex items-center gap-1", late ? "font-medium text-err" : "text-ink-muted")}><Calendar size={13} />{new Date(task.due_date).toLocaleDateString("tr-TR")}{late && " · gecikti"}</span>}
        </div>
        {task.description && <p className="whitespace-pre-wrap text-sm text-ink">{task.description}</p>}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
          <span>Oluşturan: {nameOf(task.created_by)}</span>
          {task.equipment_id && <Link href={`/ekipmanlar/${task.equipment_id}`} className="text-accent hover:underline">{eqLabel ?? "ekipman"}</Link>}
          {task.section_id && <Link href={`/api/go/section/${task.section_id}`} className="text-accent hover:underline">{secLabel ?? "rapor bölümü"}</Link>}
        </div>

        <div>
          <h3 className="mb-2 text-sm font-semibold text-ink">Atananlar</h3>
          {!list.length ? <p className="text-sm text-ink-muted">Bu görev kimseye atanmadı.</p> : (
            <>
              <table className="hidden w-full text-sm sm:table" data-testid="assignee-table">
                <thead className="text-left text-xs text-ink-muted"><tr><th className="py-1.5 font-medium">Ad</th><th className="font-medium">Etiket</th><th className="font-medium">Durum</th><th className="font-medium">Tamamlama</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {list.map((a) => (
                    <tr key={a.id} data-row={a.user_id}>
                      <td className="py-2 text-ink">{nameOf(a.user_id)}{a.user_id === meId && <span className="text-ink-muted"> (sen)</span>}</td>
                      <td>{tagOf(a) ?? <span className="text-ink-muted">—</span>}</td>
                      <td>{statusCell(a)}</td>
                      <td className="text-ink-muted">{when(a)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="space-y-2 sm:hidden">
                {list.map((a) => (
                  <li key={a.id} className="rounded-md border border-line p-2.5" data-row-m={a.user_id}>
                    <div className="flex flex-wrap items-center gap-1.5 text-sm text-ink">{nameOf(a.user_id)} {tagOf(a)}</div>
                    <div className="mt-2 flex items-center justify-between gap-2">{statusCell(a)}<span className="text-xs text-ink-muted">{when(a)}</span></div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <ErrorText>{error}</ErrorText>
        {(onEdit || onDelete) && (
          confirmDel ? (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-err/40 bg-err/5 p-3" role="alertdialog" aria-label="Görev silme onayı" data-testid="task-delete-confirm">
              <p className="w-full text-sm text-ink sm:w-auto sm:flex-1">Bu görev ve tüm atamaları kalıcı olarak silinecek. Emin misin?</p>
              <Button variant="ghost" onClick={() => setConfirmDel(false)} disabled={deleting} className="min-h-11 sm:min-h-0">Vazgeç</Button>
              <Button variant="danger" onClick={() => void del()} disabled={deleting} className="min-h-11 sm:min-h-0" data-testid="task-delete-yes"><Trash2 size={14} /> {deleting ? "Siliniyor…" : "Evet, sil"}</Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {onEdit && <Button variant="secondary" onClick={onEdit} className="min-h-11 sm:min-h-0" data-testid="task-edit"><Pencil size={14} /> Düzenle</Button>}
              {onDelete && <Button variant="ghost" onClick={() => setConfirmDel(true)} className="min-h-11 text-err hover:bg-err/10 sm:min-h-0" data-testid="task-delete"><Trash2 size={14} /> Sil</Button>}
            </div>
          )
        )}
      </div>
    </Modal>
  );
}
