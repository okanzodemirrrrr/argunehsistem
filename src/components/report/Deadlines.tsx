"use client";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { Pencil, Check, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, Input } from "@/components/ui";
import { daysLabel, daysLeft, fmtDate } from "@/lib/dates";
import type { Deadline } from "@/lib/types";

export function useDeadlines() {
  const sb = supabaseBrowser();
  const [rows, setRows] = useState<Deadline[] | null>(null);
  useEffect(() => {
    const load = async () => {
      const { data } = await sb.from("deadlines").select("*").order("sort_order");
      setRows((data as Deadline[]) ?? []);
    };
    load();
    const ch = sb.channel("deadlines-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "deadlines" }, load).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb]);
  return rows;
}

export function DeadlinesTable({ rows }: { rows: Deadline[] }) {
  const sb = supabaseBrowser();
  const { nameOf } = useApp();
  const [edit, setEdit] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<Deadline>>({});
  const [err, setErr] = useState("");

  async function save(id: string) {
    setErr("");
    const { error } = await sb.from("deadlines").update({
      date: draft.date || null, date_end: draft.date_end || null,
      time_text: draft.time_text?.trim() || null, note: draft.note?.trim() || null,
    }).eq("id", id);
    if (error) return setErr(error.message);
    setEdit(null);
  }

  return (
    <Card className="overflow-x-auto">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <h2 className="font-semibold">Takvim</h2>
        <span className="text-xs text-amber-700">2026 şartnamesine / teknofest.org takvimine göre — değişirse güncelle</span>
      </div>
      <table className="w-full text-sm" data-testid="deadlines">
        <tbody className="divide-y divide-slate-100">
          {rows.map((d) => {
            const end = d.date_end ?? d.date;
            const left = daysLeft(end);
            const past = left !== null && left < 0;
            const startLeft = daysLeft(d.date);
            return (
              <tr key={d.id} className={clsx(past && "text-slate-400")}>
                <td className="px-4 py-2 font-medium">{d.label}</td>
                {edit === d.id ? (
                  <>
                    <td className="px-2 py-1.5" colSpan={2}>
                      <div className="flex flex-wrap gap-1.5">
                        <Input type="date" className="h-8 w-40" value={draft.date ?? ""} onChange={(e) => setDraft({ ...draft, date: e.target.value })} aria-label="Tarih" />
                        <Input type="date" className="h-8 w-40" value={draft.date_end ?? ""} onChange={(e) => setDraft({ ...draft, date_end: e.target.value })} aria-label="Bitiş (isteğe bağlı)" title="Bitiş (dönemler için)" />
                        <Input className="h-8 w-28" placeholder="Saat" value={draft.time_text ?? ""} onChange={(e) => setDraft({ ...draft, time_text: e.target.value })} />
                        <Input className="h-8 w-56" placeholder="Not" value={draft.note ?? ""} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
                      </div>
                      {err && <div className="mt-1 text-xs text-red-600">{err}</div>}
                    </td>
                    <td className="whitespace-nowrap px-2 text-right">
                      <Button size="sm" onClick={() => save(d.id)} aria-label="Kaydet"><Check size={14} /></Button>{" "}
                      <Button size="sm" variant="ghost" onClick={() => setEdit(null)} aria-label="Vazgeç"><X size={14} /></Button>
                    </td>
                  </>
                ) : (
                  <>
                    <td className="whitespace-nowrap px-2 py-2">
                      {fmtDate(d.date)}{d.date_end ? ` – ${fmtDate(d.date_end)}` : ""}{d.time_text ? `, ${d.time_text}` : ""}
                      {d.note && <div className="text-xs text-slate-500">{d.note}</div>}
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-right">
                      <span className={clsx("rounded px-1.5 py-0.5 text-xs font-medium",
                        past ? "bg-slate-100 text-slate-500" : left !== null && left <= 14 ? "bg-red-50 text-red-700" : "bg-teal-50 text-teal-800")}>
                        {d.date_end && startLeft !== null && startLeft <= 0 && !past ? "devam ediyor" : daysLabel(d.date_end && startLeft !== null && startLeft > 0 ? startLeft : left)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-2 text-right">
                      <button title={d.updated_by ? `Son düzenleyen: ${nameOf(d.updated_by)}` : undefined} onClick={() => { setEdit(d.id); setDraft(d); }} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={`${d.label} düzenle`}>
                        <Pencil size={14} />
                      </button>
                    </td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
