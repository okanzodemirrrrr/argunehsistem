"use client";
import { useEffect, useState } from "react";
import { trackOpen } from "@/lib/activity-client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Download, Pencil, Archive, ArchiveRestore, Trash2, ExternalLink, FileQuestion, Link2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Badge, Button, Card, ErrorText, Spinner } from "@/components/ui";
import { CategoryBadge, DocIcon, EditDocModal, KIND_LABEL, useDocActions } from "@/components/documents/DocParts";
import { previewUrl } from "@/components/documents/upload";
import { canEditDoc, extOf, formatSize, kindOf, type MemberDocument } from "@/lib/doc-files";

const PdfViewer = dynamic(() => import("@/components/documents/PdfViewer"), { ssr: false, loading: () => <div className="flex justify-center p-10"><Spinner /></div> });
const ModelViewer = dynamic(() => import("@/components/ModelViewer"), { ssr: false, loading: () => <div className="flex justify-center p-10"><Spinner /></div> });
const TEXT_LIMIT = 200_000;

function Preview({ d }: { d: MemberDocument }) {
  const k = kindOf(d);
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (d.kind !== "dosya" || !d.file_path || !["pdf", "image", "svg", "model", "text"].includes(k)) return;
    let objectUrl: string | null = null;
    let alive = true;
    (async () => {
      const u = await previewUrl(d.file_path!);
      if (!u) return alive && setErr("Önizleme bağlantısı oluşturulamadı.");
      if (k === "svg") {
        // SVG <img> içinde gösterilir: betik çalışmaz. Depoda text/plain olduğu için Blob türü burada verilir.
        const t = await (await fetch(u)).text();
        objectUrl = URL.createObjectURL(new Blob([t], { type: "image/svg+xml" }));
        if (alive) setUrl(objectUrl);
      } else if (k === "text") {
        const r = await fetch(u, { headers: { Range: `bytes=0-${TEXT_LIMIT - 1}` } });
        const t = await r.text();
        if (alive) setText(t.length >= TEXT_LIMIT - 4 ? `${t}\n\n… (önizleme ilk ${TEXT_LIMIT / 1000} KB ile sınırlı; tamamı için indirin)` : t);
      } else if (alive) setUrl(u);
    })().catch((e) => alive && setErr((e as Error).message));
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [d.file_path, d.kind, k]);

  if (d.kind === "link") {
    return (
      <Card className="flex flex-col items-start gap-3 p-5" data-testid="link-card">
        <div className="flex items-center gap-2 text-sm text-ink-muted"><Link2 size={16} className="text-info" /> Kaynak linki</div>
        <p className="break-all font-mono text-sm text-ink">{d.external_url}</p>
        <a href={d.external_url!} target="_blank" rel="noopener noreferrer" data-testid="link-open"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover sm:min-h-9">
          <ExternalLink size={15} /> Aç (yeni sekme)
        </a>
      </Card>
    );
  }
  if (err) return <p className="rounded-md bg-err/10 p-3 text-sm text-err">{err}</p>;
  if (k === "pdf") return url ? <PdfViewer url={url} /> : <div className="flex justify-center p-10"><Spinner /></div>;
  if (k === "image" || k === "svg") {
    return url ? (
      <div className="flex justify-center overflow-hidden rounded-xl border border-line bg-canvas p-2" data-testid="image-preview">
        {/* eslint-disable-next-line @next/next/no-img-element -- kısa ömürlü imzalı URL / Blob; next/image optimizasyonu kullanılamaz */}
        <img src={url} alt={d.title} className="max-h-[75vh] max-w-full object-contain" />
      </div>
    ) : <div className="flex justify-center p-10"><Spinner /></div>;
  }
  if (k === "model") {
    const ext = extOf(d.original_filename ?? "");
    return url ? <div className="h-[60vh] min-h-72 overflow-hidden rounded-xl border border-line bg-canvas" data-testid="model-preview"><ModelViewer url={url} format={ext === "stl" ? "stl" : ext === "gltf" ? "gltf" : "glb"} /></div> : <div className="flex justify-center p-10"><Spinner /></div>;
  }
  if (k === "text") {
    return text === null ? <div className="flex justify-center p-10"><Spinner /></div> : (
      <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-field p-4 font-mono text-xs text-ink" data-testid="text-preview">{text}</pre>
    );
  }
  return (
    <Card className="flex flex-col items-center gap-2 p-8 text-center" data-testid="no-preview">
      <FileQuestion size={32} className="text-ink-muted" />
      <p className="font-medium text-ink">Önizleme yok, indir</p>
      <p className="text-sm text-ink-muted">{KIND_LABEL[k]} dosyaları sayfada açılmaz{k === "zip" ? "; ZIP arşivi açılmaz ve çalıştırılmaz" : ""}.</p>
    </Card>
  );
}

export default function DocumentPage() {
  const { id } = useParams<{ id: string }>();
  const sb = supabaseBrowser();
  const router = useRouter();
  const { me, nameOf } = useApp();
  const [d, setD] = useState<MemberDocument | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [tick, setTick] = useState(0);
  const actions = useDocActions(() => setTick((n) => n + 1));

  useEffect(() => {
    sb.from("member_documents").select("*").eq("id", id).maybeSingle().then(({ data }) => setD((data as MemberDocument) ?? null));
  }, [sb, id, tick]);
  useEffect(() => { trackOpen("belge", id); }, [id]);

  if (d === undefined) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (!d) return <Card className="p-8 text-center text-sm text-ink-muted">Belge bulunamadı. <Link href="/belgelerim" className="text-accent hover:underline">Belgelerim&apos;e dön</Link></Card>;
  const can = canEditDoc(d, me);
  const k = kindOf(d);
  const dt = (iso: string) => new Date(iso).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="min-w-0">
      <Link href="/belgelerim" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-muted hover:text-ink sm:min-h-0"><ArrowLeft size={14} /> Belgelerim</Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <DocIcon d={d} size={22} />
          <div className="min-w-0">
            <h1 className="break-words font-display text-xl font-semibold text-ink" data-testid="doc-title">{d.title}</h1>
            <div className="mt-1 h-px w-12 bg-accent" aria-hidden />
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted" data-testid="doc-meta">
              <CategoryBadge c={d.category} />
              {d.archived_at && <Badge><Archive size={11} /> Arşivlendi</Badge>}
              <span>Sahip: {d.owner_id ? <Link href={`/belgelerim/uye/${d.owner_id}`} className="text-ink hover:text-accent hover:underline">{nameOf(d.owner_id)}</Link> : <span className="text-ink">Silinmiş üye</span>}</span>
              <span>Tür: <span className="text-ink">{KIND_LABEL[k]}{d.original_filename ? ` (.${extOf(d.original_filename)})` : ""}</span></span>
              {d.kind === "dosya" && <span>Boyut: <span className="text-ink">{formatSize(d.size_bytes)}</span></span>}
              <span>Yüklendi: {dt(d.created_at)}</span>
              {d.updated_at !== d.created_at && <span>Güncellendi: {dt(d.updated_at)}</span>}
            </div>
            {d.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{d.tags.map((t) => <span key={t} className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-ink-muted ring-1 ring-line">#{t}</span>)}</div>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => actions.download(d)} className="min-h-11 sm:min-h-9" data-testid="detail-download">{d.kind === "link" ? <><ExternalLink size={15} /> Linki aç</> : <><Download size={15} /> İndir</>}</Button>
          {can && <Button variant="secondary" onClick={() => setEditing(true)} className="min-h-11 sm:min-h-9" data-testid="detail-edit"><Pencil size={15} /> Düzenle</Button>}
          {can && <Button variant="secondary" onClick={() => actions.archive(d)} className="min-h-11 sm:min-h-9" data-testid="detail-archive">{d.archived_at ? <><ArchiveRestore size={15} /> Arşivden çıkar</> : <><Archive size={15} /> Arşivle</>}</Button>}
          {can && <Button variant="ghost" onClick={async () => { if (await actions.remove(d)) router.push("/belgelerim"); }} className="min-h-11 text-err hover:bg-err/10 sm:min-h-9" data-testid="detail-delete"><Trash2 size={15} /> {me.role === "admin" ? "Kalıcı sil" : "Sil"}</Button>}
        </div>
      </div>
      {d.original_filename && <p className="mb-2 break-all text-xs text-ink-muted">Dosya: {d.original_filename}</p>}
      {d.description && <p className="mb-4 whitespace-pre-wrap break-words text-sm text-ink">{d.description}</p>}
      <ErrorText>{actions.err}</ErrorText>
      <Preview d={d} />
      <EditDocModal doc={editing ? d : null} onClose={() => setEditing(false)} onSaved={(nd) => { setEditing(false); if (nd) setD(nd); else setTick((n) => n + 1); }} />
    </div>
  );
}
