import type { LucideIcon } from "lucide-react";

/*
 * Çalışma platformunun soyut şeması: ekran görüntüsü YERİNE.
 * Gerçek isim, belge, görev veya sayı göstermez; yalnızca özellik adları ve içi boş çizgiler.
 */
export function PlatformSchema({ features }: { features: { icon: LucideIcon; label: string }[] }) {
  return (
    <div className="tech-corner overflow-hidden rounded-xl border border-line bg-surface" role="img"
      aria-label={"Çalışma platformunun şeması: " + features.map((f) => f.label).join(", ")}>
      {/* pencere çubuğu */}
      <div className="flex items-center gap-1.5 border-b border-line px-3 py-2" aria-hidden>
        <span className="h-2 w-2 rounded-full bg-line-strong" />
        <span className="h-2 w-2 rounded-full bg-line-strong" />
        <span className="h-2 w-2 rounded-full bg-accent/70" />
        <span className="ml-3 h-2 w-24 rounded-full bg-surface-2" />
      </div>
      <div className="flex" aria-hidden>
        {/* yan menü: sadece ikonlar */}
        <div className="flex flex-col gap-2 border-r border-line p-2.5">
          {features.map(({ icon: Icon, label }, i) => (
            <span key={label} className={"flex h-8 w-8 items-center justify-center rounded-md " + (i === 0 ? "bg-glow text-accent" : "text-ink-muted")}>
              <Icon size={16} />
            </span>
          ))}
        </div>
        {/* içerik: özellik kutuları, içleri boş yer tutucu çizgiler */}
        <div className="grid flex-1 grid-cols-1 gap-2.5 p-3 min-[400px]:grid-cols-2">
          {features.map(({ icon: Icon, label }) => (
            <div key={label} className="rounded-lg border border-line bg-canvas p-3">
              <div className="flex items-center gap-2 text-sm font-medium text-ink">
                <Icon size={15} className="shrink-0 text-accent" /> <span className="min-w-0">{label}</span>
              </div>
              <div className="mt-2.5 space-y-1.5">
                <span className="block h-1.5 w-11/12 rounded-full bg-surface-2" />
                <span className="block h-1.5 w-8/12 rounded-full bg-surface-2" />
                <span className="block h-1.5 w-9/12 rounded-full bg-surface-2" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

