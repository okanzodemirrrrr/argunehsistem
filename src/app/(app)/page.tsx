"use client";
import { sectionProgress } from "@/lib/pages";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { ActivityFeed } from "@/components/ActivityFeed";
import { Badge, Card, PageHeader } from "@/components/ui";
import { EQUIPMENT_STATUSES, STATUS_COLORS } from "@/lib/constants";
import type { Report, Task } from "@/lib/types";

type Sec = { id: string; report_id: string; number: string; status: string; estimated_pages: number; sort_order: number };
type Eq = { status: string; risk_level: string };

export default function Dashboard() {
  const sb = supabaseBrowser();
  const { me, nameOf } = useApp();
  const [eq, setEq] = useState<Eq[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [secs, setSecs] = useState<Sec[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [assign, setAssign] = useState<Map<string, string[]>>(new Map());

  useEffect(() => {
    const load = async () => {
      const [a, b, c, d, e] = await Promise.all([
        sb.from("equipment").select("status,risk_level"),
        sb.from("reports").select("*").order("created_at"),
        sb.from("report_sections").select("id,report_id,number,status,estimated_pages,sort_order"),
        sb.from("tasks").select("*").neq("status", "Tamamlandı").order("due_date", { ascending: true, nullsFirst: false }),
        sb.from("task_assignees").select("task_id,user_id").order("assigned_at"),
      ]);
      const m = new Map<string, string[]>();
      for (const r of e.data ?? []) m.set(r.task_id, [...(m.get(r.task_id) ?? []), r.user_id]);
      setAssign(m);
      setEq((a.data as Eq[]) ?? []);
      setReports((b.data as Report[]) ?? []);
      setSecs((c.data as Sec[]) ?? []);
      setTasks((d.data as Task[]) ?? []);
    };
    load();
    // Özet kartları da canlı güncellensin
    let timer: ReturnType<typeof setTimeout>;
    const debounced = () => { clearTimeout(timer); timer = setTimeout(load, 800); };
    const ch = sb
      .channel("dashboard-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "equipment" }, debounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "report_sections" }, debounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, debounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "task_assignees" }, debounced)
      .subscribe();
    return () => { sb.removeChannel(ch); clearTimeout(timer); };
  }, [sb]);

  const risky = eq.filter((e) => e.risk_level !== "Yok").length;
  const whoOf = (t: Task) => assign.get(t.id) ?? [];
  const myTasks = tasks.filter((t) => whoOf(t).includes(me.id));

  return (
    <div>
      <PageHeader title={`Merhaba ${me.full_name.split(" ")[0] || ""}`.trim()} subtitle="Takımın son durumu" />

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Ekipman */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Ekipmanlar</h2>
            <Link href="/ekipmanlar" className="text-xs text-accent hover:underline">Tümü</Link>
          </div>
          <div className="text-3xl font-semibold">{eq.length}</div>
          <div className="mt-3 space-y-1.5">
            {EQUIPMENT_STATUSES.map((s) => {
              const n = eq.filter((e) => e.status === s).length;
              return (
                <div key={s} className="flex items-center justify-between text-sm">
                  <Badge className={STATUS_COLORS[s]}>{s}</Badge>
                  <span className="tabular-nums text-ink">{n}</span>
                </div>
              );
            })}
          </div>
          {risky > 0 && (
            <div className="mt-3 flex items-center gap-1.5 rounded-md bg-warn/10 px-2 py-1.5 text-xs text-warn">
              <AlertTriangle size={14} /> {risky} ekipman gri alan / riskli
            </div>
          )}
        </Card>

        {/* Raporlar */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Raporlar</h2>
            <Link href="/raporlar" className="text-xs text-accent hover:underline">Tümü</Link>
          </div>
          <div className="space-y-5">
            {reports.map((r) => {
              const rs = secs.filter((s) => s.report_id === r.id);
              const { done, total, pct } = sectionProgress(rs, r.code);
              const pages = rs.reduce((n, s) => n + Number(s.estimated_pages || 0), 0);
              const pagePct = Math.min(100, (pages / r.page_limit) * 100);
              const over = pages > r.page_limit;
              return (
                <Link key={r.id} href={`/raporlar/${r.id}`} className="block">
                  <div className="text-sm font-medium">{r.code} · {r.title}</div>
                  <div className="mt-2 flex justify-between text-xs text-ink-muted">
                    <span>Bölümler tamamlandı</span><span data-testid="section-progress">{done}/{total} · %{pct}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-surface-2"><div className="h-2 rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>
                  <div className="mt-2 flex justify-between text-xs text-ink-muted">
                    <span>Tahmini sayfa</span>
                    <span className={clsx(over && "font-semibold text-err")}>{pages.toFixed(1)} / {r.page_limit}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-surface-2">
                    <div className={clsx("h-2 rounded-full", over ? "bg-err" : pagePct > 85 ? "bg-warn" : "bg-info")} style={{ width: `${pagePct}%` }} />
                  </div>
                </Link>
              );
            })}
            {!reports.length && <p className="text-sm text-ink-muted">Rapor yok.</p>}
          </div>
        </Card>

        {/* Görevler */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Açık görevler</h2>
            <Link href="/gorevler" className="text-xs text-accent hover:underline">Tümü</Link>
          </div>
          <div className="flex items-baseline gap-3">
            <div className="text-3xl font-semibold">{tasks.length}</div>
            <div className="text-sm text-ink-muted">{myTasks.length} tanesi sende</div>
          </div>
          <ul className="mt-3 space-y-1.5">
            {tasks.slice(0, 6).map((t) => {
              const late = t.due_date && new Date(t.due_date) < new Date(new Date().toDateString());
              return (
                <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{t.title}</span>
                  <span className={clsx("shrink-0 text-xs", late ? "text-err" : "text-ink-muted")}>
                    {whoOf(t).length === 1 ? nameOf(whoOf(t)[0]).split(" ")[0] : whoOf(t).length > 1 ? `${whoOf(t).length} kişi` : ""}
                    {t.due_date ? ` · ${new Date(t.due_date).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })}` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card className="mt-4 p-4">
        <h2 className="mb-2 text-sm font-semibold text-ink">Son değişiklikler <span className="ml-1 inline-block h-2 w-2 rounded-full bg-ok" title="Canlı" /></h2>
        <ActivityFeed limit={40} />
      </Card>
    </div>
  );
}
