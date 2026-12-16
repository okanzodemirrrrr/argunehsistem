import type { LucideIcon } from "lucide-react";

/*
 * Tanıtım sayfası akış şeması (statik, sunucuda çizilir, JS göndermez).
 * Mobilde dikey, md ve üstünde yatay. Düğümler ve oklar SVG; etiketler HTML (uzun metin satır kaydırsın diye).
 */
export type FlowStep = { icon: LucideIcon; label: string; text: string };

const TONES = {
  ed: { stroke: "var(--color-ed)", text: "text-ed" },
  et: { stroke: "var(--color-et)", text: "text-et" },
} as const;

function Node({ icon: Icon, tone }: { icon: LucideIcon; tone: keyof typeof TONES }) {
  const t = TONES[tone];
  return (
    <span className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center">
      <svg viewBox="0 0 48 48" className="absolute inset-0 h-12 w-12" aria-hidden>
        <rect x="1.5" y="1.5" width="45" height="45" rx="10" fill="var(--color-surface)" stroke={t.stroke} strokeWidth="1.5" />
        <path d="M1.5 12 V11.5 A10 10 0 0 1 11.5 1.5 H12" fill="none" stroke={t.stroke} strokeWidth="3" strokeLinecap="round" />
      </svg>
      <Icon size={22} className={"relative " + t.text} aria-hidden />
    </span>
  );
}

/** Bir düğümden sonrakine ok: mobilde aşağı, masaüstünde sağa */
function Arrow({ tone }: { tone: keyof typeof TONES }) {
  const c = TONES[tone].stroke;
  return (
    <>
      {/* mobil: düğümün altından bir sonraki düğüme dikey ok */}
      <svg aria-hidden className="absolute left-[23px] top-12 h-[calc(100%-3rem)] w-[10px] -translate-x-1/2 md:hidden" preserveAspectRatio="none" viewBox="0 0 10 100">
        <line x1="5" y1="4" x2="5" y2="100" stroke={c} strokeOpacity="0.55" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeDasharray="4 3" />
      </svg>
      <svg aria-hidden className="absolute bottom-0 left-[23px] h-2 w-3 -translate-x-1/2 translate-y-1 md:hidden" viewBox="0 0 12 8">
        <path d="M1 1 L6 7 L11 1" fill="none" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {/* masaüstü: düğümün sağından bir sonraki düğüme yatay ok */}
      <svg aria-hidden className="absolute left-[calc(50%+1.75rem)] top-[23px] hidden h-[10px] w-[calc(100%-3.5rem)] -translate-y-1/2 md:block" preserveAspectRatio="none" viewBox="0 0 100 10">
        <line x1="0" y1="5" x2="98" y2="5" stroke={c} strokeOpacity="0.55" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeDasharray="4 3" />
      </svg>
      <svg aria-hidden className="absolute right-[calc(-50%+1.75rem)] top-[23px] hidden h-3 w-2 -translate-y-1/2 md:block" viewBox="0 0 8 12">
        <path d="M1 1 L7 6 L1 11" fill="none" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </>
  );
}

export function FlowDiagram({ title, steps, tone, note, id }: {
  title: string; steps: FlowStep[]; tone: keyof typeof TONES; note?: string; id: string;
}) {
  return (
    <figure className="rounded-xl border border-line bg-surface p-5" aria-labelledby={id}>
      <figcaption className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id={id} className={"text-lg font-semibold " + TONES[tone].text}>{title}</h3>
        {note && <span className="rounded border border-line-strong px-2 py-0.5 text-xs text-ink-muted">{note}</span>}
      </figcaption>
      <ol className="flex flex-col md:flex-row md:items-start">
        {steps.map((s, i) => (
          <li key={s.label} className="relative flex gap-3 pb-7 last:pb-0 md:flex-1 md:flex-col md:items-center md:gap-2 md:px-1.5 md:pb-0 md:text-center">
            {i < steps.length - 1 && <Arrow tone={tone} />}
            <Node icon={s.icon} tone={tone} />
            <div className="min-w-0 pt-1 md:pt-0">
              <div className="font-semibold text-ink">
                <span className="sr-only">{i + 1}. adım: </span>{s.label}
              </div>
              <p className="mt-0.5 text-sm leading-snug text-ink-muted">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </figure>
  );
}
