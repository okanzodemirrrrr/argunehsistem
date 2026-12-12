import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { readJson, startSession, tokenHash } from "@/lib/activity-server";
import { UUID } from "@/lib/documents-server";

const END: Record<string, string> = { end: "çıkış yaptı", tab_closed: "sekme kapandı", expired: "oturum süresi doldu" };

/**
 * Site oturumu: start (girişten hemen sonra), end (Çıkış düğmesi), tab_closed (sendBeacon), expired (JWT düştü).
 * Proxy'de açık uçtur: start oturum ister; bitiş bildirimleri ya oturumun sahibi ya da oturuma verilen gizli anahtarla doğrulanır
 * (oturum süresi dolduğunda çerez geçersiz olduğu için). Kimse başkasının oturumunu açamaz veya kapatamaz.
 */
export async function POST(req: Request) {
  const b = await readJson(req);
  if (!b) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const me = await getMember();
  if (b.action === "start") {
    if (!me) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
    try {
      return NextResponse.json(await startSession(req, me.userId, b.resumed === true));
    } catch {
      return NextResponse.json({ error: "Oturum kaydı açılamadı" }, { status: 500 });
    }
  }
  const reason = END[String(b.action)];
  const sid = typeof b.sid === "string" && UUID.test(b.sid) ? b.sid : null;
  if (!reason || !sid) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const token = typeof b.token === "string" && /^[0-9a-f]{48}$/.test(b.token) ? b.token : null;
  if (!me && !token) return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
  const { data } = await supabaseAdmin().rpc("act_session_end", { p_session: sid, p_user: me?.userId ?? null, p_token_hash: token ? tokenHash(token) : null, p_reason: reason });
  return NextResponse.json({ ok: data === true });
}
