"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Users, Table2, Eye } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Card, PageHeader, Spinner } from "@/components/ui";
import { DraftItem, DraftTable, MissingTableNote, NewDraftButton } from "@/components/drafts/DraftParts";
import { DRAFT_LIST_COLUMNS, isMissingTable, type Draft } from "@/lib/drafts";

export default function DraftsPage() {
  const sb = supabaseBrowser();
  const { me, profiles } = useApp();
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [view, setView] = useState<"uye" | "tumu">("uye");
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    const load = () => sb.from("report_drafts").select(DRAFT_LIST_COLUMNS).order("updated_at", { ascending: false })
      .then(({ data, error }) => { if (isMissingTable(error?.code)) setMissing(true); setDrafts((data as Draft[]) ?? []); });
    load();
    const ch = sb.channel(`drafts-list-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "report_drafts" }, () => load()).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb]);

  const visible = useMemo(() => (drafts ?? []).filter((d) => showArchived || !d.archived_at), [drafts, showArchived]);
  // Benim taslaklarım en üstte, sonra diğer üyeler (ada göre), en sonda sahibi silinmiş taslaklar
  const groups = useMemo(() => {
    const others = profiles.filter((p) => p.id !== me.id).sort((a, b) => (a.full_name || a.email).localeCompare(b.full_name || b.email, "tr"));
    const list = [{ id: me.id, name: "Benim taslaklarım", mine: true }, ...others.map((p) => ({ id: p.id, name: p.full_name || p.email, mine: false }))]
      .map((g) => ({ ...g, items: visible.filter((d) => d.owner_id === g.id) }));
    const orphans = visible.filter((d) => !d.owner_id);
    return { list, orphans };
  }, [profiles, me.id, visible]);

  return (
    <div>
      <PageHeader title="Rapor Taslakları" subtitle="Herkes kendi taslağını yazar, herkes okur; sadece sahibi ve admin düzenler." actions={!missing && <NewDraftButton />} />
      {missing && <MissingTableNote />}
      {!drafts ? <div className="flex justify-center p-10"><Spinner /></div> : !missing && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="Görünüm" className="inline-flex rounded-lg border border-line bg-surface p-1">
              {([["uye", "Üyeye göre", Users], ["tumu", "Tümü", Table2]] as const).map(([k, label, Icon]) => (
                <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} data-testid={`tab-${k}`}
                  className={clsx("inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm transition-colors duration-150 sm:min-h-9", view === k ? "bg-glow text-ink" : "text-ink-muted hover:text-ink")}>
                  <Icon size={15} /> {label}
                </button>
              ))}
            </div>
            {view === "uye" && (
              <label className="inline-flex min-h-11 items-center gap-2 text-sm text-ink-muted">
                <input type="checkbox" className="h-4 w-4" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Arşivlenenleri göster
              </label>
            )}
          </div>

          {view === "tumu" ? <DraftTable drafts={drafts} /> : drafts.length === 0 ? (
            <Card className="p-8 text-center" data-testid="drafts-empty">
              <p className="mb-3 text-sm text-ink-muted">Henüz taslak yok. İlk taslağını oluştur.</p>
              <NewDraftButton label="İlk taslağını oluştur" />
            </Card>
          ) : (
            <div className="grid gap-3 lg:grid-cols-2">
              {groups.list.map((g) => (
                <Card key={g.id} className={clsx("p-4", g.mine && "tech-corner border-ember/50", !g.items.length && !g.mine && "border-dashed bg-transparent shadow-none")} data-testid="member-group" data-member={g.id}>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <Link href={`/rapor-taslaklari/uye/${g.id}`} className="inline-flex min-h-11 items-center font-display font-semibold text-ink hover:text-accent sm:min-h-0">{g.name}</Link>
                    <span className="text-xs text-ink-muted">{g.items.length} taslak</span>
                  </div>
                  {g.items.length ? <ul className="-mx-2 divide-y divide-line">{g.items.map((d) => <DraftItem key={d.id} d={d} />)}</ul>
                    : g.mine ? <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink-muted"><span>Henüz taslak yok. İlk taslağını oluştur.</span><NewDraftButton label="İlk taslağını oluştur" variant="secondary" /></div>
                    : <p className="text-sm text-ink-muted">Henüz taslak yok</p>}
                </Card>
              ))}
              {groups.orphans.length > 0 && (
                <Card className="p-4" data-testid="member-group" data-member="silinmis">
                  <div className="mb-2 flex items-center justify-between"><span className="font-display font-semibold text-ink-muted">Silinmiş üye</span><span className="text-xs text-ink-muted"><Eye size={12} className="inline" /> admin yönetir</span></div>
                  <ul className="-mx-2 divide-y divide-line">{groups.orphans.map((d) => <DraftItem key={d.id} d={d} />)}</ul>
                </Card>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
