"use client";
import { useEffect, useRef, useState } from "react";
import { Paperclip, Trash2, Download } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { formatBytes, signedUrl, uploadFile } from "@/lib/storage";
import type { Attachment } from "@/lib/types";
import { useApp } from "./AppShell";
import { Button, ErrorText } from "./ui";

export function Attachments({ entityType, entityId }: { entityType: string; entityId: string }) {
  const sb = supabaseBrowser();
  const { nameOf } = useApp();
  const [items, setItems] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const load = async () => {
    const { data } = await sb.from("attachments").select("*").eq("entity_type", entityType).eq("entity_id", entityId).order("created_at", { ascending: false });
    setItems((data as Attachment[]) ?? []);
  };
  useEffect(() => { load(); }, [entityId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError("");
    try {
      for (const f of Array.from(files)) {
        const path = await uploadFile("attachments", `${entityType}/${entityId}`, f);
        const { error } = await sb.from("attachments").insert({
          entity_type: entityType, entity_id: entityId, bucket: "attachments", path,
          file_name: f.name, mime_type: f.type, size_bytes: f.size,
        });
        if (error) throw error;
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  }

  async function open(a: Attachment) {
    const url = await signedUrl(a.bucket, a.path, 300);
    if (url) window.open(url, "_blank", "noopener");
  }

  async function remove(a: Attachment) {
    if (!confirm(`"${a.file_name}" silinsin mi?`)) return;
    await sb.storage.from(a.bucket).remove([a.path]);
    await sb.from("attachments").delete().eq("id", a.id);
    load();
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-700">Ekler</h3>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          <Paperclip size={14} /> {busy ? "Yükleniyor…" : "Dosya ekle"}
        </Button>
        <input ref={input} type="file" multiple hidden onChange={(e) => onFiles(e.target.files)} />
      </div>
      <ErrorText>{error}</ErrorText>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">Ek yok (datasheet, teklif, fotoğraf…).</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
          {items.map((a) => (
            <li key={a.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <button onClick={() => open(a)} className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-teal-700">
                <Download size={14} className="shrink-0" />
                <span className="truncate">{a.file_name}</span>
              </button>
              <span className="hidden shrink-0 text-xs text-slate-400 sm:inline">{formatBytes(a.size_bytes)} · {nameOf(a.uploaded_by)}</span>
              <button onClick={() => remove(a)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Sil">
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
