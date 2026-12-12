"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { trackOpen } from "@/lib/activity-client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import clsx from "clsx";
import {
  ArrowLeft, Archive, ArchiveRestore, Copy, Check, FileDown, History, Lock, ShieldAlert, Eye, Trash2, Send, Users, Import, GitCompare, UserCog,
} from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, Select, Spinner, Textarea } from "@/components/ui";
import { RichEditor } from "@/components/report/RichEditor";
import { hydrateImages } from "@/components/report/images";
import { StatusBadge, TargetBadge, ago, MissingTableNote } from "@/components/drafts/DraftParts";
import { templateHtml, templateParts, type TemplatePart } from "@/lib/draft-templates";
import {
  DRAFT_LIST_COLUMNS, DRAFT_STATUSES, DRAFT_TARGETS, canEditDraft, htmlToText, isMissingTable, lineDiff, wordCount,
  type Draft, type DraftComment, type DraftVersion,
} from "@/lib/drafts";

type SaveState = "" | "dirty" | "saving" | "saved" | "error" | "conflict";
type Patch = Partial<Pick<Draft, "title" | "content_html" | "report_target" | "section_ref" | "status" | "archived_at" | "owner_id">>;

export default function DraftPage() {
  const { id } = useParams<{ id: string }>();
  const sb = supabaseBrowser();
  const router = useRouter();
  const { me, profiles, nameOf } = useApp();
  const isAdmin = me.role === "admin";

  const [draft, setDraft] = useState<Draft | null | undefined>(undefined);
  const [missing, setMissing] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [conflict, setConflict] = useState<Draft | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [viewers, setViewers] = useState<{ id: string; editing: boolean }[]>([]);
  const [copied, setCopied] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [parts, setParts] = useState<TemplatePart[]>([]);
  const [tpl, setTpl] = useState<{ html: string; label: string } | null>(null);

  const base = useRef(0);
  const pending = useRef<Patch>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const conflictRef = useRef(false);
  const flushRef = useRef<() => Promise<void>>(async () => {});

  const canEdit = !!draft && canEditDraft(draft, me);
  const ownerName = draft?.owner_id ? nameOf(draft.owner_id) : "Silinmiş üye";
  const adminOnOthers = !!draft && isAdmin && draft.owner_id !== me.id;

  const adopt = useCallback(async (d: Draft) => {
    base.current = d.version;
    setDraft(d);
    setTitle(d.title);
    setContent(await hydrateImages(d.content_html));
  }, []);

  useEffect(() => { trackOpen("taslak", id); }, [id]);
  useEffect(() => {
    sb.from("report_drafts").select(DRAFT_LIST_COLUMNS).eq("id", id).maybeSingle().then(({ data, error }) => {
      if (isMissingTable(error?.code)) { setMissing(true); setDraft(null); return; }
      if (!data) return setDraft(null);
      adopt(data as Draft);
    });
  }, [sb, id, adopt]);

  // ------------------------------------------------------------ kayıt (iyimser kilit)
  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (conflictRef.current || saving.current) return;
    const patch = pending.current;
    if (!Object.keys(patch).length) return;
    pending.current = {};
    saving.current = true;
    setSaveState("saving");
    const { data, error } = await sb.from("report_drafts").update(patch).eq("id", id).eq("version", base.current).select(DRAFT_LIST_COLUMNS).maybeSingle();
    saving.current = false;
    if (error) {
      pending.current = { ...patch, ...pending.current };
      setSaveState("error");
      setErr(error.code === "42501" ? `Kaydedilemedi: ${error.message}` : error.message);
      return;
    }
    if (!data) {
      // Sürüm çakışması: başka biri bu arada kaydetti. Yerel değişiklikler kaybolmaz.
      pending.current = { ...patch, ...pending.current };
      const { data: theirs } = await sb.from("report_drafts").select(DRAFT_LIST_COLUMNS).eq("id", id).maybeSingle();
      if (theirs) { conflictRef.current = true; setConflict(theirs as Draft); setSaveState("conflict"); }
      return;
    }
    base.current = (data as Draft).version;
    setDraft(data as Draft);
    setErr("");
    if (Object.keys(pending.current).length) { setSaveState("dirty"); timer.current = setTimeout(() => flushRef.current(), 300); }
    else setSaveState("saved");
  }, [sb, id]);

  useEffect(() => { flushRef.current = flush; }, [flush]);

  const queue = useCallback((patch: Patch, immediate = false) => {
    pending.current = { ...pending.current, ...patch };
    setSaveState(conflictRef.current ? "conflict" : "dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, immediate ? 0 : 1200);
  }, [flush]);

  // Sayfadan çıkarken bekleyen kaydı gönder
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); flush(); } }, [flush]);

  // ------------------------------------------------------------ gerçek zamanlı: başkasının kaydı
  useEffect(() => {
    const ch = sb.channel(`draft-row-${id}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "report_drafts", filter: `id=eq.${id}` }, (payload) => {
        const row = payload.new as Draft;
        if (!row?.id || row.version <= base.current || row.updated_by === me.id) return;
        if (!Object.keys(pending.current).length && !saving.current && !conflictRef.current) {
          adopt(row);
          setNote(`${row.updated_by ? nameOf(row.updated_by) : "Biri"} taslağı güncelledi; güncel hâli yüklendi.`);
        } else setNote(`${row.updated_by ? nameOf(row.updated_by) : "Biri"} bu taslağı değiştirdi; kaydederken karşılaştırmanız istenecek.`);
      }).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, id, me.id, nameOf, adopt]);

  // Presence: sayfada kimler açık (zorunlu değil; bağlantı yoksa sessizce boş kalır)
  useEffect(() => {
    if (!draft) return;
    const ch = sb.channel(`draft-presence-${id}`, { config: { presence: { key: me.id } } });
    ch.on("presence", { event: "sync" }, () => {
      const st = ch.presenceState<{ editing: boolean }>();
      setViewers(Object.entries(st).filter(([k]) => k !== me.id).map(([k, v]) => ({ id: k, editing: v.some((x) => x.editing) })));
    }).subscribe((s) => { if (s === "SUBSCRIBED") ch.track({ editing: canEdit }); });
    return () => { sb.removeChannel(ch); };
  }, [sb, id, me.id, canEdit, draft]);

  // ------------------------------------------------------------ çakışma çözümü
  function keepMine() {
    if (!conflict) return;
    base.current = conflict.version;
    pending.current = { title, content_html: content, report_target: draft!.report_target, section_ref: draft!.section_ref, ...pending.current };
    conflictRef.current = false; setConflict(null); setShowDiff(false); setNote("");
    flush();
  }
  async function loadTheirs() {
    if (!conflict) return;
    pending.current = {};
    conflictRef.current = false;
    await adopt(conflict);
    setConflict(null); setShowDiff(false); setNote(""); setSaveState("saved");
  }
  const diff = useMemo(() => (conflict && showDiff ? lineDiff(htmlToText(conflict.content_html), htmlToText(content)) : []), [conflict, showDiff, content]);

  // ------------------------------------------------------------ şablon (hedef/bölüm seçilince)
  const target = draft?.report_target;
  useEffect(() => {
    if (!target) return;
    let live = true;
    templateParts(sb, target).then((p) => { if (live) setParts(p); });
    return () => { live = false; };
  }, [sb, target]);

  async function offerTemplate(t: Draft["report_target"], ref: string | null) {
    const p = await templateParts(sb, t);
    const html = templateHtml(p, ref);
    if (!html) return;
    const label = ref ? `${t} · ${ref}` : `${t} şablonu`;
    const empty = wordCount(content) === 0 && !/<(img|table)\b/.test(content);
    if (empty) applyTemplate(html, "replace", label);
    else setTpl({ html, label });
  }
  function applyTemplate(html: string, mode: "replace" | "append", label: string) {
    const next = mode === "replace" ? html : `${content}${html}`;
    setContent(next);
    queue({ content_html: next }, true);
    setTpl(null);
    setNote(`${label} yüklendi.`);
  }

  // ------------------------------------------------------------ eylemler
  async function copyText() {
    await navigator.clipboard.writeText(`${title}\n\n${htmlToText(content)}`);
    setCopied(true); setTimeout(() => setCopied(false), 1600);
  }
  async function downloadPdf() {
    if (canEdit) await flush();
    setPdfBusy(true); setErr("");
    try {
      const r = await fetch(`/api/draft-pdf/${id}`);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob());
      a.download = `${(title || "taslak").replace(/[^\p{L}\p{N}_-]+/gu, "_")}.pdf`;
      a.click();
    } catch (e) { setErr("PDF oluşturulamadı: " + (e as Error).message); }
    setPdfBusy(false);
  }
  async function hardDelete() {
    if (!confirm(`"${title}" kalıcı olarak silinsin mi? Sürümler ve yorumlar da silinir. Geri alınamaz.`)) return;
    const { error } = await sb.from("report_drafts").delete().eq("id", id);
    if (error) return setErr(error.message);
    router.push("/rapor-taslaklari");
  }

  if (draft === undefined) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (missing) return <MissingTableNote />;
  if (!draft) return <Card className="p-8 text-center text-sm text-ink-muted">Taslak bulunamadı. <Link href="/rapor-taslaklari" className="text-accent hover:underline">Listeye dön</Link></Card>;

  const words = wordCount(content);

  return (
    <div className="min-w-0">
      <Link href="/rapor-taslaklari" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-muted hover:text-ink sm:min-h-0"><ArrowLeft size={14} /> Rapor Taslakları</Link>

      {/* Başlık ve üst bilgi */}
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {canEdit ? (
            <input value={title} onChange={(e) => { setTitle(e.target.value); queue({ title: e.target.value }); }} aria-label="Taslak başlığı" data-testid="draft-title"
              className="w-full rounded-md border border-transparent bg-transparent px-1 font-display text-xl font-semibold text-ink hover:border-line focus:border-accent focus:outline-none" />
          ) : <h1 className="px-1 text-xl font-semibold text-ink" data-testid="draft-title">{draft.title || "Adsız taslak"}</h1>}
          <div className="mt-1 h-px w-12 bg-accent" aria-hidden />
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs text-ink-muted" data-testid="draft-meta">
            <span>Sahip: {draft.owner_id ? <Link href={`/rapor-taslaklari/uye/${draft.owner_id}`} className="text-ink hover:text-accent hover:underline">{ownerName}</Link> : <span className="text-ink">Silinmiş üye</span>}</span>
            <TargetBadge t={draft.report_target} />
            <StatusBadge s={draft.status} />
            {draft.section_ref && <span>Bölüm: <span className="text-ink">{draft.section_ref}</span></span>}
            <span className="tabular-nums">{words} kelime</span>
            <span>Sürüm {draft.version}</span>
            <span>Son güncelleme: {ago(draft.updated_at)}{draft.updated_by ? ` · ${nameOf(draft.updated_by)}` : ""}</span>
            {draft.archived_at && <Badge><Archive size={11} /> Arşivlendi</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={copyText} className="min-h-11 sm:min-h-9" data-testid="copy-text">{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Kopyalandı" : "Düz metni kopyala"}</Button>
          <Button variant="secondary" onClick={downloadPdf} disabled={pdfBusy} className="min-h-11 sm:min-h-9" data-testid="draft-pdf"><FileDown size={15} /> {pdfBusy ? "Hazırlanıyor…" : "PDF olarak indir"}</Button>
          <Button variant="secondary" onClick={() => setVersionsOpen(true)} className="min-h-11 sm:min-h-9" data-testid="open-versions"><History size={15} /> Sürüm geçmişi</Button>
        </div>
      </div>

      {/* Şeritler */}
      <div className="mb-3 space-y-2">
        {!canEdit && (
          <div className="flex items-center gap-2 rounded-md bg-info/10 px-3 py-2 text-sm text-info ring-1 ring-info/35" data-testid="readonly-banner">
            <Lock size={15} className="shrink-0" /> Bu taslak {ownerName} adlı üyeye ait. Salt okunur.
          </div>
        )}
        {canEdit && adminOnOthers && (
          <div className="flex items-center gap-2 rounded-md bg-warn/10 px-3 py-2 text-sm text-warn ring-1 ring-warn/35" data-testid="admin-banner">
            <ShieldAlert size={15} className="shrink-0" /> Admin olarak {ownerName} adlı üyenin taslağını düzenliyorsun.
          </div>
        )}
        {canEdit && (
          <div className="flex items-center gap-2 text-xs text-ink-muted" data-testid="visibility-note"><Eye size={13} className="shrink-0" /> Taslaklar ekibin tamamı tarafından okunabilir.</div>
        )}
        {viewers.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted" data-testid="presence">
            <Users size={13} /> Şu an açık:
            {viewers.map((v) => <Badge key={v.id} className={v.editing ? "bg-accent/10 text-accent ring-accent/35" : undefined}>{nameOf(v.id)}{v.editing ? " · düzenliyor" : ""}</Badge>)}
          </div>
        )}
        {note && <div className="rounded-md bg-surface-2 px-3 py-2 text-xs text-ink-muted ring-1 ring-line" data-testid="remote-note">{note}</div>}
        <ErrorText>{err}</ErrorText>
      </div>

      <div className="grid min-w-0 gap-4 xl:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          {canEdit && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className={clsx(saveState === "error" || saveState === "conflict" ? "font-medium text-err" : "text-ink-muted")} data-testid="save-state" role="status">
                {saveState === "saving" || saveState === "dirty" ? "Kaydediliyor…" : saveState === "saved" ? "Kaydedildi" : saveState === "error" ? "Kaydedilemedi" : saveState === "conflict" ? "Sürüm çakışması" : "Değişiklikler otomatik kaydedilir"}
              </span>
            </div>
          )}
          <RichEditor
            content={content}
            onChange={(html) => { setContent(html); queue({ content_html: html }); }}
            imageFolder={`taslak/${me.id}`}
            editable={canEdit && !conflict}
            placeholder="Taslağını yazmaya başla… İyi ya da kötü fark etmez."
            label="Taslak içeriği"
          />
        </div>

        {/* Yan panel: ayarlar */}
        <aside className="min-w-0 space-y-3">
          <Card className="space-y-3 p-4" data-testid="draft-settings">
            <h2 className="text-sm font-semibold">Taslak bilgileri</h2>
            <Field label="Hedef rapor">
              <Select className="h-11 sm:h-9" value={draft.report_target} disabled={!canEdit} data-testid="target-select" onChange={(e) => { const v = e.target.value as Draft["report_target"]; setDraft({ ...draft, report_target: v, section_ref: null }); queue({ report_target: v, section_ref: null }, true); offerTemplate(v, null); }}>
                {DRAFT_TARGETS.map((t) => <option key={t}>{t}</option>)}
              </Select>
            </Field>
            <Field label="Bağlı bölüm (isteğe bağlı)" hint={parts.length ? "Seçilen bölümün şablonu editöre yüklenir." : "Serbest metin, ör. 4.1 Sinyal Tespiti"}>
              {parts.length > 0 ? (
                <Select className="h-11 sm:h-9" value={draft.section_ref ?? ""} disabled={!canEdit} data-testid="section-select"
                  onChange={(e) => { const v = e.target.value || null; setDraft({ ...draft, section_ref: v }); queue({ section_ref: v }, true); offerTemplate(draft.report_target, v); }}>
                  <option value="">Tüm {draft.report_target === "Video" ? "video" : draft.report_target}</option>
                  {draft.section_ref && !parts.some((p) => p.ref === draft.section_ref) && <option value={draft.section_ref}>{draft.section_ref}</option>}
                  {parts.map((p) => <option key={p.ref} value={p.ref}>{p.ref}</option>)}
                </Select>
              ) : <Input className="h-11 sm:h-9" value={draft.section_ref ?? ""} disabled={!canEdit} placeholder="—" onChange={(e) => { setDraft({ ...draft, section_ref: e.target.value }); queue({ section_ref: e.target.value.trim() || null }); }} />}
            </Field>
            <Field label="Durum" hint={!isAdmin ? '"İncelendi" durumunu sadece admin verir.' : undefined}>
              <Select className="h-11 sm:h-9" value={draft.status} disabled={!canEdit} data-testid="status-select"
                onChange={(e) => { const v = e.target.value as Draft["status"]; setDraft({ ...draft, status: v }); queue({ status: v }, true); }}>
                {DRAFT_STATUSES.map((s) => <option key={s} disabled={s === "İncelendi" && !isAdmin && draft.status !== "İncelendi"}>{s}</option>)}
              </Select>
            </Field>
            {canEdit && (
              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                {draft.archived_at
                  ? <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-8" onClick={() => { setDraft({ ...draft, archived_at: null }); queue({ archived_at: null }, true); }}><ArchiveRestore size={14} /> Arşivden çıkar</Button>
                  : <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-8" data-testid="archive" onClick={() => { const t = new Date().toISOString(); setDraft({ ...draft, archived_at: t }); queue({ archived_at: t }, true); }}><Archive size={14} /> Arşivle</Button>}
              </div>
            )}
          </Card>

          {isAdmin && (
            <Card className="space-y-3 p-4" data-testid="admin-tools">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold"><UserCog size={15} /> Admin</h2>
              <Field label="Sahip (devret)">
                <Select className="h-11 sm:h-9" value={draft.owner_id ?? ""} onChange={(e) => { const v = e.target.value || null; if (!v) return; setDraft({ ...draft, owner_id: v }); queue({ owner_id: v }, true); }}>
                  {!draft.owner_id && <option value="">Silinmiş üye</option>}
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                </Select>
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" className="min-h-11 sm:min-h-8" onClick={() => setImportOpen(true)} data-testid="import-ktr"><Import size={14} /> KTR bölümüne aktar</Button>
                <Button size="sm" variant="ghost" className="min-h-11 text-err hover:bg-err/10 sm:min-h-8" onClick={hardDelete}><Trash2 size={14} /> Kalıcı sil</Button>
              </div>
            </Card>
          )}
        </aside>
      </div>

      <Comments draftId={id} />

      {/* Çakışma */}
      <Modal open={!!conflict} onClose={() => {}} title="Bu taslak başka biri tarafından değiştirildi" wide>
        {conflict && (
          <div className="space-y-3" data-testid="conflict-modal">
            <p className="text-sm text-ink-muted">
              {conflict.updated_by ? nameOf(conflict.updated_by) : "Biri"} sen yazarken kaydetti (sürüm {conflict.version}). Senin değişikliklerin henüz kaydedilmedi ve kaybolmadı.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={keepMine} data-testid="keep-mine" className="min-h-11 sm:min-h-9">Benim sürümümü koru</Button>
              <Button variant="secondary" onClick={loadTheirs} data-testid="load-theirs" className="min-h-11 sm:min-h-9">Onların sürümünü yükle</Button>
              <Button variant="secondary" onClick={() => setShowDiff(!showDiff)} data-testid="show-diff" className="min-h-11 sm:min-h-9"><GitCompare size={15} /> Farkı gör</Button>
            </div>
            {showDiff && (
              <div className="max-h-[50vh] overflow-auto rounded-md border border-line bg-field p-2 font-mono text-xs" data-testid="diff">
                <div className="mb-1 text-ink-muted"><span className="text-err">− onların</span> · <span className="text-ok">+ seninki</span></div>
                {diff.map((l, i) => (
                  <div key={i} className={clsx("whitespace-pre-wrap", l.type === "add" ? "bg-ok/10 text-ok" : l.type === "del" ? "bg-err/10 text-err" : "text-ink-muted")}>
                    {l.type === "add" ? "+ " : l.type === "del" ? "− " : "  "}{l.text || " "}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <VersionsModal open={versionsOpen} onClose={() => setVersionsOpen(false)} draftId={id} canEdit={canEdit}
        beforeRestore={flush} afterRestore={async () => { const { data } = await sb.from("report_drafts").select(DRAFT_LIST_COLUMNS).eq("id", id).single(); if (data) await adopt(data as Draft); setSaveState("saved"); }} />
      <Modal open={!!tpl} onClose={() => setTpl(null)} title="Şablon yüklensin mi?">
        {tpl && (
          <div className="space-y-3" data-testid="template-modal">
            <p className="text-sm text-ink-muted">Editörde zaten metin var. {tpl.label} nasıl yüklensin? Önceki hâl sürüm geçmişinden geri alınabilir.</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => applyTemplate(tpl.html, "append", tpl.label)} className="min-h-11 sm:min-h-9" data-testid="tpl-append">Sona ekle</Button>
              <Button variant="secondary" onClick={() => applyTemplate(tpl.html, "replace", tpl.label)} className="min-h-11 sm:min-h-9" data-testid="tpl-replace">Metnin yerine koy</Button>
              <Button variant="ghost" onClick={() => setTpl(null)} className="min-h-11 sm:min-h-9">Yükleme</Button>
            </div>
          </div>
        )}
      </Modal>
      {isAdmin && <ImportModal open={importOpen} onClose={() => setImportOpen(false)} draftId={id} beforeImport={flush} />}
    </div>
  );
}

// ---------------------------------------------------------------- sürüm geçmişi
function VersionsModal({ open, onClose, draftId, canEdit, beforeRestore, afterRestore }: {
  open: boolean; onClose: () => void; draftId: string; canEdit: boolean; beforeRestore: () => Promise<void>; afterRestore: () => Promise<void>;
}) {
  const sb = supabaseBrowser();
  const { nameOf } = useApp();
  const [list, setList] = useState<DraftVersion[] | null>(null);
  const [sel, setSel] = useState<DraftVersion | null>(null);
  const [preview, setPreview] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSel(null); setErr("");
    sb.from("report_draft_versions").select("*").eq("draft_id", draftId).order("saved_at", { ascending: false }).then(({ data }) => setList((data as DraftVersion[]) ?? []));
  }, [open, sb, draftId]);
  useEffect(() => { if (sel) hydrateImages(sel.content_html).then(setPreview); }, [sel]);

  async function restore() {
    if (!sel || !confirm(`Sürüm ${sel.version} geri yüklensin mi? Mevcut hâl önce yeni bir sürüm olarak saklanır.`)) return;
    setBusy(true); setErr("");
    await beforeRestore();
    const { error } = await sb.rpc("restore_draft_version", { p_version: sel.id });
    setBusy(false);
    if (error) return setErr(error.message);
    await afterRestore();
    onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title="Sürüm geçmişi" wide>
      <div className="grid gap-3 md:grid-cols-[230px_1fr]" data-testid="versions-modal">
        <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto rounded-md border border-line">
          {!list ? <li className="p-3"><Spinner /></li> : list.length === 0 ? <li className="p-3 text-sm text-ink-muted">Henüz sürüm yok. İçerik kaydedildikçe otomatik oluşur (aynı kişinin 5 dk içindeki küçük düzenlemeleri birleşir; son 50 sürüm saklanır).</li>
            : list.map((v) => (
              <li key={v.id}>
                <button onClick={() => setSel(v)} data-testid="version-item" className={clsx("block min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-surface-2", sel?.id === v.id && "bg-glow")}>
                  <div className="font-medium text-ink">Sürüm {v.version}{v.note && <span className="ml-1 text-xs font-normal text-warn">· {v.note}</span>}</div>
                  <div className="text-xs text-ink-muted">{v.saved_by ? nameOf(v.saved_by) : "—"} · {new Date(v.saved_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })} · {wordCount(v.content_html)} kelime</div>
                </button>
              </li>
            ))}
        </ul>
        <div className="min-w-0">
          {sel ? (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">{sel.title || "Adsız"} — sürüm {sel.version}</span>
                {canEdit && <Button size="sm" onClick={restore} disabled={busy} data-testid="restore-version" className="min-h-11 sm:min-h-8">Bu sürümü geri yükle</Button>}
              </div>
              <RichEditor content={preview} onChange={() => {}} imageFolder="" editable={false} label="Sürüm önizlemesi" />
            </>
          ) : <p className="text-sm text-ink-muted">Önizlemek için bir sürüm seçin.</p>}
          <ErrorText>{err}</ErrorText>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- KTR'ye aktar (admin)
function ImportModal({ open, onClose, draftId, beforeImport }: { open: boolean; onClose: () => void; draftId: string; beforeImport: () => Promise<void> }) {
  const sb = supabaseBrowser();
  const [sections, setSections] = useState<{ id: string; number: string; title: string }[] | null>(null);
  const [target, setTarget] = useState("");
  const [mode, setMode] = useState<"append" | "replace">("append");
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSure(false); setMsg(null);
    (async () => {
      const { data: r } = await sb.from("reports").select("id").eq("code", "KTR").maybeSingle();
      if (!r) return setSections([]);
      const { data } = await sb.from("report_sections").select("id,number,title").eq("report_id", r.id).order("sort_order");
      setSections(data ?? []);
    })();
  }, [open, sb]);

  async function run() {
    setBusy(true); setMsg(null);
    await beforeImport();
    const { error } = await sb.rpc("import_draft_to_section", { p_draft: draftId, p_section: target, p_mode: mode });
    setBusy(false);
    setMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Aktarıldı. Bölümün önceki içeriği sürüm geçmişinde." });
  }

  return (
    <Modal open={open} onClose={onClose} title="KTR bölümüne aktar">
      <div className="space-y-3" data-testid="import-modal">
        <Field label="Hedef KTR bölümü">
          <Select className="h-11 sm:h-9" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Bölüm seçin…</option>
            {(sections ?? []).map((s) => <option key={s.id} value={s.id}>{s.number} {s.title}</option>)}
          </Select>
        </Field>
        <div className="space-y-1 text-sm">
          <label className="flex min-h-11 items-center gap-2 sm:min-h-0"><input type="radio" checked={mode === "append"} onChange={() => setMode("append")} /> Mevcut içeriğin sonuna ekle</label>
          <label className="flex min-h-11 items-center gap-2 sm:min-h-0"><input type="radio" checked={mode === "replace"} onChange={() => setMode("replace")} /> Mevcut içeriğin üzerine yaz</label>
        </div>
        <label className="flex items-start gap-2 rounded-md bg-warn/10 p-2 text-xs text-warn ring-1 ring-warn/35">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={sure} onChange={(e) => setSure(e.target.checked)} />
          Onaylıyorum: hedef bölüm değişecek. Mevcut içeriği önce bölümün sürüm geçmişine yedeklenir.
        </label>
        <Button onClick={run} disabled={!target || !sure || busy} className="min-h-11 sm:min-h-9"><Import size={15} /> {busy ? "Aktarılıyor…" : "Aktar"}</Button>
        {msg && <p className={clsx("text-sm", msg.ok ? "text-ok" : "text-err")}>{msg.text}</p>}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- yorumlar
function Comments({ draftId }: { draftId: string }) {
  const sb = supabaseBrowser();
  const { me, nameOf } = useApp();
  const [items, setItems] = useState<DraftComment[] | null>(null);
  const [body, setBody] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    sb.from("report_draft_comments").select("*").eq("draft_id", draftId).order("created_at").then(({ data }) => setItems((data as DraftComment[]) ?? []));
    const ch = sb.channel(`draft-comments-${draftId}-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "report_draft_comments", filter: `draft_id=eq.${draftId}` }, (p) => {
        const c = p.new as DraftComment;
        setItems((prev) => (prev ?? []).some((x) => x.id === c.id) ? prev : [...(prev ?? []), c]);
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "report_draft_comments" }, (p) => {
        const oldId = (p.old as { id?: string }).id;
        if (oldId) setItems((prev) => (prev ?? []).filter((x) => x.id !== oldId));
      })
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, draftId]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true); setErr("");
    const { data, error } = await sb.from("report_draft_comments").insert({ draft_id: draftId, body: body.trim() }).select().single();
    setBusy(false);
    if (error) return setErr(error.message);
    setItems((prev) => (prev ?? []).some((x) => x.id === data.id) ? prev : [...(prev ?? []), data as DraftComment]);
    setBody("");
  }
  async function remove(c: DraftComment) {
    if (!confirm("Yorum silinsin mi?")) return;
    const { error } = await sb.from("report_draft_comments").delete().eq("id", c.id);
    if (error) return setErr(error.message);
    setItems((prev) => (prev ?? []).filter((x) => x.id !== c.id));
  }

  return (
    <Card className="mt-4 p-4" data-testid="comments">
      <h2 className="mb-2 text-sm font-semibold">Yorumlar {items && <span className="font-normal text-ink-muted">({items.length})</span>}</h2>
      {!items ? <Spinner /> : items.length === 0 ? <p className="mb-3 text-sm text-ink-muted">Henüz yorum yok. Yorumlar taslak metnini değiştirmez.</p> : (
        <ul className="mb-3 divide-y divide-line">
          {items.map((c) => (
            <li key={c.id} className="flex gap-2 py-2" data-testid="comment">
              <div className="min-w-0 flex-1">
                <div className="text-xs text-ink-muted"><span className="font-medium text-ink">{c.author_id ? nameOf(c.author_id) : "Silinmiş üye"}</span> · {ago(c.created_at)}</div>
                <p className="whitespace-pre-wrap break-words text-sm text-ink">{c.body}</p>
              </div>
              {(c.author_id === me.id || me.role === "admin") && (
                <button onClick={() => remove(c)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-err/10 hover:text-err sm:h-8 sm:w-8" aria-label="Yorumu sil"><Trash2 size={14} /></button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={send} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Textarea className="min-h-16 flex-1 text-sm" placeholder="Yorum yaz…" aria-label="Yorum" value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} />
        <Button type="submit" disabled={busy || !body.trim()} className="min-h-11 sm:min-h-9" data-testid="send-comment"><Send size={15} /> Gönder</Button>
      </form>
      <ErrorText>{err}</ErrorText>
    </Card>
  );
}
