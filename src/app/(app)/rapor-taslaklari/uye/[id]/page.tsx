"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Card, PageHeader, Spinner } from "@/components/ui";
import { DraftTable, MissingTableNote, NewDraftButton } from "@/components/drafts/DraftParts";
import { DRAFT_LIST_COLUMNS, isMissingTable, type Draft } from "@/lib/drafts";

export default function MemberDraftsPage() {
  const { id } = useParams<{ id: string }>();
  const sb = supabaseBrowser();
  const { me, profiles, nameOf } = useApp();
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [missing, setMissing] = useState(false);
  const mine = id === me.id;
  const known = profiles.some((p) => p.id === id);

  useEffect(() => {
    sb.from("report_drafts").select(DRAFT_LIST_COLUMNS).eq("owner_id", id).order("updated_at", { ascending: false })
      .then(({ data, error }) => { if (isMissingTable(error?.code)) setMissing(true); setDrafts((data as Draft[]) ?? []); });
  }, [sb, id]);

  return (
    <div>
      <Link href="/rapor-taslaklari" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-muted hover:text-ink sm:min-h-0"><ArrowLeft size={14} /> Rapor Taslakları</Link>
      <PageHeader title={mine ? "Benim taslaklarım" : `${known ? nameOf(id) : "Silinmiş üye"} — taslaklar`} subtitle={drafts ? `${drafts.filter((d) => !d.archived_at).length} taslak` : undefined} actions={mine && !missing && <NewDraftButton />} />
      {missing && <MissingTableNote />}
      {!drafts ? <div className="flex justify-center p-10"><Spinner /></div> : !missing && (drafts.length === 0 ? (
        <Card className="p-8 text-center" data-testid="drafts-empty">
          <p className="mb-3 text-sm text-ink-muted">Henüz taslak yok.{mine ? " İlk taslağını oluştur." : ""}</p>
          {mine && <NewDraftButton label="İlk taslağını oluştur" />}
        </Card>
      ) : <DraftTable drafts={drafts} fixedOwner={id} />)}
    </div>
  );
}
