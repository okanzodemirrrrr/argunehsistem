"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, Pencil, Trash2, AlertTriangle } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, PageHeader, Spinner } from "@/components/ui";
import { ModelPreview } from "@/components/ModelPreview";
import { Attachments } from "@/components/Attachments";
import { ActivityFeed } from "@/components/ActivityFeed";
import { EquipmentForm } from "@/components/equipment/EquipmentForm";
import { RiskBadge, StatusBadge, fmtNum } from "@/components/equipment/badges";
import { SpecTable } from "@/components/equipment/SpecTable";
import type { Equipment, Task } from "@/lib/types";
import type { Spec } from "@/lib/specs";

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-ink-muted">{k}</dt>
      <dd className="text-right font-medium text-ink">{v}</dd>
    </div>
  );
}

export default function EquipmentDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const sb = supabaseBrowser();
  const { nameOf } = useApp();
  const [e, setE] = useState<Equipment | null | undefined>(undefined);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [specs, setSpecs] = useState<Spec[]>([]);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    // Ekipman ve teknik değerler birlikte gelir: "Düzenle" formu teknik değerler yüklenmeden açılmasın
    const [{ data }, t, sp] = await Promise.all([
      sb.from("equipment").select("*").eq("id", id).maybeSingle(),
      sb.from("tasks").select("*").eq("equipment_id", id).order("created_at"),
      sb.from("equipment_specs").select("*").eq("equipment_id", id).order("sort_order"),
    ]);
    setTasks((t.data as Task[]) ?? []);
    setSpecs((sp.data as Spec[]) ?? []);
    setE((data as Equipment) ?? null);
  }, [sb, id]);

  useEffect(() => {
    load();
    const ch = sb.channel("eq-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "equipment", filter: `id=eq.${id}` }, () => { if (!editing) load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "equipment_specs", filter: `equipment_id=eq.${id}` }, () => { if (!editing) load(); })
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, id, load, editing]);

  async function remove() {
    if (!e || !confirm(`"${e.name}" silinsin mi? Bu geri alınamaz.`)) return;
    const { data: att } = await sb.from("attachments").select("path").eq("entity_type", "equipment").eq("entity_id", e.id);
    if (att?.length) await sb.storage.from("attachments").remove(att.map((a) => a.path));
    await sb.from("attachments").delete().eq("entity_type", "equipment").eq("entity_id", e.id);
    if (e.model_path) await sb.storage.from("models").remove([e.model_path]);
    await sb.from("equipment").delete().eq("id", e.id);
    router.push("/ekipmanlar");
  }

  if (e === undefined) return <div className="flex justify-center p-10"><Spinner /></div>;
  if (e === null) return <div className="p-10 text-center text-ink-muted">Ekipman bulunamadı. <Link href="/ekipmanlar" className="text-accent underline">Listeye dön</Link></div>;

  if (editing)
    return (
      <div>
        <PageHeader title={`Düzenle: ${e.name}`} />
        <EquipmentForm initial={e} initialSpecs={specs} onSaved={() => { setEditing(false); load(); }} onCancel={() => setEditing(false)} />
      </div>
    );

  return (
    <div>
      <Link href="/ekipmanlar" className="mb-3 inline-flex items-center gap-1 text-sm text-ink-muted hover:text-ink"><ArrowLeft size={15} /> Ekipmanlar</Link>
      <PageHeader
        title={e.name}
        subtitle={[e.category, e.brand_model].filter(Boolean).join(" · ")}
        actions={
          <>
            <Button variant="secondary" onClick={() => setEditing(true)}><Pencil size={15} /> Düzenle</Button>
            <Button variant="ghost" onClick={remove} className="text-err hover:bg-err/10"><Trash2 size={15} /> Sil</Button>
          </>
        }
      />

      {e.risk_level !== "Yok" && (
        <div className={`mb-4 flex gap-2 rounded-lg border p-3 text-sm ${e.risk_level === "Riskli" ? "border-err/60 bg-err/10 text-err" : "border-warn/60 bg-warn/10 text-warn"}`}>
          <AlertTriangle size={18} className="shrink-0" />
          <div><span className="font-semibold">Hazır ürün riski: {e.risk_level}.</span> {e.risk_reason || "Gerekçe girilmemiş."}</div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card className="overflow-hidden">
            <ModelPreview path={e.model_path} format={e.model_format} className="h-80 rounded-none" />
            {e.model_path && <p className="px-3 py-1.5 text-xs text-ink-muted">Döndürmek için sürükleyin, yakınlaştırmak için kaydırın.</p>}
          </Card>

          <Card className="p-4">
            <div className="mb-2 flex flex-wrap gap-2"><StatusBadge s={e.status} /><RiskBadge level={e.risk_level} /></div>
            {e.purpose && <p className="text-sm text-ink">{e.purpose}</p>}
            {e.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-ink-muted">{e.notes}</p>}
          </Card>

          <Card className="p-4">
            <h3 className="mb-3 text-sm font-semibold text-ink">Karar kaydı <span className="font-normal text-ink-muted">(KTR 3.1)</span></h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <div className="text-xs font-medium text-ink-muted">Neden bunu seçtik?</div>
                <p className="mt-1 whitespace-pre-wrap text-sm">{e.decision_reason || <span className="text-ink-muted">Henüz yazılmadı</span>}</p>
              </div>
              <div>
                <div className="text-xs font-medium text-ink-muted">Alternatifler</div>
                <p className="mt-1 whitespace-pre-wrap text-sm">{e.decision_alternatives || <span className="text-ink-muted">Henüz yazılmadı</span>}</p>
              </div>
            </div>
          </Card>

          <Card className="p-4"><Attachments entityType="equipment" entityId={e.id} /></Card>

          <Card className="p-4">
            <h3 className="mb-1 text-sm font-semibold text-ink">Değişiklik geçmişi</h3>
            <ActivityFeed entityId={e.id} limit={20} />
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="mb-1 text-sm font-semibold text-ink">Bilgiler</h3>
            <dl className="divide-y divide-line">
              <Row k="Adet" v={e.quantity} />
              <Row k="Sorumlu" v={nameOf(e.responsible_id)} />
              <Row k="Fiyat" v={e.price !== null ? `${fmtNum(e.price)} ${e.currency ?? ""}` : "—"} />
              <Row k="Tedarik" v={e.supplier_url ? <a href={e.supplier_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">Bağlantı <ExternalLink size={12} /></a> : "—"} />
              <Row k="Son güncelleme" v={`${nameOf(e.updated_by)}, ${new Date(e.updated_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}`} />
            </dl>
          </Card>
          <Card className="p-4">
            <h3 className="mb-1 text-sm font-semibold text-ink">Teknik değerler</h3>
            <SpecTable specs={specs} />
          </Card>
          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-ink">Görevler</h3>
              <Link href={`/gorevler?ekipman=${e.id}`} className="text-xs text-accent hover:underline">Görev ekle</Link>
            </div>
            {tasks.length === 0 ? <p className="text-sm text-ink-muted">Bağlı görev yok.</p> : (
              <ul className="space-y-1 text-sm">{tasks.map((t) => <li key={t.id} className="flex justify-between gap-2"><span className={t.status === "Tamamlandı" ? "text-ink-muted line-through" : ""}>{t.title}</span><span className="text-xs text-ink-muted">{t.status}</span></li>)}</ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
