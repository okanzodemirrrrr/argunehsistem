"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Task } from "@/lib/types";

export type TeamTag = { id: string; name: string; color_token: string; sort_order: number; archived_at: string | null };
export type MemberTag = { user_id: string; tag_id: string };
export type AssigneeStatus = "Yapılacak" | "Devam ediyor" | "Bitti";
export type Assignee = {
  id: string; task_id: string; user_id: string; status: AssigneeStatus; completed_at: string | null;
  assigned_by: string | null; assigned_at: string; assigned_via_tag_id: string | null; assigned_via_tag_name: string | null;
};
export type TaskFull = Task & { completion_mode: "herkes" | "biri"; created_batch?: string | null };
/** Atama listesinde bir kişi; tag_id doluysa etiketle eklendi */
export type Pick = { user_id: string; tag_id: string | null };

export const ASSIGNEE_STATUSES: AssigneeStatus[] = ["Yapılacak", "Devam ediyor", "Bitti"];
export const COMPLETION_MODES = [
  { value: "herkes", label: "Herkes tamamlamalı", hint: "Her atanan kendi kısmını bitirince görev biter." },
  { value: "biri", label: "Biri tamamlasa yeter", hint: "Atananlardan biri bitirince görev biter." },
] as const;

/** Etiket rengi: tema palet belirteci → sınıf (renk tek başına anlam taşımaz; ad her zaman yazılı) */
export const TAG_TOKENS: Record<string, { label: string; cls: string }> = {
  neutral: { label: "Gri", cls: "bg-surface-2 text-ink ring-line-strong" },
  accent: { label: "Turuncu", cls: "bg-accent/12 text-accent ring-accent/40" },
  ember: { label: "Yanık turuncu", cls: "bg-ember/15 text-accent-hover ring-ember/50" },
  ed: { label: "Kehribar", cls: "bg-ed/12 text-ed ring-ed/40" },
  et: { label: "Kırmızı-turuncu", cls: "bg-et/12 text-et ring-et/40" },
  ok: { label: "Yeşil", cls: "bg-ok/12 text-ok ring-ok/40" },
  warn: { label: "Sarı", cls: "bg-warn/12 text-warn ring-warn/40" },
  info: { label: "Mavi", cls: "bg-info/12 text-info ring-info/40" },
};
export const tagCls = (token: string | null | undefined) => (TAG_TOKENS[token ?? "neutral"] ?? TAG_TOKENS.neutral).cls;

/** Supabase hatasını kullanıcı diline çevirir (tablo yoksa 009 uyarısı) */
export function isMissing009(e: { code?: string; message?: string } | null | undefined) {
  return !!e && (e.code === "PGRST205" || e.code === "PGRST202" || e.code === "42P01" || /task_assignees|team_tags|task_save/.test(e.message ?? ""));
}

/** Etiketler + üye etiketleri, canlı */
export function useTags() {
  const sb = supabaseBrowser();
  const [tags, setTags] = useState<TeamTag[]>([]);
  const [memberTags, setMemberTags] = useState<MemberTag[]>([]);
  const [missing, setMissing] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      sb.from("team_tags").select("id,name,color_token,sort_order,archived_at").order("sort_order").order("name"),
      sb.from("member_tags").select("user_id,tag_id"),
    ]);
    setMissing(isMissing009(a.error));
    setTags((a.data as TeamTag[]) ?? []);
    setMemberTags((b.data as MemberTag[]) ?? []);
    setLoaded(true);
  }, [sb]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect
    const ch = sb.channel("tags-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "team_tags" }, () => void load())
      .on("postgres_changes", { event: "*", schema: "public", table: "member_tags" }, () => void load())
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, load]);

  const active = useMemo(() => tags.filter((t) => !t.archived_at), [tags]);
  const tagsOf = useCallback((userId: string) => {
    const ids = new Set(memberTags.filter((m) => m.user_id === userId).map((m) => m.tag_id));
    return tags.filter((t) => ids.has(t.id));
  }, [tags, memberTags]);
  const holders = useCallback((tagId: string) => memberTags.filter((m) => m.tag_id === tagId).map((m) => m.user_id), [memberTags]);
  const tagById = useCallback((id: string | null | undefined) => tags.find((t) => t.id === id), [tags]);

  return { tags, active, memberTags, tagsOf, holders, tagById, missing, loaded, reload: load };
}

/** Görevler + atamalar, canlı */
export function useTasks() {
  const sb = supabaseBrowser();
  const [tasks, setTasks] = useState<TaskFull[] | null>(null);
  const [assignees, setAssignees] = useState<Assignee[]>([]);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    const [t, a] = await Promise.all([
      sb.from("tasks").select("*").order("created_at", { ascending: false }),
      sb.from("task_assignees").select("*").order("assigned_at"),
    ]);
    setMissing(isMissing009(a.error));
    setAssignees((a.data as Assignee[]) ?? []);
    setTasks((t.data as TaskFull[]) ?? []);
  }, [sb]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect
    let timer: ReturnType<typeof setTimeout>;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => void load(), 250); };
    const ch = sb.channel("tasks-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, later)
      .on("postgres_changes", { event: "*", schema: "public", table: "task_assignees" }, later)
      .subscribe();
    return () => { sb.removeChannel(ch); clearTimeout(timer); };
  }, [sb, load]);

  const byTask = useMemo(() => {
    const m = new Map<string, Assignee[]>();
    for (const a of assignees) m.set(a.task_id, [...(m.get(a.task_id) ?? []), a]);
    return m;
  }, [assignees]);

  return { tasks, assignees, byTask, missing, reload: load, setAssignees };
}

/** Kartta görünen genel durum: atanmamışsa "Atanmadı" */
export function overallLabel(t: TaskFull, list: Assignee[]) {
  if (!list.length) return t.status === "Tamamlandı" ? "Tamamlandı" : "Atanmadı";
  return t.status;
}
export function progress(list: Assignee[]) {
  return { done: list.filter((a) => a.status === "Bitti").length, total: list.length };
}
export function isLate(t: TaskFull) {
  if (!t.due_date || t.status === "Tamamlandı") return false;
  return t.due_date < todayIstanbul();
}
export function todayIstanbul() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
}
export function shortName(full: string) {
  return full.split(" ")[0] || full;
}

/** RPC: görev kaydet + atananlar. Dönen batch "Geri al" içindir */
export async function saveTask(id: string | null, task: Record<string, unknown>, picks: Pick[]) {
  const batch = crypto.randomUUID();
  const { data, error } = await supabaseBrowser().rpc("task_save", { p_id: id, p_task: task, p_assignees: picks, p_batch: batch });
  if (error) throw new Error(error.message);
  return { id: data as string, batch };
}
export async function undoTask(batch: string) {
  const { error } = await supabaseBrowser().rpc("task_undo", { p_batch: batch });
  if (error) throw new Error(error.message);
}
export async function setAssigneeStatus(id: string, status: AssigneeStatus) {
  const { error } = await supabaseBrowser().rpc("assignment_set_status", { p_id: id, p_status: status });
  if (error) throw new Error(error.message);
}
