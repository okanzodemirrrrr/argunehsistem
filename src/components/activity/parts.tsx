"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { RefreshCw } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { formatDay, formatDuration, formatTime } from "@/lib/activity";
import { Badge } from "@/components/ui";

const TABS = [
  { href: "/yonetim/uye-hareketleri", label: "Özet" },
  { href: "/yonetim/uye-hareketleri/okuma", label: "Okuma" },
  { href: "/yonetim/uye-hareketleri/akis", label: "Tüm hareketler" },
  { href: "/yonetim/uye-hareketleri/ayarlar", label: "Ayarlar" },
];

export function ActivityTabs() {
  const path = usePathname();
  const active = (h: string) => (h === TABS[0].href ? path === h || path.startsWith(`${h}/uye`) : path.startsWith(h));
  return (
    <nav className="-mx-1 mb-4 flex gap-1 overflow-x-auto border-b border-line px-1" aria-label="Üye Hareketleri bölümleri">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined}
          className={clsx("flex min-h-11 shrink-0 items-center border-b-2 px-3 text-sm", active(t.href) ? "border-accent text-ink" : "border-transparent text-ink-muted hover:text-ink")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export type Overview = {
  user_id: string; last_login_at: string | null; last_end_at: string | null; last_end_reason: string | null;
  last_seen_at: string | null; online: boolean; total_active: number; total_sessions: number;
};
export type DailyStat = {
  user_id: string; date: string; active_seconds: number; session_count: number; first_login_at: string | null; last_seen_at: string | null;
  page_views: number; documents_read: number; drafts_read: number; edits: number;
};

export function StatusBadge({ o }: { o: Overview | undefined }) {
  if (o?.online) return <Badge className="bg-ok/10 text-ok ring-ok/40"><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-ok" />Çevrimiçi</Badge>;
  if (!o?.last_login_at) return <Badge className="border border-dashed border-line-strong bg-transparent text-ink-muted ring-0">Hiç girmedi</Badge>;
  return <Badge className="bg-surface-2 text-ink-muted ring-line-strong"><span aria-hidden className="h-1.5 w-1.5 rounded-full border border-ink-muted" />Çevrimdışı</Badge>;
}

/** 7 günlük mini çubuk grafik; değerler metin olarak da verilir (renk tek başına anlam taşımaz) */
export function Sparkline({ values, days }: { values: number[]; days: string[] }) {
  const max = Math.max(...values, 1);
  const label = values.map((v, i) => `${formatDay(days[i])}: ${formatDuration(v)}`).join(", ");
  return (
    <svg width={values.length * 9} height={24} role="img" aria-label={`Son 7 gün aktif süre — ${label}`} className="shrink-0">
      <title>{label}</title>
      {values.map((v, i) => {
        const h = v ? Math.max(3, Math.round((v / max) * 22)) : 1;
        return <rect key={i} x={i * 9} y={24 - h} width={6} height={h} rx={1} className={v ? "fill-accent" : "fill-line-strong"} />;
      })}
    </svg>
  );
}

/** Günlük çubuk grafik (30 gün): her çubuğun değeri üzerine gelince ve ekran okuyucu tablosunda okunur */
export function DailyBars({ days, values }: { days: string[]; values: number[] }) {
  const max = Math.max(...values, 1);
  const total = values.reduce((a, b) => a + b, 0);
  return (
    <figure>
      <div className="flex h-36 items-end gap-[3px]" aria-hidden>
        {values.map((v, i) => (
          <div key={days[i]} className="group relative flex h-full min-w-0 flex-1 items-end" title={`${formatDay(days[i])}: ${formatDuration(v)}`}>
            <div className={clsx("w-full rounded-t-sm", v ? "bg-accent" : "bg-line")} style={{ height: v ? `${Math.max(4, (v / max) * 100)}%` : "2px" }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-ink-muted" aria-hidden>
        <span>{formatDay(days[0])}</span><span>en yüksek: {formatDuration(max === 1 && total === 0 ? 0 : max)}</span><span>{formatDay(days[days.length - 1])}</span>
      </div>
      <table className="sr-only">
        <caption>Günlük aktif süre</caption>
        <tbody>{days.map((d, i) => <tr key={d}><th>{formatDay(d)}</th><td>{formatDuration(values[i])}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

/** Periyodik yenileme + "Son güncelleme" etiketi. Sekme gizliyken yenilemez. */
export function useAutoRefresh(load: () => Promise<void>, everyMs = 30_000) {
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef(load);
  useEffect(() => { ref.current = load; }, [load]);
  const run = useCallback(async () => {
    setBusy(true);
    try { await ref.current(); setUpdatedAt(new Date().toISOString()); } finally { setBusy(false); }
  }, []);
  useEffect(() => {
    void run();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void run(); }, everyMs);
    return () => window.clearInterval(t);
  }, [run, everyMs]);
  return { updatedAt, busy, refresh: run };
}

export function UpdatedLabel({ at, busy, onRefresh }: { at: string | null; busy: boolean; onRefresh: () => void }) {
  return (
    <div className="flex items-center gap-2 text-xs text-ink-muted" data-testid="updated-at">
      <span aria-live="polite">Son güncelleme: {at ? formatTime(at, true) : "—"}</span>
      <button onClick={onRefresh} disabled={busy} className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-surface-2 disabled:opacity-50" aria-label="Şimdi yenile">
        <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
      </button>
    </div>
  );
}

/** Bayat oturumları kapatır ve günde bir temizlik yapar (pg_cron yoksa da çalışsın) */
export async function adminRefresh() {
  await supabaseBrowser().rpc("act_admin_refresh");
}

export function Stat({ label, value, sub, testid }: { label: string; value: ReactNode; sub?: ReactNode; testid?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-surface p-3" data-testid={testid}>
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="mt-1 truncate text-lg font-semibold text-ink">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink-muted">{sub}</div>}
    </div>
  );
}

export function MissingTables() {
  return (
    <div className="rounded-lg border border-dashed border-warn/60 p-6 text-sm text-ink-muted">
      Üye Hareketleri tabloları henüz kurulmamış. Supabase SQL Editor&apos;de <code className="text-ink">supabase/migrations/008_member_activity.sql</code> dosyasını çalıştırın.
    </div>
  );
}
export const isMissing = (code?: string) => code === "42P01" || code === "PGRST205" || code === "PGRST202";
