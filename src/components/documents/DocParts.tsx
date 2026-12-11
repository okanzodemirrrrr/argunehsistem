"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { format } from "date-fns";
import { tr } from "date-fns/locale";
import {
  FileText, FileSpreadsheet, Presentation, FileImage, FileArchive, Box, Link2, FileType2, File as FileIcon,
  Download, Eye, Pencil, Archive, ArchiveRestore, Trash2, Upload, X, RotateCcw, Search, AlertTriangle, Check, Plus, HardDrive,
} from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Badge, Button, Empty, ErrorText, Field, Input, Modal, Select, Textarea } from "@/components/ui";
import {
  ACCEPT, DOC_CATEGORIES, DOC_MAX_BYTES, canEditDoc, formatSize, isHttpUrl, kindOf, titleFromName, type FileKind, type MemberDocument,
} from "@/lib/doc-files";
import { downloadDocument, uploadDocument, type UploadState } from "./upload";

// ------------------------------------------------------------------ görsel parçalar
const ICON: Record<FileKind | "link", typeof FileText> = {
  pdf: FileText, word: FileType2, excel: FileSpreadsheet, powerpoint: Presentation, text: FileIcon,
  image: FileImage, svg: FileImage, zip: FileArchive, model: Box, link: Link2,
};
export const KIND_LABEL: Record<FileKind | "link", string> = {
  pdf: "PDF", word: "Word", excel: "Excel", powerpoint: "PowerPoint", text: "Metin", image: "Görsel", svg: "SVG", zip: "ZIP", model: "3D model", link: "Link",
};
export function DocIcon({ d, size = 18 }: { d: MemberDocument; size?: number }) {
  const k = kindOf(d);
  const Icon = ICON[k];
  return <span className={clsx("flex shrink-0 items-center justify-center rounded-md bg-surface-2 p-2 ring-1 ring-line", k === "pdf" ? "text-err" : k === "link" ? "text-info" : "text-accent")} title={KIND_LABEL[k]}><Icon size={size} /></span>;
}
export const CategoryBadge = ({ c }: { c: string }) => <Badge className="bg-chip text-chip-ink ring-line-strong">{c}</Badge>;
export const fmtDate = (iso: string) => format(new Date(iso), "d MMM yyyy", { locale: tr });

// ------------------------------------------------------------------ eylemler
export function useDocActions(onChanged: () => void) {
  const sb = supabaseBrowser();
  const [err, setErr] = useState("");
  const download = useCallback(async (d: MemberDocument) => {
    setErr("");
    try { await downloadDocument(d); } catch (e) { setErr((e as Error).message); }
  }, []);
  const archive = useCallback(async (d: MemberDocument) => {
    const { error } = await sb.from("member_documents").update({ archived_at: d.archived_at ? null : new Date().toISOString() }).eq("id", d.id);
    if (error) return setErr(error.message);
    onChanged();
  }, [sb, onChanged]);
  const remove = useCallback(async (d: MemberDocument) => {
    if (!confirm(`"${d.title}" kalıcı olarak silinsin mi? Dosya da silinir, geri alınamaz.`)) return false;
    const r = await fetch(`/api/documents/${d.id}`, { method: "DELETE" });
    if (!r.ok) { setErr((await r.json().catch(() => ({}))).error || "Silinemedi"); return false; }
    onChanged();
    return true;
  }, [onChanged]);
  return { download, archive, remove, err, setErr };
}

function IconBtn({ label, onClick, children, danger, testId }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean; testId?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} data-testid={testId}
      className={clsx("flex h-11 w-11 items-center justify-center rounded-md text-ink-muted ring-1 ring-line transition-colors duration-150 hover:bg-surface-2 sm:h-9 sm:w-9", danger ? "hover:text-err" : "hover:text-ink")}>
      {children}
    </button>
  );
}

function DocActions({ d, actions, onEdit }: { d: MemberDocument; actions: ReturnType<typeof useDocActions>; onEdit: (d: MemberDocument) => void }) {
  const { me } = useApp();
  const can = canEditDoc(d, me);
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="doc-actions">
      <Link href={`/belgelerim/${d.id}`} aria-label="Aç" title="Aç" data-testid="doc-open"
        className="flex h-11 w-11 items-center justify-center rounded-md text-ink-muted ring-1 ring-line hover:bg-surface-2 hover:text-ink sm:h-9 sm:w-9"><Eye size={16} /></Link>
      <IconBtn label={d.kind === "link" ? "Linki aç" : "İndir"} onClick={() => actions.download(d)} testId="doc-download">{d.kind === "link" ? <Link2 size={16} /> : <Download size={16} />}</IconBtn>
      {can && <IconBtn label="Düzenle" onClick={() => onEdit(d)} testId="doc-edit"><Pencil size={16} /></IconBtn>}
      {can && <IconBtn label={d.archived_at ? "Arşivden çıkar" : "Arşivle"} onClick={() => actions.archive(d)} testId="doc-archive">{d.archived_at ? <ArchiveRestore size={16} /> : <Archive size={16} />}</IconBtn>}
      {can && <IconBtn label="Sil" onClick={() => actions.remove(d)} danger testId="doc-delete"><Trash2 size={16} /></IconBtn>}
    </div>
  );
}

function Tags({ tags }: { tags: string[] }) {
  if (!tags.length) return null;
  return <span className="flex flex-wrap gap-1">{tags.map((t) => <span key={t} className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-ink-muted ring-1 ring-line">#{t}</span>)}</span>;
}

function DocCard({ d, showOwner, actions, onEdit }: { d: MemberDocument; showOwner: boolean; actions: ReturnType<typeof useDocActions>; onEdit: (d: MemberDocument) => void }) {
  const { nameOf } = useApp();
  return (
    <li className={clsx("flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface p-3", d.archived_at && "border-dashed")} data-testid="doc-card" data-doc={d.id}>
      <div className="flex min-w-0 items-start gap-3">
        <DocIcon d={d} />
        <div className="min-w-0 flex-1">
          <Link href={`/belgelerim/${d.id}`} className="line-clamp-2 break-words font-medium text-ink hover:text-accent">{d.title}</Link>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
            <CategoryBadge c={d.category} />
            {d.archived_at && <Badge><Archive size={11} /> Arşiv</Badge>}
            <span>{d.kind === "link" ? "Link" : formatSize(d.size_bytes)}</span>
            <span>· {fmtDate(d.created_at)}</span>
          </div>
          {showOwner && <div className="mt-1 text-xs">{d.owner_id ? <Link href={`/belgelerim/uye/${d.owner_id}`} className="text-ink-muted hover:text-accent">{nameOf(d.owner_id)}</Link> : <span className="text-ink-muted">Silinmiş üye</span>}</div>}
        </div>
      </div>
      <Tags tags={d.tags} />
      <DocActions d={d} actions={actions} onEdit={onEdit} />
    </li>
  );
}

// ------------------------------------------------------------------ liste (filtre + kart/tablo)
type Sort = "new" | "old" | "name" | "size";
export function DocList({ docs, layout, showOwner, fixedOwner, onChanged }: {
  docs: MemberDocument[]; layout: "cards" | "table"; showOwner: boolean; fixedOwner?: string; onChanged: () => void;
}) {
  const { profiles, nameOf } = useApp();
  const actions = useDocActions(onChanged);
  const [editing, setEditing] = useState<MemberDocument | null>(null);
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState("");
  const [cat, setCat] = useState("");
  const [tag, setTag] = useState("");
  const [kind, setKind] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sort, setSort] = useState<Sort>("new");
  const [archived, setArchived] = useState(false);
  const allTags = useMemo(() => Array.from(new Set(docs.flatMap((d) => d.tags))).sort((a, b) => a.localeCompare(b, "tr")), [docs]);
  const kinds = useMemo(() => Array.from(new Set(docs.map((d) => kindOf(d)))), [docs]);

  const rows = useMemo(() => {
    const n = q.trim().toLocaleLowerCase("tr");
    return docs
      .filter((d) => archived || !d.archived_at)
      .filter((d) => !owner || (owner === "_silinmis" ? !d.owner_id : d.owner_id === owner))
      .filter((d) => !cat || d.category === cat)
      .filter((d) => !tag || d.tags.includes(tag))
      .filter((d) => !kind || kindOf(d) === kind)
      .filter((d) => !from || d.created_at.slice(0, 10) >= from)
      .filter((d) => !to || d.created_at.slice(0, 10) <= to)
      .filter((d) => !n || [d.title, d.description, d.original_filename ?? "", d.external_url ?? "", ...d.tags].some((x) => x.toLocaleLowerCase("tr").includes(n)))
      .sort((a, b) => sort === "old" ? a.created_at.localeCompare(b.created_at) : sort === "name" ? a.title.localeCompare(b.title, "tr") : sort === "size" ? b.size_bytes - a.size_bytes : b.created_at.localeCompare(a.created_at));
  }, [docs, q, owner, cat, tag, kind, from, to, sort, archived]);

  const sel = "h-11 sm:h-9";
  return (
    <div data-testid="doc-list">
      <div className="mb-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative sm:col-span-2">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
          <Input className={clsx(sel, "pl-8")} placeholder="Başlık, açıklama, etiket veya dosya adı…" aria-label="Belgelerde ara" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {showOwner && !fixedOwner && (
          <Select className={sel} aria-label="Üye filtresi" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Tüm üyeler</option>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
            <option value="_silinmis">Silinmiş üye</option>
          </Select>
        )}
        <Select className={sel} aria-label="Kategori filtresi" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Tüm kategoriler</option>{DOC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </Select>
        <Select className={sel} aria-label="Etiket filtresi" value={tag} onChange={(e) => setTag(e.target.value)}>
          <option value="">Tüm etiketler</option>{allTags.map((t) => <option key={t} value={t}>#{t}</option>)}
        </Select>
        <Select className={sel} aria-label="Tür filtresi" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Tüm türler</option>{kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </Select>
        <div className="flex items-center gap-1.5">
          <Input type="date" className={sel} aria-label="Başlangıç tarihi" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-ink-muted">–</span>
          <Input type="date" className={sel} aria-label="Bitiş tarihi" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Select className={sel} aria-label="Sıralama" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="new">En yeni</option><option value="old">En eski</option><option value="name">Ada göre</option><option value="size">Boyuta göre</option>
        </Select>
      </div>
      <label className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-ink-muted sm:min-h-0">
        <input type="checkbox" className="h-4 w-4" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Arşivlenenleri göster
      </label>
      <ErrorText>{actions.err}</ErrorText>

      {rows.length === 0 ? <Empty>Bu filtrelere uyan belge yok.</Empty> : (
        <>
          {layout === "table" && (
            <div className="hidden overflow-x-auto rounded-xl border border-line md:block">
              <table className="w-full text-sm">
                <thead className="bg-surface-2 text-left text-xs text-ink-muted">
                  <tr><th className="px-3 py-2 font-medium">Belge</th>{showOwner && <th className="px-3 py-2 font-medium">Sahip</th>}<th className="px-3 py-2 font-medium">Kategori</th><th className="px-3 py-2 text-right font-medium">Boyut</th><th className="px-3 py-2 font-medium">Yüklenme</th><th className="px-3 py-2 font-medium"><span className="sr-only">Eylemler</span></th></tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {rows.map((d) => (
                    <tr key={d.id} data-testid="doc-row" data-doc={d.id}>
                      <td className="max-w-96 px-3 py-2">
                        <div className="flex items-center gap-2.5">
                          <DocIcon d={d} size={16} />
                          <div className="min-w-0">
                            <Link href={`/belgelerim/${d.id}`} className="font-medium text-ink hover:text-accent hover:underline">{d.title}</Link>
                            {d.archived_at && <Badge className="ml-1.5"><Archive size={11} /> Arşiv</Badge>}
                            <div className="mt-0.5"><Tags tags={d.tags} /></div>
                          </div>
                        </div>
                      </td>
                      {showOwner && <td className="px-3 py-2">{d.owner_id ? <Link href={`/belgelerim/uye/${d.owner_id}`} className="text-ink-muted hover:text-accent hover:underline">{nameOf(d.owner_id)}</Link> : <span className="text-ink-muted">Silinmiş üye</span>}</td>}
                      <td className="px-3 py-2"><CategoryBadge c={d.category} /></td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-ink-muted">{d.kind === "link" ? "Link" : formatSize(d.size_bytes)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-ink-muted">{fmtDate(d.created_at)}</td>
                      <td className="px-3 py-2"><DocActions d={d} actions={actions} onEdit={setEditing} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <ul className={clsx("grid gap-3 sm:grid-cols-2 xl:grid-cols-3", layout === "table" && "md:hidden")}>
            {rows.map((d) => <DocCard key={d.id} d={d} showOwner={showOwner} actions={actions} onEdit={setEditing} />)}
          </ul>
        </>
      )}
      <EditDocModal doc={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />
    </div>
  );
}

// ------------------------------------------------------------------ yükleme
type QItem = { key: string; file: File; status: "bekliyor" | "yükleniyor" | "doğrulanıyor" | "tamam" | "hata" | "iptal"; pct: number; error?: string; warning?: string; state: UploadState };
const COPYRIGHT_NOTE = "Telifli veya gizli belgeleri ekibe açık yüklemeden önce kontrol edin.";
const parseTags = (s: string) => Array.from(new Set(s.split(/[,;#]/).map((t) => t.trim().toLocaleLowerCase("tr")).filter(Boolean))).slice(0, 20);

export function UploadModal({ open, onClose, onUploaded }: { open: boolean; onClose: () => void; onUploaded: () => void }) {
  const [items, setItems] = useState<QItem[]>([]);
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState("");
  const [description, setDescription] = useState("");
  const [title, setTitle] = useState("");
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const running = useRef(false);

  useEffect(() => { if (open) { setItems([]); setTitle(""); setTags(""); setDescription(""); setCategory(""); } }, [open]);
  const patch = (key: string, p: Partial<QItem>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  function add(files: FileList | File[] | null) {
    if (!files) return;
    const list = Array.from(files).map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, status: "bekliyor" as const, pct: 0, state: {} }));
    setItems((xs) => [...xs, ...list]);
    if (input.current) input.current.value = "";
  }

  async function runOne(it: QItem, single: boolean) {
    patch(it.key, { status: "yükleniyor", error: undefined, pct: it.state.uploaded ? 100 : 0 });
    try {
      const res = await uploadDocument(it.file, {
        title: single && title.trim() ? title.trim() : titleFromName(it.file.name),
        description, category: category || undefined, tags: parseTags(tags),
      }, it.state, (pct) => patch(it.key, { pct, status: pct >= 100 ? "doğrulanıyor" : "yükleniyor" }));
      patch(it.key, { status: "tamam", pct: 100, warning: res.warning });
      onUploaded();
    } catch (e) {
      const aborted = (e as Error).name === "AbortError";
      patch(it.key, { status: aborted ? "iptal" : "hata", error: aborted ? "İptal edildi" : (e as Error).message });
    }
  }
  async function start() {
    if (running.current) return;
    running.current = true;
    const pending = items.filter((x) => x.status === "bekliyor");
    for (const it of pending) await runOne(it, items.length === 1);
    running.current = false;
  }
  const busy = items.some((x) => x.status === "yükleniyor" || x.status === "doğrulanıyor");
  const done = items.length > 0 && items.every((x) => x.status === "tamam");

  return (
    <Modal open={open} onClose={() => { if (!busy) onClose(); }} title="Belge yükle" wide>
      <div className="space-y-3" data-testid="upload-modal">
        <label
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
          className={clsx("flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors duration-150",
            drag ? "border-accent bg-accent/10" : "border-line-strong bg-field hover:border-accent")} data-testid="dropzone">
          <Upload size={26} className="text-accent" />
          <span className="text-sm font-medium text-ink">Dosyaları buraya sürükleyin veya dokunarak seçin</span>
          <span className="text-xs text-ink-muted">PDF, Word, Excel, PowerPoint, TXT/MD/CSV, PNG/JPG/WEBP/SVG, ZIP, GLB/GLTF/STL · dosya başına en fazla {formatSize(DOC_MAX_BYTES)}</span>
          <input ref={input} type="file" multiple accept={`${ACCEPT},image/png,image/jpeg,image/webp,application/pdf`} className="sr-only" aria-label="Dosya seç" data-testid="file-input" onChange={(e) => add(e.target.files)} />
        </label>

        {items.length > 0 && (
          <ul className="max-h-72 space-y-2 overflow-y-auto" data-testid="upload-queue">
            {items.map((it) => (
              <li key={it.key} className="rounded-md border border-line bg-surface-2 p-2 text-sm" data-testid="upload-item" data-status={it.status}>
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-ink">{it.file.name}</span>
                  <span className="shrink-0 text-xs text-ink-muted">{formatSize(it.file.size)}</span>
                  {it.status === "tamam" && <Check size={16} className="shrink-0 text-ok" aria-label="Yüklendi" />}
                  {it.status === "yükleniyor" && <button type="button" onClick={() => it.state.xhr?.abort()} className="flex h-11 w-11 shrink-0 items-center justify-center rounded text-ink-muted hover:text-err sm:h-8 sm:w-8" aria-label="İptal et" data-testid="upload-cancel"><X size={15} /></button>}
                  {(it.status === "hata" || it.status === "iptal") && <button type="button" onClick={() => runOne(it, items.length === 1)} className="flex h-11 shrink-0 items-center gap-1 rounded px-2 text-xs text-accent hover:bg-accent/10 sm:h-8" data-testid="upload-retry"><RotateCcw size={13} /> Yeniden dene</button>}
                  {it.status === "bekliyor" && <button type="button" onClick={() => setItems((xs) => xs.filter((x) => x.key !== it.key))} className="flex h-11 w-11 shrink-0 items-center justify-center rounded text-ink-muted hover:text-err sm:h-8 sm:w-8" aria-label="Listeden çıkar"><X size={15} /></button>}
                </div>
                {(it.status === "yükleniyor" || it.status === "doğrulanıyor") && (
                  <div className="mt-1.5">
                    <div className="h-1.5 overflow-hidden rounded bg-line" role="progressbar" aria-valuenow={it.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${it.file.name} yükleniyor`}>
                      <div className="h-full bg-accent transition-[width] duration-150" style={{ width: `${it.pct}%` }} />
                    </div>
                    <div className="mt-0.5 text-xs text-ink-muted">{it.status === "doğrulanıyor" ? "Sunucuda doğrulanıyor…" : `%${it.pct}`}</div>
                  </div>
                )}
                {it.error && <p className="mt-1 text-xs text-err" data-testid="upload-error">{it.error}</p>}
                {it.warning && <p className="mt-1 flex items-start gap-1 text-xs text-warn" data-testid="upload-warning"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{it.warning}</p>}
              </li>
            ))}
          </ul>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {items.length <= 1 && <Field label="Başlık"><Input className="h-11 sm:h-9" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={items[0] ? titleFromName(items[0].file.name) : "Dosya adından alınır"} /></Field>}
          <Field label="Kategori">
            <Select className="h-11 sm:h-9" value={category} onChange={(e) => setCategory(e.target.value)} data-testid="upload-category">
              <option value="">Otomatik (dosya türüne göre)</option>{DOC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Etiketler" hint="Virgülle ayırın, ör. sdr, anten">
            <Input className="h-11 sm:h-9" value={tags} onChange={(e) => setTags(e.target.value)} data-testid="upload-tags" />
          </Field>
          <Field label="Açıklama"><Textarea className="min-h-11" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        </div>
        <p className="text-xs text-ink-muted">{COPYRIGHT_NOTE} Yüklediğiniz belgeyi tüm ekip görebilir ve indirebilir.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy} className="min-h-11 sm:min-h-9">{done ? "Kapat" : "Vazgeç"}</Button>
          <Button onClick={start} disabled={busy || !items.some((x) => x.status === "bekliyor")} className="min-h-11 sm:min-h-9" data-testid="upload-start">
            <Upload size={15} /> {busy ? "Yükleniyor…" : `Yükle${items.filter((x) => x.status === "bekliyor").length > 1 ? ` (${items.filter((x) => x.status === "bekliyor").length})` : ""}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ link
export function LinkModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const sb = supabaseBrowser();
  const [f, setF] = useState({ title: "", url: "", description: "", category: "Makale/Kaynak", tags: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setF({ title: "", url: "", description: "", category: "Makale/Kaynak", tags: "" }); setErr(""); } }, [open]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!isHttpUrl(f.url.trim())) return setErr("Adres http:// veya https:// ile başlamalı.");
    if (!f.title.trim()) return setErr("Başlık girin.");
    setBusy(true);
    const { error } = await sb.from("member_documents").insert({ kind: "link", title: f.title.trim(), external_url: f.url.trim(), description: f.description, category: f.category, tags: parseTags(f.tags) });
    setBusy(false);
    if (error) return setErr(error.message);
    onSaved();
  }
  return (
    <Modal open={open} onClose={onClose} title="Kaynak linki ekle">
      <form onSubmit={save} className="space-y-3" data-testid="link-modal">
        <Field label="Başlık"><Input className="h-11 sm:h-9" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} data-testid="link-title" /></Field>
        <Field label="Adres (URL)"><Input className="h-11 sm:h-9" type="url" inputMode="url" placeholder="https://" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} data-testid="link-url" /></Field>
        <Field label="Kategori"><Select className="h-11 sm:h-9" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{DOC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Etiketler" hint="Virgülle ayırın"><Input className="h-11 sm:h-9" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
        <Field label="Açıklama"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <p className="text-xs text-ink-muted">{COPYRIGHT_NOTE}</p>
        <ErrorText>{err}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} className="min-h-11 sm:min-h-9">Vazgeç</Button>
          <Button type="submit" disabled={busy} className="min-h-11 sm:min-h-9" data-testid="link-save"><Plus size={15} /> Ekle</Button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ düzenleme
export function EditDocModal({ doc, onClose, onSaved }: { doc: MemberDocument | null; onClose: () => void; onSaved: (d?: MemberDocument) => void }) {
  const sb = supabaseBrowser();
  const { me, profiles } = useApp();
  const [f, setF] = useState({ title: "", description: "", category: "Diğer", tags: "", url: "", owner: "" });
  const [file, setFile] = useState<File | null>(null);
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const state = useRef<UploadState>({});
  useEffect(() => {
    if (!doc) return;
    setF({ title: doc.title, description: doc.description, category: doc.category, tags: doc.tags.join(", "), url: doc.external_url ?? "", owner: doc.owner_id ?? "" });
    setFile(null); setPct(0); setErr(""); state.current = {};
  }, [doc]);
  if (!doc) return null;
  const isAdmin = me.role === "admin";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!doc) return;
    if (!f.title.trim()) return setErr("Başlık boş olamaz.");
    if (doc.kind === "link" && !isHttpUrl(f.url.trim())) return setErr("Adres http:// veya https:// ile başlamalı.");
    setBusy(true); setErr("");
    try {
      if (file) await uploadDocument(file, {}, state.current, setPct, doc.id);
      const p: Record<string, unknown> = { title: f.title.trim(), description: f.description, category: f.category, tags: parseTags(f.tags) };
      if (doc.kind === "link") p.external_url = f.url.trim();
      if (isAdmin && f.owner && f.owner !== doc.owner_id) p.owner_id = f.owner;
      const { data, error } = await sb.from("member_documents").update(p).eq("id", doc.id).select().single();
      if (error) throw new Error(error.message);
      onSaved(data as MemberDocument);
    } catch (e2) { setErr((e2 as Error).message); }
    setBusy(false);
  }

  return (
    <Modal open={!!doc} onClose={() => { if (!busy) onClose(); }} title="Belgeyi düzenle">
      <form onSubmit={save} className="space-y-3" data-testid="edit-modal">
        <Field label="Başlık"><Input className="h-11 sm:h-9" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} data-testid="edit-title" /></Field>
        {doc.kind === "link" && <Field label="Adres (URL)"><Input className="h-11 sm:h-9" type="url" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} /></Field>}
        <Field label="Kategori"><Select className="h-11 sm:h-9" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{DOC_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
        <Field label="Etiketler" hint="Virgülle ayırın"><Input className="h-11 sm:h-9" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
        <Field label="Açıklama"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        {doc.kind === "dosya" && (
          <Field label="Dosyayı değiştir (isteğe bağlı)" hint={`Şu anki: ${doc.original_filename} · ${formatSize(doc.size_bytes)}`}>
            <input type="file" accept={ACCEPT} aria-label="Yeni dosya" onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-sm text-ink-muted file:mr-3 file:min-h-11 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:text-ink sm:file:min-h-9" />
            {busy && file && <div className="mt-1.5 h-1.5 overflow-hidden rounded bg-line"><div className="h-full bg-accent" style={{ width: `${pct}%` }} /></div>}
          </Field>
        )}
        {isAdmin && (
          <Field label="Sahibi (admin)">
            <Select className="h-11 sm:h-9" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} data-testid="edit-owner">
              {!doc.owner_id && <option value="">Silinmiş üye</option>}
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
            </Select>
          </Field>
        )}
        <ErrorText>{err}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy} className="min-h-11 sm:min-h-9">Vazgeç</Button>
          <Button type="submit" disabled={busy} className="min-h-11 sm:min-h-9" data-testid="edit-save">{busy ? "Kaydediliyor…" : "Kaydet"}</Button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ depolama (kota) ayarları — admin
export function StorageSettingsModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const sb = supabaseBrowser();
  const { profiles, nameOf } = useApp();
  const [quotaMb, setQuotaMb] = useState("");
  const [usage, setUsage] = useState<{ owner_id: string | null; doc_count: number; total_bytes: number }[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    if (!open) return;
    setMsg(null);
    Promise.all([sb.from("app_settings").select("doc_quota_bytes").eq("id", 1).maybeSingle(), sb.from("member_document_usage").select("*")]).then(([s, u]) => {
      setQuotaMb(String(Math.round(Number(s.data?.doc_quota_bytes ?? 1073741824) / 1024 / 1024)));
      setUsage((u.data as typeof usage) ?? []);
    });
  }, [open, sb]);
  const quota = Number(quotaMb) * 1024 * 1024;
  async function save() {
    if (!(Number(quotaMb) >= 1)) return setMsg({ ok: false, t: "Kota en az 1 MB olmalı." });
    const { error } = await sb.from("app_settings").update({ doc_quota_bytes: quota }).eq("id", 1);
    setMsg(error ? { ok: false, t: error.message } : { ok: true, t: "Kota kaydedildi." });
    if (!error) onSaved();
  }
  const rows = [...profiles.map((p) => ({ id: p.id as string | null, name: p.full_name || p.email })), ...(usage.some((u) => !u.owner_id) ? [{ id: null, name: "Silinmiş üye" }] : [])]
    .map((p) => ({ ...p, u: usage.find((x) => x.owner_id === p.id) }));
  return (
    <Modal open={open} onClose={onClose} title="Belge depolama ayarları" wide>
      <div className="space-y-4" data-testid="storage-modal">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Üye başına toplam kota (MB)" hint="1024 MB = 1 GB. Dosya başına sınır NEXT_PUBLIC_DOC_MAX_MB ortam değişkeniyle ayarlanır.">
            <Input className="h-11 w-40 sm:h-9" inputMode="numeric" value={quotaMb} onChange={(e) => setQuotaMb(e.target.value.replace(/\D/g, ""))} data-testid="quota-input" />
          </Field>
          <Button onClick={save} className="min-h-11 sm:min-h-9" data-testid="quota-save">Kaydet</Button>
        </div>
        {msg && <p className={clsx("text-sm", msg.ok ? "text-ok" : "text-err")}>{msg.t}</p>}
        <div className="overflow-x-auto rounded-md border border-line">
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-left text-xs text-ink-muted"><tr><th className="px-3 py-2 font-medium">Üye</th><th className="px-3 py-2 text-right font-medium">Dosya</th><th className="px-3 py-2 text-right font-medium">Kullanılan</th><th className="px-3 py-2 font-medium">Kota</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => {
                const used = Number(r.u?.total_bytes ?? 0);
                const pct = quota ? Math.min(100, (used / quota) * 100) : 0;
                return (
                  <tr key={r.id ?? "silinmis"} data-testid="usage-row">
                    <td className="px-3 py-2">{r.id ? nameOf(r.id) : r.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{r.u?.doc_count ?? 0}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatSize(used)}</td>
                    <td className="min-w-32 px-3 py-2"><div className="h-1.5 overflow-hidden rounded bg-line"><div className={clsx("h-full", pct > 90 ? "bg-err" : "bg-accent")} style={{ width: `${pct}%` }} /></div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}

export function QuotaLine({ refreshKey }: { refreshKey: number }) {
  const sb = supabaseBrowser();
  const { me } = useApp();
  const [v, setV] = useState<{ used: number; quota: number } | null>(null);
  useEffect(() => {
    Promise.all([sb.from("app_settings").select("doc_quota_bytes").eq("id", 1).maybeSingle(), sb.from("member_document_usage").select("total_bytes").eq("owner_id", me.id).maybeSingle()])
      .then(([s, u]) => setV({ quota: Number(s.data?.doc_quota_bytes ?? 1073741824), used: Number(u.data?.total_bytes ?? 0) }));
  }, [sb, me.id, refreshKey]);
  if (!v) return null;
  const pct = Math.min(100, (v.used / v.quota) * 100);
  return (
    <div className="flex items-center gap-2 text-xs text-ink-muted" data-testid="quota-line">
      <HardDrive size={13} /> Kullandığın alan: <span className="tabular-nums text-ink">{formatSize(v.used) === "—" ? "0 B" : formatSize(v.used)} / {formatSize(v.quota)}</span>
      <span className="hidden h-1.5 w-24 overflow-hidden rounded bg-line sm:block"><span className={clsx("block h-full", pct > 90 ? "bg-err" : "bg-accent")} style={{ width: `${pct}%` }} /></span>
    </div>
  );
}
