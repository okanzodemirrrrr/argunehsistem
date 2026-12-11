"use client";
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { Pencil, Check, X, Plus, Trash2, CalendarClock, Undo2, AlertTriangle, ArrowRight } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, ErrorText, Field, Input, Modal, Select } from "@/components/ui";
import { DEADLINE_KINDS, daysLabel, daysLeft, deadlineText, endOf, nextDeadline, sortDeadlines } from "@/lib/dates";
import type { Deadline, DeadlineKind } from "@/lib/types";

type Backup = { id: string; years: number; created_at: string; created_by: string | null };

export function useDeadlines() {
  const sb = supabaseBrowser();
  const [rows, setRows] = useState<Deadline[] | null>(null);
  const [backup, setBackup] = useState<Backup | null>(null);
  const [missing, setMissing] = useState(false); // v2 SQL çalıştırılmamış
  const load = useCallback(async () => {
    const [d, b] = await Promise.all([
      sb.from("deadlines").select("*"),
      sb.from("deadline_shift_backups").select("id,years,created_at,created_by").order("created_at", { ascending: false }).limit(1),
    ]);
    setMissing(!!d.error && ["PGRST205", "42P01", "42703"].includes(d.error.code));
    setRows(sortDeadlines((d.data as Deadline[]) ?? []));
    setBackup(((b.data as Backup[]) ?? [])[0] ?? null);
  }, [sb]);
  useEffect(() => {
    load();
    const ch = sb.channel("deadlines-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "deadlines" }, load).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, load]);
  return { rows, backup, missing, reload: load };
}

const KIND_OPTIONS = Object.entries(DEADLINE_KINDS) as [DeadlineKind, string][];

/** Şartnamedeki süreç kapıları: sonuç satırlarının altında gösterilir */
const GATES: Partial<Record<DeadlineKind, string>> = {
  tyf_result: "TYF'den başarılı olan takımlar KTR'ye geçer",
  ktr_result: "KTR sonuçlarına göre başarılı olanlar sonraki aşamaya geçer",
};

export function DeadlinesPanel({ rows, backup, reload }: { rows: Deadline[]; backup: Backup | null; reload: () => Promise<void> }) {
  const sb = supabaseBrowser();
  const { nameOf } = useApp();
  const [edit, setEdit] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Deadline>>({});
  const [err, setErr] = useState("");
  const [shiftOpen, setShiftOpen] = useState(false);
  const [years, setYears] = useState("1");
  const [busy, setBusy] = useState(false);
  const allPast = rows.length > 0 && rows.every((d) => { const n = daysLeft(endOf(d)); return n !== null && n < 0; });
  const year = rows.find((d) => d.date)?.date?.slice(0, 4) ?? "";

  async function save(id: string) {
    setErr("");
    if (!draft.label?.trim()) return setErr("Açıklama boş olamaz");
    const { error } = await sb.from("deadlines").update({
      kind: draft.kind, label: draft.label.trim(),
      date: draft.date || null, date_end: draft.date_end || null, date_text: draft.date_text?.trim() || null,
      time_text: draft.time_text?.trim() || null, note: draft.note?.trim() || null,
    }).eq("id", id);
    if (error) return setErr(error.message);
    setEdit(null);
    await reload();
  }
  async function add() {
    setErr("");
    const { data, error } = await sb.from("deadlines").insert({ kind: "diger", label: "Yeni tarih", sort_order: rows.length + 1 }).select().single();
    if (error) return setErr(error.message);
    await reload();
    setEdit(data.id);
    setDraft(data as Deadline);
  }
  async function remove(d: Deadline) {
    if (!confirm(`"${d.label}" satırı silinsin mi?`)) return;
    const { error } = await sb.from("deadlines").delete().eq("id", d.id);
    if (error) return setErr(error.message);
    await reload();
  }
  async function shift() {
    const n = Number(years);
    if (!Number.isInteger(n) || n < 1 || n > 10) return setErr("Yıl farkı 1 ile 10 arasında bir tam sayı olmalı");
    setBusy(true);
    const { error } = await sb.rpc("shift_deadlines", { p_years: n });
    setBusy(false);
    if (error) return setErr(error.message);
    setShiftOpen(false);
    await reload();
  }
  async function undo() {
    if (!backup || !confirm(`Son kaydırma (${backup.years} yıl) geri alınsın mı? Takvim, kaydırmadan hemen önceki haline döner; o zamandan sonra yapılan takvim düzenlemeleri de geri alınır.`)) return;
    setBusy(true);
    const { error } = await sb.rpc("undo_deadline_shift", { p_id: backup.id });
    setBusy(false);
    if (error) return setErr(error.message);
    await reload();
  }

  return (
    <Card className="overflow-hidden" data-testid="deadlines-panel">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="font-semibold">Takvim</h2>
          <p className="mt-0.5 flex items-start gap-1 text-xs text-amber-700">
            <AlertTriangle size={13} className="mt-px shrink-0" />
            {year || "2026"} şartnamesine göre (Tablo 2).{allPast ? " Bu tarihler geçti; yeni yılın şartnamesi çıkınca güncelle." : " Şartname değişirse güncelle."}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {backup && (
            <Button size="sm" variant="secondary" onClick={undo} disabled={busy} title={`${nameOf(backup.created_by)}, ${new Date(backup.created_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}`}>
              <Undo2 size={14} /> Kaydırmayı geri al ({backup.years} yıl)
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => { setErr(""); setShiftOpen(true); }}><CalendarClock size={14} /> Tarihleri yeni yıla kaydır</Button>
          <Button size="sm" variant="secondary" onClick={add}><Plus size={14} /> Satır ekle</Button>
        </div>
      </div>
      {err && <div className="px-4 pt-3"><ErrorText>{err}</ErrorText></div>}

      <Timeline rows={rows} />

      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="deadlines">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr><th className="px-4 py-2 font-medium">Tarih</th><th className="px-2 font-medium">Açıklama</th><th className="px-2 font-medium">Tür</th><th className="px-2 text-right font-medium">Durum</th><th /></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((d) => {
              const left = daysLeft(endOf(d));
              const startLeft = daysLeft(d.date);
              const past = left !== null && left < 0;
              const ongoing = !!d.date_end && startLeft !== null && startLeft <= 0 && !past;
              if (edit === d.id) return (
                <tr key={d.id} className="bg-teal-50/40">
                  <td colSpan={5} className="px-4 py-3">
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                      <Field label="Açıklama" className="sm:col-span-2"><Input className="h-8" value={draft.label ?? ""} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /></Field>
                      <Field label="Tür"><Select className="h-8" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as DeadlineKind })}>{KIND_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                      <Field label="Saat"><Input className="h-8" placeholder="17:00" value={draft.time_text ?? ""} onChange={(e) => setDraft({ ...draft, time_text: e.target.value })} /></Field>
                      <Field label="Tarih"><Input type="date" className="h-8" aria-label="Tarih" value={draft.date ?? ""} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></Field>
                      <Field label="Bitiş (aralıksa)"><Input type="date" className="h-8" value={draft.date_end ?? ""} onChange={(e) => setDraft({ ...draft, date_end: e.target.value })} /></Field>
                      <Field label="Serbest metin (kesin tarih yoksa)"><Input className="h-8" placeholder="Ağustos–Eylül 2026" value={draft.date_text ?? ""} onChange={(e) => setDraft({ ...draft, date_text: e.target.value })} /></Field>
                      <Field label="Not"><Input className="h-8" value={draft.note ?? ""} onChange={(e) => setDraft({ ...draft, note: e.target.value })} /></Field>
                    </div>
                    <div className="mt-2 flex gap-1.5">
                      <Button size="sm" onClick={() => save(d.id)}><Check size={14} /> Kaydet</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEdit(null)}><X size={14} /> Vazgeç</Button>
                    </div>
                  </td>
                </tr>
              );
              return (
                <tr key={d.id} className={clsx(past && "text-slate-400")} data-kind={d.kind}>
                  <td className="whitespace-nowrap px-4 py-2 tabular-nums">{deadlineText(d)}</td>
                  <td className="px-2 py-2">
                    <span className={clsx(!past && "font-medium text-slate-800")}>{d.label}</span>
                    {d.note && <div className="text-xs text-slate-500">{d.note}</div>}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-xs">{DEADLINE_KINDS[d.kind]}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right">
                    <span className={clsx("rounded px-1.5 py-0.5 text-xs font-medium",
                      past ? "bg-slate-100 text-slate-500" : ongoing ? "bg-amber-50 text-amber-800" : left !== null && left <= 14 ? "bg-red-50 text-red-700" : "bg-teal-50 text-teal-800")}>
                      {ongoing ? "devam ediyor" : daysLabel(d.date_end && startLeft !== null && startLeft > 0 ? startLeft : left)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-2 text-right">
                    <button title={d.updated_by ? `Son düzenleyen: ${nameOf(d.updated_by)}` : "Düzenle"} onClick={() => { setErr(""); setEdit(d.id); setDraft(d); }} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={`${d.label} düzenle`}><Pencil size={14} /></button>
                    <button onClick={() => remove(d)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`${d.label} sil`}><Trash2 size={14} /></button>
                  </td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-slate-500">Takvimde tarih yok. &quot;Satır ekle&quot; ile ekleyin.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="space-y-1 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
        <div className="font-medium text-slate-700">Süreç kapıları (şartname)</div>
        <div className="flex items-center gap-1.5"><ArrowRight size={12} className="text-teal-600" /> {GATES.tyf_result}.</div>
        <div className="flex items-center gap-1.5"><ArrowRight size={12} className="text-teal-600" /> {GATES.ktr_result}.</div>
      </div>

      <Modal open={shiftOpen} onClose={() => setShiftOpen(false)} title="Tarihleri yeni yıla kaydır">
        <div className="space-y-3 text-sm">
          <p>Takvimdeki <b>tüm</b> tarihler (aralıklar ve &quot;Ağustos–Eylül 2026&quot; gibi metinlerdeki yıl dahil) girdiğiniz yıl kadar ileri alınır.</p>
          <p className="rounded-md bg-amber-50 px-3 py-2 text-amber-900">Gün ve ay aynı kalır; yeni şartname çıkınca tarihleri tek tek kontrol edin. Kaydırmadan önce takvimin kopyası saklanır, &quot;Kaydırmayı geri al&quot; ile eski haline dönebilirsiniz.</p>
          <Field label="Kaç yıl ileri?"><Input inputMode="numeric" className="w-24" aria-label="Yıl farkı" value={years} onChange={(e) => setYears(e.target.value.replace(/\D/g, ""))} /></Field>
          {err && <ErrorText>{err}</ErrorText>}
          <div className="flex gap-2">
            <Button onClick={shift} disabled={busy}>Onayla ve kaydır</Button>
            <Button variant="ghost" onClick={() => setShiftOpen(false)}>Vazgeç</Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}

/** Yatay zaman çizgisi: yaklaşan ilk tarih vurgulu, geçmişler soluk */
function Timeline({ rows }: { rows: Deadline[] }) {
  const next = nextDeadline(rows);
  const dated = rows.filter((d) => d.date || d.date_text);
  if (!dated.length) return null;
  return (
    <div className="overflow-x-auto px-4 pb-2 pt-4" data-testid="timeline">
      {!next && <p className="mb-2 text-xs text-slate-500">Yaklaşan tarih yok: takvimdeki tüm tarihler geçti.</p>}
      <ol className="relative flex min-w-max gap-0">
        {dated.map((d, i) => {
          const left = daysLeft(endOf(d));
          const past = left !== null && left < 0;
          const isNext = next?.id === d.id;
          return (
            <li key={d.id} className={clsx("relative w-36 shrink-0 pr-2", past && !isNext && "opacity-45")} data-next={isNext ? "true" : undefined}>
              <div className="flex items-center">
                <span className={clsx("relative z-10 h-3 w-3 shrink-0 rounded-full border-2",
                  isNext ? "h-4 w-4 border-orange-500 bg-orange-400 ring-4 ring-orange-100" : past ? "border-slate-300 bg-slate-200" : "border-teal-500 bg-white")} />
                {i < dated.length - 1 && <span className={clsx("h-0.5 flex-1", past ? "bg-slate-200" : "bg-teal-200")} />}
              </div>
              <div className={clsx("mt-1.5 text-[11px] tabular-nums", isNext ? "font-semibold text-orange-700" : "text-slate-500")}>{d.date_text ?? deadlineText({ ...d, time_text: null })}</div>
              <div className={clsx("text-xs leading-snug", isNext ? "font-semibold text-slate-900" : "text-slate-700")}>{DEADLINE_KINDS[d.kind] === "Diğer" ? d.label : DEADLINE_KINDS[d.kind]}</div>
              {isNext && <div className="text-[11px] font-medium text-orange-700">{daysLabel(left)}</div>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
