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
import { RiskBadge, StatusBadge, fmtFreq, fmtNum } from "@/components/equipment/badges";
import type { Equipment, Task } from "@/lib/types";

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-slate-500">{k}</dt>
      <dd className="text-right font-medium text-slate-800">{v}</dd>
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
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    const { data } = await sb.from("equipment").select("*").eq("id", id).maybeSingle();
    setE((data as Equipment) ?? null);
    const t = await sb.from("tasks").select("*").eq("equipment_id", id).order("created_at");
    setTasks((t.data as Task[]) ?? []);
  }, [sb, id]);

  useEffect(() => {
    load();
    const ch = sb.channel("eq-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "equipment", filter: `id=eq.${id}` }, () => { if (!editing) load(); })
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
  if (e === null) return <div className="p-10 text-center text-slate-500">Ekipman bulunamadı. <Link href="/ekipmanlar" className="text-teal-700 underline">Listeye dön</Link></div>;

  if (editing)
    return (
      <div>
        <PageHeader title={`Düzenle: ${e.name}`} />
        <EquipmentForm initial={e} onSaved={() => { setEditing(false); load(); }} onCancel={() => setEditing(false)} />
      </div>
    );

  return (
    <div>
      <Link href="/ekipmanlar" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft size={15} /> Ekipmanlar</Link>
      <PageHeader
        title={e.name}
        subtitle={[e.category, e.brand_model].filter(Boolean).join(" · ")}
        actions={
          <>
            <Button variant="secondary" onClick={() => setEditing(true)}><Pencil size={15} /> Düzenle</Button>
            <Button variant="ghost" onClick={remove} className="text-red-600 hover:bg-red-50"><Trash2 size={15} /> Sil</Button>
          </>
        }
      />

      {e.risk_level !== "Yok" && (
        <div className={`mb-4 flex gap-2 rounded-lg border p-3 text-sm ${e.risk_level === "Riskli" ? "border-red-300 bg-red-50 text-red-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}>
          <AlertTriangle size={18} className="shrink-0" />
          <div><span className="font-semibold">Hazır ürün riski: {e.risk_level}.</span> {e.risk_reason || "Gerekçe girilmemiş."}</div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card className="overflow-hidden">
            <ModelPreview path={e.model_path} format={e.model_format} className="h-80 rounded-none" />
            {e.model_path && <p className="px-3 py-1.5 text-xs text-slate-500">Döndürmek için sürükleyin, yakınlaştırmak için kaydırın.</p>}
          </Card>

          <Card className="p-4">
            <div className="mb-2 flex flex-wrap gap-2"><StatusBadge s={e.status} /><RiskBadge level={e.risk_level} /></div>
            {e.purpose && <p className="text-sm text-slate-700">{e.purpose}</p>}
            {e.notes && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">{e.notes}</p>}
          </Card>

          <Card className="p-4">
            <h3 className="mb-3 text-sm font-semibold text-slate-700">Karar kaydı <span className="font-normal text-slate-500">(KTR 3.1)</span></h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <div className="text-xs font-medium text-slate-500">Neden bunu seçtik?</div>
                <p className="mt-1 whitespace-pre-wrap text-sm">{e.decision_reason || <span className="text-slate-400">Henüz yazılmadı</span>}</p>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500">Alternatifler</div>
                <p className="mt-1 whitespace-pre-wrap text-sm">{e.decision_alternatives || <span className="text-slate-400">Henüz yazılmadı</span>}</p>
              </div>
            </div>
          </Card>

          <Card className="p-4"><Attachments entityType="equipment" entityId={e.id} /></Card>

          <Card className="p-4">
            <h3 className="mb-1 text-sm font-semibold text-slate-700">Değişiklik geçmişi</h3>
            <ActivityFeed entityId={e.id} limit={20} />
          </Card>
        </div>

        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="mb-1 text-sm font-semibold text-slate-700">Bilgiler</h3>
            <dl className="divide-y divide-slate-100">
              <Row k="Adet" v={e.quantity} />
              <Row k="Sorumlu" v={nameOf(e.responsible_id)} />
              <Row k="Fiyat" v={e.price !== null ? `${fmtNum(e.price)} ${e.currency ?? ""}` : "—"} />
              <Row k="Tedarik" v={e.supplier_url ? <a href={e.supplier_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-teal-700 hover:underline">Bağlantı <ExternalLink size={12} /></a> : "—"} />
              <Row k="Son güncelleme" v={`${nameOf(e.updated_by)}, ${new Date(e.updated_at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })}`} />
            </dl>
          </Card>
          <Card className="p-4">
            <h3 className="mb-1 text-sm font-semibold text-slate-700">Teknik değerler</h3>
            <dl className="divide-y divide-slate-100">
              <Row k="Frekans aralığı" v={fmtFreq(e.freq_min_mhz, e.freq_max_mhz)} />
              <Row k="Anlık bant genişliği" v={fmtNum(e.instant_bw_mhz, "MHz")} />
              <Row k="Kanal sayısı" v={fmtNum(e.channel_count)} />
              <Row k="Çıkış gücü" v={`${fmtNum(e.output_power_w, "W")} / ${fmtNum(e.output_power_dbm, "dBm")}`} />
              <Row k="Anten kazancı" v={fmtNum(e.antenna_gain_dbi, "dBi")} />
              <Row k="Boyut" v={e.size_mm ? `${e.size_mm} mm` : "—"} />
              <Row k="Ağırlık" v={fmtNum(e.weight_kg, "kg")} />
              <Row k="Güç çekimi" v={`${fmtNum(e.power_draw_w, "W")}${e.power_type ? " " + e.power_type : ""}`} />
            </dl>
          </Card>
          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-700">Görevler</h3>
              <Link href={`/gorevler?ekipman=${e.id}`} className="text-xs text-teal-700 hover:underline">Görev ekle</Link>
            </div>
            {tasks.length === 0 ? <p className="text-sm text-slate-500">Bağlı görev yok.</p> : (
              <ul className="space-y-1 text-sm">{tasks.map((t) => <li key={t.id} className="flex justify-between gap-2"><span className={t.status === "Tamamlandı" ? "text-slate-400 line-through" : ""}>{t.title}</span><span className="text-xs text-slate-400">{t.status}</span></li>)}</ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
