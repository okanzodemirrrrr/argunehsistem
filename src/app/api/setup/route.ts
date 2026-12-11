import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

async function isSetupDone() {
  const admin = supabaseAdmin();
  const [{ data: s }, { count }] = await Promise.all([
    admin.from("app_settings").select("setup_completed").eq("id", 1).maybeSingle(),
    admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin"),
  ]);
  return Boolean(s?.setup_completed) || (count ?? 0) > 0;
}

export async function GET() {
  try {
    return NextResponse.json({ completed: await isSetupDone() });
  } catch {
    return NextResponse.json({ error: "Veritabanına ulaşılamadı. schema.sql çalıştırıldı mı?" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");
  const fullName = String(body?.full_name ?? "").trim();

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return NextResponse.json({ error: "Geçerli bir e-posta girin" }, { status: 400 });
  if (password.length < 10)
    return NextResponse.json({ error: "Şifre en az 10 karakter olmalı" }, { status: 400 });
  if (!fullName) return NextResponse.json({ error: "Ad soyad gerekli" }, { status: 400 });

  const admin = supabaseAdmin();
  if (await isSetupDone())
    return NextResponse.json({ error: "Kurulum zaten tamamlandı" }, { status: 403 });

  // Atomik kilit: aynı anda gelen iki istekten sadece biri bayrağı false->true çevirebilir
  const { data: locked, error: lockErr } = await admin
    .from("app_settings")
    .update({ setup_completed: true })
    .eq("id", 1)
    .eq("setup_completed", false)
    .select("id");
  if (lockErr || !locked?.length)
    return NextResponse.json({ error: "Kurulum zaten tamamlandı" }, { status: 403 });

  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
    app_metadata: { invited: true, role: "admin" },
  });
  if (!error && created.user) {
    // Tetikleyiciye güvenmeden profili açıkça yaz
    const { error: pErr } = await admin.from("profiles").upsert({ id: created.user.id, email, full_name: fullName, role: "admin" });
    if (pErr) {
      await admin.auth.admin.deleteUser(created.user.id);
      await admin.from("app_settings").update({ setup_completed: false }).eq("id", 1);
      return NextResponse.json({ error: `Profil oluşturulamadı: ${pErr.message}` }, { status: 500 });
    }
  }
  if (error) {
    // Kullanıcı oluşmadıysa kilidi geri aç ki tekrar denenebilsin
    await admin.from("app_settings").update({ setup_completed: false }).eq("id", 1);
    return NextResponse.json({ error: `Kullanıcı oluşturulamadı: ${error.message}` }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
