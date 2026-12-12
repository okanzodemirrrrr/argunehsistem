"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { tr } from "date-fns/locale";
import { Cpu, FileText, ListChecks, BookOpen, ClipboardList, NotebookPen, FolderOpen } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Activity } from "@/lib/types";
import { ENTITY_LABELS, FIELD_LABELS } from "@/lib/constants";
import { useApp } from "./AppShell";
import { Empty, Spinner } from "./ui";

const ICONS: Record<string, typeof Cpu> = { equipment: Cpu, report_section: FileText, task: ListChecks, report: BookOpen, tyf: ClipboardList, report_draft: NotebookPen, member_document: FolderOpen };

/** Sadece ilgili öğenin kendi sayfasına giden bağlantılar. Rapor bölümü ve taslak satırları bilerek bağlantısız. */
function hrefOf(a: Activity) {
  if (!a.entity_id || a.action === "sildi") return null;
  if (a.entity_type === "equipment") return `/ekipmanlar/${a.entity_id}`;
  if (a.entity_type === "report") return `/raporlar/${a.entity_id}`;
  if (a.entity_type === "tyf") return `/raporlar/tyf`;
  return null;
}

/** Görev satırları: metin, bağlantı yok */
function taskSentence(a: Activity, nameOf: (id: string | null | undefined) => string, title: React.ReactNode) {
  const who = <span className="font-medium">{a.actor_id ? nameOf(a.actor_id) : "Sistem"}</span>;
  const d = a.details ?? {};
  switch (d.kind) {
    case "assign": {
      const tags = (d.tags ?? []).filter(Boolean);
      return <>{who} {d.count ?? 0} kişiye görev atadı: {title}{tags.length > 0 && <span className="text-ink-muted"> ({tags.join(", ")})</span>}</>;
    }
    case "complete":
      return d.for ? <>{who}, {nameOf(d.for)} adına görevi tamamladı: {title}</> : <>{who} görevi tamamladı: {title}</>;
    case "create": return <>{who} görev oluşturdu: {title}</>;
    case "delete": return <>{who} görevi sildi: {title}</>;
    default: return <>{who} görevi güncelledi: {title}</>;
  }
}

/** Taslak satırları: sade cümle, bağlantı yok (akıştan yönlendirme yapılmaz) */
function draftSentence(a: Activity, nameOf: (id: string | null | undefined) => string, title: React.ReactNode) {
  const who = <span className="font-medium">{a.actor_id ? nameOf(a.actor_id) : "Sistem"}</span>;
  const owner = a.details?.owner_id ? nameOf(a.details.owner_id) : "silinmiş bir üye";
  switch (a.details?.kind) {
    case "create": return <>{who} yeni taslak oluşturdu: {title}</>;
    case "admin_edit": return <>Admin {who}, {owner} adlı üyenin taslağını düzenledi: {title}</>;
    case "comment": return <>{who} taslağa yorum yazdı: {title}</>;
    default: return <>{who} taslağı güncelledi: {title}</>;
  }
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
    <ul className="divide-y divide-line">
      {items.map((a) => {
        const Icon = ICONS[a.entity_type] ?? FileText;
        const href = hrefOf(a);
        const changed = (a.details?.changed ?? []).map((k) => FIELD_LABELS[k] ?? k);
        const uniq = Array.from(new Set(changed));
        const title = <span className="font-medium text-ink">{a.entity_title || "(adsız)"}</span>;
        return (
          <li key={a.id} className="flex gap-3 py-2.5" data-testid="activity-row" data-type={a.entity_type}>
            <div className="mt-0.5 rounded-md bg-surface-2 p-1.5 text-ink-muted"><Icon size={15} /></div>
            <div className="min-w-0 flex-1 text-sm">
              {a.entity_type === "task" && a.details?.kind ? (
                <div className="text-ink" data-kind={a.details.kind}>{taskSentence(a, nameOf, title)}</div>
              ) : a.entity_type === "report_draft" ? (
                <div className="text-ink" data-kind={a.details?.kind}>{draftSentence(a, nameOf, title)}</div>
              ) : a.entity_type === "member_document" ? (
                <div className="text-ink">
                  <span className="font-medium">{a.actor_id ? nameOf(a.actor_id) : "Sistem"}</span>{" "}
                  {(a.details?.count ?? 1) > 1 ? `${a.details.count} belge yükledi` : <>bir belge yükledi: {title}</>}
                </div>
              ) : <div className="text-ink">
                <span className="font-medium">{a.actor_id ? nameOf(a.actor_id) : "Sistem"}</span>{" "}
                {ENTITY_LABELS[a.entity_type] ?? a.entity_type}{" "}
                {href ? <Link href={href} className="hover:underline">{title}</Link> : title}{" "}
                {a.action}
              </div>}
              {uniq.length > 0 && a.action === "güncelledi" && (
                <div className="truncate text-xs text-ink-muted">Değişen: {uniq.slice(0, 6).join(", ")}{uniq.length > 6 ? "…" : ""}</div>
              )}
              {(a.details?.diff?.length ?? 0) > 0 && (
                <ul className="mt-0.5 space-y-0.5 text-xs text-ink-muted" data-testid="activity-diff">
                  {a.details.diff!.slice(-6).map((d, i) => (
                    <li key={i} className="truncate">
                      <span className="text-ink">{d.key}</span>:{" "}
                      {d.old === null ? <span className="text-ok">+ {d.new}</span>
                        : d.new === null ? <span className="text-err line-through">{d.old}</span>
                        : <>{d.old} → <span className="text-ink">{d.new}</span></>}
                    </li>
                  ))}
                  {a.details.diff!.length > 6 && <li>… {a.details.diff!.length - 6} değişiklik daha</li>}
                </ul>
              )}
            </div>
            <time className="shrink-0 text-xs text-ink-muted" title={new Date(a.created_at).toLocaleString("tr-TR")}>
              {formatDistanceToNow(new Date(a.created_at), { addSuffix: true, locale: tr })}
            </time>
          </li>
        );
      })}
    </ul>
  );
}
