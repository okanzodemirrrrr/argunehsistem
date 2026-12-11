"use client";
import { useState } from "react";
import { ChevronDown, ChevronRight, HelpCircle, AlertTriangle } from "lucide-react";
import type { ReportSection } from "@/lib/types";

export const ED_ET_REMINDER =
  "Seçilen yöntemi alternatiflerle karşılaştır (avantaj/dezavantaj), akış şeması ve arayüz ekran görüntüsü ekle, yapay zekâ kullanılıyorsa anlat.";

export function PointsBadge({ points }: { points: number }) {
  return (
    <span className="shrink-0 rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700 ring-1 ring-orange-200" data-testid="points-badge">
      {points} puan
    </span>
  );
}

/** "Ne isteniyor?" açılır kutusu: bölümün rehber metni + 4.x/5.x hatırlatması + 2.1 uyarısı */
export function SectionGuidance({ section, parent }: { section: ReportSection; parent?: ReportSection }) {
  const [open, setOpen] = useState(false);
  const isEdEt = /^[45]\.\d+$/.test(section.number);
  const points = section.points ?? parent?.points ?? null;
  if (!section.guidance && !isEdEt) return null;
  return (
    <div className="mb-3 rounded-md border border-teal-200 bg-teal-50/50 text-sm">
      {section.number === "2.1" && (
        <p className="flex items-start gap-1.5 rounded-t-md bg-amber-50 px-3 py-1.5 text-amber-900"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> Uyarı: Bu bölüme üye isimleri ve fotoğrafları konmaz.</p>
      )}
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3 py-2 text-left font-medium text-teal-900" aria-expanded={open}>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        <HelpCircle size={15} /> Ne isteniyor?
        {points ? <span className="ml-auto text-xs font-normal text-teal-800">{section.points ? "Bölüm" : `Bölüm ${parent?.number}`}: {points} puan</span> : null}
      </button>
      {open && (
        <div className="space-y-2 border-t border-teal-200 px-3 py-2 text-slate-700" data-testid="guidance">
          {parent?.guidance && <p className="text-xs text-slate-500">{parent.number} {parent.title}: {parent.guidance}</p>}
          {section.guidance && <p>{section.guidance}</p>}
          {isEdEt && <p className="rounded bg-white px-2 py-1.5 text-teal-900 ring-1 ring-teal-200"><b>Hatırlatma:</b> {ED_ET_REMINDER}</p>}
          <p className="text-xs text-slate-500">Rapor düzeni (biçim, okunabilirlik, şekil/tablo numaralandırma) ayrıca 5 puan.</p>
        </div>
      )}
    </div>
  );
}
