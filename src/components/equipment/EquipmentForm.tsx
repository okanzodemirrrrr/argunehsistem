"use client";
import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { uploadFile } from "@/lib/storage";
import { EQUIPMENT_CATEGORIES, EQUIPMENT_STATUSES, RISK_LEVELS } from "@/lib/constants";
import type { Equipment } from "@/lib/types";
import type { Spec } from "@/lib/specs";
import { SpecEditor, rowsFromSpecs, saveSpecs, useKnownKeys, withCategorySuggestions, type SpecRow } from "./SpecEditor";
import { useApp } from "../AppShell";
import { Button, ErrorText, Field, Input, Select, Textarea } from "../ui";

type Form = Record<string, string>;

// Teknik değerler artık equipment_specs tablosunda; eski sabit teknik sütunlar bu formda kullanılmaz.
const NUMERIC = ["quantity", "price"];
const TEXT = [
  "name", "category", "brand_model", "purpose", "status", "responsible_id", "supplier_url", "currency",
  "notes", "risk_level", "risk_reason", "decision_reason", "decision_alternatives",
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

export function EquipmentForm({
  initial, initialSpecs = [], onSaved, onCancel,
}: { initial?: Equipment; initialSpecs?: Spec[]; onSaved: (id: string) => void; onCancel?: () => void }) {
  const sb = supabaseBrowser();
  const { profiles } = useApp();
  const [f, setF] = useState<Form>(() => toForm(initial));
  const knownKeys = useKnownKeys(sb);
  // Yeni ekipmanda varsayılan kategorinin önerileri hemen gelsin; düzenlemede sadece kategori değişince
  const [specRows, setSpecRows] = useState<SpecRow[]>(() => {
    const base = rowsFromSpecs(initialSpecs);
    return initial ? base : withCategorySuggestions(base, toForm(initial).category);
  });
  const lastCategory = useRef(f.category);
  useEffect(() => {
    if (f.category === lastCategory.current) return;
    lastCategory.current = f.category;
    setSpecRows((rows) => withCategorySuggestions(rows, f.category));
  }, [f.category]);
  const [modelFile, setModelFile] = useState<File | null>(null);
  const [removeModel, setRemoveModel] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((p) => ({ ...p, [k]: e.target.value }));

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
      await saveSpecs(sb, id!, specRows, initialSpecs);
      onSaved(id!);
    } catch (err) {
      setError((err as { message?: string }).message ?? "Kaydedilemedi");
      setBusy(false);
    }
  }

  const section = "rounded-lg border border-line bg-surface p-4";
  const grid = "grid gap-3 sm:grid-cols-2 lg:grid-cols-4";

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className={section}>
        <h3 className="mb-3 text-sm font-semibold text-ink">Genel</h3>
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
        <h3 className="mb-3 text-sm font-semibold text-ink">Teknik değerler <span className="font-normal text-ink-muted">(TYF / KTR)</span></h3>
        <SpecEditor rows={specRows} onChange={setSpecRows} knownKeys={knownKeys} />
      </div>

      <div className={section}>
        <h3 className="mb-3 text-sm font-semibold text-ink">Hazır ürün riski</h3>
        <div className={grid}>
          <Field label="Risk"><Select value={f.risk_level} onChange={set("risk_level")}>{RISK_LEVELS.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Gerekçe" className="sm:col-span-2 lg:col-span-3"><Input value={f.risk_reason} onChange={set("risk_reason")} placeholder="Neden gri alan / riskli?" /></Field>
        </div>
      </div>

      <div className={section}>
        <h3 className="mb-3 text-sm font-semibold text-ink">Karar kaydı <span className="font-normal text-ink-muted">(KTR 3.1)</span></h3>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Neden bunu seçtik?"><Textarea rows={4} value={f.decision_reason} onChange={set("decision_reason")} /></Field>
          <Field label="Alternatifler neydi?"><Textarea rows={4} value={f.decision_alternatives} onChange={set("decision_alternatives")} /></Field>
        </div>
      </div>

      <div className={section}>
        <h3 className="mb-3 text-sm font-semibold text-ink">3D model</h3>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <input type="file" aria-label="3D model dosyası" accept=".glb,.gltf,.stl" onChange={(e) => { setModelFile(e.target.files?.[0] ?? null); setRemoveModel(false); }} className="text-sm text-ink-muted file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-line-strong file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:text-ink hover:file:border-accent" />
          {initial?.model_path && !modelFile && (
            <label className="flex items-center gap-1.5 text-ink-muted">
              <input type="checkbox" checked={removeModel} onChange={(e) => setRemoveModel(e.target.checked)} /> Mevcut modeli kaldır
            </label>
          )}
          <span className="text-xs text-ink-muted">GLB (önerilen), tek dosya GLTF veya STL · en fazla 100 MB</span>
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
