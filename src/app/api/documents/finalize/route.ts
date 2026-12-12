import { NextResponse } from "next/server";
import { getMember, unauthorized } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { DOC_CATEGORIES, DOC_MAX_BYTES, TYPE_RULES, checkContent, extOf, formatSize, titleFromName } from "@/lib/doc-files";
import { BUCKET, UUID, fail, quotaFor, quotaMessage } from "@/lib/documents-server";
import { logEvent } from "@/lib/activity-server";

export const maxDuration = 30;

/**
 * Yükleme sonrası asıl doğrulama (sunucu): dosyanın ilk baytları depodan okunur, gerçek boyut ve
 * içerik türü kontrol edilir, kota yeniden hesaplanır. Uymazsa dosya depodan silinir.
 * Dosya kaydını sadece burası ekler (RLS istemcinin dosya kaydı eklemesine izin vermez).
 */
export async function POST(req: Request) {
  const me = await getMember();
  if (!me) return unauthorized();
  const b = await req.json().catch(() => null);
  const path = String(b?.path ?? "");
  const original = String(b?.original_filename ?? "").split(/[\\/]/).pop()!.slice(0, 255);
  const replaceId = typeof b?.replaceId === "string" && UUID.test(b.replaceId) ? b.replaceId : null;
  const admin = supabaseAdmin();

  const m = path.match(/^([0-9a-f-]{36})\/[0-9a-f-]{36}-[A-Za-z0-9_-]+\.([a-z0-9]+)$/);
  if (!m || !UUID.test(m[1]) || m[2] !== extOf(original)) return fail("Geçersiz dosya yolu");

  // Klasör yetkisi: üye kendi klasörü; değiştirmede belgenin sahibinin klasörü; admin her yer
  let ownerFolder = me.userId;
  let old: { id: string; file_path: string | null; owner_id: string | null } | null = null;
  if (replaceId) {
    const { data } = await (await supabaseServer()).from("member_documents").select("id,file_path,owner_id,kind").eq("id", replaceId).maybeSingle();
    if (!data || data.kind !== "dosya") return fail("Belge bulunamadı", 404);
    if (me.role !== "admin" && data.owner_id !== me.userId) return fail("Bu belgeyi sadece sahibi veya admin değiştirebilir", 403);
    old = data;
    ownerFolder = data.owner_id ?? me.userId;
  }
  if (m[1] !== ownerFolder && me.role !== "admin") return fail("Bu klasöre yükleme yetkiniz yok", 403);

  const reject = async (msg: string, status = 400) => { await admin.storage.from(BUCKET).remove([path]); return fail(msg, status); };

  // İlk 4 KB + gerçek boyut + depodaki içerik türü
  const { data: signed } = await admin.storage.from(BUCKET).createSignedUrl(path, 60);
  if (!signed) return fail("Yüklenen dosya bulunamadı; yeniden deneyin", 404);
  const r = await fetch(signed.signedUrl, { headers: { Range: "bytes=0-4095" } });
  if (!r.ok) return fail("Yüklenen dosya okunamadı; yeniden deneyin", 404);
  const head = new Uint8Array(await r.arrayBuffer()).subarray(0, 4096);
  const size = Number(r.headers.get("content-range")?.split("/")[1] ?? r.headers.get("content-length") ?? head.length);
  const ctype = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();

  if (size > DOC_MAX_BYTES) return reject(`Dosya çok büyük (${formatSize(size)}). Sınır ${formatSize(DOC_MAX_BYTES)}.`, 413);
  const contentErr = checkContent(original, head, size);
  if (contentErr) return reject(contentErr, 415);
  if (ctype !== TYPE_RULES[extOf(original)].mime) return reject("Dosya içerik türü beklenenle uyuşmuyor; yeniden yükleyin.", 415);

  const owner = old ? old.owner_id : me.userId;
  if (owner) {
    const { quota, used } = await quotaFor(owner, replaceId ?? undefined);
    if (used + size > quota) return reject(quotaMessage(used, size, quota), 413);
  }

  const sha = typeof b?.sha256 === "string" && /^[0-9a-f]{64}$/.test(b.sha256) ? b.sha256 : null;
  const fileFields = { file_path: path, original_filename: original, mime_type: TYPE_RULES[extOf(original)].mime, size_bytes: size, sha256: sha };

  if (old) {
    const { data, error } = await admin.from("member_documents").update(fileFields).eq("id", old.id).select().single();
    if (error) return reject(error.message, 500);
    if (old.file_path && old.file_path !== path) await admin.storage.from(BUCKET).remove([old.file_path]);
    return NextResponse.json({ document: data });
  }

  const category = DOC_CATEGORIES.includes(b?.category) ? b.category : TYPE_RULES[extOf(original)].category;
  const tags = Array.isArray(b?.tags) ? b.tags.map((t: unknown) => String(t).trim().slice(0, 40)).filter(Boolean).slice(0, 20) : [];
  const title = String(b?.title ?? "").trim().slice(0, 300) || titleFromName(original);
  const { data, error } = await admin.from("member_documents").insert({
    ...fileFields, owner_id: me.userId, kind: "dosya", title, category, tags,
    description: String(b?.description ?? "").slice(0, 4000),
  }).select().single();
  if (error) return reject(error.message, 500);
  await admin.rpc("log_document_activity", { p_actor: me.userId, p_doc: data.id, p_title: title });
  await logEvent(me.userId, "dosya_yuklendi", { targetType: "belge", targetId: data.id, ownerId: me.userId, title }).catch(() => null);
  return NextResponse.json({ document: data });
}
