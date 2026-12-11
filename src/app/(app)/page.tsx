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

  useEffect(() => {
    const load = async () => {
      const [a, b, c, d] = await Promise.all([
        sb.from("equipment").select("status,risk_level"),
        sb.from("reports").select("*").order("created_at"),
        sb.from("report_sections").select("id,report_id,number,status,estimated_pages,sort_order"),
        sb.from("tasks").select("*").neq("status", "Tamamlandı").order("due_date", { ascending: true, nullsFirst: false }),
      ]);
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
      .subscribe();
    return () => { sb.removeChannel(ch); clearTimeout(timer); };
  }, [sb]);

  const risky = eq.filter((e) => e.risk_level !== "Yok").length;
  const myTasks = tasks.filter((t) => t.assignee_id === me.id);

  return (
    <div>
      <PageHeader title={`Merhaba ${me.full_name.split(" ")[0] || ""}`.trim()} subtitle="Takımın son durumu" />

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Ekipman */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">Ekipmanlar</h2>
            <Link href="/ekipmanlar" className="text-xs text-teal-700 hover:underline">Tümü</Link>
          </div>
          <div className="text-3xl font-semibold">{eq.length}</div>
          <div className="mt-3 space-y-1.5">
            {EQUIPMENT_STATUSES.map((s) => {
              const n = eq.filter((e) => e.status === s).length;
              return (
                <div key={s} className="flex items-center justify-between text-sm">
                  <Badge className={STATUS_COLORS[s]}>{s}</Badge>
                  <span className="tabular-nums text-slate-700">{n}</span>
                </div>
              );
            })}
          </div>
          {risky > 0 && (
            <div className="mt-3 flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
              <AlertTriangle size={14} /> {risky} ekipman gri alan / riskli
            </div>
          )}
        </Card>

        {/* Raporlar */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">Raporlar</h2>
            <Link href="/raporlar" className="text-xs text-teal-700 hover:underline">Tümü</Link>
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
                  <div className="mt-2 flex justify-between text-xs text-slate-500">
                    <span>Bölümler tamamlandı</span><span data-testid="section-progress">{done}/{total} · %{pct}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-teal-600" style={{ width: `${pct}%` }} /></div>
                  <div className="mt-2 flex justify-between text-xs text-slate-500">
                    <span>Tahmini sayfa</span>
                    <span className={clsx(over && "font-semibold text-red-600")}>{pages.toFixed(1)} / {r.page_limit}</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-slate-100">
                    <div className={clsx("h-2 rounded-full", over ? "bg-red-500" : pagePct > 85 ? "bg-amber-500" : "bg-blue-600")} style={{ width: `${pagePct}%` }} />
                  </div>
                </Link>
              );
            })}
            {!reports.length && <p className="text-sm text-slate-500">Rapor yok.</p>}
          </div>
        </Card>

        {/* Görevler */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-700">Açık görevler</h2>
            <Link href="/gorevler" className="text-xs text-teal-700 hover:underline">Tümü</Link>
          </div>
          <div className="flex items-baseline gap-3">
            <div className="text-3xl font-semibold">{tasks.length}</div>
            <div className="text-sm text-slate-500">{myTasks.length} tanesi sende</div>
          </div>
          <ul className="mt-3 space-y-1.5">
            {tasks.slice(0, 6).map((t) => {
              const late = t.due_date && new Date(t.due_date) < new Date(new Date().toDateString());
              return (
                <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="truncate">{t.title}</span>
                  <span className={clsx("shrink-0 text-xs", late ? "text-red-600" : "text-slate-400")}>
                    {t.assignee_id ? nameOf(t.assignee_id).split(" ")[0] : ""}
                    {t.due_date ? ` · ${new Date(t.due_date).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })}` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      </div>

      <Card className="mt-4 p-4">
        <h2 className="mb-2 text-sm font-semibold text-slate-700">Son değişiklikler <span className="ml-1 inline-block h-2 w-2 rounded-full bg-emerald-500" title="Canlı" /></h2>
        <ActivityFeed limit={40} />
      </Card>
    </div>
  );
}
