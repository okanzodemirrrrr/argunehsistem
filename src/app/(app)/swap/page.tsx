"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Card, PageHeader, Spinner } from "@/components/ui";
import { fmtNumber, type Spec } from "@/lib/specs";
import { swapSummary, type SwapSide } from "@/lib/swap";
import type { Equipment } from "@/lib/types";

export default function SwapPage() {
  const sb = supabaseBrowser();
  const [eq, setEq] = useState<Equipment[] | null>(null);
  const [specs, setSpecs] = useState<Spec[]>([]);

  useEffect(() => {
    const load = async () => {
      const [e, s] = await Promise.all([
        sb.from("equipment").select("*").order("name"),
        sb.from("equipment_specs").select("*"),
      ]);
      setEq((e.data as Equipment[]) ?? []);
      setSpecs((s.data as Spec[]) ?? []);
    };
    load();
    const ch = sb.channel("swap-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "equipment_specs" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "equipment" }, load)
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb]);

  const summary = useMemo(() => {
    const m = new Map<string, Spec[]>();
    specs.forEach((s) => m.set(s.equipment_id, [...(m.get(s.equipment_id) ?? []), s]));
    return eq ? swapSummary(eq, m) : null;
  }, [eq, specs]);

  if (!summary) return <div className="flex justify-center p-10"><Spinner /></div>;

  return (
    <div>
      <PageHeader title="SwaP özeti" subtitle="Ağırlık ve güç çekimi × adet; ekipmanların teknik değerlerinden otomatik hesaplanır (KTR 3.3)" />
      <div className="grid gap-4 lg:grid-cols-2">
        <SideCard title="Elektronik Destek (ED)" accent="border-t-teal-500" data={summary.ED} testId="ED" />
        <SideCard title="Elektronik Taarruz (ET)" accent="border-t-orange-500" data={summary.ET} testId="ET" />
      </div>
      {summary["Diğer"].lines.length > 0 && (
        <div className="mt-4"><SideCard title="Diğer kategoriler (ED/ET toplamlarına katılmaz)" accent="border-t-slate-400" data={summary["Diğer"]} testId="diger" /></div>
      )}
      <p className="mt-4 text-xs text-slate-500">
        Boyutlar toplanmaz, sadece listelenir. Ağırlık g girildiyse kg&apos;a, güç dBm/mW girildiyse W&apos;a çevrilerek hesaplanır.
        Değerleri ekipman sayfasındaki &quot;Teknik değerler&quot; bölümünden düzenleyin.
      </p>
    </div>
  );
}

function SideCard({ title, accent, data, testId }: { title: string; accent: string; data: SwapSide; testId: string }) {
  return (
    <Card className={`border-t-4 ${accent} p-4`}>
      <h2 className="font-semibold">{title}</h2>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="rounded-md bg-slate-50 p-3">
          <div className="text-xs text-slate-500">Toplam ağırlık</div>
          <div className="text-2xl font-semibold tabular-nums" data-testid={`swap-weight-${testId}`}>{fmtNumber(data.weightKg, 3)} kg</div>
        </div>
        <div className="rounded-md bg-slate-50 p-3">
          <div className="text-xs text-slate-500">Toplam güç çekimi</div>
          <div className="text-2xl font-semibold tabular-nums" data-testid={`swap-power-${testId}`}>{fmtNumber(data.powerW, 2)} W</div>
        </div>
      </div>
      {data.lines.length === 0 ? <p className="mt-3 text-sm text-slate-500">Bu kategoride ekipman yok.</p> : (
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 font-medium">Ekipman</th><th className="font-medium">Adet</th><th className="text-right font-medium">Ağırlık</th><th className="text-right font-medium">Güç</th><th className="pl-3 font-medium">Boyut</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {data.lines.map((l) => (
              <tr key={l.eq.id}>
                <td className="py-1.5"><Link className="hover:underline" href={`/ekipmanlar/${l.eq.id}`}>{l.eq.name}</Link></td>
                <td className="tabular-nums">{l.qty}</td>
                <td className="text-right tabular-nums">{l.weightKg === null ? <span className="text-slate-400">—</span> : `${fmtNumber(l.weightKg * l.qty, 3)} kg`}</td>
                <td className="text-right tabular-nums">{l.powerW === null ? <span className="text-slate-400">—</span> : `${fmtNumber(l.powerW * l.qty, 2)} W`}</td>
                <td className="pl-3 text-xs text-slate-600">{l.size ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.missing.length > 0 && (
        <div className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
          <div className="mb-1 flex items-center gap-1 font-medium"><AlertTriangle size={14} /> Eksik veri</div>
          <ul className="space-y-0.5 text-xs">
            {data.missing.map((m) => <li key={m.eq.id}><Link href={`/ekipmanlar/${m.eq.id}`} className="underline">{m.eq.name}</Link>: {m.what.join(", ")}</li>)}
          </ul>
        </div>
      )}
    </Card>
  );
}
