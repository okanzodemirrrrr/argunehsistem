"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { trackOpen } from "@/lib/activity-client";
import Link from "next/link";
import { useParams } from "next/navigation";
import clsx from "clsx";
import { ArrowLeft, ChevronUp, ChevronDown, FileDown, History, Plus, Settings2, Trash2, TableProperties, Check, Loader2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Badge, Button, ErrorText, Field, Input, Modal, Select, Spinner } from "@/components/ui";
import { RichEditor } from "@/components/report/RichEditor";
import { hydrateImages } from "@/components/report/images";
import { estimatePages, sectionProgress } from "@/lib/pages";
import { SectionGuidance, PointsBadge } from "@/components/report/Guidance";
import { SECTION_STATUSES, STATUS_COLORS } from "@/lib/constants";
import type { Equipment, Report, ReportSection } from "@/lib/types";

type Version = { id: string; content_html: string; edited_by: string | null; created_at: string };
const esc = (s: string | null | undefined) => (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** "3.10" > "3.2" doğru sıralansın diye bölüm numarasını karşılaştırır */
function cmpNumber(a: string, b: string) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? -1) - (pb[i] ?? -1);
    if (d) return d;
  }
  return 0;
}

export default function ReportEditor() {
  const { id } = useParams<{ id: string }>();
  const sb = supabaseBrowser();
  const { me, profiles, nameOf } = useApp();
  const [report, setReport] = useState<Report | null | undefined>(undefined);
  const [sections, setSections] = useState<ReportSection[]>([]);
  const [selId, setSelId] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "dirty" | "saving" | "saved" | "error">("idle");
  const [remoteChange, setRemoteChange] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfInfo, setPdfInfo] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [newSec, setNewSec] = useState({ number: "", title: "" });
  const [settingsOpen, setSettingsOpen] = useState(false);
  // PDF kapağında logo: tarayıcıda saklanan tercih (veritabanına yazılmaz), varsayılan açık
  const [coverLogo, setCoverLogo] = useState(true);
  useEffect(() => { setCoverLogo(localStorage.getItem("argun.pdfCoverLogo") !== "0"); }, []);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [error, setError] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ id: string; html: string } | null>(null);

  const sel = sections.find((s) => s.id === selId) ?? null;

  const loadAll = useCallback(async () => {
    const [r, s] = await Promise.all([
      sb.from("reports").select("*").eq("id", id).maybeSingle(),
      sb.from("report_sections").select("*").eq("report_id", id),
    ]);
    setReport((r.data as Report) ?? null);
    const list = ((s.data as ReportSection[]) ?? []).sort((a, b) => a.sort_order - b.sort_order || cmpNumber(a.number, b.number));
    setSections(list);
    return list;
  }, [sb, id]);

  // İlk yükleme + URL hash'inden bölüm seçimi
  useEffect(() => {
    loadAll().then((list) => {
      const hash = window.location.hash.slice(1);
      setSelId((cur) => cur ?? (list.find((x) => x.id === hash)?.id ?? list[0]?.id ?? null));
    });
  }, [loadAll]);

  // Seçili bölümün içeriğini yükle (görsel URL'lerini tazeleyerek)
  useEffect(() => {
    if (!selId) return;
    trackOpen("rapor_bolumu", selId);
    let cancel = false;
    (async () => {
      const { data } = await sb.from("report_sections").select("content_html").eq("id", selId).maybeSingle();
      const html = await hydrateImages(data?.content_html ?? "");
      if (!cancel) {
        setContent(html);
        setLoadedFor(selId);
        setSaveState("idle");
        setRemoteChange(null);
        history.replaceState(null, "", `#${selId}`);
      }
    })();
    return () => { cancel = true; };
  }, [selId, sb]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setSaveState("saving");
    const estimated_pages = estimatePages(p.html);
    const { error } = await sb.from("report_sections").update({ content_html: p.html, estimated_pages }).eq("id", p.id);
    if (error) {
      setSaveState("error");
      setError("Kaydedilemedi: " + error.message);
      pending.current = p;
      return;
    }
    setSections((list) => list.map((s) => (s.id === p.id ? { ...s, estimated_pages, updated_by: me.id, updated_at: new Date().toISOString() } : s)));
    setSaveState(pending.current ? "dirty" : "saved");
  }, [sb, me.id]);

  function onEdit(html: string) {
    if (!selId || loadedFor !== selId) return;
    setContent(html);
    pending.current = { id: selId, html };
    setSaveState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 1500);
  }

  // Sayfadan çıkarken kaydedilmemiş değişiklik uyarısı
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (pending.current) { flush(); e.preventDefault(); } };
    window.addEventListener("beforeunload", h);
    return () => { window.removeEventListener("beforeunload", h); flush(); };
  }, [flush]);

  // Gerçek zamanlı: başkası bölüm listesini/içeriği değiştirirse
  useEffect(() => {
    const ch = sb.channel("report-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "report_sections", filter: `report_id=eq.${id}` }, (payload) => {
        if (payload.eventType === "DELETE") {
          setSections((l) => l.filter((s) => s.id !== (payload.old as ReportSection).id));
          return;
        }
        const row = payload.new as ReportSection;
        setSections((l) => {
          const exists = l.some((s) => s.id === row.id);
          const next = exists ? l.map((s) => (s.id === row.id ? { ...s, ...row } : s)) : [...l, row];
          return next.sort((a, b) => a.sort_order - b.sort_order || cmpNumber(a.number, b.number));
        });
        if (row.id === selId && row.updated_by && row.updated_by !== me.id && payload.eventType === "UPDATE") {
          const oldRow = payload.old as Partial<ReportSection>;
          if (oldRow.content_html === undefined || oldRow.content_html !== row.content_html) setRemoteChange(row.updated_by);
        }
      })
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, id, selId, me.id]);

  async function reloadRemote() {
    if (!selId) return;
    const { data } = await sb.from("report_sections").select("content_html").eq("id", selId).maybeSingle();
    pending.current = null;
    setContent(await hydrateImages(data?.content_html ?? ""));
    setRemoteChange(null);
    setSaveState("idle");
  }

  async function updateSel(patch: Partial<ReportSection>) {
    if (!sel) return;
    setSections((l) => l.map((s) => (s.id === sel.id ? { ...s, ...patch } : s)));
    const { error } = await sb.from("report_sections").update(patch).eq("id", sel.id);
    if (error) setError(error.message);
  }

  async function addSection(e: React.FormEvent) {
    e.preventDefault();
    const maxOrder = Math.max(0, ...sections.map((s) => s.sort_order));
    const { data, error } = await sb.from("report_sections")
      .insert({ report_id: id, number: newSec.number.trim(), title: newSec.title.trim(), sort_order: maxOrder + 1 })
      .select("*").single();
    if (error) return setError(error.message);
    setSections((l) => [...l.filter((s) => s.id !== data.id), data as ReportSection]);
    setNewOpen(false);
    setNewSec({ number: "", title: "" });
    await flush();
    setSelId(data.id);
  }

  async function move(s: ReportSection, dir: -1 | 1) {
    const i = sections.findIndex((x) => x.id === s.id);
    const j = i + dir;
    if (j < 0 || j >= sections.length) return;
    const list = [...sections];
    [list[i], list[j]] = [list[j], list[i]];
    const renum = list.map((x, k) => ({ ...x, sort_order: k + 1 }));
    setSections(renum);
    await Promise.all(renum.filter((x, k) => sections[k]?.id !== x.id).map((x) => sb.from("report_sections").update({ sort_order: x.sort_order }).eq("id", x.id)));
  }

  async function removeSection() {
    if (!sel || !confirm(`"${sel.number} ${sel.title}" bölümü ve tüm içeriği silinsin mi?`)) return;
    pending.current = null;
    await sb.from("report_sections").delete().eq("id", sel.id);
    const rest = sections.filter((s) => s.id !== sel.id);
    setSections(rest);
    setSelId(rest[0]?.id ?? null);
  }

  async function openVersions() {
    if (!sel) return;
    await flush();
    const { data } = await sb.from("report_section_versions").select("*").eq("section_id", sel.id).order("created_at", { ascending: false }).limit(50);
    setVersions((data as Version[]) ?? []);
    setVersionsOpen(true);
  }

  async function restore(v: Version) {
    if (!confirm("Bu sürüm geri yüklensin mi? Mevcut içerik de geçmişte kalır.")) return;
    const html = await hydrateImages(v.content_html);
    setContent(html);
    pending.current = { id: sel!.id, html: v.content_html };
    await flush();
    setVersionsOpen(false);
  }

  async function insertEquipmentTable() {
    const { data } = await sb.from("equipment").select("*").neq("status", "Araştırılıyor").order("category");
    const items = (data as Equipment[]) ?? [];
    if (!items.length) return alert("Kararı verilmiş ekipman yok (durumu 'Araştırılıyor' dışındaki ekipmanlar alınır).");
    const rows = items.map((e) =>
      `<tr><td><p>${esc(e.name)}${e.brand_model ? ` (${esc(e.brand_model)})` : ""}</p></td><td><p>${esc(e.category)}</p></td><td><p>${esc(e.decision_reason) || "—"}</p></td><td><p>${esc(e.decision_alternatives) || "—"}</p></td></tr>`
    ).join("");
    const table = `<table><tbody><tr><th><p>Ekipman</p></th><th><p>Kategori</p></th><th><p>Seçim gerekçesi</p></th><th><p>Alternatifler</p></th></tr>${rows}</tbody></table><p></p>`;
    onEdit(content + table);
  }

  async function downloadPdf(sectionOnly: boolean) {
    await flush();
    setPdfBusy(true);
    setPdfInfo("");
    try {
      const url = `/api/pdf/${id}${sectionOnly && sel ? `?section=${sel.id}` : coverLogo ? "" : "?logo=0"}`;
      const r = await fetch(url);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
      const pages = r.headers.get("X-Page-Count");
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${report?.code ?? "rapor"}${sectionOnly && sel ? "_" + sel.number : ""}.pdf`;
      a.click();
      setPdfInfo(pages ? `PDF hazır: ${pages} sayfa${!sectionOnly && report && Number(pages) > report.page_limit ? ` — SINIR AŞILDI (${report.page_limit})` : ""}` : "PDF hazır");
    } catch (e) {
      setPdfInfo("PDF oluşturulamadı: " + (e as Error).message);
    }
    setPdfBusy(false);
  }

  async function saveSettings(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const patch = { title: String(fd.get("title")), page_limit: Number(fd.get("page_limit")) || 25, due_date: String(fd.get("due_date")) || null };
    const { error } = await sb.from("reports").update(patch).eq("id", id);
    if (error) return setError(error.message);
    setReport((r) => (r ? { ...r, ...patch } : r));
    setSettingsOpen(false);
  }

  if (report === undefined) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (report === null) return <div className="p-10 text-center text-ink-muted">Rapor bulunamadı.</div>;

  const totalPages = sections.reduce((n, s) => n + Number(s.estimated_pages || 0), 0);
  const over = totalPages > report.page_limit;
  const prog = sectionProgress(sections, report.code);
  const totalPoints = sections.reduce((n, s) => n + (s.points ?? 0), 0);

  return (
    <div>
      <Link href="/raporlar" className="mb-2 inline-flex items-center gap-1 text-sm text-ink-muted hover:text-ink"><ArrowLeft size={15} /> Raporlar</Link>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{report.code} · {report.title}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-ink-muted">
            <span data-testid="section-progress">{prog.done}/{prog.total} bölüm tamam</span>
            {totalPoints > 0 && <span title="Rapor Düzeni için ayrıca 5 puan">{totalPoints} puan + 5 puan Rapor Düzeni</span>}
            <span className={clsx(over && "font-semibold text-err")}>Tahmini {totalPages.toFixed(1)} / {report.page_limit} sayfa</span>
            {report.due_date && <span>Teslim: {new Date(report.due_date).toLocaleDateString("tr-TR")}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setSettingsOpen(true)}><Settings2 size={15} /> Ayarlar</Button>
          <Button onClick={() => downloadPdf(false)} disabled={pdfBusy}>
            {pdfBusy ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />} Tüm raporu PDF yap
          </Button>
        </div>
      </div>
      <div className="mb-4 h-2 rounded-full bg-line">
        <div className={clsx("h-2 rounded-full", over ? "bg-err" : totalPages / report.page_limit > 0.85 ? "bg-warn" : "bg-info")} style={{ width: `${Math.min(100, (totalPages / report.page_limit) * 100)}%` }} />
      </div>
      {prog.orphans.length > 0 && (
        <p className="mb-3 rounded-md bg-warn/10 px-3 py-2 text-sm text-warn" data-testid="orphan-sections">
          Şablon dışı / tekrarlanan bölüm kaydı (bölüm sayısına katılmıyor, silinmedi): {prog.orphans.map((s) => `${s.number} ${s.title}`).join(", ")}
        </p>
      )}
      {pdfInfo && <p className={clsx("mb-3 rounded-md px-3 py-2 text-sm", pdfInfo.includes("AŞILDI") || pdfInfo.includes("oluşturulamadı") ? "bg-err/10 text-err" : "bg-ok/10 text-ok")}>{pdfInfo}</p>}
      <ErrorText>{error}</ErrorText>

      <div className="mt-2 grid gap-4 lg:grid-cols-[280px_1fr]">
        {/* Bölüm listesi */}
        <aside className="self-start rounded-lg border border-line bg-surface lg:sticky lg:top-16">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="text-sm font-semibold text-ink">Bölümler</span>
            <Button size="sm" variant="ghost" onClick={() => setNewOpen(true)}><Plus size={15} /> Ekle</Button>
          </div>
          <ul className="max-h-[70vh] overflow-y-auto py-1">
            {sections.map((s, i) => (
              <li key={s.id} className="group flex items-center">
                <button
                  onClick={async () => { await flush(); setSelId(s.id); }}
                  className={clsx("flex min-w-0 flex-1 flex-col px-3 py-2 text-left", s.id === selId ? "bg-accent/10" : "hover:bg-surface-2", s.number.includes(".") && "pl-6")}
                >
                  <span className={clsx("flex items-center gap-1.5 text-sm", s.id === selId && "font-medium text-accent")}>
                    <span className="truncate">{s.number} {s.title}</span>
                    {s.points ? <PointsBadge points={s.points} /> : null}
                  </span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted">
                    <span className={clsx("h-2 w-2 rounded-full", { "bg-line-strong": s.status === "Başlanmadı", "bg-warn": s.status === "Taslak", "bg-info": s.status === "İncelemede", "bg-ok": s.status === "Tamamlandı" })} />
                    {s.status} · ~{Number(s.estimated_pages).toFixed(1)} s
                    {s.assignee_id && <> · {nameOf(s.assignee_id).split(" ")[0]}</>}
                  </span>
                </button>
                <div className="hidden flex-col pr-1 group-hover:flex">
                  <button onClick={() => move(s, -1)} disabled={i === 0} className="text-ink-muted hover:text-ink disabled:opacity-20" aria-label="Yukarı"><ChevronUp size={14} /></button>
                  <button onClick={() => move(s, 1)} disabled={i === sections.length - 1} className="text-ink-muted hover:text-ink disabled:opacity-20" aria-label="Aşağı"><ChevronDown size={14} /></button>
                </div>
              </li>
            ))}
          </ul>
        </aside>

        {/* Editör */}
        <section className="min-w-0">
          {!sel ? (
            <div className="rounded-lg border border-dashed border-line-strong p-10 text-center text-sm text-ink-muted">Bir bölüm seçin veya ekleyin.</div>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-end gap-2">
                <Field label="No" className="w-20"><Input key={sel.id + "n"} defaultValue={sel.number} onBlur={(e) => e.target.value.trim() !== sel.number && updateSel({ number: e.target.value.trim() })} /></Field>
                <Field label="Başlık" className="min-w-48 flex-1"><Input key={sel.id + "t"} defaultValue={sel.title} onBlur={(e) => e.target.value.trim() !== sel.title && updateSel({ title: e.target.value.trim() })} /></Field>
                <Field label="Durum" className="w-36">
                  <Select value={sel.status} onChange={(e) => updateSel({ status: e.target.value })}>{SECTION_STATUSES.map((x) => <option key={x}>{x}</option>)}</Select>
                </Field>
                <Field label="Sorumlu" className="w-40">
                  <Select value={sel.assignee_id ?? ""} onChange={(e) => updateSel({ assignee_id: e.target.value || null })}>
                    <option value="">—</option>
                    {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
                  </Select>
                </Field>
              </div>
              <SectionGuidance section={sel} parent={sections.find((x) => sel.number.includes(".") && x.number === sel.number.split(".")[0])} />
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <div className="flex items-center gap-2">
                  <Badge className={STATUS_COLORS[sel.status]}>{sel.status}</Badge>
                  <span>~{estimatePages(content).toFixed(2)} sayfa</span>
                  <span>
                    {saveState === "saving" && "Kaydediliyor…"}
                    {saveState === "dirty" && "Değişiklikler kaydedilecek…"}
                    {saveState === "saved" && <span className="inline-flex items-center gap-1 text-ok"><Check size={12} /> Kaydedildi</span>}
                    {saveState === "error" && <span className="text-err">Kaydedilemedi</span>}
                    {saveState === "idle" && sel.updated_by && `Son düzenleme: ${nameOf(sel.updated_by)}, ${new Date(sel.updated_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button size="sm" variant="ghost" onClick={insertEquipmentTable} title="Ekipman karar kayıtlarından tablo ekler"><TableProperties size={14} /> Ekipman karar tablosu</Button>
                  <Button size="sm" variant="ghost" onClick={openVersions}><History size={14} /> Geçmiş</Button>
                  <Button size="sm" variant="ghost" onClick={() => downloadPdf(true)} disabled={pdfBusy}><FileDown size={14} /> Bölüm PDF</Button>
                  <Button size="sm" variant="ghost" onClick={removeSection} className="text-err hover:bg-err/10" aria-label="Bölümü sil" title="Bölümü sil"><Trash2 size={14} /></Button>
                </div>
              </div>
              {remoteChange && (
                <div className="mb-2 flex items-center justify-between gap-2 rounded-md bg-warn/10 px-3 py-2 text-sm text-warn">
                  <span><b>{nameOf(remoteChange)}</b> bu bölümü az önce değiştirdi.{saveState === "dirty" || saveState === "saving" ? " Sizin değişiklikleriniz de kaydediliyor; son kaydeden kazanır." : ""}</span>
                  <Button size="sm" variant="secondary" onClick={reloadRemote}>Güncel hali yükle</Button>
                </div>
              )}
              {loadedFor === sel.id ? (
                <RichEditor content={content} onChange={onEdit} imageFolder={`reports/${id}/${sel.id}`} />
              ) : (
                <div className="flex h-96 items-center justify-center rounded-lg border border-line bg-surface"><Spinner /></div>
              )}
            </>
          )}
        </section>
      </div>

      <Modal open={newOpen} onClose={() => setNewOpen(false)} title="Yeni bölüm">
        <form onSubmit={addSection} className="space-y-3">
          <div className="grid grid-cols-4 gap-3">
            <Field label="No"><Input required placeholder="3.6" value={newSec.number} onChange={(e) => setNewSec({ ...newSec, number: e.target.value })} /></Field>
            <Field label="Başlık" className="col-span-3"><Input required value={newSec.title} onChange={(e) => setNewSec({ ...newSec, title: e.target.value })} /></Field>
          </div>
          <Button type="submit">Ekle</Button>
        </form>
      </Modal>

      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Rapor ayarları">
        <form onSubmit={saveSettings} className="space-y-3">
          <Field label="Başlık"><Input name="title" defaultValue={report.title} required /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Sayfa sınırı"><Input name="page_limit" inputMode="numeric" defaultValue={report.page_limit} /></Field>
            <Field label="Teslim tarihi"><Input name="due_date" type="date" defaultValue={report.due_date ?? ""} /></Field>
          </div>
          <Button type="submit">Kaydet</Button>
        </form>
        <div className="mt-4 border-t border-line pt-3">
          <div className="mb-1 text-xs font-medium text-ink-muted">PDF çıktısı</div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={coverLogo} data-testid="pdf-cover-logo"
              onChange={(e) => { setCoverLogo(e.target.checked); localStorage.setItem("argun.pdfCoverLogo", e.target.checked ? "1" : "0"); }} />
            Kapak sayfasında takım logosu
          </label>
          <p className="mt-1 text-xs text-ink-muted">Sadece kapak sayfasını etkiler; bu tarayıcıda hatırlanır.</p>
        </div>
      </Modal>

      <Modal open={versionsOpen} onClose={() => setVersionsOpen(false)} title={`Sürüm geçmişi: ${sel?.number ?? ""} ${sel?.title ?? ""}`} wide>
        {versions.length === 0 ? <p className="text-sm text-ink-muted">Henüz sürüm yok. İçerik değiştikçe otomatik kaydedilir (aynı kişinin 10 dk içindeki düzenlemeleri birleşir).</p> : (
          <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
            {versions.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <div>
                  <div className="font-medium">{new Date(v.created_at).toLocaleString("tr-TR")}</div>
                  <div className="text-xs text-ink-muted">{nameOf(v.edited_by)} · ~{estimatePages(v.content_html).toFixed(2)} sayfa · {v.content_html.replace(/<[^>]+>/g, " ").trim().slice(0, 80)}…</div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => restore(v)}>Geri yükle</Button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
