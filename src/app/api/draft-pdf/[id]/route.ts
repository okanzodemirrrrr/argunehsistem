import { NextResponse } from "next/server";
import { getMember, unauthorized } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { esc, hydrate } from "@/lib/pdf-server";
import { recordRead } from "@/lib/activity-server";

export const maxDuration = 60;

/**
 * Taslağı açık zeminli, sade bir PDF'e çevirir (başlık, sahip, hedef, tarih).
 * Okuma yetkisi RLS'ten gelir: üye olan herkes indirebilir (salt okunur modda da).
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/draft-pdf/[id]">) {
  const me = await getMember();
  if (!me) return unauthorized();
  const { id } = await ctx.params;
  const sb = await supabaseServer();
  const { data: d } = await sb.from("report_drafts").select("title,owner_id,report_target,section_ref,content_html,updated_at,version").eq("id", id).maybeSingle();
  if (!d) return NextResponse.json({ error: "Taslak bulunamadı" }, { status: 404 });
  const { data: owner } = d.owner_id ? await sb.from("profiles").select("full_name,email").eq("id", d.owner_id).maybeSingle() : { data: null };
  const ownerName = owner ? owner.full_name || owner.email : "Silinmiş üye";
  const date = new Date(d.updated_at).toLocaleString("tr-TR", { dateStyle: "long", timeStyle: "short" });
  const body = await hydrate(d.content_html || "");

  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><style>
    @page { size: A4; margin: 20mm 18mm 18mm 18mm; }
    body { font-family: "Times New Roman", "Liberation Serif", serif; font-size: 11pt; line-height: 1.4; color: #000; background: #fff; }
    header { border-bottom: 0.8pt solid #000; padding-bottom: 4mm; margin-bottom: 6mm; }
    header h1 { font-size: 18pt; margin: 0 0 2mm; }
    header .meta { font-size: 9.5pt; color: #333; }
    h1 { font-size: 15pt; } h2 { font-size: 13pt; } h3 { font-size: 12pt; }
    img { max-width: 100%; height: auto; }
    table { border-collapse: collapse; width: 100%; } th, td { border: 0.6pt solid #000; padding: 3pt 5pt; vertical-align: top; } th { background: #e5e7eb; }
    pre { background: #f3f4f6; border: 0.5pt solid #ccc; padding: 6pt; font-size: 8.5pt; white-space: pre-wrap; }
    blockquote { border-left: 2pt solid #999; margin: 0 0 5pt; padding-left: 8pt; color: #333; }
    a { color: #000; }
  </style></head><body>
  <header><h1>${esc(d.title || "Adsız taslak")}</h1>
  <div class="meta">Sahip: ${esc(ownerName)} · Hedef: ${esc(d.report_target)}${d.section_ref ? ` · Bölüm: ${esc(d.section_ref)}` : ""} · Sürüm ${d.version} · ${esc(date)}</div></header>
  ${body}
  </body></html>`;

  let browser;
  try {
    const { chromium } = await import("playwright");
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle", timeout: 45_000 });
    const pdf = await page.pdf({
      format: "A4", printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
      headerTemplate: `<div style="font-size:8pt;width:100%;padding:0 18mm;color:#333;font-family:serif;text-align:center">ARGUN EH · Rapor taslağı</div>`,
      footerTemplate: `<div style="font-size:9pt;width:100%;padding:0 18mm;font-family:serif;display:flex;justify-content:space-between;color:#000"><span>${esc(ownerName)}</span><span class="pageNumber"></span></div>`,
    });
    await recordRead(me.userId, "taslak", id, d.owner_id, d.title, true).catch(() => null);
    const safe = (d.title || "taslak").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60);
    return new NextResponse(Buffer.from(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${encodeURIComponent(safe)}.pdf"`, "Cache-Control": "no-store" },
    });
  } catch (e) {
    const msg = (e as Error).message || "";
    return NextResponse.json({ error: msg.includes("Executable doesn't exist") ? "Chromium kurulu değil: npx playwright install chromium" : `PDF oluşturulamadı: ${msg.slice(0, 200)}` }, { status: 500 });
  } finally {
    await browser?.close();
  }
}
