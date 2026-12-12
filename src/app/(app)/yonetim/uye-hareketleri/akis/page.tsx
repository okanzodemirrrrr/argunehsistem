"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { useApp } from "@/components/AppShell";
import { supabaseBrowser } from "@/lib/supabase/client";
import { EVENT_LABELS, type MemberEvent } from "@/lib/activity";
import { applyEventFilters, filtersToSearch, type EventFilters } from "@/lib/activity-filters";
import { Card, Field, Input, PageHeader, Select } from "@/components/ui";
import { EventRows, Pager } from "@/components/activity/lists";
import { ActivityTabs, MissingTables, UpdatedLabel, isMissing, useAutoRefresh } from "@/components/activity/parts";

const PAGE = 50;

export default function ActivityFeedAll() {
  const sb = supabaseBrowser();
  const { profiles, nameOf } = useApp();
  const [f, setF] = useState<EventFilters>({});
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ rows: MemberEvent[]; count: number }>({ rows: [], count: 0 });
  const [missing, setMissing] = useState(false);
  const [fresh, setFresh] = useState(0);
  const pageRef = useRef(page);
  useEffect(() => { pageRef.current = page; }, [page]);

  const load = useCallback(async () => {
    const { data: rows, count, error } = await applyEventFilters(sb.from("member_events").select("*", { count: "exact" }), f)
      .order("created_at", { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (isMissing(error?.code)) { setMissing(true); return; }
    setData({ rows: (rows as MemberEvent[]) ?? [], count: count ?? 0 });
    setFresh(0);
  }, [sb, f, page]);
  const { updatedAt, busy, refresh } = useAutoRefresh(load, 60_000);
  useEffect(() => { void refresh(); }, [f, page, refresh]);

  // Gerçek zamanlı: yeni olay gelince ilk sayfadaysak yenile, değilsek sayacı artır (RLS realtime'da da geçerli: sadece admin alır)
  useEffect(() => {
    let t: number | undefined;
    const ch = sb.channel("member-events-admin")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "member_events" }, () => {
        if (pageRef.current === 0) { window.clearTimeout(t); t = window.setTimeout(() => void refresh(), 800); }
        else setFresh((n) => n + 1);
      })
      .subscribe();
    return () => { window.clearTimeout(t); void sb.removeChannel(ch); };
  }, [sb, refresh]);

  // Arama kutusu: yazmayı bitirince uygula
  useEffect(() => {
    const t = window.setTimeout(() => { setPage(0); setF((cur) => (cur.q === (q || undefined) ? cur : { ...cur, q: q || undefined })); }, 400);
    return () => window.clearTimeout(t);
  }, [q]);
  const set = (p: Partial<EventFilters>) => { setPage(0); setF({ ...f, ...p }); };
  const csvHref = `/api/admin/activity/export?${filtersToSearch(f)}`;

  return (
    <div className="min-w-0">
      <PageHeader title="Üye Hareketleri" subtitle="Tüm üyelerin hareketleri, canlı." actions={<UpdatedLabel at={updatedAt} busy={busy} onRefresh={refresh} />} />
      <ActivityTabs />
      {missing ? <MissingTables /> : (
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <Field label="Üye" className="w-[calc(50%-4px)] sm:w-48">
              <Select value={f.user ?? ""} onChange={(e) => set({ user: e.target.value || undefined })} className="h-11" data-testid="feed-user">
                <option value="">Herkes</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
              </Select>
            </Field>
            <Field label="Olay türü" className="w-[calc(50%-4px)] sm:w-56">
              <Select value={f.type ?? ""} onChange={(e) => set({ type: e.target.value || undefined })} className="h-11" data-testid="feed-type">
                <option value="">Hepsi</option>{Object.entries(EVENT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Başlangıç" className="w-[calc(50%-4px)] sm:w-40"><Input type="date" value={f.from ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} className="h-11" /></Field>
            <Field label="Bitiş" className="w-[calc(50%-4px)] sm:w-40"><Input type="date" value={f.to ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} className="h-11" /></Field>
            <Field label="Ara (başlık, sayfa, tür)" className="w-full sm:w-56"><Input type="search" value={q} onChange={(e) => setQ(e.target.value)} className="h-11" data-testid="feed-q" /></Field>
            <a href={csvHref} download className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line-strong px-3 text-sm hover:bg-surface-2" data-testid="csv-export">
              <Download size={15} /> CSV indir
            </a>
          </div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <span data-testid="feed-count">{data.count} hareket</span>
            {fresh > 0 && <button onClick={() => setPage(0)} className="min-h-11 rounded-md px-2 text-accent hover:underline">{fresh} yeni hareket — en başa git</button>}
          </div>
          <EventRows rows={data.rows} nameOf={nameOf} showUser />
          <Pager page={page} size={PAGE} count={data.count} onPage={setPage} />
        </Card>
      )}
    </div>
  );
}
