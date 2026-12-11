"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LayoutGrid, Table2, Plus, Search, Download, ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, Empty, Input, PageHeader, Select, Spinner } from "@/components/ui";
import { ModelPreview } from "@/components/ModelPreview";
import { RiskBadge, StatusBadge, fmtNum } from "@/components/equipment/badges";
import { pickCardSpecs } from "@/components/equipment/SpecTable";
import { EQUIPMENT_CATEGORIES, EQUIPMENT_STATUSES, RISK_LEVELS } from "@/lib/constants";
import { normalizeKey, specDisplay, type Spec } from "@/lib/specs";
import type { Equipment } from "@/lib/types";

export default function EquipmentList() {
  const sb = supabaseBrowser();
  const { nameOf, profiles } = useApp();
  const [items, setItems] = useState<Equipment[] | null>(null);
  const [specs, setSpecs] = useState<Spec[]>([]);
  const [view, setView] = useState<"card" | "table">("card");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [status, setStatus] = useState("");
  const [risk, setRisk] = useState("");
  const [owner, setOwner] = useState("");
  const [specKey, setSpecKey] = useState("");      // normalize edilmiş anahtar
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");

  useEffect(() => {
    const saved = localStorage.getItem("eq-view");
    if (saved === "table" || saved === "card") setView(saved);
    // Sistem Özeti gibi sayfalardan gelen ?q= ve ?kategori= filtreleri
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("q")) setQ(sp.get("q")!);
    if (sp.get("kategori")) setCat(sp.get("kategori")!);

    const load = async () => {
      const [e, s] = await Promise.all([
        sb.from("equipment").select("*").order("updated_at", { ascending: false }),
        sb.from("equipment_specs").select("*").order("sort_order"),
      ]);
      setItems((e.data as Equipment[]) ?? []);
      setSpecs((s.data as Spec[]) ?? []);
    };
    load();
    let timer: ReturnType<typeof setTimeout>;
    const debounced = () => { clearTimeout(timer); timer = setTimeout(load, 500); };
    const ch = sb.channel("eq-list-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "equipment" }, debounced)
      .on("postgres_changes", { event: "*", schema: "public", table: "equipment_specs" }, debounced)
      .subscribe();
    return () => { sb.removeChannel(ch); clearTimeout(timer); };
  }, [sb]);

  const switchView = (v: "card" | "table") => { setView(v); localStorage.setItem("eq-view", v); };

  const specsByEq = useMemo(() => {
    const m = new Map<string, Spec[]>();
    specs.forEach((s) => m.set(s.equipment_id, [...(m.get(s.equipment_id) ?? []), s]));
    return m;
  }, [specs]);

  // Tüm benzersiz anahtarlar (ilk görülen yazımıyla)
  const allKeys = useMemo(() => {
    const m = new Map<string, string>();
    specs.forEach((s) => { const n = s.key_normalized || normalizeKey(s.key); if (!m.has(n)) m.set(n, s.key); });
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [specs]);

  const specOf = (e: Equipment, nk: string) => (specsByEq.get(e.id) ?? []).find((s) => (s.key_normalized || normalizeKey(s.key)) === nk);

  const filtered = useMemo(() => {
    const s = q.trim().toLocaleLowerCase("tr");
    const list = (items ?? []).filter((e) => {
      if (cat && e.category !== cat) return false;
      if (status && e.status !== status) return false;
      if (risk && e.risk_level !== risk) return false;
      if (owner && e.responsible_id !== owner) return false;
      if (specKey && !specOf(e, specKey)) return false;
      if (!s) return true;
      const texts = [e.name, e.brand_model, e.purpose, e.notes, e.category,
        ...(specsByEq.get(e.id) ?? []).flatMap((x) => [x.key, x.value_text, x.unit])];
      return texts.some((x) => x?.toLocaleLowerCase("tr").includes(s));
    });
    if (specKey) {
      list.sort((a, b) => {
        const va = specOf(a, specKey)?.value_number, vb = specOf(b, specKey)?.value_number;
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        return sortDir === "desc" ? Number(vb) - Number(va) : Number(va) - Number(vb);
      });
    }
    return list;
  }, [items, q, cat, status, risk, owner, specKey, sortDir, specsByEq]); // eslint-disable-line react-hooks/exhaustive-deps

  function exportCsv() {
    const fixed: [string, (e: Equipment) => unknown][] = [
      ["Ad", (e) => e.name], ["Kategori", (e) => e.category], ["Marka/Model", (e) => e.brand_model],
      ["Açıklama", (e) => e.purpose], ["Adet", (e) => e.quantity], ["Durum", (e) => e.status],
      ["Sorumlu", (e) => nameOf(e.responsible_id)], ["Fiyat", (e) => e.price], ["Para", (e) => e.currency],
      ["Risk", (e) => e.risk_level], ["Risk gerekçesi", (e) => e.risk_reason], ["Tedarik", (e) => e.supplier_url],
    ];
    // Teknik değerler: tüm ekipmanlardaki benzersiz anahtarlar dinamik sütun olur; hücre "değer birim"
    const dyn: [string, (e: Equipment) => unknown][] = allKeys.map(([nk, label]) => [label, (e) => { const s = specOf(e, nk); return s ? specDisplay(s) : ""; }]);
    const cols = [...fixed, ...dyn];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = "﻿" + [cols.map((c) => esc(c[0])).join(";"), ...filtered.map((e) => cols.map((c) => esc(c[1](e))).join(";"))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "ekipmanlar.csv";
    a.click();
  }

  const keyLabel = allKeys.find(([nk]) => nk === specKey)?.[1];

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

      <div className="mb-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" />
          <Input className="pl-8" placeholder="Ara (ad, anahtar, değer)…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Tüm kategoriler</option>{EQUIPMENT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tüm durumlar</option>{EQUIPMENT_STATUSES.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select value={risk} onChange={(e) => setRisk(e.target.value)}><option value="">Tüm risk seviyeleri</option>{RISK_LEVELS.map((c) => <option key={c}>{c}</option>)}</Select>
        <Select value={owner} onChange={(e) => setOwner(e.target.value)}><option value="">Tüm sorumlular</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}</Select>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-500">Gelişmiş:</span>
        <Select className="h-8 w-56" aria-label="Anahtar filtresi" value={specKey} onChange={(e) => setSpecKey(e.target.value)}>
          <option value="">Anahtar = (hepsi)</option>
          {allKeys.map(([nk, label]) => <option key={nk} value={nk}>Anahtar = {label}</option>)}
        </Select>
        {specKey && (
          <Button size="sm" variant="secondary" onClick={() => setSortDir(sortDir === "desc" ? "asc" : "desc")}>
            {sortDir === "desc" ? <ArrowDownWideNarrow size={14} /> : <ArrowUpNarrowWide size={14} />}
            {sortDir === "desc" ? "Büyükten küçüğe" : "Küçükten büyüğe"}
          </Button>
        )}
      </div>

      {!items ? (
        <div className="flex justify-center p-10"><Spinner /></div>
      ) : filtered.length === 0 ? (
        <Empty>{items.length ? "Filtreye uyan ekipman yok." : "Henüz ekipman eklenmedi."}</Empty>
      ) : view === "card" ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((e) => {
            const { shown, more } = pickCardSpecs(specsByEq.get(e.id) ?? []);
            return (
              <Card key={e.id} className={clsx("flex flex-col overflow-hidden", e.risk_level === "Riskli" && "ring-2 ring-red-300", e.risk_level === "Gri alan" && "ring-2 ring-amber-300")}>
                <ModelPreview path={e.model_path} format={e.model_format} lazy className="h-40 rounded-none" />
                <Link href={`/ekipmanlar/${e.id}`} className="flex flex-1 flex-col p-4 hover:bg-slate-50" data-testid="equipment-card">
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
                  {shown.length > 0 && (
                    <dl className="mt-3 space-y-0.5 text-xs">
                      {shown.map((s) => (
                        <div key={s.id} className="flex justify-between gap-2">
                          <dt className="truncate text-slate-500">{s.key}</dt>
                          <dd className="shrink-0 font-medium text-slate-700">{specDisplay(s)}</dd>
                        </div>
                      ))}
                      {more > 0 && <div className="text-slate-400">+{more} daha</div>}
                    </dl>
                  )}
                  <div className="mt-auto pt-3 text-right text-xs text-slate-500">{nameOf(e.responsible_id)}</div>
                </Link>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                {["Ad", "Kategori", "Marka/Model", "Durum", "Risk", "Adet", ...(keyLabel ? [keyLabel] : []), "Teknik değerler", "Sorumlu", "Fiyat"].map((h) => (
                  <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((e) => {
                const { shown, more } = pickCardSpecs(specsByEq.get(e.id) ?? [], 3);
                const sel = specKey ? specOf(e, specKey) : undefined;
                return (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2"><Link href={`/ekipmanlar/${e.id}`} className="font-medium hover:underline">{e.name}</Link></td>
                    <td className="px-3 py-2">{e.category}</td>
                    <td className="px-3 py-2 text-slate-600">{e.brand_model || "—"}</td>
                    <td className="px-3 py-2"><StatusBadge s={e.status} /></td>
                    <td className="px-3 py-2"><RiskBadge level={e.risk_level} reason={e.risk_reason} />{e.risk_level === "Yok" && <span className="text-slate-400">—</span>}</td>
                    <td className="px-3 py-2 tabular-nums">{e.quantity}</td>
                    {keyLabel && <td className="whitespace-nowrap px-3 py-2 font-medium tabular-nums">{sel ? specDisplay(sel) : "—"}</td>}
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {shown.map((s) => `${s.key}: ${specDisplay(s)}`).join(" · ") || "—"}{more > 0 ? ` · +${more}` : ""}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">{nameOf(e.responsible_id)}</td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{e.price !== null ? `${fmtNum(e.price)} ${e.currency ?? ""}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
