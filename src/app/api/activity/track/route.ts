import { NextResponse } from "next/server";
import { getMember, unauthorized } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isPrefetch, readJson, recordRead } from "@/lib/activity-server";
import { UUID } from "@/lib/documents-server";

const SIMPLE = new Set(["sayfa_goruntuleme", "sistem_ozeti_goruntulendi", "quiz_tamamlandi"]);
const cleanRoute = (r: unknown) => (typeof r === "string" && r.startsWith("/") ? r.split(/[?#]/)[0].slice(0, 200) : null);

/**
 * Sayfa görüntüleme ve açma olayları. Kimlik her zaman oturum çerezinden alınır (gövdedeki kullanıcı yok sayılır).
 * Açma olaylarında hedefin başlığı ve sahibi sunucuda, kullanıcının kendi yetkisiyle okunur (göremediği hedef kaydedilmez).
 */
export async function POST(req: Request) {
  if (isPrefetch(req)) return new NextResponse(null, { status: 204 });
  const me = await getMember();
  if (!me) return unauthorized();
  const b = await readJson(req);
  if (!b) return NextResponse.json({ error: "Geçersiz istek" }, { status: 400 });
  const route = cleanRoute(b.route);
  const target = b.target as { type?: string; id?: string } | undefined;

  if (target && typeof target.id === "string" && UUID.test(target.id)) {
    const sb = await supabaseServer();
    if (target.type === "belge") {
      const { data } = await sb.from("member_documents").select("title,owner_id").eq("id", target.id).maybeSingle();
      if (!data) return NextResponse.json({ error: "Bulunamadı" }, { status: 404 });
      return NextResponse.json({ result: await recordRead(me.userId, "belge", target.id, data.owner_id, data.title, false, route ?? undefined) });
    }
    if (target.type === "taslak") {
      const { data } = await sb.from("report_drafts").select("title,owner_id").eq("id", target.id).maybeSingle();
      if (!data) return NextResponse.json({ error: "Bulunamadı" }, { status: 404 });
      return NextResponse.json({ result: await recordRead(me.userId, "taslak", target.id, data.owner_id, data.title, false, route ?? undefined) });
    }
    if (target.type === "rapor_bolumu") {
      const { data } = await sb.from("report_sections").select("number,title").eq("id", target.id).maybeSingle();
      if (!data) return NextResponse.json({ error: "Bulunamadı" }, { status: 404 });
      return NextResponse.json({ result: await recordRead(me.userId, "rapor_bolumu", target.id, null, `${data.number} ${data.title}`, false, route ?? undefined) });
    }
    return NextResponse.json({ error: "Bilinmeyen hedef" }, { status: 400 });
  }

  const type = String(b.type ?? "");
  if (!SIMPLE.has(type)) return NextResponse.json({ error: "Bilinmeyen olay" }, { status: 400 });
  const m = (b.meta ?? {}) as Record<string, unknown>;
  const meta = type === "quiz_tamamlandi" ? { puan: Math.max(0, Math.min(999, Number(m.puan) || 0)), toplam: Math.max(0, Math.min(999, Number(m.toplam) || 0)) } : {};
  await supabaseAdmin().rpc("act_track", { p_user: me.userId, p_type: type, p_route: route, p_meta: meta });
  return new NextResponse(null, { status: 204 });
}
