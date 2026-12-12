"use client";
/**
 * Üye Hareketleri — tarayıcı tarafı.
 * Toplanan: sadece "son N dakikada etkileşim oldu mu" bayrağı, sekme görünürlüğü ve açılan sayfa/hedef kimliği.
 * Toplanmayan: tuş vuruşu, fare konumu, pano, ekran görüntüsü, form içeriği, konum.
 * Hiçbir çağrı sayfayı bozmaz: hatalar sessizce yutulur, bir sonraki sinyalde yeniden denenir.
 */
const KEY = "argun.act.session";
type Stored = { sid: string; token: string };

export function storeSession(s: Partial<Stored> | null) {
  try {
    if (s?.sid && s.token) localStorage.setItem(KEY, JSON.stringify({ sid: s.sid, token: s.token }));
    else if (!s) localStorage.removeItem(KEY);
  } catch { /* gizli mod vb. */ }
}
export function storedSession(): Stored | null {
  try { const v = localStorage.getItem(KEY); return v ? (JSON.parse(v) as Stored) : null; } catch { return null; }
}

async function post(url: string, body: unknown) {
  try {
    return await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true, credentials: "same-origin" });
  } catch { return null; }
}

/** Girişten hemen sonra: yeni site oturumu */
export async function startActivitySession() {
  const r = await post("/api/activity/session", { action: "start" });
  if (r?.ok) storeSession(await r.json().catch(() => null));
}

/** Çıkış düğmesi (oturum çerezi hâlâ geçerliyken çağrılmalı) veya oturum süresi doldu */
export async function endActivitySession(action: "end" | "expired") {
  const s = storedSession();
  if (s) await post("/api/activity/session", { action, sid: s.sid, token: s.token });
  storeSession(null);
}

/** Başarısız giriş (giriş sayfası) */
export function reportLoginFailed(email: string) {
  void post("/api/activity/login-failed", { email });
}

export function trackEvent(type: "sayfa_goruntuleme" | "sistem_ozeti_goruntulendi" | "quiz_tamamlandi", meta?: Record<string, number>) {
  void post("/api/activity/track", { type, route: location.pathname, meta });
}
/** Belge/taslak/rapor bölümü açıldı: başlık ve sahip sunucuda doğrulanır */
export function trackOpen(type: "belge" | "taslak" | "rapor_bolumu", id: string) {
  void post("/api/activity/track", { target: { type, id }, route: location.pathname });
}

export type TrackerSettings = { heartbeatSec: number; idleSec: number };

/** Heartbeat + etkileşim bayrağı + sekme kapanışı. Temizleme fonksiyonu döner. */
export function startTracker(settings: TrackerSettings, onExpired: () => void) {
  let lastInteraction = Date.now();
  let stopped = false;
  const mark = () => { lastInteraction = Date.now(); };
  const opts = { passive: true, capture: true } as const;
  const evs = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchstart"] as const;
  evs.forEach((e) => window.addEventListener(e, mark, opts));

  async function beat() {
    if (stopped || document.visibilityState !== "visible") return;
    const active = Date.now() - lastInteraction < settings.idleSec * 1000;
    const s = storedSession();
    const r = await post("/api/activity/heartbeat", { sid: s?.sid, active });
    if (!r) return;
    if (r.status === 401) { onExpired(); return; }
    if (r.ok) {
      const j = await r.json().catch(() => null);
      if (j?.sid) storeSession(j);
    }
  }
  const timer = window.setInterval(beat, settings.heartbeatSec * 1000);
  const first = window.setTimeout(beat, 1500);
  const onVis = () => { if (document.visibilityState === "visible") { mark(); void beat(); } };
  document.addEventListener("visibilitychange", onVis);
  // Sekme/pencere kapanırken: oturum hemen bitmez; 60 sn içinde başka sekmeden sinyal gelmezse "sekme kapandı"
  const onHide = (e: PageTransitionEvent) => {
    if (e.persisted) return;
    const s = storedSession();
    if (s) navigator.sendBeacon?.("/api/activity/session", new Blob([JSON.stringify({ action: "tab_closed", sid: s.sid, token: s.token })], { type: "application/json" }));
  };
  window.addEventListener("pagehide", onHide);

  return () => {
    stopped = true;
    evs.forEach((e) => window.removeEventListener(e, mark, opts));
    window.clearInterval(timer);
    window.clearTimeout(first);
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pagehide", onHide);
  };
}
