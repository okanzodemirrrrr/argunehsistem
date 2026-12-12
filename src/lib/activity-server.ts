import "server-only";
import { createHash, randomBytes } from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { browserFromUA, deviceFromUA, maskIp } from "@/lib/activity";

export const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");
export const newToken = () => randomBytes(24).toString("hex");

export function clientIp(req: Request): string | null {
  const xf = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xf || req.headers.get("x-real-ip") || null;
}

/** Next.js/tarayıcı ön yüklemeleri (prefetch) olay sayılmaz */
export const isPrefetch = (req: Request) =>
  /prefetch/i.test(req.headers.get("purpose") ?? "") || /prefetch/i.test(req.headers.get("sec-purpose") ?? "") || req.headers.get("next-router-prefetch") === "1";

/** Yeni site oturumu açar; tarayıcıya oturum id'si ve kapanış bildirimi için gizli anahtar döner */
export async function startSession(req: Request, userId: string, resumed: boolean) {
  const ua = req.headers.get("user-agent") ?? "";
  const ip = clientIp(req);
  const token = newToken();
  const { data, error } = await supabaseAdmin().rpc("act_session_start", {
    p_user: userId, p_device: deviceFromUA(ua), p_browser: browserFromUA(ua), p_ip_full: ip, p_ip_masked: maskIp(ip), p_token_hash: tokenHash(token), p_resumed: resumed,
  });
  if (error) throw new Error(error.message);
  return { sid: data as string, token };
}

/** Okuma/indirme kaydı (sunucu tarafında; hata sayfayı bozmasın diye yutulur) */
export async function recordRead(userId: string, targetType: "belge" | "taslak" | "rapor_bolumu", targetId: string, ownerId: string | null, title: string | null, download: boolean, route?: string) {
  const { data } = await supabaseAdmin().rpc("act_read", {
    p_user: userId, p_target_type: targetType, p_target: targetId, p_owner: ownerId, p_title: title, p_download: download, p_route: route ?? null,
  });
  return data as string | null;
}

export async function logEvent(userId: string | null, type: string, opts: { targetType?: string; targetId?: string; ownerId?: string | null; title?: string | null; route?: string; meta?: Record<string, unknown> } = {}) {
  await supabaseAdmin().rpc("act_log", {
    p_user: userId, p_type: type, p_target_type: opts.targetType ?? null, p_target_id: opts.targetId ?? null, p_owner: opts.ownerId ?? null,
    p_title: opts.title ?? null, p_route: opts.route ?? null, p_meta: opts.meta ?? {}, p_merge_sec: 0, p_session: null,
  });
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try { const t = await req.text(); return t ? JSON.parse(t) : {}; } catch { return null; }
}
