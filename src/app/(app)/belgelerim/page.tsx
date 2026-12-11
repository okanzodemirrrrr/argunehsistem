"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Upload, Link2, User, Users, Table2, Settings2 } from "lucide-react";
import { useApp } from "@/components/AppShell";
import { Button, Card, PageHeader, Spinner } from "@/components/ui";
import { DocIcon, DocList, LinkModal, QuotaLine, StorageSettingsModal, UploadModal } from "@/components/documents/DocParts";
import { useDocuments } from "@/components/documents/useDocuments";
import { formatSize } from "@/lib/doc-files";

export default function DocumentsPage() {
  const { me, profiles } = useApp();
  const { docs, missing, reload, tick } = useDocuments();
  const [tab, setTab] = useState<"mine" | "team">("mine");
  const [teamView, setTeamView] = useState<"uye" | "tumu">("uye");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isAdmin = me.role === "admin";

  const mine = useMemo(() => (docs ?? []).filter((d) => d.owner_id === me.id), [docs, me.id]);
  const groups = useMemo(() => {
    const live = (docs ?? []).filter((d) => !d.archived_at);
    const list = [...profiles].sort((a, b) => (a.id === me.id ? -1 : b.id === me.id ? 1 : (a.full_name || a.email).localeCompare(b.full_name || b.email, "tr")))
      .map((p) => ({ id: p.id as string | null, name: p.id === me.id ? `${p.full_name || p.email} (sen)` : p.full_name || p.email, items: live.filter((d) => d.owner_id === p.id) }));
    const orphans = live.filter((d) => !d.owner_id);
    return orphans.length ? [...list, { id: null, name: "Silinmiş üye", items: orphans }] : list;
  }, [docs, profiles, me.id]);

  const tabBtn = (active: boolean) => clsx("inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm transition-colors duration-150 sm:min-h-9", active ? "bg-glow text-ink" : "text-ink-muted hover:text-ink");
  const empty = (
    <Card className="p-8 text-center" data-testid="docs-empty">
      <p className="mb-3 text-sm text-ink-muted">Henüz belge yok. İlk belgeni yükle.</p>
      <Button onClick={() => setUploadOpen(true)} className="min-h-11 sm:min-h-9"><Upload size={15} /> İlk belgeni yükle</Button>
    </Card>
  );

  return (
    <div className="min-w-0">
      <PageHeader title="Belgelerim" subtitle="Kişisel kaynakların: makale, veri sayfası, şartname, not, görsel, tablo. Ekip görebilir ve indirebilir."
        actions={!missing && (
          <div className="flex flex-wrap gap-2">
            {isAdmin && <Button variant="ghost" onClick={() => setSettingsOpen(true)} className="min-h-11 sm:min-h-9" data-testid="storage-settings"><Settings2 size={15} /> Depolama ayarları</Button>}
            <Button variant="secondary" onClick={() => setLinkOpen(true)} className="min-h-11 sm:min-h-9" data-testid="add-link"><Link2 size={15} /> Link ekle</Button>
            <Button onClick={() => setUploadOpen(true)} className="min-h-11 sm:min-h-9" data-testid="upload-open"><Upload size={15} /> Belge yükle</Button>
          </div>
        )} />
      {missing && <div className="rounded-md bg-warn/10 px-3 py-2 text-sm text-warn ring-1 ring-warn/35" data-testid="docs-missing">Belge tabloları bulunamadı. Supabase SQL Editor&apos;de <code>supabase/migrations/007_member_documents.sql</code> dosyasını çalıştırın.</div>}
      {!docs ? <div className="flex justify-center p-10"><Spinner /></div> : !missing && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div role="tablist" aria-label="Belgeler" className="inline-flex rounded-lg border border-line bg-surface p-1">
              <button role="tab" aria-selected={tab === "mine"} className={tabBtn(tab === "mine")} onClick={() => setTab("mine")} data-testid="tab-mine"><User size={15} /> Benim belgelerim</button>
              <button role="tab" aria-selected={tab === "team"} className={tabBtn(tab === "team")} onClick={() => setTab("team")} data-testid="tab-team"><Users size={15} /> Ekip belgeleri</button>
            </div>
            <QuotaLine refreshKey={tick} />
          </div>

          {tab === "mine" ? (mine.length === 0 ? empty : <DocList docs={mine} layout="cards" showOwner={false} onChanged={reload} />) : (
            <>
              <div className="mb-3 inline-flex rounded-lg border border-line bg-surface p-1" role="tablist" aria-label="Ekip görünümü">
                <button role="tab" aria-selected={teamView === "uye"} className={tabBtn(teamView === "uye")} onClick={() => setTeamView("uye")} data-testid="view-uye"><Users size={15} /> Üyeye göre</button>
                <button role="tab" aria-selected={teamView === "tumu"} className={tabBtn(teamView === "tumu")} onClick={() => setTeamView("tumu")} data-testid="view-tumu"><Table2 size={15} /> Tümü</button>
              </div>
              {teamView === "tumu" ? (docs.length ? <DocList docs={docs} layout="table" showOwner onChanged={reload} /> : empty) : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {groups.map((g) => (
                    <Card key={g.id ?? "silinmis"} className={clsx("min-w-0 p-4", !g.items.length && "border-dashed bg-transparent shadow-none")} data-testid="doc-group" data-member={g.id ?? "silinmis"}>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        {g.id ? <Link href={`/belgelerim/uye/${g.id}`} className="inline-flex min-h-11 items-center font-display font-semibold text-ink hover:text-accent sm:min-h-0">{g.name}</Link>
                          : <span className="font-display font-semibold text-ink-muted">{g.name}</span>}
                        <span className="text-xs text-ink-muted">{g.items.length} belge</span>
                      </div>
                      {g.items.length ? (
                        <ul className="-mx-2 divide-y divide-line">
                          {g.items.slice(0, 6).map((d) => (
                            <li key={d.id}>
                              <Link href={`/belgelerim/${d.id}`} className="flex min-h-11 items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-surface-2" data-testid="group-doc">
                                <DocIcon d={d} size={14} />
                                <span className="min-w-0 flex-1 truncate text-sm text-ink">{d.title}</span>
                                <span className="shrink-0 text-xs text-ink-muted">{d.kind === "link" ? "Link" : formatSize(d.size_bytes)}</span>
                              </Link>
                            </li>
                          ))}
                          {g.items.length > 6 && g.id && <li><Link href={`/belgelerim/uye/${g.id}`} className="flex min-h-11 items-center px-2 text-xs text-accent hover:underline">+{g.items.length - 6} belge daha</Link></li>}
                        </ul>
                      ) : <p className="text-sm text-ink-muted">Henüz belge yok</p>}
                    </Card>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
      <UploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} onUploaded={reload} />
      <LinkModal open={linkOpen} onClose={() => setLinkOpen(false)} onSaved={() => { setLinkOpen(false); reload(); }} />
      {isAdmin && <StorageSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} onSaved={reload} />}
    </div>
  );
}
