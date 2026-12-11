import { NextResponse } from "next/server";
import { getMember, unauthorized } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { DOC_MAX_BYTES, TYPE_RULES, checkName, extOf, formatSize, sanitizeFileName } from "@/lib/doc-files";
import { UUID, fail, quotaFor, quotaMessage } from "@/lib/documents-server";

/**
 * Yükleme öncesi kontrol: tür (uzantı), boyut, kota, aynı içerik uyarısı.
 * Depo yolunu sunucu üretir: {sahip}/{uuid}-{temiz-ad}. Dosya tarayıcıdan doğrudan Storage'a gider
 * (Vercel istek gövdesi sınırı nedeniyle), ardından /api/documents/finalize içeriği doğrular.
 */
export async function POST(req: Request) {
  const me = await getMember();
  if (!me) return unauthorized();
  const body = await req.json().catch(() => null);
  const name = String(body?.name ?? "");
  const size = Number(body?.size ?? 0);
  const sha = typeof body?.sha256 === "string" && /^[0-9a-f]{64}$/.test(body.sha256) ? body.sha256 : null;
  const replaceId = typeof body?.replaceId === "string" && UUID.test(body.replaceId) ? body.replaceId : null;

  const nameErr = checkName(name);
  if (nameErr) return fail(nameErr, 415);
  if (!(size > 0)) return fail("Dosya boş.");
  if (size > DOC_MAX_BYTES) return fail(`Dosya çok büyük (${formatSize(size)}). Sınır dosya başına ${formatSize(DOC_MAX_BYTES)}.`, 413);

  let owner = me.userId;
  if (replaceId) {
    const { data: d } = await (await supabaseServer()).from("member_documents").select("owner_id,kind").eq("id", replaceId).maybeSingle();
    if (!d) return fail("Belge bulunamadı", 404);
    if (d.kind !== "dosya") return fail("Link türündeki belgeye dosya eklenemez");
    if (me.role !== "admin" && d.owner_id !== me.userId) return fail("Bu belgeyi sadece sahibi veya admin değiştirebilir", 403);
    owner = d.owner_id ?? me.userId;
  }

  const { quota, used } = await quotaFor(owner, replaceId ?? undefined);
  if (used + size > quota) return fail(quotaMessage(used, size, quota), 413);

  let duplicates: { id: string; title: string }[] = [];
  if (sha) {
    const { data } = await supabaseAdmin().from("member_documents").select("id,title").eq("owner_id", me.userId).eq("sha256", sha).limit(5);
    duplicates = (data ?? []).filter((d) => d.id !== replaceId);
  }
  const path = `${owner}/${crypto.randomUUID()}-${sanitizeFileName(name)}`;
  return NextResponse.json({ path, contentType: TYPE_RULES[extOf(name)].mime, duplicates, used, quota });
}
