import { NextResponse } from "next/server";
import { getMember, unauthorized } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { recordRead } from "@/lib/activity-server";
import { UUID, fail } from "@/lib/documents-server";

/** İndirme bağlantısı sunucuda üretilir (2 dk geçerli) ve indirme burada kaydedilir */
export async function POST(_req: Request, ctx: RouteContext<"/api/documents/[id]/download">) {
  const me = await getMember();
  if (!me) return unauthorized();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail("Geçersiz belge");
  const sb = await supabaseServer();
  const { data: d } = await sb.from("member_documents").select("kind,file_path,original_filename,external_url,title,owner_id").eq("id", id).maybeSingle();
  if (!d) return fail("Belge bulunamadı", 404);
  let url = d.external_url as string | null;
  if (d.kind === "dosya") {
    const { data, error } = await sb.storage.from("documents").createSignedUrl(d.file_path!, 120, { download: d.original_filename ?? true });
    if (error || !data) return fail("İndirme bağlantısı oluşturulamadı", 500);
    url = data.signedUrl;
  }
  await recordRead(me.userId, "belge", id, d.owner_id, d.title, d.kind === "dosya").catch(() => null);
  return NextResponse.json({ url, kind: d.kind });
}
