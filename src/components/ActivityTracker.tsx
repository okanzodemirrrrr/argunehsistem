"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { endActivitySession, startTracker, trackEvent } from "@/lib/activity-client";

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
