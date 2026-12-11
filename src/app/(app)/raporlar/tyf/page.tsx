"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowLeft, Copy, Check, Sparkles, Info, ShieldAlert, AlertTriangle, ImagePlus, Trash2, PencilRuler, Save, Database } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, ErrorText, Input, PageHeader, Spinner, Textarea } from "@/components/ui";
import { signedUrl, uploadFile } from "@/lib/storage";
import type { Spec } from "@/lib/specs";
import type { Equipment } from "@/lib/types";
import {
  GROUPS, allText, buildTyfSuggestion, fieldMax, fieldText, isVisible, overLimits, questionText, statusOf,
  type TyfAnswerRow, type TyfField, type TyfQuestion, type TyfStatus, type TyfValues,
} from "@/lib/tyf";

const STATUS_STYLE: Record<TyfStatus, string> = {
  "Boş": "bg-slate-100 text-slate-600 ring-slate-300",
  "Taslak": "bg-amber-50 text-amber-800 ring-amber-200",
  "Hazır": "bg-emerald-50 text-emerald-700 ring-emerald-200",
};
const NAV_STYLE: Record<TyfStatus, string> = {
  "Boş": "bg-white text-slate-600 ring-slate-300",
  "Taslak": "bg-amber-100 text-amber-900 ring-amber-300",
  "Hazır": "bg-emerald-600 text-white ring-emerald-600",
};

async function copyText(t: string) {
  await navigator.clipboard.writeText(t);
}

export default function TyfPage() {
  const sb = supabaseBrowser();
  const { me } = useApp();
  const isAdmin = me.role === "admin";
  const [questions, setQuestions] = useState<TyfQuestion[] | null>(null);
  const [answers, setAnswers] = useState<Map<number, TyfAnswerRow>>(new Map());
  const [eq, setEq] = useState<Equipment[]>([]);
  const [specs, setSpecs] = useState<Spec[]>([]);
  const [missing, setMissing] = useState(false);
  const [editTpl, setEditTpl] = useState(false);
  const [copiedAll, setCopiedAll] = useState(false);

  useEffect(() => {
    (async () => {
      const [q, a, e, s] = await Promise.all([
        sb.from("tyf_questions").select("*").order("question_no"),
        sb.from("tyf_answers").select("id,question_no,question_id,values,ready,updated_by,updated_at"),
        sb.from("equipment").select("*"),
        sb.from("equipment_specs").select("*"),
      ]);
      if (q.error || a.error) { setMissing(true); setQuestions([]); return; }
      setQuestions((q.data as TyfQuestion[]) ?? []);
      setAnswers(new Map(((a.data as TyfAnswerRow[]) ?? []).map((r) => [r.question_no, { ...r, values: r.values ?? {} }])));
      setEq((e.data as Equipment[]) ?? []);
      setSpecs((s.data as Spec[]) ?? []);
    })();
  }, [sb]);

  const specsByEq = useMemo(() => {
    const m = new Map<string, Spec[]>();
    specs.forEach((s) => m.set(s.equipment_id, [...(m.get(s.equipment_id) ?? []), s]));
    return m;
  }, [specs]);

  const onSaved = useCallback((row: TyfAnswerRow) => setAnswers((m) => new Map(m).set(row.question_no, row)), []);
  // Yazarken ilerleme / gezinme / "tümünü kopyala" kayıt beklemeden güncellenir
  const onLocal = useCallback((no: number, v: TyfValues, r: boolean) => setAnswers((m) => {
    const cur = m.get(no);
    return new Map(m).set(no, { question_no: no, question_id: cur?.question_id ?? null, updated_by: cur?.updated_by ?? null, updated_at: cur?.updated_at ?? null, ...cur, values: v, ready: r });
  }), []);
  const onTplSaved = useCallback((q: TyfQuestion) => setQuestions((qs) => (qs ?? []).map((x) => (x.id === q.id ? q : x))), []);

  if (!questions) return <div className="flex justify-center p-10"><Spinner /></div>;
  const ready = questions.filter((q) => statusOf(q, answers.get(q.question_no)) === "Hazır").length;

  return (
    <div>
      <Link href="/raporlar" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft size={14} /> Raporlar</Link>
      <PageHeader
        title="Teknik Yeterlilik Formu (TYF)"
        subtitle={questions.length ? `${ready}/${questions.length} soru hazır` : undefined}
        actions={
          <>
            {isAdmin && questions.length > 0 && (
              <Button variant={editTpl ? "primary" : "secondary"} onClick={() => setEditTpl(!editTpl)}><PencilRuler size={15} /> {editTpl ? "Şablon düzenleme açık" : "Şablonu düzenle"}</Button>
            )}
            <Button variant="secondary" disabled={!questions.length} onClick={async () => { await copyText(allText(questions, answers)); setCopiedAll(true); setTimeout(() => setCopiedAll(false), 1800); }}>
              {copiedAll ? <Check size={15} /> : <Copy size={15} />} {copiedAll ? "Kopyalandı" : "Tümünü KYS formatında kopyala"}
            </Button>
          </>
        }
      />
      {questions.length > 0 && <div className="-mt-3 mb-4 h-1.5 rounded-full bg-slate-100" data-testid="tyf-progress"><div className="h-1.5 rounded-full bg-emerald-600" style={{ width: `${(ready / questions.length) * 100}%` }} /></div>}

      {missing && (
        <div className="mb-4 flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <Database size={16} className="mt-0.5 shrink-0" />
          <span>TYF şablon tablosu bulunamadı. Supabase SQL Editor&apos;de <code>supabase/RUN_v2_hepsi.sql</code> dosyasını çalıştırın.</span>
        </div>
      )}

      <div className="mb-4 grid gap-3 lg:grid-cols-2">
        <Card className="flex gap-3 border-teal-200 bg-teal-50/60 p-4 text-sm text-slate-700" data-testid="tyf-info">
          <Info size={18} className="mt-0.5 shrink-0 text-teal-700" />
          <p>Kaynak: EH 2026 TYF Örnek Şablonu. Form dosya olarak yüklenmez, KYS&apos;de doldurulur. Sonuç puansız: başarılı/başarısız. Soru metinleri resmi şablondandır; yeni yıl şablonu çıkınca admin güncelleyebilir.</p>
        </Card>
        <Card className="flex gap-3 border-red-300 bg-red-50 p-4 text-sm text-red-900">
          <ShieldAlert size={18} className="mt-0.5 shrink-0 text-red-700" />
          <p className="font-medium">Piyasadan tümüyle hazır ürün/sistemle katılım diskalifiye sebebidir; SDR donanımı serbest, hazır SDR arayüzü yasak.</p>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-[170px_1fr]">
        {/* Hızlı gezinme */}
        <nav className="self-start lg:sticky lg:top-4" aria-label="Soru gezinme" data-testid="tyf-nav">
          {GROUPS.map((g) => {
            const qs = questions.filter((q) => q.grp === g.key);
            if (!qs.length) return null;
            return (
              <div key={g.key} className="mb-3">
                <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{g.label}</div>
                <div className="flex flex-wrap gap-1">
                  {qs.map((q) => {
                    const st = statusOf(q, answers.get(q.question_no));
                    return (
                      <a key={q.id} href={`#soru-${q.question_no}`} title={`Soru ${q.question_no}: ${st}`}
                        className={clsx("flex h-7 w-7 items-center justify-center rounded text-xs font-semibold ring-1 hover:ring-2", NAV_STYLE[st])}>{q.question_no}</a>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {questions.length > 0 && (
            <div className="mt-2 space-y-0.5 text-[11px] text-slate-500">
              {(["Boş", "Taslak", "Hazır"] as TyfStatus[]).map((s) => <div key={s} className="flex items-center gap-1.5"><span className={clsx("h-3 w-3 rounded ring-1", NAV_STYLE[s])} />{s}</div>)}
            </div>
          )}
        </nav>

        <div className="min-w-0 space-y-6">
          {GROUPS.map((g) => {
            const qs = questions.filter((q) => q.grp === g.key);
            if (!qs.length) return null;
            return (
              <section key={g.key}>
                <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{g.label} <span className="font-normal">({qs[0].question_no}–{qs[qs.length - 1].question_no})</span></h2>
                <div className="space-y-3">
                  {qs.map((q) => (
                    <QuestionCard key={q.id} q={q} answer={answers.get(q.question_no)} equipment={eq} specsByEq={specsByEq}
                      onSaved={onSaved} onLocal={onLocal} editTpl={editTpl && isAdmin} onTplSaved={onTplSaved} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function QuestionCard({
  q, answer, equipment, specsByEq, onSaved, onLocal, editTpl, onTplSaved,
}: {
  q: TyfQuestion; answer?: TyfAnswerRow; equipment: Equipment[]; specsByEq: Map<string, Spec[]>;
  onSaved: (r: TyfAnswerRow) => void; onLocal: (no: number, v: TyfValues, ready: boolean) => void; editTpl: boolean; onTplSaved: (q: TyfQuestion) => void;
}) {
  const sb = supabaseBrowser();
  const { nameOf } = useApp();
  const [values, setValues] = useState<TyfValues>(answer?.values ?? {});
  const [ready, setReady] = useState(answer?.ready ?? false);
  const [meta, setMeta] = useState({ by: answer?.updated_by ?? null, at: answer?.updated_at ?? null });
  const [state, setState] = useState<"" | "dirty" | "saving" | "saved" | "error">("");
  const [msg, setMsg] = useState<{ text: string; tone: "ok" | "warn" | "err" } | null>(null);
  const [suggestBox, setSuggestBox] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ values, ready });

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setState("saving");
    const { values: v, ready: r } = latest.current;
    const { data, error } = await sb.from("tyf_answers")
      .upsert({ question_no: q.question_no, question_id: q.id, values: v, ready: r }, { onConflict: "question_no" })
      .select("id,question_no,question_id,values,ready,updated_by,updated_at").single();
    if (error) { setState("error"); return; }
    setMeta({ by: data.updated_by, at: data.updated_at });
    setState(timer.current ? "dirty" : "saved");
    onSaved(data as TyfAnswerRow);
  }, [sb, q.question_no, q.id, onSaved]);

  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); flush(); } }, [flush]);

  function schedule(nextValues: TyfValues, nextReady = ready, immediate = false) {
    latest.current = { values: nextValues, ready: nextReady };
    onLocal(q.question_no, nextValues, nextReady);
    setValues(nextValues);
    setReady(nextReady);
    setState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, immediate ? 0 : 1000);
  }
  const set = (key: string, val: string | string[] | undefined) => schedule({ ...values, [key]: val });

  const status = statusOf(q, { values, ready });
  const over = overLimits(q, values);
  const multi = q.fields.filter((f) => !(f.type === "text" && f.internal)).length > 1;

  async function copyAll() {
    const t = questionText(q, values);
    if (!t) return setMsg({ text: "Kopyalanacak cevap yok.", tone: "warn" });
    await copyText(t);
    setMsg(over.length
      ? { text: `Kopyalandı, ama limit aşıldı: ${over.map(([l, n]) => `${l} (${n} fazla)`).join(", ")}. KYS kabul etmeyebilir.`, tone: "err" }
      : { text: "Kopyalandı.", tone: "ok" });
  }
  function suggest() {
    const s = buildTyfSuggestion(q, equipment, specsByEq);
    if (!s) { setSuggestBox(null); return setMsg({ text: "Henüz ekipman verisi yok.", tone: "warn" }); }
    if (s.target) {
      const cur = typeof values[s.target] === "string" ? (values[s.target] as string) : "";
      schedule({ ...values, [s.target]: cur.trim() ? `${cur.trimEnd()}\n\n${s.text}` : s.text }, ready, true);
      setSuggestBox(null);
      setMsg({ text: "Taslak eklendi; kontrol edip düzenleyin.", tone: "ok" });
    } else {
      setSuggestBox(s.text);
      setMsg(null);
    }
  }

  return (
    <Card className="scroll-mt-4 p-4" id={`soru-${q.question_no}`} data-testid={`tyf-${q.question_no}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold">Soru {q.question_no}</h3>
          <span className={clsx("rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset", STATUS_STYLE[status])} data-testid="tyf-status">{status}</span>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={ready} onChange={(e) => schedule(values, e.target.checked, true)} aria-label={`Soru ${q.question_no} hazır`} />
          Hazır olarak işaretle
        </label>
      </div>

      {editTpl ? <TemplateEditor q={q} onSaved={onTplSaved} /> : (
        <p className="mt-1 text-sm leading-relaxed" data-testid="tyf-question">
          <b className="text-slate-900">{q.title}</b>{q.help && <> <span className="text-slate-500">{q.help}</span></>}
        </p>
      )}

      {q.warning && (
        <div className="mt-2 flex gap-2 rounded-md bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" /> <span>{q.warning}</span>
        </div>
      )}

      <div className="mt-3 space-y-3">
        {q.fields.map((f) => isVisible(f, values) && (
          <FieldInput key={f.key} q={q} f={f} values={values} set={set} multi={multi} onFlush={() => timer.current && flush()} />
        ))}
        {typeof values._eski === "string" && values._eski && (
          <div>
            <div className="mb-1 text-xs font-medium text-slate-500">Eski taslaktan taşınan cevap (KYS&apos;ye kopyalanmaz)</div>
            <Textarea className="min-h-16 border-dashed bg-slate-50 text-sm" value={values._eski} onChange={(e) => set("_eski", e.target.value)} />
          </div>
        )}
      </div>

      {suggestBox && (
        <div className="mt-3 rounded-md bg-slate-50 p-3 text-sm ring-1 ring-slate-200" data-testid="tyf-suggest-box">
          <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-500">
            Ekipmanlardan öneri (alanlara elle girin)
            <button className="text-slate-400 hover:text-slate-700" onClick={() => setSuggestBox(null)} aria-label="Öneriyi kapat">✕</button>
          </div>
          <pre className="whitespace-pre-wrap font-sans text-slate-700">{suggestBox}</pre>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-slate-400">
          {state === "saving" || state === "dirty" ? "kaydediliyor…" : state === "error" ? <span className="text-red-600">kaydedilemedi</span>
            : meta.by ? `Son düzenleyen: ${nameOf(meta.by)} · ${new Date(meta.at!).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}` : "Henüz düzenlenmedi"}
          {msg && <span className={clsx(msg.tone === "ok" ? "text-teal-700" : msg.tone === "warn" ? "text-amber-700" : "font-medium text-red-600")} data-testid="tyf-msg">{msg.text}</span>}
        </div>
        <div className="flex gap-1.5">
          {q.suggest && <Button size="sm" variant="secondary" onClick={suggest}><Sparkles size={14} /> Ekipmanlardan öner</Button>}
          <Button size="sm" variant="secondary" onClick={copyAll} className={clsx(over.length > 0 && "border-red-300 text-red-700")}>
            <Copy size={14} /> {multi ? "Soruyu kopyala" : "Kopyala"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function FieldInput({ q, f, values, set, multi, onFlush }: {
  q: TyfQuestion; f: TyfField; values: TyfValues; set: (k: string, v: string | string[] | undefined) => void; multi: boolean; onFlush: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const v = values[f.key];
  const label = f.label && <div className="mb-1 text-xs font-medium text-slate-600">{f.label}</div>;

  if (f.type === "radio") return (
    <div role="radiogroup" aria-label={f.label ?? `Soru ${q.question_no} seçenekleri`}>
      {label}
      <div className="space-y-1">
        {f.options.map((o) => (
          <label key={o} className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="radio" name={`q${q.question_no}-${f.key}`} className="accent-teal-700" checked={v === o} onChange={() => set(f.key, o)} /> {o}
          </label>
        ))}
      </div>
    </div>
  );

  if (f.type === "checkbox") {
    const arr = Array.isArray(v) ? v : [];
    return (
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-slate-700">{f.label}</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {f.options.map((o) => (
            <label key={o} className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={arr.includes(o)} aria-label={`${f.label}: ${o}`}
                onChange={(e) => set(f.key, e.target.checked ? [...arr, o] : arr.filter((x) => x !== o))} /> {o}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }

  if (f.type === "number") {
    const s = typeof v === "string" ? v : "";
    const bad = s.trim() !== "" && !/^\d+([.,]\d+)?$/.test(s.trim());
    return (
      <div>
        {label}
        <div className="flex items-center gap-2">
          <Input className="h-9 w-48" inputMode="decimal" aria-label={f.label} value={s} onChange={(e) => set(f.key, e.target.value)} onBlur={onFlush} />
          {f.unit && <span className="text-sm text-slate-500">{f.unit}</span>}
        </div>
        {bad && <div className="mt-1 text-xs text-amber-700">Sayı bekleniyor (virgül veya nokta kullanılabilir)</div>}
      </div>
    );
  }

  if (f.type === "image") return <ImageField q={q} f={f} path={typeof v === "string" ? v : ""} set={set} />;

  // text
  const max = fieldMax(q, f);
  const s = typeof v === "string" ? v : "";
  const over = max !== null && s.length > max;
  const plain = fieldText(f, values);
  return (
    <div>
      {label}
      <Textarea
        className={clsx("text-sm", (max ?? 0) > 400 ? "min-h-32" : "min-h-20", f.internal && "border-dashed bg-slate-50", over && "border-red-400 focus:border-red-500")}
        aria-label={f.label ?? `Soru ${q.question_no} cevabı`} value={s} onChange={(e) => set(f.key, e.target.value)} onBlur={onFlush}
      />
      <div className="mt-1 flex flex-wrap items-start justify-between gap-2 text-xs">
        <span className="text-slate-500">{f.note}</span>
        <div className="flex shrink-0 items-center gap-2">
          {max !== null && (
            <span className={clsx("tabular-nums", over ? "font-semibold text-red-600" : "text-slate-500")} data-testid={`count-${f.key}`}>
              {s.length} / {max}{over ? ` (${s.length - max} fazla)` : ""}
            </span>
          )}
          {multi && !f.internal && plain && (
            <button type="button" className={clsx("inline-flex items-center gap-1 rounded px-1.5 py-0.5 ring-1", over ? "text-red-700 ring-red-300" : "text-slate-600 ring-slate-300 hover:bg-slate-50")}
              onClick={async () => { await copyText(plain); setCopied(true); setTimeout(() => setCopied(false), 1500); }} title={over ? "Limit aşıldı; KYS kabul etmeyebilir" : "Bu alanı kopyala"}>
              {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? (over ? "Kopyalandı (limit aşıldı!)" : "Kopyalandı") : "Kopyala"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ImageField({ q, f, path, set }: { q: TyfQuestion; f: TyfField & { type: "image" }; path: string; set: (k: string, v: string | undefined) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { let on = true; if (path) signedUrl("images", path).then((u) => on && setUrl(u)); else setUrl(null); return () => { on = false; }; }, [path]);
  async function pick(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setErr("Sadece görsel dosyası yükleyin.");
    setBusy(true); setErr("");
    try { set(f.key, await uploadFile("images", `tyf/${q.question_no}`, file)); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-slate-600">{f.label}</div>
      {path ? (
        <div className="flex items-start gap-3">
          {/* İmzalı (kısa ömürlü) URL olduğu için next/image optimizasyonu kullanılmıyor */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={f.label} className="max-h-48 rounded border border-slate-200" /></a> : <Spinner />}
          <button type="button" onClick={() => set(f.key, undefined)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Görseli kaldır"><Trash2 size={15} /></button>
        </div>
      ) : (
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600 hover:border-teal-500">
          {busy ? <Spinner /> : <ImagePlus size={16} />} Görsel yükle
          <input type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
      )}
      <p className="mt-1 text-xs text-slate-500">Özel depoda saklanır; KYS&apos;ye ayrıca yüklenmelidir.</p>
      <ErrorText>{err}</ErrorText>
    </div>
  );
}

/** Sadece admin: soru metni, yardım metni, limit ve (ileri düzey) alan tanımları */
function TemplateEditor({ q, onSaved }: { q: TyfQuestion; onSaved: (q: TyfQuestion) => void }) {
  const sb = supabaseBrowser();
  const [d, setD] = useState({ title: q.title, help: q.help ?? "", char_limit: q.char_limit?.toString() ?? "", warning: q.warning ?? "", fields: JSON.stringify(q.fields, null, 2) });
  const [err, setErr] = useState("");
  const [ok, setOk] = useState(false);
  const hasPrimary = q.fields.some((f) => f.type === "text" && f.primary);
  async function save() {
    setErr(""); setOk(false);
    let fields: TyfField[];
    try { fields = JSON.parse(d.fields); if (!Array.isArray(fields)) throw new Error(); } catch { return setErr("Alan tanımları geçerli JSON dizisi değil."); }
    const lim = d.char_limit.trim() ? Number(d.char_limit) : null;
    if (lim !== null && (!Number.isInteger(lim) || lim <= 0)) return setErr("Limit pozitif tam sayı olmalı.");
    const { data, error } = await sb.from("tyf_questions").update({ title: d.title.trim(), help: d.help.trim() || null, char_limit: lim, warning: d.warning.trim() || null, fields }).eq("id", q.id).select().single();
    if (error) return setErr(error.message);
    onSaved(data as TyfQuestion);
    setOk(true);
  }
  return (
    <div className="mt-2 space-y-2 rounded-md bg-slate-50 p-3 ring-1 ring-slate-200" data-testid="tyf-template-editor">
      <div className="text-xs font-medium text-slate-500">Şablon (sadece admin görür)</div>
      <Textarea className="min-h-14 text-sm font-semibold" aria-label="Soru metni" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />
      <Textarea className="min-h-14 text-sm" aria-label="Yardım metni" value={d.help} onChange={(e) => setD({ ...d, help: e.target.value })} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-slate-600">Karakter limiti {hasPrimary ? "(ana metin alanı)" : "(bu soruda ana metin alanı yok)"}</label>
        <Input className="h-8 w-24" inputMode="numeric" aria-label="Karakter limiti" value={d.char_limit} onChange={(e) => setD({ ...d, char_limit: e.target.value.replace(/\D/g, "") })} />
      </div>
      <Textarea className="min-h-12 text-xs" placeholder="Uyarı notu (isteğe bağlı)" value={d.warning} onChange={(e) => setD({ ...d, warning: e.target.value })} />
      <details>
        <summary className="cursor-pointer text-xs text-slate-500">Alan tanımları (JSON, ileri düzey)</summary>
        <Textarea className="mt-1 min-h-40 font-mono text-xs" value={d.fields} onChange={(e) => setD({ ...d, fields: e.target.value })} />
      </details>
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={save}><Save size={14} /> Şablonu kaydet</Button>
        {ok && <span className="text-xs text-teal-700">Kaydedildi</span>}
      </div>
      <ErrorText>{err}</ErrorText>
    </div>
  );
}
