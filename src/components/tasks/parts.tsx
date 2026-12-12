"use client";
import clsx from "clsx";
import { Check, Circle, CircleDot, Tag as TagIcon } from "lucide-react";
import { tagCls, type AssigneeStatus } from "@/lib/tasks";

/** Etiket rozeti: ad her zaman yazılı, renk sadece destek */
export function TagBadge({ name, token, archived, className, small }: { name: string; token?: string | null; archived?: boolean; className?: string; small?: boolean }) {
  return (
    <span data-tag-badge={name} className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-full font-medium ring-1 ring-inset", small ? "px-1.5 py-px text-[11px]" : "px-2 py-0.5 text-xs", tagCls(token), className)}>
      <TagIcon size={small ? 10 : 11} aria-hidden /> {name}{archived && <span className="font-normal">(arşiv)</span>}
    </span>
  );
}

export function UntaggedBadge() {
  return <span className="inline-flex items-center rounded-full border border-dashed border-line-strong px-2 py-0.5 text-xs text-ink-muted" data-testid="untagged">Etiketsiz</span>;
}

const STATUS_META: Record<AssigneeStatus, { icon: typeof Check; cls: string; label: string }> = {
  "Yapılacak": { icon: Circle, cls: "text-ink-muted", label: "Yapılacak" },
  "Devam ediyor": { icon: CircleDot, cls: "text-warn", label: "Devam ediyor" },
  "Bitti": { icon: Check, cls: "text-ok", label: "Bitti" },
};

export function StatusIcon({ status, size = 13 }: { status: AssigneeStatus; size?: number }) {
  const m = STATUS_META[status];
  const I = m.icon;
  return <I size={size} className={m.cls} aria-label={m.label} role="img" />;
}

/** Görev kartında kişi çipi: ad + o kişinin durum simgesi */
export function PersonChip({ name, status, me }: { name: string; status: AssigneeStatus; me?: boolean }) {
  return (
    <span className={clsx("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs", me ? "border-accent/60 text-ink" : "border-line text-ink-muted")} title={`${name}: ${status}`} data-person-chip={name} data-status={status}>
      <StatusIcon status={status} size={12} /> {name}
    </span>
  );
}

export const OVERALL_CLS: Record<string, string> = {
  "Atanmadı": "bg-surface-2 text-ink-muted ring-line-strong",
  "Açık": "bg-surface-2 text-ink ring-line-strong",
  "Devam ediyor": "bg-warn/10 text-warn ring-warn/35",
  "Tamamlandı": "bg-ok/10 text-ok ring-ok/35",
};
