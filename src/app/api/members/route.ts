import { NextResponse } from "next/server";
import { getMember, unauthorized, forbidden } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";

/** Yeni üye ekle (sadece admin) */
export async function POST(req: Request) {
  const me = await getMember();
  if (!me) return unauthorized();
  if (me.role !== "admin") return forbidden();

  const body = await req.json().catch(() => null);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");
  const fullName = String(body?.full_name ?? "").trim();
  const role = body?.role === "admin" ? "admin" : "member";

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return NextResponse.json({ error: "Geçerli bir e-posta girin" }, { status: 400 });
  if (password.length < 8)
    return NextResponse.json({ error: "Geçici şifre en az 8 karakter olmalı" }, { status: 400 });

  const { data, error } = await supabaseAdmin().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
    app_metadata: { invited: true, role },
  });
  if (error) {
    const msg = error.message.includes("already been registered") ? "Bu e-posta zaten kayıtlı" : error.message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  const { error: pErr } = await supabaseAdmin()
    .from("profiles")
    .upsert({ id: data.user.id, email, full_name: fullName, role });
  if (pErr) {
    await supabaseAdmin().auth.admin.deleteUser(data.user.id);
    return NextResponse.json({ error: `Profil oluşturulamadı: ${pErr.message}` }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id: data.user.id });
}

/** Rol değiştir (sadece admin) */
export async function PATCH(req: Request) {
  const me = await getMember();
  if (!me) return unauthorized();
  if (me.role !== "admin") return forbidden();

  const body = await req.json().catch(() => null);
  const id = String(body?.id ?? "");
  if (!id) return NextResponse.json({ error: "id gerekli" }, { status: 400 });
  const admin = supabaseAdmin();

  // Sistem Özeti içerik düzenleme yetkisi
  if (typeof body?.can_edit_content === "boolean" && body?.role === undefined) {
    const { error } = await admin.from("profiles").update({ can_edit_content: body.can_edit_content }).eq("id", id);
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }

  const role = body?.role === "admin" ? "admin" : "member";
  if (role === "member") {
    const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin");
    const { data: target } = await admin.from("profiles").select("role").eq("id", id).maybeSingle();
    if (target?.role === "admin" && (count ?? 0) <= 1)
      return NextResponse.json({ error: "Son admin'in yetkisi alınamaz" }, { status: 400 });
  }
  const { error } = await admin.from("profiles").update({ role }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await admin.auth.admin.updateUserById(id, { app_metadata: { invited: true, role } });
  return NextResponse.json({ ok: true });
}

/** Üyeyi sil (sadece admin, kendini silemez) */
export async function DELETE(req: Request) {
  const me = await getMember();
  if (!me) return unauthorized();
  if (me.role !== "admin") return forbidden();

  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ error: "id gerekli" }, { status: 400 });
  if (id === me.userId) return NextResponse.json({ error: "Kendinizi silemezsiniz" }, { status: 400 });

  const { error } = await supabaseAdmin().auth.admin.deleteUser(id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
