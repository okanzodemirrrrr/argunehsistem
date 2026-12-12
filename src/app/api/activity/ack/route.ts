import { NextResponse } from "next/server";
import { getMember, unauthorized } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { PRIVACY_NOTICE_VERSION } from "@/lib/activity";

/** Bilgilendirme penceresi: kullanıcı sadece KENDİ onay durumunu öğrenir/yazar (tablo istemciye kapalı) */
export async function GET() {
  const me = await getMember();
  if (!me) return unauthorized();
  const { data, error } = await supabaseAdmin().from("user_privacy_ack").select("notice_version").eq("user_id", me.userId).maybeSingle();
  // Tablo henüz kurulmadıysa (008 çalıştırılmadı) kayıt da tutulmuyor: bildirim gösterilmez
  if (error) return NextResponse.json({ ack: true, version: PRIVACY_NOTICE_VERSION, unavailable: true });
  return NextResponse.json({ ack: (data?.notice_version ?? 0) >= PRIVACY_NOTICE_VERSION, version: PRIVACY_NOTICE_VERSION });
}
export async function POST() {
  const me = await getMember();
  if (!me) return unauthorized();
  await supabaseAdmin().from("user_privacy_ack").upsert({ user_id: me.userId, notice_version: PRIVACY_NOTICE_VERSION, acknowledged_at: new Date().toISOString() });
  return NextResponse.json({ ok: true });
}
