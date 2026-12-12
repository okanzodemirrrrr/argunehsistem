import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { maskIp } from "@/lib/activity";
import { clientIp, logEvent, readJson } from "@/lib/activity-server";

/**
 * Başarısız giriş denemesi (giriş sayfası çağırır; oturum olmadığı için proxy'de açık uç).
 * E-posta bir üyeyle eşleşirse o üye adına kaydedilir; eşleşmezse yazılan e-posta saklanmaz.
 * Oran sınırı: aynı (maskeli) IP'den 10 dakikada en fazla 20 kayıt.
 */
export async function POST(req: Request) {
  const b = await readJson(req);
  const email = String(b?.email ?? "").trim().toLowerCase().slice(0, 254);
  const ipMasked = maskIp(clientIp(req)) ?? "bilinmiyor";
  const admin = supabaseAdmin();
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { count } = await admin.from("member_events").select("id", { count: "exact", head: true })
    .eq("event_type", "giris_basarisiz").gte("created_at", since).eq("metadata->>ip_masked", ipMasked);
  if ((count ?? 0) >= 20) return NextResponse.json({ ok: false }, { status: 429 });
  const { data: p } = email ? await admin.from("profiles").select("id").eq("email", email).maybeSingle() : { data: null };
  await logEvent(p?.id ?? null, "giris_basarisiz", { meta: { eslesti: !!p, ip_masked: ipMasked } });
  return NextResponse.json({ ok: true });
}
