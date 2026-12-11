import "server-only";
import { NextResponse } from "next/server";
import { supabaseServer } from "./supabase/server";
import { supabaseAdmin } from "./supabase/admin";

export type SessionInfo = { userId: string; role: "admin" | "member"; email: string };

/** Giriş yapmış ve profili olan üyeyi döndürür; yoksa null. */
export async function getMember(): Promise<SessionInfo | null> {
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const { data: p } = await supabaseAdmin()
    .from("profiles")
    .select("role,email")
    .eq("id", data.user.id)
    .maybeSingle();
  if (!p) return null;
  return { userId: data.user.id, role: p.role, email: p.email };
}

export const unauthorized = () =>
  NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
export const forbidden = () =>
  NextResponse.json({ error: "Bu işlem için admin yetkisi gerekli" }, { status: 403 });
