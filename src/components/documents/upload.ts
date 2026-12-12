"use client";
import { supabaseBrowser } from "@/lib/supabase/client";
import { trackOpen } from "@/lib/activity-client";
import { DOC_MAX_BYTES, checkContent, formatSize, type MemberDocument } from "@/lib/doc-files";

export type UploadMeta = { title?: string; description?: string; category?: string; tags?: string[] };
/** Yeniden denemede yarım kalan adımları atlamak için yükleme durumu */
export type UploadState = { path?: string; contentType?: string; sha256?: string; uploaded?: boolean; xhr?: XMLHttpRequest };
export type UploadResult = { document: MemberDocument; warning?: string };

async function sha256Hex(file: File) {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Sunucu hatası (${r.status})`);
  return j as T;
}

/**
 * Bir dosyayı yükler: tarayıcıda tür/boyut/içerik kontrolü -> /api/documents/prepare (kota, yol) ->
 * Storage'a doğrudan, ilerlemeli yükleme -> /api/documents/finalize (sunucu içeriği doğrular, kaydı ekler).
 * `state` yeniden denemede kullanılır: dosya depoya gitmişse sadece doğrulama tekrarlanır.
 */
export async function uploadDocument(file: File, meta: UploadMeta, state: UploadState, onProgress: (pct: number) => void, replaceId?: string): Promise<UploadResult> {
  if (file.size > DOC_MAX_BYTES) throw new Error(`Dosya çok büyük (${formatSize(file.size)}). Sınır dosya başına ${formatSize(DOC_MAX_BYTES)}.`);
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  const err = checkContent(file.name, head, file.size);
  if (err) throw new Error(err);

  let warning: string | undefined;
  if (!state.uploaded) {
    state.sha256 ??= await sha256Hex(file);
    const prep = await postJson<{ path: string; contentType: string; duplicates: { title: string }[] }>("/api/documents/prepare",
      { name: file.name, size: file.size, sha256: state.sha256, replaceId });
    state.path = prep.path;
    state.contentType = prep.contentType;
    if (prep.duplicates.length) warning = `Bu içeriği daha önce yüklemiştiniz: ${prep.duplicates.map((d) => `"${d.title}"`).join(", ")}`;

    const { data: { session } } = await supabaseBrowser().auth.getSession();
    if (!session) throw new Error("Oturum bulunamadı; yeniden giriş yapın.");
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      state.xhr = xhr;
      xhr.open("POST", `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/documents/${prep.path}`);
      xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
      xhr.setRequestHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
      xhr.setRequestHeader("x-upsert", "false");
      xhr.setRequestHeader("Content-Type", prep.contentType);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) return resolve();
        let msg = `Depolama hatası (${xhr.status})`;
        try { const j = JSON.parse(xhr.responseText); msg = j.message || j.error || msg; } catch {}
        if (/row-level security/i.test(msg)) msg = "Bu klasöre yükleme izniniz yok.";
        if (/maximum allowed size|Payload too large/i.test(msg) || xhr.status === 413) msg = "Dosya depolama sınırını aşıyor.";
        reject(new Error(msg));
      };
      xhr.onerror = () => reject(new Error("Bağlantı hatası; yeniden deneyin."));
      xhr.onabort = () => reject(new DOMException("İptal edildi", "AbortError"));
      xhr.send(file);
    });
    state.xhr = undefined;
    state.uploaded = true;
  }
  onProgress(100);
  try {
    const { document } = await postJson<{ document: MemberDocument }>("/api/documents/finalize", {
      path: state.path, original_filename: file.name, sha256: state.sha256, replaceId, ...meta,
    });
    return { document, warning };
  } catch (e) {
    // Sunucu reddettiyse dosyayı zaten sildi; yeniden denemede baştan yüklenir
    if (!/bağlantı|fetch/i.test((e as Error).message)) { state.uploaded = false; state.path = undefined; }
    throw e;
  }
}

/** İndirme bağlantısını sunucu üretir ve indirmeyi kaydeder (Üye Hareketleri) */
export async function downloadDocument(d: Pick<MemberDocument, "id" | "kind" | "file_path" | "original_filename" | "external_url">) {
  if (d.kind === "link") {
    if (d.external_url) window.open(d.external_url, "_blank", "noopener,noreferrer");
    trackOpen("belge", d.id);
    return;
  }
  const r = await fetch(`/api/documents/${d.id}/download`, { method: "POST" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.url) throw new Error(j.error || "İndirme bağlantısı oluşturulamadı");
  const a = document.createElement("a");
  a.href = j.url;
  a.rel = "noopener";
  a.click();
}

/** Önizleme için kısa ömürlü (5 dk) imzalı URL */
export async function previewUrl(path: string) {
  const { data } = await supabaseBrowser().storage.from("documents").createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
}
