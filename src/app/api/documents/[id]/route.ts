import { NextResponse } from "next/server";
import { getMember, unauthorized } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { BUCKET, UUID, fail } from "@/lib/documents-server";

/**
 * Belgeyi kalıcı siler. Yetki kararı veritabanında (kullanıcının oturumuyla silinir: sahibi veya admin,
 * aksi hâlde tetikleyici 42501 -> 403). Satır silindikten sonra dosya depodan service role ile kaldırılır
 * (sahip devredilmiş olsa bile dosya artık kimsenin olmadığı için temizlenir).
 */
export async function DELETE(_req: Request, ctx: RouteContext<"/api/documents/[id]">) {
  const me = await getMember();
  if (!me) return unauthorized();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail("Geçersiz belge", 400);
  const { data, error } = await (await supabaseServer()).from("member_documents").delete().eq("id", id).select("file_path");
  if (error) return fail(error.message, error.code === "42501" ? 403 : 400);
  if (!data?.length) return fail("Belge bulunamadı", 404);
  const paths = data.map((d) => d.file_path).filter((p): p is string => !!p);
  if (paths.length) await supabaseAdmin().storage.from(BUCKET).remove(paths);
  return NextResponse.json({ ok: true });
}
