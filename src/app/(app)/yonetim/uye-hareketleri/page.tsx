"use client";
import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import clsx from "clsx";
import { ArrowDown, ArrowUp } from "lucide-react";
import { useApp } from "@/components/AppShell";
import { supabaseBrowser } from "@/lib/supabase/client";
import { addDays, formatDateTime, formatDuration, istanbulDate, istanbulWeekday, relative } from "@/lib/activity";
import { Card, Field, Input, PageHeader, Select } from "@/components/ui";
import {
  ActivityTabs, MissingTables, Sparkline, Stat, StatusBadge, UpdatedLabel, adminRefresh, isMissing, useAutoRefresh,
  type DailyStat, type Overview,
} from "@/components/activity/parts";

type Row = {
  id: string; name: string; o: Overview | undefined; today: number; range: number; total: number; sessions: number; activeDays: number;
  docs: number; drafts: number; edits: number; spark: number[]; lastLogin: string | null; lastEnd: string | null;
};
type SortKey = "name" | "status" | "lastLogin" | "lastEnd" | "today" | "range" | "total" | "sessions" | "activeDays" | "reads" | "edits";
type Flag = "" | "7gun" | "hic" | "bugun";

type SortState = { k: SortKey; asc: boolean };
function H({ k, sort, onSort, children, className }: { k: SortKey; sort: SortState; onSort: (s: SortState) => void; children: React.ReactNode; className?: string }) {
  return (
    <th scope="col" className={clsx("whitespace-nowrap px-2 py-2 font-medium", className)} aria-sort={sort.k === k ? (sort.asc ? "ascending" : "descending") : "none"}>
      <button onClick={() => onSort({ k, asc: sort.k === k ? !sort.asc : k === "name" })} className="inline-flex min-h-9 items-center gap-1 hover:text-ink">
        {children}{sort.k === k && (sort.asc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
      </button>
    </th>
  );
}

export default function ActivitySummary() {
  const sb = supabaseBrowser();
  const router = useRouter();
  const { profiles, nameOf } = useApp();
  const today = istanbulDate();
  const [preset, setPreset] = useState("7");
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [overview, setOverview] = useState<Overview[]>([]);
  const [stats, setStats] = useState<DailyStat[]>([]);
  const [missing, setMissing] = useState(false);
  const [sort, setSort] = useState<SortState>({ k: "status", asc: false });
  const [flag, setFlag] = useState<Flag>("");

  const weekStart = addDays(today, -istanbulWeekday(new Date().toISOString()));
  const last7 = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)), [today]);
  const fetchFrom = [from, weekStart, last7[0]].sort()[0];

  const load = useCallback(async () => {
    await adminRefresh();
    const [o, s] = await Promise.all([
      sb.rpc("act_overview"),
      sb.from("member_daily_stats").select("*").gte("date", fetchFrom).lte("date", [to, today].sort()[1]).limit(5000),
    ]);
    if (isMissing(o.error?.code) || isMissing(s.error?.code)) { setMissing(true); return; }
    setOverview((o.data as Overview[]) ?? []);
    setStats((s.data as DailyStat[]) ?? []);
  }, [sb, fetchFrom, to, today]);
  const { updatedAt, busy, refresh } = useAutoRefresh(load);

  function choose(p: string) {
    setPreset(p);
    if (p === "ozel") return;
    const n = Number(p);
    setFrom(addDays(today, -(n - 1)));
    setTo(today);
  }

  const rows: Row[] = useMemo(() => profiles.map((p) => {
    const mine = stats.filter((s) => s.user_id === p.id);
    const inRange = mine.filter((s) => s.date >= from && s.date <= to);
    const sum = (arr: DailyStat[], k: keyof DailyStat) => arr.reduce((a, s) => a + (Number(s[k]) || 0), 0);
    const o = overview.find((x) => x.user_id === p.id);
    return {
      id: p.id, name: p.full_name || p.email, o,
      today: sum(mine.filter((s) => s.date === today), "active_seconds"),
      range: sum(inRange, "active_seconds"),
      total: o?.total_active ?? 0,
      sessions: sum(inRange, "session_count"),
      activeDays: inRange.filter((s) => s.active_seconds > 0 || s.session_count > 0).length,
      docs: sum(inRange, "documents_read"), drafts: sum(inRange, "drafts_read"), edits: sum(inRange, "edits"),
      spark: last7.map((d) => mine.find((s) => s.date === d)?.active_seconds ?? 0),
      lastLogin: o?.last_login_at ?? null,
      lastEnd: o?.online ? null : (o?.last_end_at ?? o?.last_seen_at ?? null),
    };
  }), [profiles, stats, overview, from, to, today, last7]);

  const sevenAgo = addDays(today, -7);
  const flags: Record<Exclude<Flag, "">, (r: Row) => boolean> = {
    "7gun": (r) => !!r.lastLogin && istanbulDate(new Date(r.lastLogin)) <= sevenAgo && !r.o?.online,
    hic: (r) => !r.lastLogin,
    bugun: (r) => !r.o?.online && (!r.lastLogin || istanbulDate(new Date(r.lastLogin)) !== today),
  };
  const statusRank = (r: Row) => (r.o?.online ? 2 : r.lastLogin ? 1 : 0);
  const val = (r: Row): string | number => {
    switch (sort.k) {
      case "name": return r.name.toLocaleLowerCase("tr");
      case "status": return statusRank(r) * 1e13 + (r.lastLogin ? new Date(r.lastLogin).getTime() : 0);
      case "lastLogin": return r.lastLogin ? new Date(r.lastLogin).getTime() : 0;
      case "lastEnd": return r.lastEnd ? new Date(r.lastEnd).getTime() : 0;
      case "reads": return r.docs + r.drafts;
      default: return r[sort.k];
    }
  };
  const shown = rows.filter((r) => !flag || flags[flag](r)).sort((a, b) => {
    const x = val(a), y = val(b);
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.asc ? 1 : -1);
  });

  const online = rows.filter((r) => r.o?.online);
  const lastLogin = [...overview].filter((o) => o.last_login_at).sort((a, b) => b.last_login_at!.localeCompare(a.last_login_at!))[0];
  const lastEnd = [...overview].filter((o) => o.last_end_at).sort((a, b) => b.last_end_at!.localeCompare(a.last_end_at!))[0];
  const todayTotal = stats.filter((s) => s.date === today).reduce((a, s) => a + s.active_seconds, 0);
  const weekTotal = stats.filter((s) => s.date >= weekStart && s.date <= today).reduce((a, s) => a + s.active_seconds, 0);

  const rangeLabel = preset === "ozel" ? "Aralık" : preset === "1" ? "Bugün" : `${preset} gün`;

  return (
    <div className="min-w-0">
      <PageHeader title="Üye Hareketleri" subtitle="Sadece admin görür. Süreler sitede etkileşimli geçen zamandır." actions={<UpdatedLabel at={updatedAt} busy={busy} onRefresh={refresh} />} />
      <ActivityTabs />
      {missing ? <MissingTables /> : (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
            <Stat testid="card-online" label="Şu an çevrimiçi" value={`${online.length} üye`} sub={online.map((r) => r.name).join(", ") || "Kimse yok"} />
            <Stat testid="card-last-login" label="Son giriş" value={lastLogin ? nameOf(lastLogin.user_id) : "—"} sub={lastLogin ? `${formatDateTime(lastLogin.last_login_at)} · ${relative(lastLogin.last_login_at)}` : undefined} />
            <Stat testid="card-last-logout" label="Son çıkış" value={lastEnd ? nameOf(lastEnd.user_id) : "—"} sub={lastEnd ? `${formatDateTime(lastEnd.last_end_at)} · ${lastEnd.last_end_reason}` : undefined} />
            <Stat testid="card-today" label="Bugün toplam aktif süre" value={formatDuration(todayTotal)} />
            <Stat testid="card-week" label="Bu hafta toplam aktif süre" value={formatDuration(weekTotal)} sub="Pazartesiden bu yana" />
          </div>

          <div className="mt-5 flex flex-wrap items-end gap-2">
            <Field label="Tarih aralığı" className="w-40">
              <Select value={preset} onChange={(e) => choose(e.target.value)} className="h-11" data-testid="range-preset">
                <option value="1">Bugün</option><option value="7">Son 7 gün</option><option value="30">Son 30 gün</option><option value="90">Son 90 gün</option><option value="ozel">Özel</option>
              </Select>
            </Field>
            {preset === "ozel" && (
              <>
                <Field label="Başlangıç" className="w-40"><Input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-11" /></Field>
                <Field label="Bitiş" className="w-40"><Input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} className="h-11" /></Field>
              </>
            )}
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Hızlı filtre">
              {([["", "Tümü"], ["7gun", "7+ gündür girmeyenler"], ["hic", "Hiç girmeyenler"], ["bugun", "Bugün girmeyenler"]] as [Flag, string][]).map(([k, l]) => {
                const n = k ? rows.filter(flags[k]).length : rows.length;
                return (
                  <button key={k} onClick={() => setFlag(k)} aria-pressed={flag === k}
                    className={clsx("min-h-11 rounded-full border px-3 text-xs", flag === k ? "border-accent bg-glow text-ink" : "border-line-strong text-ink-muted hover:text-ink")}>
                    {l} <span className="font-semibold">({n})</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Geniş ekran: tablo (kendi içinde kayar) */}
          <Card className="mt-3 hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm" data-testid="member-table">
              <thead className="border-b border-line text-xs text-ink-muted">
                <tr>
                  <H sort={sort} onSort={setSort} k="name">Üye</H><H sort={sort} onSort={setSort} k="status">Durum</H><H sort={sort} onSort={setSort} k="lastLogin">Son giriş</H><H sort={sort} onSort={setSort} k="lastEnd">Son çıkış / görülme</H>
                  <H sort={sort} onSort={setSort} k="today" className="text-right">Bugün</H><H sort={sort} onSort={setSort} k="range" className="text-right">{rangeLabel}</H><H sort={sort} onSort={setSort} k="total" className="text-right">Toplam</H>
                  <H sort={sort} onSort={setSort} k="sessions" className="text-right">Oturum</H><H sort={sort} onSort={setSort} k="activeDays" className="text-right">Aktif gün</H>
                  <H sort={sort} onSort={setSort} k="reads" className="text-right">Okunan belge / taslak</H><H sort={sort} onSort={setSort} k="edits" className="text-right">Düzenleme</H>
                  <th scope="col" className="px-2 py-2 font-medium">Son 7 gün</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} onClick={() => router.push(`/yonetim/uye-hareketleri/uye/${r.id}`)} className="cursor-pointer border-b border-line last:border-0 hover:bg-surface-2" data-testid={`row-${r.id}`}>
                    <td className="px-2 py-2 font-medium"><Link href={`/yonetim/uye-hareketleri/uye/${r.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">{r.name}</Link></td>
                    <td className="px-2 py-2"><StatusBadge o={r.o} /></td>
                    <td className="whitespace-nowrap px-2 py-2" data-cell="last-login">{r.lastLogin ? <span title={relative(r.lastLogin)}>{formatDateTime(r.lastLogin)}</span> : "—"}</td>
                    <td className="whitespace-nowrap px-2 py-2" data-cell="last-end">
                      {r.o?.online ? <span className="text-ok">şu an sitede</span> : r.lastEnd ? <>{formatDateTime(r.lastEnd)}{r.o?.last_end_reason && <span className="block text-xs text-ink-muted">{r.o.last_end_reason}</span>}</> : "—"}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums" data-cell="today">{formatDuration(r.today)}</td>
                    <td className="px-2 py-2 text-right tabular-nums" data-cell="range">{formatDuration(r.range)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatDuration(r.total)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.sessions}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.activeDays}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.docs} / {r.drafts}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{r.edits}</td>
                    <td className="px-2 py-2"><Sparkline values={r.spark} days={last7} /></td>
                  </tr>
                ))}
                {shown.length === 0 && <tr><td colSpan={12} className="p-6 text-center text-ink-muted">Bu filtreye uyan üye yok.</td></tr>}
              </tbody>
            </table>
          </Card>

          {/* Dar ekran: kartlar */}
          <div className="mt-3 space-y-2 md:hidden">
            {shown.map((r) => (
              <Link key={r.id} href={`/yonetim/uye-hareketleri/uye/${r.id}`} className="block rounded-lg border border-line bg-surface p-3 active:bg-surface-2" data-testid={`card-${r.id}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate font-medium">{r.name}</span><StatusBadge o={r.o} />
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  <dt className="text-ink-muted">Son giriş</dt><dd className="text-right">{r.lastLogin ? formatDateTime(r.lastLogin) : "—"}</dd>
                  <dt className="text-ink-muted">Son çıkış</dt><dd className="text-right">{r.o?.online ? "şu an sitede" : r.lastEnd ? `${formatDateTime(r.lastEnd)}${r.o?.last_end_reason ? ` (${r.o.last_end_reason})` : ""}` : "—"}</dd>
                  <dt className="text-ink-muted">Bugün / {rangeLabel}</dt><dd className="text-right">{formatDuration(r.today)} / {formatDuration(r.range)}</dd>
                  <dt className="text-ink-muted">Toplam</dt><dd className="text-right">{formatDuration(r.total)}</dd>
                  <dt className="text-ink-muted">Oturum / aktif gün</dt><dd className="text-right">{r.sessions} / {r.activeDays}</dd>
                  <dt className="text-ink-muted">Okunan belge / taslak</dt><dd className="text-right">{r.docs} / {r.drafts}</dd>
                  <dt className="text-ink-muted">Düzenleme</dt><dd className="text-right">{r.edits}</dd>
                </dl>
                <div className="mt-2 flex items-center justify-between text-xs text-ink-muted"><span>Son 7 gün</span><Sparkline values={r.spark} days={last7} /></div>
              </Link>
            ))}
            {shown.length === 0 && <p className="p-6 text-center text-sm text-ink-muted">Bu filtreye uyan üye yok.</p>}
          </div>
        </>
      )}
    </div>
  );
}
