"use client";
import { useCallback, useMemo, useState } from "react";
import clsx from "clsx";
import { useApp } from "@/components/AppShell";
import { supabaseBrowser } from "@/lib/supabase/client";
import { TARGET_LABELS, addDays, formatDateTime } from "@/lib/activity";
import { Badge, Card, Empty, Field, Input, Modal, PageHeader, Select } from "@/components/ui";
import { Pager } from "@/components/activity/lists";
import { ActivityTabs, MissingTables, UpdatedLabel, isMissing, useAutoRefresh } from "@/components/activity/parts";

type Read = {
  reader_id: string; target_type: "belge" | "taslak" | "rapor_bolumu"; target_id: string; target_owner_id: string | null; target_title: string | null;
  first_read_at: string | null; last_read_at: string | null; read_count: number; download_count: number; last_download_at: string | null;
};
type Target = { type: Read["target_type"]; id: string; title: string; owner: string | null; archived: boolean };
const PAGE = 15;

export default function ReadingPage() {
  const sb = supabaseBrowser();
  const { profiles, nameOf } = useApp();
  const [reads, setReads] = useState<Read[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [missing, setMissing] = useState(false);
  const [f, setF] = useState({ type: "", from: "", to: "", reader: "", admins: false, unreadOnly: false });
  const [page, setPage] = useState(0);
  const [cell, setCell] = useState<{ reader: string; owner: string } | null>(null);

  const load = useCallback(async () => {
    const [r, d, t, s] = await Promise.all([
      sb.from("member_reads").select("*").limit(10000),
      sb.from("member_documents").select("id,title,owner_id,archived_at").limit(5000),
      sb.from("report_drafts").select("id,title,owner_id,archived_at").limit(5000),
      sb.from("report_sections").select("id,number,title").limit(5000),
    ]);
    if (isMissing(r.error?.code)) { setMissing(true); return; }
    setReads((r.data as Read[]) ?? []);
    setTargets([
      ...((d.data ?? []) as { id: string; title: string; owner_id: string; archived_at: string | null }[]).map((x) => ({ type: "belge" as const, id: x.id, title: x.title, owner: x.owner_id, archived: !!x.archived_at })),
      ...((t.data ?? []) as { id: string; title: string; owner_id: string; archived_at: string | null }[]).map((x) => ({ type: "taslak" as const, id: x.id, title: x.title, owner: x.owner_id, archived: !!x.archived_at })),
      ...((s.data ?? []) as { id: string; number: string; title: string }[]).map((x) => ({ type: "rapor_bolumu" as const, id: x.id, title: `${x.number} ${x.title}`, owner: null, archived: false })),
    ]);
  }, [sb]);
  const { updatedAt, busy, refresh } = useAutoRefresh(load);

  const isAdmin = useCallback((uid: string) => profiles.find((p) => p.id === uid)?.role === "admin", [profiles]);
  const filtered = useMemo(() => reads.filter((r) => {
    if (f.type && r.target_type !== f.type) return false;
    if (f.reader && r.reader_id !== f.reader) return false;
    if (!f.admins && isAdmin(r.reader_id)) return false;
    const last = [r.last_read_at, r.last_download_at].filter(Boolean).sort().pop();
    if (f.from && (!last || last < `${f.from}T00:00:00+03:00`)) return false;
    if (f.to && (!last || last >= `${addDays(f.to, 1)}T00:00:00+03:00`)) return false;
    return true;
  }), [reads, f, isAdmin]);

  const list = useMemo(() => {
    const byTarget = new Map<string, Read[]>();
    filtered.forEach((r) => byTarget.set(r.target_id, [...(byTarget.get(r.target_id) ?? []), r]));
    return targets
      .filter((t) => (!f.type ? t.type !== "rapor_bolumu" : t.type === f.type))
      .map((t) => ({ t, readers: (byTarget.get(t.id) ?? []).sort((a, b) => (b.last_read_at ?? "").localeCompare(a.last_read_at ?? "")) }))
      .filter((x) => !f.unreadOnly || x.readers.length === 0)
      .sort((a, b) => b.readers.reduce((n, r) => n + r.read_count, 0) - a.readers.reduce((n, r) => n + r.read_count, 0) || a.t.title.localeCompare(b.t.title, "tr"));
  }, [targets, filtered, f.type, f.unreadOnly]);

  // Okuyan × sahip matrisi (sahibin kendi açmaları zaten kaydedilmez; rapor bölümlerinin sahibi yok)
  const matrix = useMemo(() => {
    const m = new Map<string, { reads: number; downloads: number }>();
    filtered.filter((r) => r.target_owner_id && r.target_type !== "rapor_bolumu").forEach((r) => {
      const k = `${r.reader_id}|${r.target_owner_id}`;
      const v = m.get(k) ?? { reads: 0, downloads: 0 };
      m.set(k, { reads: v.reads + r.read_count, downloads: v.downloads + r.download_count });
    });
    return m;
  }, [filtered]);
  const people = profiles.filter((p) => f.admins || p.role !== "admin");
  const owners = profiles.filter((p) => targets.some((t) => t.owner === p.id));
  const cellRows = cell ? filtered.filter((r) => r.reader_id === cell.reader && r.target_owner_id === cell.owner && r.target_type !== "rapor_bolumu") : [];
  const set = (p: Partial<typeof f>) => { setPage(0); setF({ ...f, ...p }); };

  return (
    <div className="min-w-0">
      <PageHeader title="Üye Hareketleri" subtitle="Kim neyi okudu? Sahibin kendi açması sayılmaz; 10 dk içinde tekrar açma tek okuma sayılır." actions={<UpdatedLabel at={updatedAt} busy={busy} onRefresh={refresh} />} />
      <ActivityTabs />
      {missing ? <MissingTables /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Tür" className="w-[calc(50%-4px)] sm:w-40">
              <Select value={f.type} onChange={(e) => set({ type: e.target.value })} className="h-11" data-testid="read-type">
                <option value="">Belge + taslak</option><option value="belge">Belge</option><option value="taslak">Taslak</option><option value="rapor_bolumu">Rapor bölümü</option>
              </Select>
            </Field>
            <Field label="Okuyan" className="w-[calc(50%-4px)] sm:w-48">
              <Select value={f.reader} onChange={(e) => set({ reader: e.target.value })} className="h-11">
                <option value="">Herkes</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
              </Select>
            </Field>
            <Field label="Başlangıç" className="w-[calc(50%-4px)] sm:w-40"><Input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} className="h-11" /></Field>
            <Field label="Bitiş" className="w-[calc(50%-4px)] sm:w-40"><Input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} className="h-11" /></Field>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={f.admins} onChange={(e) => set({ admins: e.target.checked })} className="h-5 w-5 accent-accent" data-testid="include-admin" /> Admin okumalarını dahil et</label>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={f.unreadOnly} onChange={(e) => set({ unreadOnly: e.target.checked })} className="h-5 w-5 accent-accent" /> Sadece hiç okunmayanlar</label>
          </div>

          <Card className="p-4">
            <h2 className="mb-1 text-sm font-semibold">Okuyan × sahip matrisi</h2>
            <p className="mb-3 text-xs text-ink-muted">Satır: okuyan, sütun: belge/taslak sahibi. Hücre: okuma sayısı (indirme). Ayrıntı için hücreye dokunun.</p>
            {owners.length === 0 ? <Empty>Henüz belge veya taslak yok.</Empty> : (
              <div className="overflow-x-auto">
                <table className="text-sm" data-testid="read-matrix">
                  <thead>
                    <tr><th scope="col" className="sticky left-0 bg-surface px-2 py-1 text-left text-xs font-medium text-ink-muted">Okuyan ↓ / Sahip →</th>
                      {owners.map((o) => <th key={o.id} scope="col" className="whitespace-nowrap px-2 py-1 text-xs font-medium">{o.full_name || o.email}</th>)}</tr>
                  </thead>
                  <tbody>
                    {people.map((r) => (
                      <tr key={r.id} className="border-t border-line">
                        <th scope="row" className="sticky left-0 whitespace-nowrap bg-surface px-2 py-1 text-left font-medium">{r.full_name || r.email}</th>
                        {owners.map((o) => {
                          if (o.id === r.id) return <td key={o.id} className="px-2 py-1 text-center text-xs text-ink-muted" aria-label="kendi">kendi</td>;
                          const v = matrix.get(`${r.id}|${o.id}`);
                          return (
                            <td key={o.id} className="p-0.5 text-center">
                              <button disabled={!v} onClick={() => setCell({ reader: r.id, owner: o.id })} data-cell={`${r.id}|${o.id}`}
                                className={clsx("h-11 min-w-14 rounded-md px-2 tabular-nums", v ? "bg-glow font-semibold text-ink ring-1 ring-accent/50 hover:bg-surface-2" : "text-ink-muted")}
                                aria-label={`${r.full_name || r.email}, ${o.full_name || o.email} içeriklerini ${v?.reads ?? 0} kez okudu, ${v?.downloads ?? 0} kez indirdi`}>
                                {v ? <>{v.reads}{v.downloads ? <span className="text-xs font-normal"> ({v.downloads}↓)</span> : null}</> : "0"}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="p-4">
            <h2 className="mb-2 text-sm font-semibold">İçerik bazında ({list.length})</h2>
            {list.length === 0 ? <Empty>Bu filtreye uyan içerik yok.</Empty> : (
              <ul className="divide-y divide-line" data-testid="target-list">
                {list.slice(page * PAGE, page * PAGE + PAGE).map(({ t, readers }) => {
                  const total = readers.reduce((n, r) => n + r.read_count, 0);
                  const dl = readers.reduce((n, r) => n + r.download_count, 0);
                  return (
                    <li key={t.id} className="py-3" data-testid="target-row" data-title={t.title}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-ink-muted">{TARGET_LABELS[t.type]}</span>
                        <span className="min-w-0 break-words font-medium">{t.title}</span>
                        {t.owner && <span className="text-xs text-ink-muted">sahibi: {nameOf(t.owner)}</span>}
                        {t.archived && <Badge className="border border-dashed border-line-strong bg-transparent text-ink-muted ring-0">Arşiv</Badge>}
                        {readers.length === 0
                          ? <Badge className="border border-dashed border-warn/70 bg-transparent text-warn ring-0">Hiç okunmadı</Badge>
                          : <span className="text-xs">toplam <b data-cell="total">{total}</b> okuma{dl ? `, ${dl} indirme` : ""}</span>}
                      </div>
                      {readers.length > 0 && (
                        <ul className="mt-1 space-y-0.5 pl-3 text-xs text-ink-muted">
                          {readers.map((r) => (
                            <li key={r.reader_id} data-testid="reader-row">
                              <b className="text-ink">{nameOf(r.reader_id)}</b> · {r.read_count} kez
                              {r.first_read_at && ` · ilk ${formatDateTime(r.first_read_at)}`}{r.last_read_at && ` · son ${formatDateTime(r.last_read_at)}`}
                              {r.download_count > 0 && <> · <span className="text-ink">indirdi ({r.download_count})</span></>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <Pager page={page} size={PAGE} count={list.length} onPage={setPage} />
          </Card>
        </div>
      )}
      <Modal open={!!cell} onClose={() => setCell(null)} title={cell ? `${nameOf(cell.reader)} → ${nameOf(cell.owner)}` : ""}>
        <ul className="divide-y divide-line text-sm" data-testid="cell-detail">
          {cellRows.map((r) => (
            <li key={r.target_id} className="py-2">
              <div><span className="text-ink-muted">{TARGET_LABELS[r.target_type]}:</span> {r.target_title ?? "(adsız)"}</div>
              <div className="text-xs text-ink-muted">
                {r.read_count} kez okudu{r.first_read_at && ` · ilk ${formatDateTime(r.first_read_at)}`}{r.last_read_at && ` · son ${formatDateTime(r.last_read_at)}`}
                {r.download_count > 0 && ` · ${r.download_count} kez indirdi (son ${formatDateTime(r.last_download_at)})`}
              </div>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}
