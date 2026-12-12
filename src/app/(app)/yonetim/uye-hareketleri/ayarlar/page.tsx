"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { formatDateTime } from "@/lib/activity";
import { Button, Card, ErrorText, Field, Input, PageHeader } from "@/components/ui";
import { ActivityTabs, MissingTables, isMissing } from "@/components/activity/parts";

type S = { activity_retention_days: number; activity_timeout_sec: number; activity_idle_sec: number; activity_heartbeat_sec: number; activity_mask_ip: boolean; activity_last_cleanup: string | null };
const COLS = "activity_retention_days,activity_timeout_sec,activity_idle_sec,activity_heartbeat_sec,activity_mask_ip,activity_last_cleanup";

export default function ActivitySettings() {
  const sb = supabaseBrowser();
  const [s, setS] = useState<S | null>(null);
  const [missing, setMissing] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    sb.from("app_settings").select(COLS).eq("id", 1).maybeSingle().then(({ data, error }) => {
      if (error?.code === "42703" || isMissing(error?.code)) return setMissing(true);
      setS(data as S);
    });
  }, [sb]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!s) return;
    setBusy(true); setErr(""); setMsg("");
    const { error } = await sb.from("app_settings").update({
      activity_retention_days: s.activity_retention_days, activity_timeout_sec: s.activity_timeout_sec, activity_idle_sec: s.activity_idle_sec,
      activity_heartbeat_sec: s.activity_heartbeat_sec, activity_mask_ip: s.activity_mask_ip,
    }).eq("id", 1);
    setBusy(false);
    if (error) return setErr(error.message.includes("app_settings_activity_ranges") ? "Değerlerden biri izin verilen aralığın dışında." : error.message);
    setMsg("Kaydedildi. Yeni sinyal aralığı üyelerin bir sonraki sayfa yüklemesinde geçerli olur.");
  }
  async function run(fn: "act_close_stale" | "act_cleanup") {
    setErr(""); setMsg("");
    const { data, error } = await sb.rpc(fn);
    if (error) return setErr(error.message);
    setMsg(fn === "act_cleanup" ? `Temizlik yapıldı: ${data} eski hareket silindi.` : `${data} bayat oturum kapatıldı.`);
    const { data: d } = await sb.from("app_settings").select(COLS).eq("id", 1).maybeSingle();
    if (d) setS(d as S);
  }
  const num = (k: keyof S, v: string) => s && setS({ ...s, [k]: Math.round(Number(v) || 0) });

  return (
    <div className="min-w-0">
      <PageHeader title="Üye Hareketleri" subtitle="Ayarlar" />
      <ActivityTabs />
      {missing ? <MissingTables /> : !s ? null : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card className="p-4">
            <form onSubmit={save} className="space-y-3" data-testid="activity-settings">
              <Field label="Ham hareketleri saklama süresi (gün)" hint="Günlük özetler süresiz saklanır. 7–3650">
                <Input type="number" min={7} max={3650} value={s.activity_retention_days} onChange={(e) => num("activity_retention_days", e.target.value)} className="h-11" name="retention" />
              </Field>
              <Field label="Zaman aşımı (saniye)" hint="Bu süre sinyal gelmezse oturum 'zaman aşımı' ile kapanır. Varsayılan 300 (5 dk)">
                <Input type="number" min={30} max={7200} value={s.activity_timeout_sec} onChange={(e) => num("activity_timeout_sec", e.target.value)} className="h-11" name="timeout" />
              </Field>
              <Field label="Etkileşim eşiği (saniye)" hint="Son etkileşimden bu kadar sonra süre sayılmaz. Varsayılan 120 (2 dk)">
                <Input type="number" min={5} max={3600} value={s.activity_idle_sec} onChange={(e) => num("activity_idle_sec", e.target.value)} className="h-11" name="idle" />
              </Field>
              <Field label="Sinyal aralığı (saniye)" hint="Varsayılan 30">
                <Input type="number" min={5} max={300} value={s.activity_heartbeat_sec} onChange={(e) => num("activity_heartbeat_sec", e.target.value)} className="h-11" name="heartbeat" />
              </Field>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={s.activity_mask_ip} onChange={(e) => setS({ ...s, activity_mask_ip: e.target.checked })} className="h-5 w-5 accent-accent" />
                IP adreslerini maskele (son iki hane gizli). Kapatılırsa tam IP sadece admin ekranında görünür.
              </label>
              <ErrorText>{err}</ErrorText>
              {msg && <p className="rounded-md bg-ok/10 px-3 py-2 text-sm text-ok" role="status">{msg}</p>}
              <Button type="submit" disabled={busy} className="min-h-11">Kaydet</Button>
            </form>
          </Card>
          <Card className="space-y-3 p-4 text-sm">
            <h2 className="font-semibold">Bakım</h2>
            <p className="text-ink-muted">Veritabanında pg_cron varsa bayat oturumlar her dakika, eski kayıtlar her gece 03:15&apos;te temizlenir. Yoksa bu bölüm her açıldığında aynı işlem yapılır (günde en fazla bir temizlik).</p>
            <p>Son temizlik: <b>{s.activity_last_cleanup ? formatDateTime(s.activity_last_cleanup) : "henüz yok"}</b></p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" className="min-h-11" onClick={() => run("act_close_stale")}>Bayat oturumları şimdi kapat</Button>
              <Button variant="secondary" className="min-h-11" onClick={() => run("act_cleanup")}>Temizliği şimdi çalıştır</Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
