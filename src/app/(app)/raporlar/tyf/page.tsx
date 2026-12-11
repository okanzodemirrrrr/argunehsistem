"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowLeft, Copy, Check, Sparkles, Info, Settings2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, Input, PageHeader, Select, Spinner, Textarea } from "@/components/ui";
import { buildSuggestion, SUGGEST_LABELS, type SuggestKind } from "@/lib/swap";
import type { Spec } from "@/lib/specs";
import type { Equipment, TyfAnswer } from "@/lib/types";

export default function TyfPage() {
  const sb = supabaseBrowser();
  const [rows, setRows] = useState<TyfAnswer[] | null>(null);
  const [eq, setEq] = useState<Equipment[]>([]);
  const [specs, setSpecs] = useState<Spec[]>([]);

  useEffect(() => {
    (async () => {
      const [a, e, s] = await Promise.all([
        sb.from("tyf_answers").select("*").order("question_no"),
        sb.from("equipment").select("*"),
        sb.from("equipment_specs").select("*"),
      ]);
      setRows((a.data as TyfAnswer[]) ?? []);
      setEq((e.data as Equipment[]) ?? []);
      setSpecs((s.data as Spec[]) ?? []);
    })();
  }, [sb]);

  const specsByEq = useMemo(() => {
    const m = new Map<string, Spec[]>();
    specs.forEach((s) => m.set(s.equipment_id, [...(m.get(s.equipment_id) ?? []), s]));
    return m;
  }, [specs]);

  if (!rows) return <div className="flex justify-center p-10"><Spinner /></div>;
  const answered = rows.filter((r) => r.answer.trim()).length;

  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/raporlar" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft size={14} /> Raporlar</Link>
      <PageHeader title="Teknik Yeterlilik Formu (TYF)" subtitle={`${answered}/${rows.length} soru cevaplandı`} />
      <Card className="mb-4 flex gap-3 border-teal-200 bg-teal-50/60 p-4 text-sm text-slate-700">
        <Info size={18} className="mt-0.5 shrink-0 text-teal-700" />
        <div>
          <p><b>TYF dosya olarak yüklenmez; KYS üzerinde form olarak doldurulur.</b> Cevapları burada birlikte hazırlayın, her cevabın yanındaki <b>Kopyala</b> butonuyla KYS&apos;ye yapıştırın.</p>
          <p className="mt-1 text-slate-600">Soru metinleri ve karakter sınırları şartnamede yok; teknofest.org&apos;daki resmî TYF şablonundan / KYS&apos;den alınıp her sorunun <Settings2 size={12} className="inline" /> ayarından girilmeli. Uydurma soru eklenmedi.</p>
        </div>
      </Card>
      <div className="space-y-3">
        {rows.map((r) => <TyfItem key={r.id} initial={r} equipment={eq} specsByEq={specsByEq} />)}
      </div>
    </div>
  );
}

function TyfItem({ initial, equipment, specsByEq }: { initial: TyfAnswer; equipment: Equipment[]; specsByEq: Map<string, Spec[]> }) {
  const sb = supabaseBrowser();
  const { nameOf } = useApp();
  const [r, setR] = useState(initial);
  const [settings, setSettings] = useState(!initial.question);
  const [state, setState] = useState<"" | "saving" | "saved" | "error">("");
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Partial<TyfAnswer>>({});

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function change(patch: Partial<TyfAnswer>, immediate = false) {
    setR((x) => ({ ...x, ...patch }));
    pending.current = { ...pending.current, ...patch };
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, immediate ? 0 : 1200);
  }
  async function flush() {
    const p = pending.current;
    pending.current = {};
    if (!Object.keys(p).length) return;
    setState("saving");
    const { data, error } = await sb.from("tyf_answers").update(p).eq("id", initial.id).select("updated_by,updated_at").single();
    if (error) { setState("error"); return; }
    setR((x) => ({ ...x, ...data }));
    setState("saved");
  }

  const len = r.answer.length;
  const over = r.char_limit !== null && len > r.char_limit;

  function suggest() {
    const text = buildSuggestion(r.suggest_kind as SuggestKind, equipment, specsByEq);
    if (!text) { setNote("Ekipmanlarda bu öneri için teknik değer bulunamadı (standart anahtarları doldurun)."); return; }
    setNote("Taslak eklendi; kontrol edip düzenleyin.");
    change({ answer: r.answer.trim() ? `${r.answer.trimEnd()}\n\n${text}` : text }, true);
  }

  return (
    <Card className="p-4" data-testid={`tyf-${r.question_no}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-500">Soru {r.question_no}</div>
          <div className={clsx("text-sm font-medium", !r.question && "italic text-slate-400")}>{r.question || "Soru metni girilmedi (resmî şablondan girin)"}</div>
        </div>
        <button onClick={() => setSettings(!settings)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Soru ayarları"><Settings2 size={16} /></button>
      </div>
      {settings && (
        <div className="mt-2 grid gap-2 rounded-md bg-slate-50 p-2 sm:grid-cols-[1fr_120px_220px]">
          <Input className="h-8" placeholder="Soru metni" aria-label="Soru metni" value={r.question} onChange={(e) => change({ question: e.target.value })} />
          <Input className="h-8" inputMode="numeric" placeholder="Karakter sınırı" aria-label="Karakter sınırı" value={r.char_limit ?? ""}
            onChange={(e) => change({ char_limit: e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")) : null })} />
          <Select className="h-8" aria-label="Ekipman önerisi" value={r.suggest_kind} onChange={(e) => change({ suggest_kind: e.target.value as SuggestKind }, true)}>
            {(Object.keys(SUGGEST_LABELS) as SuggestKind[]).map((k) => <option key={k} value={k}>{SUGGEST_LABELS[k]}</option>)}
          </Select>
        </div>
      )}
      <Textarea className="mt-2 min-h-24" aria-label={`Soru ${r.question_no} cevabı`} value={r.answer} onChange={(e) => change({ answer: e.target.value })} onBlur={() => { if (timer.current) { clearTimeout(timer.current); flush(); } }} />
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className={clsx("tabular-nums", over ? "font-semibold text-red-600" : "text-slate-500")} data-testid="char-count">
            {len}{r.char_limit !== null ? ` / ${r.char_limit}` : ""} karakter{over ? ` (${len - r.char_limit!} fazla)` : ""}
          </span>
          <span className="text-slate-400">
            {state === "saving" ? "kaydediliyor…" : state === "error" ? <span className="text-red-600">kaydedilemedi</span> : r.updated_by ? `${nameOf(r.updated_by)} · ${new Date(r.updated_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}` : ""}
          </span>
          {note && <span className="text-teal-700">{note}</span>}
        </div>
        <div className="flex gap-1.5">
          {r.suggest_kind !== "none" && (
            <Button size="sm" variant="secondary" onClick={suggest}><Sparkles size={14} /> Ekipmanlardan öner</Button>
          )}
          <Button size="sm" variant="secondary" disabled={!r.answer}
            onClick={async () => { await navigator.clipboard.writeText(r.answer); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
            {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Kopyalandı" : "Kopyala"}
          </Button>
        </div>
      </div>
    </Card>
  );
}
