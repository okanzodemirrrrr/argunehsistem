"use client";
import { Button, Empty } from "@/components/ui";
import { EVENT_LABELS, describeTarget, formatDateTime, relative, type MemberEvent } from "@/lib/activity";

/** Olay satırları: hedefler sadece metin, bağlantı değil */
export function EventRows({ rows, nameOf, showUser }: { rows: MemberEvent[]; nameOf: (id: string | null | undefined) => string; showUser?: boolean }) {
  if (rows.length === 0) return <Empty>Bu filtreye uyan hareket yok.</Empty>;
  return (
    <ul className="divide-y divide-line" data-testid="event-list">
      {rows.map((e) => (
        <li key={e.id} className="grid gap-0.5 py-2 text-sm sm:grid-cols-[150px_1fr]" data-testid="event-row" data-type={e.event_type}>
          <time dateTime={e.created_at} className="text-xs text-ink-muted" title={relative(e.created_at)}>{formatDateTime(e.created_at)}</time>
          <div className="min-w-0 break-words">
            {showUser && <b className="mr-1">{e.user_id ? nameOf(e.user_id) : "Bilinmeyen e-posta"}</b>}
            {EVENT_LABELS[e.event_type] ?? e.event_type}
            {e.repeat_count > 1 && <span className="text-ink-muted"> ({e.repeat_count} kez, son {formatDateTime(e.last_at).split(", ")[1]})</span>}
            {(() => { const t = describeTarget(e, nameOf); return t ? <span className="text-ink-muted"> — {t}</span> : null; })()}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Pager({ page, size, count, onPage }: { page: number; size: number; count: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(count / size));
  if (pages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-between gap-2 text-sm">
      <Button variant="secondary" className="min-h-11" disabled={page === 0} onClick={() => onPage(page - 1)}>Önceki</Button>
      <span className="text-ink-muted">Sayfa {page + 1} / {pages}</span>
      <Button variant="secondary" className="min-h-11" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Sonraki</Button>
    </div>
  );
}
