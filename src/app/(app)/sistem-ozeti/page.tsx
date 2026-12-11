"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, Pencil, Save, X, Search, ShieldAlert, Plus, Trash2, Timer, CheckCircle2, XCircle, RotateCcw } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, ErrorText, Input, PageHeader, Spinner, Textarea } from "@/components/ui";
import { withDefaults, type Block, type SystemContent } from "@/lib/system-content";
import type { Equipment, Report, ReportSection } from "@/lib/types";

const CHAIN_STYLE = {
  ED: { box: "border-teal-400 bg-teal-50 text-teal-900", active: "ring-4 ring-teal-300", arrow: "text-teal-500", label: "text-teal-700" },
  ET: { box: "border-orange-400 bg-orange-50 text-orange-900", active: "ring-4 ring-orange-300", arrow: "text-orange-500", label: "text-orange-700" },
};

export default function SystemSummary() {
  const sb = supabaseBrowser();
  const { me, nameOf } = useApp();
  const canEdit = me.role === "admin" || !!me.can_edit_content;
  const [content, setContent] = useState<SystemContent | null>(null);
  const [meta, setMeta] = useState<{ updated_by: string | null; updated_at: string } | null>(null);
  const [draft, setDraft] = useState<SystemContent | null>(null);
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [ktrSecs, setKtrSecs] = useState<Pick<ReportSection, "id" | "number">[]>([]);
  const [ktrId, setKtrId] = useState<string | null>(null);
  const [selBlock, setSelBlock] = useState<string>("ed-anten");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const [c, e, r] = await Promise.all([
        sb.from("system_content").select("*").eq("key", "main").maybeSingle(),
        sb.from("equipment").select("*"),
        sb.from("reports").select("id,code").eq("code", "KTR").maybeSingle(),
      ]);
      setContent(withDefaults(c.data?.data));
      setMeta(c.data ? { updated_by: c.data.updated_by, updated_at: c.data.updated_at } : null);
      setEquipment((e.data as Equipment[]) ?? []);
      const rep = r.data as Pick<Report, "id"> | null;
      if (rep) {
        setKtrId(rep.id);
        const s = await sb.from("report_sections").select("id,number").eq("report_id", rep.id);
        setKtrSecs(s.data ?? []);
      }
    })();
  }, [sb]);

  async function save() {
    if (!draft) return;
    setSaving(true);
    setErr("");
    const { data, error } = await sb.from("system_content").upsert({ key: "main", data: draft }).select().single();
    setSaving(false);
    if (error) return setErr(error.message);
    setContent(draft);
    setMeta({ updated_by: data.updated_by, updated_at: data.updated_at });
    setDraft(null);
  }

  if (!content) return <div className="flex justify-center p-10"><Spinner /></div>;
  const c = draft ?? content;
  const editing = !!draft;
  const set = (patch: Partial<SystemContent>) => setDraft({ ...(draft ?? content), ...patch });

  const block = c.blocks.find((b) => b.id === selBlock) ?? c.blocks[0];
  const ktrLink = (num: string) => {
    const s = ktrSecs.find((x) => x.number === num);
    return ktrId ? `/raporlar/${ktrId}${s ? `#${s.id}` : ""}` : "/raporlar";
  };

  return (
    <div>
      <PageHeader
        title="Sistem Özeti"
        subtitle={`Sistemimiz ne yapıyor, hangi parça neden var? Yeni gelenler için.${meta?.updated_by ? ` Son düzenleyen: ${nameOf(meta.updated_by)}` : ""}`}
        actions={canEdit && (editing ? (
          <>
            <Button variant="secondary" onClick={() => setDraft(null)}><X size={15} /> Vazgeç</Button>
            <Button onClick={save} disabled={saving}><Save size={15} /> Kaydet</Button>
          </>
        ) : <Button variant="secondary" onClick={() => setDraft(structuredClone(content))}><Pencil size={15} /> Düzenle</Button>)}
      />
      <ErrorText>{err}</ErrorText>

      {/* D) 30 saniyede anlat + E) Güvenli test kuralları */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border-l-4 border-l-teal-500 p-4">
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><Timer size={17} className="text-teal-600" /> 30 saniyede anlat</h2>
          {editing ? <Textarea className="min-h-32" value={c.pitch} onChange={(e) => set({ pitch: e.target.value })} />
            : <p className="text-[15px] leading-relaxed text-slate-700">{c.pitch}</p>}
        </Card>
        <Card className="border-red-300 bg-red-50 p-4" data-testid="safety-box">
          <h2 className="mb-2 flex items-center gap-2 font-semibold text-red-800"><ShieldAlert size={17} /> Güvenli Test Kuralları</h2>
          {editing ? (
            <Textarea className="min-h-32" value={c.safety.join("\n")} onChange={(e) => set({ safety: e.target.value.split("\n") })} />
          ) : (
            <ul className="list-disc space-y-1 pl-5 text-sm text-red-900">{c.safety.filter((x) => x.trim()).map((x, i) => <li key={i}>{x}</li>)}</ul>
          )}
          {editing && <p className="mt-1 text-xs text-red-700">Her satır bir kural.</p>}
        </Card>
      </div>

      {/* A) Blok şema */}
      <Card className="mt-4 p-4">
        <h2 className="font-semibold">Sistem blok şeması</h2>
        <p className="mb-3 text-sm text-slate-500">Bir bloğa tıklayın: ne yapar, neden gerekli, bizdeki ekipman, sık yapılan hata.</p>
        <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
          <div className="space-y-5 overflow-x-auto pb-2">
            {(["ED", "ET"] as const).map((chain) => (
              <div key={chain}>
                <div className={clsx("mb-1.5 text-xs font-semibold uppercase tracking-wide", CHAIN_STYLE[chain].label)}>
                  {chain === "ED" ? "Elektronik Destek (dinleme)" : "Elektronik Taarruz (yayın)"}
                </div>
                <div className="flex min-w-max items-center gap-1.5">
                  {c.blocks.filter((b) => b.chain === chain).map((b, i, arr) => (
                    <div key={b.id} className="flex items-center gap-1.5">
                      <button
                        onClick={() => setSelBlock(b.id)}
                        data-testid={`block-${b.id}`}
                        className={clsx("w-32 rounded-lg border-2 px-2 py-3 text-center text-sm font-medium transition hover:-translate-y-0.5", CHAIN_STYLE[chain].box, b.id === block?.id && CHAIN_STYLE[chain].active)}
                      >{b.title}</button>
                      {i < arr.length - 1 && <ArrowRight size={18} className={CHAIN_STYLE[chain].arrow} />}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {block && <BlockPanel block={block} equipment={equipment} editing={editing}
            onChange={(p) => set({ blocks: c.blocks.map((b) => (b.id === block.id ? { ...b, ...p } : b)) })} />}
        </div>
      </Card>

      {/* B) Görev kartları */}
      <h2 className="mb-2 mt-6 font-semibold">Yarışma görevleri</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {c.tasks.map((t, i) => {
          const up = (p: Partial<typeof t>) => set({ tasks: c.tasks.map((x, k) => (k === i ? { ...x, ...p } : x)) });
          return (
            <Card key={t.id} className={clsx("border-t-4 p-4", t.side === "ED" ? "border-t-teal-500" : "border-t-orange-500")} data-testid="task-card">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-medium">{t.title}</h3>
                <span className={clsx("rounded px-1.5 text-xs font-semibold", t.side === "ED" ? "bg-teal-50 text-teal-800" : "bg-orange-50 text-orange-800")}>{t.side}</span>
              </div>
              {editing ? (
                <div className="mt-2 space-y-1.5">
                  <Textarea className="min-h-16 text-xs" value={t.definition} onChange={(e) => up({ definition: e.target.value })} aria-label="Tanım" />
                  <Textarea className="min-h-16 text-xs" value={t.expectation} onChange={(e) => up({ expectation: e.target.value })} aria-label="Şartname beklentisi" />
                  <Input className="h-8 text-xs" value={t.subsystem} onChange={(e) => up({ subsystem: e.target.value })} aria-label="Alt sistem" />
                </div>
              ) : (
                <dl className="mt-2 space-y-1.5 text-sm">
                  <div><dt className="text-xs font-medium text-slate-500">Tanım</dt><dd className="text-slate-700">{t.definition}</dd></div>
                  <div><dt className="text-xs font-medium text-slate-500">Şartname beklentisi</dt><dd className="text-slate-700">{t.expectation}</dd></div>
                  <div><dt className="text-xs font-medium text-slate-500">Alt sistem</dt><dd className="text-slate-700">{t.subsystem}</dd></div>
                </dl>
              )}
              <Link href={ktrLink(t.ktr)} className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline">KTR {t.ktr} bölümüne git <ArrowRight size={12} /></Link>
            </Card>
          );
        })}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Glossary c={c} editing={editing} set={set} />
        <Quiz c={c} editing={editing} set={set} />
      </div>
    </div>
  );
}

function BlockPanel({ block, equipment, editing, onChange }: { block: Block; equipment: Equipment[]; editing: boolean; onChange: (p: Partial<Block>) => void }) {
  const kw = block.equipment.keyword.trim().toLocaleLowerCase("tr");
  const matches = equipment.filter((e) => e.category === block.equipment.category &&
    (!kw || [e.name, e.brand_model, e.purpose].some((x) => x?.toLocaleLowerCase("tr").includes(kw))));
  const listHref = `/ekipmanlar?kategori=${encodeURIComponent(block.equipment.category)}${kw ? `&q=${encodeURIComponent(block.equipment.keyword)}` : ""}`;
  const row = (label: string, k: "what" | "why" | "mistake", cls = "") => (
    <div>
      <div className={clsx("text-xs font-semibold uppercase tracking-wide text-slate-500", cls)}>{label}</div>
      {editing ? <Textarea className="mt-0.5 min-h-16 text-sm" value={block[k]} onChange={(e) => onChange({ [k]: e.target.value })} />
        : <p className="mt-0.5 text-sm text-slate-700">{block[k]}</p>}
    </div>
  );
  return (
    <div className={clsx("space-y-3 rounded-lg border-2 p-4", block.chain === "ED" ? "border-teal-200" : "border-orange-200")} data-testid="block-panel">
      <h3 className="font-semibold">{block.title} <span className="text-xs font-normal text-slate-500">({block.chain})</span></h3>
      {row("Ne yapar", "what")}
      {row("Neden gerekli", "why")}
      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Bizdeki ekipman</div>
        {editing ? (
          <div className="mt-0.5 flex gap-1.5">
            <Input className="h-8 w-28" value={block.equipment.category} onChange={(e) => onChange({ equipment: { ...block.equipment, category: e.target.value } })} aria-label="Kategori" />
            <Input className="h-8" placeholder="Anahtar kelime" value={block.equipment.keyword} onChange={(e) => onChange({ equipment: { ...block.equipment, keyword: e.target.value } })} aria-label="Anahtar kelime" />
          </div>
        ) : matches.length ? (
          <ul className="mt-0.5 space-y-0.5 text-sm">
            {matches.slice(0, 6).map((e) => <li key={e.id}><Link href={`/ekipmanlar/${e.id}`} className="text-teal-700 hover:underline">{e.name}</Link>{e.brand_model && <span className="text-slate-500"> · {e.brand_model}</span>}</li>)}
          </ul>
        ) : <p className="mt-0.5 text-sm text-slate-400">Henüz eşleşen ekipman yok.</p>}
        {!editing && <Link href={listHref} className="mt-1 inline-block text-xs text-teal-700 hover:underline">Ekipman listesinde gör →</Link>}
      </div>
      {row("Sık yapılan hata", "mistake", "text-amber-700")}
    </div>
  );
}

function Glossary({ c, editing, set }: { c: SystemContent; editing: boolean; set: (p: Partial<SystemContent>) => void }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLocaleLowerCase("tr");
    return c.glossary.map((g, i) => ({ ...g, i })).filter((g) => editing || !s || g.term.toLocaleLowerCase("tr").includes(s) || g.definition.toLocaleLowerCase("tr").includes(s));
  }, [c.glossary, q, editing]);
  const up = (i: number, p: Partial<SystemContent["glossary"][number]>) => set({ glossary: c.glossary.map((g, k) => (k === i ? { ...g, ...p } : g)) });
  return (
    <Card className="p-4">
      <h2 className="mb-2 font-semibold">Sözlük</h2>
      {!editing && (
        <div className="relative mb-3">
          <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" />
          <Input className="pl-8" placeholder="Terim ara (ör. LNA, dBm)…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Sözlükte ara" />
        </div>
      )}
      <dl className="max-h-[480px] space-y-2.5 overflow-y-auto pr-1" data-testid="glossary">
        {list.map((g) => editing ? (
          <div key={g.i} className="flex gap-1.5">
            <Input className="h-8 w-32" value={g.term} onChange={(e) => up(g.i, { term: e.target.value })} />
            <Textarea className="min-h-14 text-sm" value={g.definition} onChange={(e) => up(g.i, { definition: e.target.value })} />
            <button onClick={() => set({ glossary: c.glossary.filter((_, k) => k !== g.i) })} className="text-slate-400 hover:text-red-600" aria-label="Terimi sil"><Trash2 size={14} /></button>
          </div>
        ) : (
          <div key={g.i}>
            <dt className="text-sm font-semibold text-slate-800">{g.term}</dt>
            <dd className="text-sm text-slate-600">{g.definition}</dd>
          </div>
        ))}
        {!list.length && <p className="text-sm text-slate-500">Eşleşen terim yok.</p>}
      </dl>
      {editing && <Button size="sm" variant="secondary" className="mt-2" onClick={() => set({ glossary: [...c.glossary, { term: "", definition: "" }] })}><Plus size={14} /> Terim ekle</Button>}
    </Card>
  );
}

function Quiz({ c, editing, set }: { c: SystemContent; editing: boolean; set: (p: Partial<SystemContent>) => void }) {
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [done, setDone] = useState(false);
  const score = c.quiz.filter((q, i) => answers[i] === q.answer).length;

  if (editing) {
    const up = (i: number, p: Partial<SystemContent["quiz"][number]>) => set({ quiz: c.quiz.map((q, k) => (k === i ? { ...q, ...p } : q)) });
    return (
      <Card className="p-4">
        <h2 className="mb-2 font-semibold">Mini quiz (düzenleme)</h2>
        <div className="max-h-[560px] space-y-4 overflow-y-auto pr-1">
          {c.quiz.map((q, i) => (
            <div key={i} className="space-y-1 rounded-md bg-slate-50 p-2">
              <div className="flex gap-1.5">
                <Input className="h-8" value={q.question} onChange={(e) => up(i, { question: e.target.value })} aria-label="Soru" />
                <button onClick={() => set({ quiz: c.quiz.filter((_, k) => k !== i) })} className="text-slate-400 hover:text-red-600" aria-label="Soruyu sil"><Trash2 size={14} /></button>
              </div>
              {q.options.map((o, k) => (
                <label key={k} className="flex items-center gap-1.5 text-sm">
                  <input type="radio" name={`ans-${i}`} checked={q.answer === k} onChange={() => up(i, { answer: k })} title="Doğru cevap" className="accent-teal-700" />
                  <Input className="h-7" value={o} onChange={(e) => up(i, { options: q.options.map((x, j) => (j === k ? e.target.value : x)) })} />
                </label>
              ))}
              <Textarea className="min-h-12 text-xs" placeholder="Açıklama" value={q.explanation} onChange={(e) => up(i, { explanation: e.target.value })} />
            </div>
          ))}
        </div>
        <Button size="sm" variant="secondary" className="mt-2" onClick={() => set({ quiz: [...c.quiz, { question: "", options: ["", "", "", ""], answer: 0, explanation: "" }] })}><Plus size={14} /> Soru ekle</Button>
      </Card>
    );
  }

  return (
    <Card className="p-4" data-testid="quiz">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">Mini quiz</h2>
        {done && <Button size="sm" variant="ghost" onClick={() => { setAnswers({}); setDone(false); }}><RotateCcw size={14} /> Tekrar</Button>}
      </div>
      {done && (
        <div className={clsx("mb-3 rounded-md p-3 text-center", score / c.quiz.length >= 0.7 ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")} data-testid="quiz-result">
          <div className="text-2xl font-semibold">{score} / {c.quiz.length}</div>
          <div className="text-sm">{score === c.quiz.length ? "Hepsi doğru, sistemi anlatmaya hazırsın." : score / c.quiz.length >= 0.7 ? "Gayet iyi. Yanlışların açıklamalarına göz at." : "Açıklamaları okuyup sözlüğe bir kez daha bak."}</div>
        </div>
      )}
      <ol className="max-h-[560px] space-y-4 overflow-y-auto pr-1">
        {c.quiz.map((q, i) => (
          <li key={i}>
            <div className="text-sm font-medium">{i + 1}. {q.question}</div>
            <div className="mt-1 space-y-1">
              {q.options.map((o, k) => {
                const chosen = answers[i] === k;
                const correct = q.answer === k;
                return (
                  <label key={k} className={clsx("flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm",
                    done && correct && "bg-emerald-50 text-emerald-900", done && chosen && !correct && "bg-red-50 text-red-800", !done && "hover:bg-slate-50")}>
                    <input type="radio" name={`q-${i}`} disabled={done} checked={chosen} onChange={() => setAnswers({ ...answers, [i]: k })} className="accent-teal-700" />
                    {o}
                    {done && correct && <CheckCircle2 size={14} className="ml-auto text-emerald-600" />}
                    {done && chosen && !correct && <XCircle size={14} className="ml-auto text-red-600" />}
                  </label>
                );
              })}
            </div>
            {done && <p className="mt-1 text-xs text-slate-600">{q.explanation}</p>}
          </li>
        ))}
      </ol>
      {!done && (
        <Button className="mt-3" onClick={() => setDone(true)} disabled={Object.keys(answers).length < c.quiz.length}>
          Sonucu gör ({Object.keys(answers).length}/{c.quiz.length})
        </Button>
      )}
    </Card>
  );
}
