"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { GripVertical, Plus, Trash2, AlertTriangle } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CATEGORY_KEYS, KEY_POOL, REPORT_USE_LABELS, SUGGESTED_UNITS, isStandard, normalizeKey, parseNumber,
  powerCounterpart, specWarning, standardMeta, type ReportUse, type Spec,
} from "@/lib/specs";

export type SpecRow = {
  cid: string;           // istemci kimliği (sürükle-bırak ve key için)
  id?: string;           // veritabanı kimliği
  key: string;
  value: string;
  unit: string;
  report_use: ReportUse;
  reportTouched: boolean; // kullanıcı "Raporda kullan"ı elle değiştirdi mi
};

let seq = 0;
const newCid = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;

export function rowsFromSpecs(specs: Spec[]): SpecRow[] {
  return [...specs]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((s) => ({ cid: newCid(), id: s.id, key: s.key, value: s.value_text, unit: s.unit ?? "", report_use: s.report_use, reportTouched: true }));
}

function emptyRow(key = ""): SpecRow {
  const meta = key ? standardMeta(key) : undefined;
  return { cid: newCid(), key, value: "", unit: meta?.unit ?? "", report_use: meta?.reportUse ?? "none", reportTouched: false };
}

/** Kategoriye göre eksik önerilen anahtarları boş satır olarak ekler (dolu satırlara dokunmaz) */
export function withCategorySuggestions(rows: SpecRow[], category: string): SpecRow[] {
  const have = new Set(rows.map((r) => normalizeKey(r.key)).filter(Boolean));
  const add = (CATEGORY_KEYS[category] ?? []).filter((k) => !have.has(normalizeKey(k))).map((k) => emptyRow(k));
  return [...rows, ...add];
}

/** Kaydetme: boş değerli satırlar atılır; silinen satırlar silinir; kalanlar sırayla yazılır */
export async function saveSpecs(sb: SupabaseClient, equipmentId: string, rows: SpecRow[], initial: Spec[]) {
  const kept = rows.filter((r) => r.key.trim() && r.value.trim());
  const keptIds = new Set(kept.map((r) => r.id).filter(Boolean));
  const toDelete = initial.filter((s) => !keptIds.has(s.id)).map((s) => s.id);
  if (toDelete.length) {
    const { error } = await sb.from("equipment_specs").delete().in("id", toDelete);
    if (error) throw error;
  }
  const byId = new Map(initial.map((s) => [s.id, s]));
  for (let i = 0; i < kept.length; i++) {
    const r = kept[i];
    const row = {
      equipment_id: equipmentId,
      key: r.key.trim().replace(/\s+/g, " "),
      value_text: r.value.trim(),
      value_number: parseNumber(r.value),
      unit: r.unit.trim() || null,
      report_use: r.report_use,
      sort_order: i + 1,
    };
    if (r.id) {
      const old = byId.get(r.id);
      const same = old && old.key === row.key && old.value_text === row.value_text && (old.unit ?? null) === row.unit &&
        old.report_use === row.report_use && old.sort_order === row.sort_order;
      if (same) continue;
      const { error } = await sb.from("equipment_specs").update(row).eq("id", r.id);
      if (error) throw error;
    } else {
      const { error } = await sb.from("equipment_specs").insert(row);
      if (error) throw error;
    }
  }
}

const input = "h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-sm focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20";

export function SpecEditor({
  rows, onChange, knownKeys,
}: {
  rows: SpecRow[];
  onChange: (rows: SpecRow[]) => void;
  knownKeys: string[];
}) {
  const dragFrom = useRef<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const listId = "spec-keys-" + useId().replace(/:/g, "");
  const unitListId = listId + "-u";

  // Öneri havuzu: hazır liste + daha önce kullanılmış anahtarlar (normalize edilmiş haliyle tekilleştirilir)
  const suggestions = useMemo(() => {
    const seen = new Map<string, string>();
    [...KEY_POOL, ...Object.values(CATEGORY_KEYS).flat(), ...knownKeys].forEach((k) => {
      const n = normalizeKey(k);
      if (n && !seen.has(n)) seen.set(n, k.trim().replace(/\s+/g, " "));
    });
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, "tr"));
  }, [knownKeys]);

  const update = (i: number, patch: Partial<SpecRow>) => {
    const next = rows.map((r, k) => {
      if (k !== i) return r;
      const merged = { ...r, ...patch };
      // Anahtar standart bir anahtara dönüştüyse birim ve "Raporda kullan" otomatik
      if (patch.key !== undefined) {
        const meta = standardMeta(patch.key);
        if (meta) {
          if (!merged.reportTouched) merged.report_use = meta.reportUse;
          if (!merged.unit && meta.unit) merged.unit = meta.unit;
        } else if (!merged.reportTouched) merged.report_use = "none";
      }
      return merged;
    });
    onChange(next);
  };

  const remove = (i: number) => onChange(rows.filter((_, k) => k !== i));

  function drop(to: number) {
    const from = dragFrom.current;
    dragFrom.current = null;
    setDragOver(null);
    if (from === null || from === to) return;
    const next = [...rows];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    onChange(next);
  }

  // Aynı standart anahtar iki kez kullanılmış mı?
  const dupes = useMemo(() => {
    const count = new Map<string, number>();
    rows.forEach((r) => {
      const n = normalizeKey(r.key);
      if (n && isStandard(n)) count.set(n, (count.get(n) ?? 0) + 1);
    });
    return new Set(Array.from(count.entries()).filter(([, c]) => c > 1).map(([k]) => k));
  }, [rows]);

  return (
    <div>
      <datalist id={listId}>{suggestions.map((k) => <option key={k} value={k} />)}</datalist>
      <datalist id={unitListId}>{SUGGESTED_UNITS.map((u) => <option key={u} value={u} />)}</datalist>

      {rows.length > 0 && (
        <div className="mb-1 hidden grid-cols-[20px_1.3fr_1.2fr_0.7fr_0.8fr_28px] gap-2 px-1 text-xs font-medium text-slate-500 md:grid">
          <span /><span>Anahtar</span><span>Değer</span><span>Birim</span><span>Raporda kullan</span><span />
        </div>
      )}
      <ul className="space-y-1.5">
        {rows.map((r, i) => {
          const n = normalizeKey(r.key);
          const std = isStandard(n);
          const warn = specWarning(r.key, r.value, r.unit || null);
          const counter = n === "çıkış gücü" ? powerCounterpart(r.value, r.unit || null) : null;
          return (
            <li
              key={r.cid}
              data-testid="spec-row"
              onDragOver={(e) => { e.preventDefault(); setDragOver(i); }}
              onDragLeave={() => setDragOver((d) => (d === i ? null : d))}
              onDrop={(e) => { e.preventDefault(); drop(i); }}
              className={clsx("rounded-md border bg-white p-1.5", dragOver === i ? "border-teal-500" : "border-slate-200", !r.value.trim() && "bg-slate-50/60")}
            >
              <div className="grid grid-cols-[20px_1fr_28px] items-center gap-2 md:grid-cols-[20px_1.3fr_1.2fr_0.7fr_0.8fr_28px]">
                <span
                  draggable
                  onDragStart={(e) => { dragFrom.current = i; e.dataTransfer.effectAllowed = "move"; }}
                  onDragEnd={() => setDragOver(null)}
                  className="cursor-grab text-slate-400 active:cursor-grabbing"
                  title="Sürükleyerek sırala"
                ><GripVertical size={16} /></span>
                <div className="relative">
                  <input
                    className={clsx(input, std && "pr-16")}
                    list={listId}
                    placeholder="Anahtar (ör. Tork)"
                    aria-label="Anahtar"
                    value={r.key}
                    onChange={(e) => update(i, { key: e.target.value })}
                    onBlur={() => {
                      // Yazım farkını azalt: önerilerden biriyle aynıysa (büyük/küçük harf, boşluk) onun yazımını kullan
                      const canonical = suggestions.find((s) => normalizeKey(s) === normalizeKey(r.key));
                      const cleaned = canonical ?? r.key.trim().replace(/\s+/g, " ");
                      if (cleaned !== r.key) update(i, { key: cleaned });
                    }}
                  />
                  {std && <span className="pointer-events-none absolute right-1.5 top-1.5 rounded bg-teal-50 px-1 text-[10px] font-medium text-teal-800 ring-1 ring-teal-200">standart</span>}
                </div>
                <button type="button" onClick={() => remove(i)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 md:order-last" aria-label="Satırı sil">
                  <Trash2 size={15} />
                </button>
                <div className="col-span-3 md:col-span-1">
                  {n === "besleme" ? (
                    <select className={input} aria-label="Değer" value={r.value} onChange={(e) => update(i, { value: e.target.value })}>
                      <option value="">—</option><option>AC</option><option>DC</option><option>AC/DC</option>
                    </select>
                  ) : (
                    <input className={input} aria-label="Değer" placeholder={standardMeta(r.key)?.hint ?? "Değer"} value={r.value} onChange={(e) => update(i, { value: e.target.value })} />
                  )}
                </div>
                <input className={clsx(input, "col-span-1")} list={unitListId} aria-label="Birim" placeholder="Birim" value={r.unit} onChange={(e) => update(i, { unit: e.target.value })} />
                <select
                  className={clsx(input, "col-span-2 md:col-span-1")}
                  aria-label="Raporda kullan"
                  value={r.report_use}
                  onChange={(e) => update(i, { report_use: e.target.value as ReportUse, reportTouched: true })}
                >
                  {(Object.keys(REPORT_USE_LABELS) as ReportUse[]).map((k) => <option key={k} value={k}>{REPORT_USE_LABELS[k]}</option>)}
                </select>
              </div>
              {(warn || counter || dupes.has(n)) && (
                <div className="mt-1 flex flex-wrap gap-3 pl-7 text-xs">
                  {counter && <span className="text-slate-500">{counter}</span>}
                  {warn && <span className="inline-flex items-center gap-1 text-amber-700"><AlertTriangle size={12} />{warn}</span>}
                  {dupes.has(n) && <span className="inline-flex items-center gap-1 text-amber-700"><AlertTriangle size={12} />Bu standart anahtar birden fazla kez eklenmiş</span>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-2 flex items-center gap-3">
        <button type="button" onClick={() => onChange([...rows, emptyRow()])} className="inline-flex h-8 items-center gap-1 rounded-md border border-dashed border-slate-300 px-3 text-sm text-slate-700 hover:border-teal-500 hover:text-teal-800">
          <Plus size={14} /> Değer ekle
        </button>
        <span className="text-xs text-slate-500">Boş değerli satırlar kaydedilmez.</span>
      </div>
    </div>
  );
}

/** Daha önce kullanılmış tüm anahtarlar (öneri için) */
export function useKnownKeys(sb: SupabaseClient) {
  const [keys, setKeys] = useState<string[]>([]);
  useEffect(() => {
    sb.from("equipment_specs").select("key").limit(5000).then(({ data }) => {
      const m = new Map<string, string>();
      (data ?? []).forEach((r: { key: string }) => { const n = normalizeKey(r.key); if (!m.has(n)) m.set(n, r.key); });
      setKeys(Array.from(m.values()));
    });
  }, [sb]);
  return keys;
}
