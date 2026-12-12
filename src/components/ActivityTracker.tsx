"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { endActivitySession, startTracker, trackEvent } from "@/lib/activity-client";
import { Button } from "./ui";

/** AppShell içinde, üye bilgisi yüklendikten sonra çalışır */
export function ActivityTracker() {
  const pathname = usePathname();
  const last = useRef<string | null>(null);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      const { data } = await supabaseBrowser().from("app_settings").select("activity_heartbeat_sec,activity_idle_sec").eq("id", 1).maybeSingle();
      if (cancelled) return;
      const s = data as { activity_heartbeat_sec?: number; activity_idle_sec?: number } | null;
      stop = startTracker(
        { heartbeatSec: s?.activity_heartbeat_sec ?? 30, idleSec: s?.activity_idle_sec ?? 120 },
        () => { void endActivitySession("expired"); }
      );
    })();
    return () => { cancelled = true; stop?.(); };
  }, []);

  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    trackEvent("sayfa_goruntuleme");
  }, [pathname]);

  return null;
}

/** İlk girişte bir kez gösterilen bilgilendirme */
export function PrivacyNotice() {
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/activity/ack").then((r) => (r.ok ? r.json() : null)).then((j) => j && !j.ack && setShow(true)).catch(() => {});
  }, []);
  if (!show) return null;
  async function ok() {
    setBusy(true);
    await fetch("/api/activity/ack", { method: "POST" }).catch(() => {});
    setShow(false);
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-canvas/80 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="privacy-title" data-testid="privacy-notice">
      <div className="w-full max-w-lg rounded-xl border border-line-strong bg-surface p-5 shadow-2xl shadow-black/60">
        <h2 id="privacy-title" className="flex items-center gap-2 font-semibold text-ink"><ShieldCheck size={18} className="text-accent" /> Site içi hareket kaydı</h2>
        <div className="mt-3 space-y-2 text-sm text-ink-muted">
          <p>Takım çalışmasını takip edebilmek için bu sitede yaptığınız işlemler kaydedilir ve <b className="text-ink">sadece takım kaptanı (admin)</b> tarafından görülebilir:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>giriş/çıkış zamanları ve sitede aktif geçirilen süre,</li>
            <li>görüntülenen sayfalar, açılan/indirilen belge ve taslaklar,</li>
            <li>oluşturma, düzenleme, silme ve yorumlar,</li>
            <li>cihaz türü ve tarayıcı; IP adresi sadece giriş/çıkışta (maskeli gösterilir).</li>
          </ul>
          <p><b className="text-ink">Kaydedilmez:</b> tuş vuruşları, fare hareketleri, pano, ekran görüntüsü, form içerikleri ve konum.</p>
          <p>Ham kayıtlar ayarlardaki süre (varsayılan 180 gün) sonunda silinir; günlük özetler kalır.</p>
        </div>
        <div className="mt-4 flex justify-end">
          <Button onClick={ok} disabled={busy} className="min-h-11">Anladım</Button>
        </div>
      </div>
    </div>
  );
}
