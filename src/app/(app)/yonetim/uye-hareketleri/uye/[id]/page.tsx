"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { useApp } from "@/components/AppShell";
import { supabaseBrowser } from "@/lib/supabase/client";
import {
  EDIT_EVENTS, EVENT_LABELS, TARGET_LABELS, WEEKDAYS, addDays, describeTarget, formatDateTime, formatDuration, istanbulDate, istanbulHour,
  istanbulWeekday, relative, type MemberEvent,
} from "@/lib/activity";
import { Button, Card, Empty, Field, Input, PageHeader, Select } from "@/components/ui";
import { EventRows, Pager } from "@/components/activity/lists";
import { ActivityTabs, DailyBars, MissingTables, Stat, StatusBadge, UpdatedLabel, adminRefresh, isMissing, useAutoRefresh, type DailyStat, type Overview } from "@/components/activity/parts";

type Session = {
  id: string; started_at: string; last_seen_at: string; ended_at: string | null; end_reason: string | null; active_seconds: number;
  device_type: string | null; browser: string | null; ip_masked: string | null; ip_full: string | null; resumed: boolean;
};
type Read = { reader_id: string; target_type: string; target_id: string; target_owner_id: string | null; target_title: string | null; first_read_at: string | null; last_read_at: string | null; read_count: number; download_count: number; last_download_at: string | null };

const SESSION_PAGE = 10, EVENT_PAGE = 25;

export default function MemberActivity() {
  const { id } = useParams<{ id: string }>();
  const sb = supabaseBrowser();
  const { nameOf, profiles } = useApp();
  const today = istanbulDate();
  const [o, setO] = useState<Overview | undefined>();
  const [daily, setDaily] = useState<DailyStat[]>([]);
  const [recentSessions, setRecent] = useState<Session[]>([]);
  const [missing, setMissing] = useState(false);
  const [showIp, setShowIp] = useState(false);
  const [sPage, setSPage] = useState(0);
  const [sessions, setSessions] = useState<{ rows: Session[]; count: number }>({ rows: [], count: 0 });
  const [ef, setEf] = useState({ type: "", from: "", to: "" });
  const [ePage, setEPage] = useState(0);
  const [events, setEvents] = useState<{ rows: MemberEvent[]; count: number }>({ rows: [], count: 0 });
  const [reads, setReads] = useState<Read[]>([]);
  const [readers, setReaders] = useState<Read[]>([]);
  const [changes, setChanges] = useState<{ type: string; n: number }[]>([]);
  const profile = profiles.find((p) => p.id === id);

  const load = useCallback(async () => {
    await adminRefresh();
    const since30 = addDays(today, -29);
    const [ov, ds, rs, r1, r2, ch] = await Promise.all([
      sb.rpc("act_overview"),
      sb.from("member_daily_stats").select("*").eq("user_id", id).order("date").limit(5000),
      sb.from("member_sessions").select("*").eq("user_id", id).gte("started_at", `${addDays(today, -89)}T00:00:00+03:00`).limit(2000),
      sb.from("member_reads").select("*").eq("reader_id", id).order("last_read_at", { ascending: false, nullsFirst: false }).limit(200),
      sb.from("member_reads").select("*").eq("target_owner_id", id).neq("reader_id", id).order("last_read_at", { ascending: false, nullsFirst: false }).limit(200),
      sb.from("member_events").select("event_type,repeat_count").eq("user_id", id).in("event_type", EDIT_EVENTS).gte("created_at", `${since30}T00:00:00+03:00`).limit(5000),
    ]);
    if (isMissing(ov.error?.code) || isMissing(ds.error?.code)) { setMissing(true); return; }
    setO((ov.data as Overview[] | null)?.find((x) => x.user_id === id));
    setDaily((ds.data as DailyStat[]) ?? []);
    setRecent((rs.data as Session[]) ?? []);
    setReads((r1.data as Read[]) ?? []);
    setReaders((r2.data as Read[]) ?? []);
    const m = new Map<string, number>();
    for (const e of (ch.data ?? []) as { event_type: string; repeat_count: number }[]) m.set(e.event_type, (m.get(e.event_type) ?? 0) + e.repeat_count);
    setChanges([...m].map(([type, n]) => ({ type, n })).sort((a, b) => b.n - a.n));
  }, [sb, id, today]);
  const { updatedAt, busy, refresh } = useAutoRefresh(load);

  useEffect(() => {
    sb.from("member_sessions").select("*", { count: "exact" }).eq("user_id", id).order("started_at", { ascending: false })
      .range(sPage * SESSION_PAGE, sPage * SESSION_PAGE + SESSION_PAGE - 1)
      .then(({ data, count }) => setSessions({ rows: (data as Session[]) ?? [], count: count ?? 0 }));
  }, [sb, id, sPage, updatedAt]);

  useEffect(() => {
    let q = sb.from("member_events").select("*", { count: "exact" }).eq("user_id", id);
    if (ef.type) q = q.eq("event_type", ef.type);
    if (ef.from) q = q.gte("created_at", `${ef.from}T00:00:00+03:00`);
    if (ef.to) q = q.lt("created_at", `${addDays(ef.to, 1)}T00:00:00+03:00`);
    q.order("created_at", { ascending: false }).range(ePage * EVENT_PAGE, ePage * EVENT_PAGE + EVENT_PAGE - 1)
      .then(({ data, count }) => setEvents({ rows: (data as MemberEvent[]) ?? [], count: count ?? 0 }));
  }, [sb, id, ef, ePage, updatedAt]);

  const days30 = useMemo(() => Array.from({ length: 30 }, (_, i) => addDays(today, i - 29)), [today]);
  const totals = useMemo(() => {
    const active = daily.reduce((a, d) => a + d.active_seconds, 0);
    const sessionCount = daily.reduce((a, d) => a + d.session_count, 0);
    const first = daily.find((d) => d.first_login_at)?.first_login_at ?? null;
    const byWd = Array(7).fill(0) as number[];
    daily.forEach((d) => { byWd[istanbulWeekday(`${d.date}T12:00:00+03:00`)] += d.active_seconds; });
    const byHour = Array(24).fill(0) as number[];
    recentSessions.forEach((s) => { byHour[istanbulHour(s.started_at)] += Math.max(s.active_seconds, 1); });
    const wd = byWd.some(Boolean) ? WEEKDAYS[byWd.indexOf(Math.max(...byWd))] : "—";
    const hr = byHour.some(Boolean) ? byHour.indexOf(Math.max(...byHour)) : -1;
    const ended = recentSessions.filter((s) => s.ended_at);
    const avg = ended.length ? ended.reduce((a, s) => a + s.active_seconds, 0) / ended.length : 0;
    return { active, sessionCount, first, wd, hour: hr < 0 ? "—" : `${String(hr).padStart(2, "0")}:00–${String((hr + 1) % 24).padStart(2, "0")}:00`, avg };
  }, [daily, recentSessions]);

  const ip = (s: Session) => (showIp ? s.ip_full ?? s.ip_masked : s.ip_masked) ?? "—";
  const wall = (s: Session) => Math.max(0, (new Date(s.ended_at ?? s.last_seen_at).getTime() - new Date(s.started_at).getTime()) / 1000);

  return (
    <div className="min-w-0">
      <Link href="/yonetim/uye-hareketleri" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-muted hover:text-ink"><ArrowLeft size={14} /> Üye Hareketleri</Link>
      <PageHeader title={profile ? profile.full_name || profile.email : nameOf(id)} subtitle={profile?.email} actions={<><StatusBadge o={o} /><UpdatedLabel at={updatedAt} busy={busy} onRefresh={refresh} /></>} />
      <ActivityTabs />
      {missing ? <MissingTables /> : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat testid="d-total" label="Toplam aktif süre" value={formatDuration(totals.active)} />
            <Stat testid="d-sessions" label="Oturum sayısı" value={totals.sessionCount} sub={`Ortalama oturum: ${formatDuration(totals.avg)}`} />
            <Stat testid="d-first" label="İlk giriş" value={totals.first ? formatDateTime(totals.first) : "—"} />
            <Stat testid="d-last" label="Son giriş" value={o?.last_login_at ? formatDateTime(o.last_login_at) : "—"} sub={o?.last_login_at ? relative(o.last_login_at) : undefined} />
            <Stat testid="d-last-end" label="Son çıkış" value={o?.last_end_at ? formatDateTime(o.last_end_at) : "—"} sub={o?.last_end_reason ?? undefined} />
            <Stat label="Bugün" value={formatDuration(daily.find((d) => d.date === today)?.active_seconds)} />
            <Stat label="En aktif saat" value={totals.hour} sub="Son 90 gün" />
            <Stat label="En aktif gün" value={totals.wd} />
          </div>

          <Card className="p-4">
            <h2 className="mb-3 text-sm font-semibold">Son 30 gün — günlük aktif süre</h2>
            <DailyBars days={days30} values={days30.map((d) => daily.find((x) => x.date === d)?.active_seconds ?? 0)} />
          </Card>

          <Card className="p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Oturumlar ({sessions.count})</h2>
              <Button variant="ghost" size="sm" className="min-h-11" onClick={() => setShowIp(!showIp)} aria-pressed={showIp}>
                {showIp ? <EyeOff size={14} /> : <Eye size={14} />} {showIp ? "IP'yi maskele" : "Tam IP'yi göster"}
              </Button>
            </div>
            {sessions.rows.length === 0 ? <Empty>Henüz oturum yok.</Empty> : (
              <ul className="divide-y divide-line" data-testid="session-list">
                {sessions.rows.map((s) => (
                  <li key={s.id} className="grid gap-1 py-2 text-sm sm:grid-cols-[1fr_auto]" data-testid="session-row">
                    <div className="min-w-0">
                      <div>{formatDateTime(s.started_at)} → {s.ended_at ? formatDateTime(s.ended_at) : <span className="text-ok">açık</span>}</div>
                      <div className="text-xs text-ink-muted">
                        {[s.device_type, s.browser, ip(s)].filter(Boolean).join(" · ")}{s.resumed && " · kayıtlı oturumla döndü"}
                      </div>
                    </div>
                    <div className="text-xs sm:text-right">
                      <div><span className="text-ink-muted">Aktif:</span> <b data-cell="active">{formatDuration(s.active_seconds)}</b> <span className="text-ink-muted">/ toplam {formatDuration(wall(s))}</span></div>
                      <div className="text-ink-muted" data-cell="reason">{s.end_reason ?? (s.ended_at ? "" : "devam ediyor")}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Pager page={sPage} size={SESSION_PAGE} count={sessions.count} onPage={setSPage} />
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <ReadList title="Okudukları" rows={reads} who={(r) => r.target_owner_id ? `sahibi: ${nameOf(r.target_owner_id)}` : ""} testid="reads-by" />
            <ReadList title="Belgelerini/taslaklarını okuyanlar" rows={readers} who={(r) => `okuyan: ${nameOf(r.reader_id)}`} testid="readers-of" />
          </div>

          <Card className="p-4">
            <h2 className="mb-2 text-sm font-semibold">Değişiklik özeti (son 30 gün)</h2>
            {changes.length === 0 ? <p className="text-sm text-ink-muted">Değişiklik yok.</p> : (
              <ul className="flex flex-wrap gap-2 text-sm">
                {changes.map((c) => <li key={c.type} className="rounded-md border border-line px-2 py-1">{EVENT_LABELS[c.type] ?? c.type}: <b>{c.n}</b></li>)}
              </ul>
            )}
          </Card>

          <Card className="p-4">
            <h2 className="mb-2 text-sm font-semibold">Hareket zaman çizelgesi ({events.count})</h2>
            <div className="mb-3 flex flex-wrap gap-2">
              <Field label="Olay türü" className="w-full sm:w-56">
                <Select value={ef.type} onChange={(e) => { setEPage(0); setEf({ ...ef, type: e.target.value }); }} className="h-11">
                  <option value="">Hepsi</option>
                  {Object.entries(EVENT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </Select>
              </Field>
              <Field label="Başlangıç" className="w-[calc(50%-4px)] sm:w-40"><Input type="date" value={ef.from} onChange={(e) => { setEPage(0); setEf({ ...ef, from: e.target.value }); }} className="h-11" /></Field>
              <Field label="Bitiş" className="w-[calc(50%-4px)] sm:w-40"><Input type="date" value={ef.to} onChange={(e) => { setEPage(0); setEf({ ...ef, to: e.target.value }); }} className="h-11" /></Field>
            </div>
            <EventRows rows={events.rows} nameOf={nameOf} />
            <Pager page={ePage} size={EVENT_PAGE} count={events.count} onPage={setEPage} />
          </Card>
        </div>
      )}
    </div>
  );
}

function ReadList({ title, rows, who, testid }: { title: string; rows: Read[]; who: (r: Read) => string; testid: string }) {
  return (
    <Card className="p-4" data-testid={testid}>
      <h2 className="mb-2 text-sm font-semibold">{title} ({rows.length})</h2>
      {rows.length === 0 ? <p className="text-sm text-ink-muted">Kayıt yok.</p> : (
        <ul className="divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={`${r.reader_id}-${r.target_id}`} className="py-2" data-testid="read-row">
              <div className="break-words"><span className="text-ink-muted">{TARGET_LABELS[r.target_type]}:</span> {r.target_title ?? "(adsız)"}</div>
              <div className="text-xs text-ink-muted">
                {who(r)} · {r.read_count} kez okundu{r.download_count ? ` · ${r.download_count} kez indirildi` : ""}
                {r.last_read_at && ` · son: ${formatDateTime(r.last_read_at)}`}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
