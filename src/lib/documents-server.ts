import "server-only";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { DEFAULT_QUOTA_BYTES, formatSize } from "@/lib/doc-files";

export const BUCKET = "documents";
export const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Kota (app_settings.doc_quota_bytes) ve sahibin kullandığı alan; `exceptId` değiştirilen dosyayı sayma */
export async function quotaFor(ownerId: string, exceptId?: string) {
  const admin = supabaseAdmin();
  const [{ data: s }, { data: rows }] = await Promise.all([
    admin.from("app_settings").select("doc_quota_bytes").eq("id", 1).maybeSingle(),
    admin.from("member_documents").select("id,size_bytes").eq("owner_id", ownerId).eq("kind", "dosya"),
  ]);
  const quota = Number(s?.doc_quota_bytes ?? DEFAULT_QUOTA_BYTES);
  const used = (rows ?? []).filter((r) => r.id !== exceptId).reduce((n, r) => n + Number(r.size_bytes), 0);
  return { quota, used };
}

export const quotaMessage = (used: number, size: number, quota: number) =>
  `Kota dolu: ${formatSize(used)} / ${formatSize(quota)} kullanılıyor, bu dosya ${formatSize(size)}. Eski belgeleri silin veya adminden kota artışı isteyin.`;
