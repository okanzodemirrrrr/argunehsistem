"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LayoutGrid, Table2, Plus, Search, Download } from "lucide-react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, Empty, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { ModelPreview } from "@/components/ModelPreview";
import { RiskBadge, StatusBadge, fmtFreq, fmtNum } from "@/components/equipment/badges";
import { EQUIPMENT_CATEGORIES, EQUIPMENT_STATUSES, RISK_LEVELS } from "@/lib/constants";
import type { Equipment } from "@/lib/types";

export default function EquipmentList() {
  const sb = supabaseBrowser();
  const { nameOf, profiles } = useApp();
  const [items, setItems] = useState<Equipment[] | null>(null);
  const [view, setView] = useState<"card" | "table">("card");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [status, setStatus] = useState("");
  const [risk, setRisk] = useState("");
  const [owner, setOwner] = useState("");

  useEffect(() => {
    const saved = localStorage.getItem("eq-view");
    if (saved === "table" || saved === "card") setView(saved);
    const load = () => sb.from("equipment").select("*").order("updated_at", { ascending: false }).then(({ data }) => setItems((data as Equipment[]) ?? []));
    load();
    const ch = sb.channel("eq-list-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "equipment" }, load)
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb]);

  const switchView = (v: "card" | "table") => { setView(v); localStorage.setItem("eq-view", v); };

  const filtered = useMemo(() => {
    const s = q.trim().toLocaleLowerCase("tr");
    return (items ?? []).filter((e) =>
      (!cat || e.category === cat) &&
      (!status || e.status === status) &&
      (!risk || e.risk_level === risk) &&
      (!owner || e.responsible_id === owner) &&
      (!s || [e.name, e.brand_model, e.purpose, e.notes, e.category].some((x) => x?.toLocaleLowerCase("tr").includes(s)))
    );
  }, [items, q, cat, status, risk, owner]);

  function exportCsv() {
    const cols: [string, (e: Equipment) => unknown][] = [
      ["Ad", (e) => e.name], ["Kategori", (e) => e.category], ["Marka/Model", (e) => e.brand_model],
      ["Açıklama", (e) => e.purpose], ["Adet", (e) => e.quantity], ["Durum", (e) => e.status],
      ["Sorumlu", (e) => nameOf(e.responsible_id)], ["Frekans min (MHz)", (e) => e.freq_min_mhz],
      ["Frekans maks (MHz)", (e) => e.freq_max_mhz], ["Anlık BW (MHz)", (e) => e.instant_bw_mhz],
      ["Kanal", (e) => e.channel_count], ["Çıkış (W)", (e) => e.output_power_w], ["Çıkış (dBm)", (e) => e.output_power_dbm],
      ["Anten (dBi)", (e) => e.antenna_gain_dbi], ["Boyut (mm)", (e) => e.size_mm], ["Ağırlık (kg)", (e) => e.weight_kg],
      ["Güç (W)", (e) => e.power_draw_w], ["AC/DC", (e) => e.power_type], ["Fiyat", (e) => e.price], ["Para", (e) => e.currency],
      ["Risk", (e) => e.risk_level], ["Risk gerekçesi", (e) => e.risk_reason], ["Tedarik", (e) => e.supplier_url],
    ];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = "\uFEFF" + [cols.map((c) => esc(c[0])).join(";"), ...filtered.map((e) => cols.map((c) => esc(c[1](e))).join(";"))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "ekipmanlar.csv";
    a.click();
  }

  return (
    <div>
      <PageHeader
        title="Ekipmanlar"
        subtitle={items ? `${filtered.length} / ${items.length} ekipman` : undefined}
        actions={
          <>
            <div className="flex rounded-md border border-slate-300 bg-white p-0.5">
              <button onClick={() => switchView("card")} className={clsx("rounded p-1.5", view === "card" ? "bg-slate-200" : "text-slate-500")} aria-label="Kart görünümü"><LayoutGrid size={16} /></button>
              <button onClick={() => switchView("table")} className={clsx("rounded p-1.5", view === "table" ? "bg-slate-200" : "text-slate-500")} aria-label="Tablo görünümü"><Table2 size={16} /></button>
            </div>
            <Button variant="secondary" onClick={exportCsv}><Download size={15} /> CSV</Button>
            <Link href="/ekipmanlar/yeni"><Button><Plus size={16} /> Yeni ekipman</Button></Link>
          </>
        }
      />

      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" />
          <Input className="pl-8" placeholder="Ara…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Tüm kategoriler</option>{EQUIPMENT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tüm durumlar</option>{EQUIPMENT_STATUSES.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select value={risk} onChange={(e) => setRisk(e.target.value)}><option value="">Tüm risk seviyeleri</option>{RISK_LEVELS.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">Tüm sorumlular</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</Select>
      </div>

      {!items ? (
        <div className="flex justify-center p-10"><Spinner /></div>
      ) : filtered.length === 0 ? (
        <Empty>{items.length ? "Filtreye uyan ekipman yok." : "Henüz ekipman eklenmedi."}</Empty>
      ) : view === "card" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((e) => (
            <Card key={e.id} className={clsx("flex flex-col overflow-hidden", e.risk_level === "Riskli" && "ring-2 ring-red-300", e.risk_level === "Gri alan" && "ring-2 ring-amber-300")}>
              <ModelPreview path={e.model_path} format={e.model_format} lazy className="h-40 rounded-none" />
              <Link href={`/ekipmanlar/${e.id}`} className="flex flex-1 flex-col p-4 hover:bg-slate-50">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{e.name}</div>
                    <div className="truncate text-xs text-slate-500">{e.brand_model || "—"}</div>
                  </div>
                  <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-xs font-medium text-white">{e.category}</span>
                </div>
                {e.purpose && <p className="mt-2 line-clamp-2 text-sm text-slate-600">{e.purpose}</p>}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <StatusBadge s={e.status} />
                  <RiskBadge level={e.risk_level} reason={e.risk_reason} />
                  {e.quantity !== 1 && <span className="text-xs text-slate-500">× {e.quantity}</span>}
                </div>
                <div className="mt-auto flex justify-between pt-3 text-xs text-slate-500">
                  <span>{fmtFreq(e.freq_min_mhz, e.freq_max_mhz)}</span>
                  <span>{nameOf(e.responsible_id)}</span>
                </div>
              </Link>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {["Ad", "Kategori", "Marka/Model", "Durum", "Risk", "Adet", "Frekans", "Anlık BW", "Çıkış", "Güç", "Sorumlu", "Fiyat"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((e) => (
                <tr key={e.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2"><Link href={`/ekipmanlar/${e.id}`} className="font-medium hover:underline">{e.name}</Link></td>
                  <td className="px-3 py-2">{e.category}</td>
                  <td className="px-3 py-2 text-slate-600">{e.brand_model || "—"}</td>
                  <td className="px-3 py-2"><StatusBadge s={e.status} /></td>
                  <td className="px-3 py-2"><RiskBadge level={e.risk_level} reason={e.risk_reason} />{e.risk_level === "Yok" && <span className="text-slate-400">—</span>}</td>
                  <td className="px-3 py-2 tabular-nums">{e.quantity}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtFreq(e.freq_min_mhz, e.freq_max_mhz)}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtNum(e.instant_bw_mhz, "MHz")}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{e.output_power_w !== null ? fmtNum(e.output_power_w, "W") : fmtNum(e.output_power_dbm, "dBm")}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fmtNum(e.power_draw_w, "W")} {e.power_type ?? ""}</td>
                  <td className="whitespace-nowrap px-3 py-2">{nameOf(e.responsible_id)}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{e.price !== null ? `${fmtNum(e.price)} ${e.currency ?? ""}` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
