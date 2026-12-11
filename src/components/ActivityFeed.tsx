"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { tr } from "date-fns/locale";
import { Cpu, FileText, ListChecks, BookOpen, ClipboardList } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Activity } from "@/lib/types";
import { ENTITY_LABELS, FIELD_LABELS } from "@/lib/constants";
import { useApp } from "./AppShell";
import { Empty, Spinner } from "./ui";

const ICONS: Record<string, typeof Cpu> = { equipment: Cpu, report_section: FileText, task: ListChecks, report: BookOpen, tyf: ClipboardList };

/** Sadece ilgili öğenin kendi sayfasına giden bağlantılar. Rapor bölümü satırları bilerek bağlantısız. */
function hrefOf(a: Activity) {
  if (!a.entity_id || a.action === "sildi") return null;
  if (a.entity_type === "equipment") return `/ekipmanlar/${a.entity_id}`;
  if (a.entity_type === "report") return `/raporlar/${a.entity_id}`;
  if (a.entity_type === "task") return `/gorevler`;
  if (a.entity_type === "tyf") return `/raporlar/tyf`;
  return null;
}

export function ActivityFeed({ entityId, limit = 30 }: { entityId?: string; limit?: number }) {
  const sb = supabaseBrowser();
  const { nameOf } = useApp();
  const [items, setItems] = useState<Activity[] | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    let q = sb.from("activity_log").select("*").order("created_at", { ascending: false }).limit(limit);
    if (entityId) q = q.eq("entity_id", entityId);
    q.then(({ data }) => setItems((data as Activity[]) ?? []));

    const ch = sb
      .channel(`activity-${entityId ?? "all"}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "activity_log" }, (payload) => {
        const row = payload.new as Activity;
        if (!row?.id || (entityId && row.entity_id !== entityId)) return;
        setItems((prev) => {
          const rest = (prev ?? []).filter((x) => x.id !== row.id);
          return [row, ...rest].slice(0, limit);
        });
      })
      .subscribe();
    // "x dakika önce" metinlerini tazele
    const t = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => {
      sb.removeChannel(ch);
      clearInterval(t);
    };
  }, [sb, entityId, limit]);

  if (!items) return <div className="flex justify-center p-6"><Spinner /></div>;
  if (!items.length) return <Empty>Henüz değişiklik yok.</Empty>;

  return (
    <ul className="divide-y divide-slate-100">
      {items.map((a) => {
        const Icon = ICONS[a.entity_type] ?? FileText;
        const href = hrefOf(a);
        const changed = (a.details?.changed ?? []).map((k) => FIELD_LABELS[k] ?? k);
        const uniq = Array.from(new Set(changed));
        const title = <span className="font-medium text-slate-900">{a.entity_title || "(adsız)"}</span>;
        return (
          <li key={a.id} className="flex gap-3 py-2.5" data-testid="activity-row" data-type={a.entity_type}>
            <div className="mt-0.5 rounded-md bg-slate-100 p-1.5 text-slate-600"><Icon size={15} /></div>
            <div className="min-w-0 flex-1 text-sm">
              <div className="text-slate-700">
                <span className="font-medium">{a.actor_id ? nameOf(a.actor_id) : "Sistem"}</span>{" "}
                {ENTITY_LABELS[a.entity_type] ?? a.entity_type}{" "}
                {href ? <Link href={href} className="hover:underline">{title}</Link> : title}{" "}
                {a.action}
              </div>
              {uniq.length > 0 && a.action === "güncelledi" && (
                <div className="truncate text-xs text-slate-500">Değişen: {uniq.slice(0, 6).join(", ")}{uniq.length > 6 ? "…" : ""}</div>
              )}
              {(a.details?.diff?.length ?? 0) > 0 && (
                <ul className="mt-0.5 space-y-0.5 text-xs text-slate-500" data-testid="activity-diff">
                  {a.details.diff!.slice(-6).map((d, i) => (
                    <li key={i} className="truncate">
                      <span className="text-slate-700">{d.key}</span>:{" "}
                      {d.old === null ? <span className="text-emerald-700">+ {d.new}</span>
                        : d.new === null ? <span className="text-red-600 line-through">{d.old}</span>
                        : <>{d.old} → <span className="text-slate-800">{d.new}</span></>}
                    </li>
                  ))}
                  {a.details.diff!.length > 6 && <li>… {a.details.diff!.length - 6} değişiklik daha</li>}
                </ul>
              )}
            </div>
            <time className="shrink-0 text-xs text-slate-400" title={new Date(a.created_at).toLocaleString("tr-TR")}>
              {formatDistanceToNow(new Date(a.created_at), { addSuffix: true, locale: tr })}
            </time>
          </li>
        );
      })}
    </ul>
  );
}
