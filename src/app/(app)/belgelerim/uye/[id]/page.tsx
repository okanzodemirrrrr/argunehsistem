"use client";
import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Upload } from "lucide-react";
import { useApp } from "@/components/AppShell";
import { Button, Card, PageHeader, Spinner } from "@/components/ui";
import { DocList, UploadModal } from "@/components/documents/DocParts";
import { useDocuments } from "@/components/documents/useDocuments";

export default function MemberDocumentsPage() {
  const { id } = useParams<{ id: string }>();
  const { me, profiles, nameOf } = useApp();
  const { docs, missing, reload } = useDocuments(id);
  const [open, setOpen] = useState(false);
  const mine = id === me.id;
  const name = profiles.some((p) => p.id === id) ? nameOf(id) : "Silinmiş üye";
  return (
    <div className="min-w-0">
      <Link href="/belgelerim" className="mb-2 inline-flex min-h-11 items-center gap-1 text-sm text-ink-muted hover:text-ink sm:min-h-0"><ArrowLeft size={14} /> Belgelerim</Link>
      <PageHeader title={mine ? "Benim belgelerim" : `${name} — belgeler`} subtitle={docs ? `${docs.filter((d) => !d.archived_at).length} belge` : undefined}
        actions={mine && !missing && <Button onClick={() => setOpen(true)} className="min-h-11 sm:min-h-9"><Upload size={15} /> Belge yükle</Button>} />
      {missing && <p className="text-sm text-warn">Belge tabloları bulunamadı (007 SQL çalıştırılmamış).</p>}
      {!docs ? <div className="flex justify-center p-10"><Spinner /></div> : !missing && (docs.length === 0 ? (
        <Card className="p-8 text-center" data-testid="docs-empty">
          <p className="mb-3 text-sm text-ink-muted">Henüz belge yok.{mine ? " İlk belgeni yükle." : ""}</p>
          {mine && <Button onClick={() => setOpen(true)} className="min-h-11 sm:min-h-9"><Upload size={15} /> İlk belgeni yükle</Button>}
        </Card>
      ) : <DocList docs={docs} layout="table" showOwner={false} fixedOwner={id} onChanged={reload} />)}
      <UploadModal open={open} onClose={() => setOpen(false)} onUploaded={reload} />
    </div>
  );
}
