import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/** Akıştaki bir rapor bölümü bağlantısını ilgili rapor sayfasına yönlendirir. */
export async function GET(req: Request, ctx: RouteContext<"/api/go/section/[id]">) {
  const { id } = await ctx.params;
  const sb = await supabaseServer();
  const { data } = await sb.from("report_sections").select("report_id").eq("id", id).maybeSingle();
  const url = new URL(data ? `/raporlar/${data.report_id}#${id}` : "/raporlar", req.url);
  return NextResponse.redirect(url);
}
