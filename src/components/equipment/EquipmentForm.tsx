"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { uploadFile } from "@/lib/storage";
import { EQUIPMENT_CATEGORIES, EQUIPMENT_STATUSES, POWER_TYPES, RISK_LEVELS } from "@/lib/constants";
import type { Equipment } from "@/lib/types";
import { useApp } from "../AppShell";
import { Button, ErrorText, Field, Input, Select, Textarea } from "../ui";

type Form = Record<string, string>;

const NUMERIC = [
  "quantity", "price", "freq_min_mhz", "freq_max_mhz", "instant_bw_mhz", "channel_count",
  "output_power_w", "output_power_dbm", "antenna_gain_dbi", "weight_kg", "power_draw_w",
];
const TEXT = [
  "name", "category", "brand_model", "purpose", "status", "responsible_id", "supplier_url", "currency",
  "notes", "size_mm", "power_type", "risk_level", "risk_reason", "decision_reason", "decision_alternatives",
];

function toForm(e?: Partial<Equipment>): Form {
  const f: Form = {};
  for (const k of [...NUMERIC, ...TEXT]) {
    const v = (e as Record<string, unknown> | undefined)?.[k];
    f[k] = v === null || v === undefined ? "" : String(v);
  }
  if (!e) {
    f.category = "Ortak"; f.status = "Araştırılıyor"; f.risk_level = "Yok"; f.quantity = "1"; f.currency = "TRY";
  }
  return f;
}

function toRow(f: Form) {
  const row: Record<string, unknown> = {};
  for (const k of TEXT) row[k] = f[k].trim() === "" ? null : f[k].trim();
  for (const k of NUMERIC) {
    const s = f[k].replace(",", ".").trim();
    row[k] = s === "" ? null : Number(s);
  }
  if (row.quantity === null) row.quantity = 1;
  return row;
}

const MODEL_EXT = ["glb", "gltf", "stl"] as const;

export function EquipmentForm({ initial, onSaved, onCancel }: { initial?: Equipment; onSaved: (id: string) => void; onCancel?: () => void }) {
  const sb = supabaseBrowser();
  const { profiles } = useApp();
  const [f, setF] = useState<Form>(() => toForm(initial));
  const [modelFile, setModelFile] = useState<File | null>(null);
  const [removeModel, setRemoveModel] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

  // W <-> dBm otomatik hesap (karşı alan boşsa)
  const wToDbm = () => {
    const w = Number(f.output_power_w.replace(",", "."));
    if (w > 0 && !f.output_power_dbm) setF((p) => ({ ...p, output_power_dbm: (10 * Math.log10(w * 1000)).toFixed(2) }));
  };
  const dbmToW = () => {
    const d = Number(f.output_power_dbm.replace(",", "."));
    if (f.output_power_dbm && !f.output_power_w) setF((p) => ({ ...p, output_power_w: (Math.pow(10, d / 10) / 1000).toPrecision(4) }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const row = toRow(f);
    for (const k of NUMERIC) {
      if (row[k] !== null && Number.isNaN(row[k])) return setError(`Sayısal alan hatalı: ${k}`);
    }
    if (modelFile) {
      const ext = modelFile.name.split(".").pop()?.toLowerCase();
      if (!MODEL_EXT.includes(ext as (typeof MODEL_EXT)[number])) return setError("3D model GLB, GLTF veya STL olmalı");
    }
    setBusy(true);
    try {
      let id = initial?.id;
      if (id) {
        const { error } = await sb.from("equipment").update(row).eq("id", id);
        if (error) throw error;
      } else {
        const { data, error } = await sb.from("equipment").insert(row).select("id").single();
        if (error) throw error;
        id = data.id as string;
      }
      if (modelFile || removeModel) {
        if (initial?.model_path) await sb.storage.from("models").remove([initial.model_path]);
        let model_path: string | null = null;
        let model_format: string | null = null;
        if (modelFile) {
          model_path = await uploadFile("models", `equipment/${id}`, modelFile);
          model_format = modelFile.name.split(".").pop()!.toLowerCase();
        }
        const { error } = await sb.from("equipment").update({ model_path, model_format }).eq("id", id);
        if (error) throw error;
      }
      onSaved(id!);
    } catch (err) {
      setError((err as { message?: string }).message ?? "Kaydedilemedi");
      setBusy(false);
    }
  }

  const section = "rounded-lg border border-slate-200 bg-white p-4";
  const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-4";

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className={section}>
        <h3 className="mb-3 text-sm font-semibold text-slate-700">Genel</h3>
        <div className={grid}>
          <Field label="Ad *" className="sm:col-span-2"><Input required value={f.name} onChange={set("name")} /></Field>
          <Field label="Kategori"><Select value={f.category} onChange={set("category")}>{EQUIPMENT_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Durum"><Select value={f.status} onChange={set("status")}>{EQUIPMENT_STATUSES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Marka / model" className="sm:col-span-2"><Input value={f.brand_model} onChange={set("brand_model")} /></Field>
          <Field label="Adet"><Input inputMode="numeric" value={f.quantity} onChange={set("quantity")} /></Field>
          <Field label="Sorumlu üye">
            <Select value={f.responsible_id} onChange={set("responsible_id")}>
              <option value="">—</option>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
            </Select>
          </Field>
          <Field label="Ne işe yarar" className="sm:col-span-2 lg:col-span-4"><Input value={f.purpose} onChange={set("purpose")} placeholder="Kısa açıklama" /></Field>
          <Field label="Tedarik linki" className="sm:col-span-2"><Input type="url" value={f.supplier_url} onChange={set("supplier_url")} placeholder="https://" /></Field>
          <Field label="Fiyat (opsiyonel)"><Input inputMode="decimal" value={f.price} onChange={set("price")} /></Field>
          <Field label="Para birimi"><Select value={f.currency} onChange={set("currency")}>{["TRY", "USD", "EUR"].map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Notlar" className="sm:col-span-2 lg:col-span-4"><Textarea rows={2} value={f.notes} onChange={set("notes")} /></Field>
        </div>
      </div>

      <div className={section}>
        <h3 className="mb-3 text-sm font-semibold text-slate-700">Teknik değerler <span className="font-normal text-slate-500">(TYF / KTR)</span></h3>
        <div className={grid}>
          <Field label="Frekans min (MHz)"><Input inputMode="decimal" value={f.freq_min_mhz} onChange={set("freq_min_mhz")} /></Field>
          <Field label="Frekans maks (MHz)"><Input inputMode="decimal" value={f.freq_max_mhz} onChange={set("freq_max_mhz")} /></Field>
          <Field label="Anlık bant genişliği (MHz)"><Input inputMode="decimal" value={f.instant_bw_mhz} onChange={set("instant_bw_mhz")} /></Field>
          <Field label="Kanal sayısı"><Input inputMode="numeric" value={f.channel_count} onChange={set("channel_count")} /></Field>
          <Field label="Çıkış gücü (W)" hint="dBm boşsa otomatik hesaplanır"><Input inputMode="decimal" value={f.output_power_w} onChange={set("output_power_w")} onBlur={wToDbm} /></Field>
          <Field label="Çıkış gücü (dBm)"><Input inputMode="decimal" value={f.output_power_dbm} onChange={set("output_power_dbm")} onBlur={dbmToW} /></Field>
          <Field label="Anten kazancı (dBi)"><Input inputMode="decimal" value={f.antenna_gain_dbi} onChange={set("antenna_gain_dbi")} /></Field>
          <Field label="Boyut (mm)"><Input value={f.size_mm} onChange={set("size_mm")} placeholder="120 x 80 x 30" /></Field>
          <Field label="Ağırlık (kg)"><Input inputMode="decimal" value={f.weight_kg} onChange={set("weight_kg")} /></Field>
          <Field label="Güç çekimi (W)"><Input inputMode="decimal" value={f.power_draw_w} onChange={set("power_draw_w")} /></Field>
          <Field label="Besleme"><Select value={f.power_type} onChange={set("power_type")}><option value="">—</option>{POWER_TYPES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        </div>
      </div>

      <div className={section}>
        <h3 className="mb-3 text-sm font-semibold text-slate-700">Hazır ürün riski</h3>
        <div className={grid}>
          <Field label="Risk"><Select value={f.risk_level} onChange={set("risk_level")}>{RISK_LEVELS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Gerekçe" className="sm:col-span-2 lg:col-span-3"><Input value={f.risk_reason} onChange={set("risk_reason")} placeholder="Neden gri alan / riskli?" /></Field>
        </div>
      </div>

      <div className={section}>
        <h3 className="mb-3 text-sm font-semibold text-slate-700">Karar kaydı <span className="font-normal text-slate-500">(KTR 3.1)</span></h3>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Neden bunu seçtik?"><Textarea rows={4} value={f.decision_reason} onChange={set("decision_reason")} /></Field>
          <Field label="Alternatifler neydi?"><Textarea rows={4} value={f.decision_alternatives} onChange={set("decision_alternatives")} /></Field>
        </div>
      </div>

      <div className={section}>
        <h3 className="mb-3 text-sm font-semibold text-slate-700">3D model</h3>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <input type="file" accept=".glb,.gltf,.stl" onChange={(e) => { setModelFile(e.target.files?.[0] ?? null); setRemoveModel(false); }} className="text-sm" />
          {initial?.model_path && !modelFile && (
            <label className="flex items-center gap-1.5 text-slate-600">
              <input type="checkbox" checked={removeModel} onChange={(e) => setRemoveModel(e.target.checked)} /> Mevcut modeli kaldır
            </label>
          )}
          <span className="text-xs text-slate-500">GLB (önerilen), tek dosya GLTF veya STL · en fazla 100 MB</span>
        </div>
      </div>

      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</Button>
        {onCancel && <Button type="button" variant="secondary" onClick={onCancel}>Vazgeç</Button>}
      </div>
    </form>
  );
}
