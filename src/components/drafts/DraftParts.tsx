"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { formatDistanceToNow } from "date-fns";
import { tr } from "date-fns/locale";
import { Plus, Search, Archive } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Badge, Button, Empty, Input, Select } from "@/components/ui";
import { DRAFT_STATUSES, DRAFT_TARGETS, STATUS_STYLE, TARGET_STYLE, htmlToText, type Draft, type DraftStatus, type DraftTarget } from "@/lib/drafts";

export const TargetBadge = ({ t }: { t: DraftTarget }) => <Badge className={TARGET_STYLE[t]}>{t}</Badge>;
export const StatusBadge = ({ s }: { s: DraftStatus }) => <Badge className={STATUS_STYLE[s]}>{s}</Badge>;

export const ago = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true, locale: tr });

export function NewDraftButton({ label = "Yeni taslak", variant = "primary" as "primary" | "secondary" }) {
  const sb = supabaseBrowser();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function create() {
    setBusy(true); setErr("");
    const { data, error } = await sb.from("report_drafts").insert({ title: "Adsız taslak" }).select("id").single();
    setBusy(false);
    if (error) return setErr(error.message);
    router.push(`/rapor-taslaklari/${data.id}`);
  }
  return (
    <span className="inline-flex flex-col items-end">
      <Button variant={variant} onClick={create} disabled={busy} className="min-h-11" data-testid="new-draft"><Plus size={15} /> {label}</Button>
      {err && <span className="mt-1 text-xs text-err">{err}</span>}
    </span>
  );
}

/** Bir taslağın kompakt satırı (üyeye göre görünümde ve üye sayfasında) */
export function DraftItem({ d }: { d: Draft }) {
  return (
    <li data-testid="draft-item">
      <Link href={`/rapor-taslaklari/${d.id}`} className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2 py-2 hover:bg-surface-2">
        <span className="min-w-0 flex-1 truncate font-medium text-ink">{d.title || "Adsız taslak"}</span>
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
          <TargetBadge t={d.report_target} />
          <StatusBadge s={d.status} />
          {d.archived_at && <Badge><Archive size={11} /> Arşiv</Badge>}
          <span className="tabular-nums">{d.word_count} kelime</span>
          <span>· {ago(d.updated_at)}</span>
        </span>
      </Link>
    </li>
  );
}

type Sort = "updated" | "title" | "words";

/** "Tümü" görünümü: arama + filtreler + sıralama; masaüstünde tablo, mobilde kart */
export function DraftTable({ drafts, fixedOwner }: { drafts: Draft[]; fixedOwner?: string }) {
  const { profiles, nameOf } = useApp();
  const [q, setQ] = useState("");
  const [owner, setOwner] = useState(fixedOwner ?? "");
  const [target, setTarget] = useState("");
  const [status, setStatus] = useState("");
  const [archived, setArchived] = useState(false);
  const [sort, setSort] = useState<Sort>("updated");

  const texts = useMemo(() => new Map(drafts.map((d) => [d.id, htmlToText(d.content_html).toLocaleLowerCase("tr")])), [drafts]);
  const rows = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("tr");
    return drafts
      .filter((d) => (archived ? true : !d.archived_at))
      .filter((d) => !owner || (owner === "_silinmis" ? !d.owner_id : d.owner_id === owner))
      .filter((d) => !target || d.report_target === target)
      .filter((d) => !status || d.status === status)
      .filter((d) => !needle || d.title.toLocaleLowerCase("tr").includes(needle) || (texts.get(d.id) ?? "").includes(needle))
      .sort((a, b) => sort === "title" ? a.title.localeCompare(b.title, "tr") : sort === "words" ? b.word_count - a.word_count : b.updated_at.localeCompare(a.updated_at));
  }, [drafts, q, owner, target, status, archived, sort, texts]);

  return (
    <div data-testid="draft-table">
      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_repeat(4,minmax(0,170px))]">
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
          <Input className="h-11 pl-8 sm:h-9" placeholder="Başlık veya içerikte ara…" aria-label="Taslaklarda ara" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {!fixedOwner && (
          <Select className="h-11 sm:h-9" aria-label="Üye filtresi" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="">Tüm üyeler</option>
            {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.email}</option>)}
            <option value="_silinmis">Silinmiş üye</option>
          </Select>
        )}
        <Select className="h-11 sm:h-9" aria-label="Hedef rapor filtresi" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Tüm hedefler</option>{DRAFT_TARGETS.map((t) => <option key={t}>{t}</option>)}
        </Select>
        <Select className="h-11 sm:h-9" aria-label="Durum filtresi" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tüm durumlar</option>{DRAFT_STATUSES.map((t) => <option key={t}>{t}</option>)}
        </Select>
        <Select className="h-11 sm:h-9" aria-label="Sıralama" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="updated">Son güncelleme</option><option value="title">Başlık</option><option value="words">Kelime sayısı</option>
        </Select>
      </div>
      <label className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-ink-muted sm:min-h-0">
        <input type="checkbox" className="h-4 w-4" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Arşivlenenleri göster
      </label>

      {rows.length === 0 ? <Empty>Bu filtrelere uyan taslak yok.</Empty> : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-line md:block">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-left text-xs text-ink-muted">
                <tr><th className="px-3 py-2 font-medium">Başlık</th><th className="px-3 py-2 font-medium">Sahip</th><th className="px-3 py-2 font-medium">Hedef</th><th className="px-3 py-2 font-medium">Durum</th><th className="px-3 py-2 text-right font-medium">Kelime</th><th className="px-3 py-2 font-medium">Güncelleme</th></tr>
              </thead>
              <tbody className="divide-y divide-line bg-surface">
                {rows.map((d) => (
                  <tr key={d.id} data-testid="draft-row">
                    <td className="max-w-80 px-3 py-2"><Link href={`/rapor-taslaklari/${d.id}`} className="font-medium text-ink hover:text-accent hover:underline">{d.title || "Adsız taslak"}</Link>{d.section_ref && <div className="truncate text-xs text-ink-muted">{d.section_ref}</div>}{d.archived_at && <Badge className="mt-1 bg-surface-2 text-ink-muted ring-line-strong"><Archive size={11} /> Arşiv</Badge>}</td>
                    <td className="px-3 py-2">{d.owner_id ? <Link href={`/rapor-taslaklari/uye/${d.owner_id}`} className="text-ink-muted hover:text-accent hover:underline">{nameOf(d.owner_id)}</Link> : <span className="text-ink-muted">Silinmiş üye</span>}</td>
                    <td className="px-3 py-2"><TargetBadge t={d.report_target} /></td>
                    <td className="px-3 py-2"><StatusBadge s={d.status} /></td>
                    <td className="px-3 py-2 text-right tabular-nums text-ink-muted">{d.word_count}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-ink-muted">{ago(d.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {rows.map((d) => (
              <li key={d.id} className="rounded-xl border border-line bg-surface p-3" data-testid="draft-card">
                <Link href={`/rapor-taslaklari/${d.id}`} className="block min-h-11 font-medium text-ink">{d.title || "Adsız taslak"}</Link>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                  <TargetBadge t={d.report_target} /><StatusBadge s={d.status} />
                  <span>{d.word_count} kelime · {ago(d.updated_at)}</span>
                </div>
                <div className="mt-1 text-xs">{d.owner_id ? <Link href={`/rapor-taslaklari/uye/${d.owner_id}`} className="inline-flex min-h-11 items-center text-ink-muted hover:text-accent">{nameOf(d.owner_id)}</Link> : <span className="text-ink-muted">Silinmiş üye</span>}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function MissingTableNote() {
  return (
    <div className="rounded-md bg-warn/10 px-3 py-2 text-sm text-warn ring-1 ring-warn/35" data-testid="drafts-missing">
      Taslak tabloları bulunamadı. Supabase SQL Editor&apos;de <code>supabase/RUN_v2_hepsi.sql</code> (veya <code>migrations/006_report_drafts.sql</code>) dosyasını çalıştırın.
    </div>
  );
}

export function BoxTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h2 className={clsx("font-semibold", className)}>{children}</h2>;
}
