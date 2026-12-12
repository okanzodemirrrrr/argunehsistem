import { NextResponse } from "next/server";
import { getMember, unauthorized } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { readJson, startSession } from "@/lib/activity-server";
import { UUID } from "@/lib/documents-server";

/**
 * Görünür sekmeden periyodik sinyal. `active` sadece "son N dk içinde etkileşim oldu mu" bayrağıdır (içerik yok).
 * Oran sınırı veritabanında: aynı oturum 3 sn'den sık sinyal gönderirse 429. Oturum yoksa/bitmişse yenisi açılır.
 */
export async function POST(req: Request) {
  const me = await getMember();
  if (!me) return unauthorized();
  const b = await readJson(req);
  const sid = typeof b?.sid === "string" && UUID.test(b.sid) ? b.sid : null;
  const active = b?.active === true;
  const admin = supabaseAdmin();
  await admin.rpc("act_close_stale");
  if (sid) {
    const { data } = await admin.rpc("act_heartbeat", { p_user: me.userId, p_session: sid, p_active: active });
    if (data === "ok") return NextResponse.json({ ok: true });
    if (data === "sinir") return NextResponse.json({ error: "Çok sık" }, { status: 429 });
  }
  // Oturum kaydı yok (kayıtlı oturumla dönen kullanıcı) veya zaman aşımıyla kapanmış: yenisini aç
  try {
    const s = await startSession(req, me.userId, true);
    await admin.rpc("act_heartbeat", { p_user: me.userId, p_session: s.sid, p_active: active });
    return NextResponse.json({ ok: true, ...s });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
