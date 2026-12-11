import clsx from "clsx";

/** ED / ET ayrımı renge bağlı kalmasın: her zaman yazılı rozet. Diğer kategoriler nötr. */
export function SideBadge({ side, className }: { side: string; className?: string }) {
  const style = side === "ED" ? "bg-ed/15 text-ed ring-ed/40" : side === "ET" ? "bg-et/15 text-et ring-et/40" : "bg-chip text-chip-ink ring-line-strong";
  return (
    <span className={clsx("inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-display text-xs font-semibold tracking-wide ring-1 ring-inset", style, className)} data-side={side}>
      {side}
    </span>
  );
}
