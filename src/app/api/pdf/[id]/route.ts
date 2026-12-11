import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { PDFDocument } from "pdf-lib";
import { getMember, unauthorized } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const maxDuration = 60;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** data-path'li görsellerin src'sini taze imzalı URL ile değiştirir */
async function hydrate(html: string) {
  const paths = Array.from(new Set(Array.from(html.matchAll(/data-path="([^"]+)"/g)).map((m) => m[1])));
  if (!paths.length) return html;
  const { data } = await supabaseAdmin().storage.from("images").createSignedUrls(paths, 600);
  const map = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return html.replace(/<img\b[^>]*>/g, (tag) => {
    const p = tag.match(/data-path="([^"]+)"/)?.[1];
    const url = p && map.get(p);
    if (!url) return tag;
    return tag.replace(/\ssrc="[^"]*"/, "").replace("<img", `<img src="${url.replace(/&/g, "&amp;")}"`);
  });
}

/** Kapak logosu: şeffaf PNG, veri URI olarak gömülür (PDF sayfası dış istek yapmaz) */
let logoCache: string | null = null;
async function logoDataUri() {
  if (logoCache) return logoCache;
  const buf = await readFile(path.join(process.cwd(), "public", "argun-eh-logo-240.png"));
  logoCache = `data:image/png;base64,${buf.toString("base64")}`;
  return logoCache;
}

function buildHtml(report: { code: string; title: string }, sections: { number: string; title: string; content_html: string }[], withCover: boolean, logo: string | null) {
  const date = new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
  const body = sections
    .map((s) => {
      const level = s.number.split(".").length;
      const tag = level === 1 ? "h1" : level === 2 ? "h2" : "h3";
      return `<section><${tag} class="sec">${esc(s.number)} ${esc(s.title)}</${tag}>${s.content_html || ""}</section>`;
    })
    .join("\n");
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><style>
    @page { size: A4; margin: 22mm 20mm 20mm 20mm; }
    body { font-family: "Times New Roman", "Liberation Serif", serif; font-size: 11pt; line-height: 1.35; color: #000; }
    .cover { height: 245mm; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; page-break-after: always; }
    .cover .brand { margin-bottom: 16mm; display: flex; flex-direction: column; align-items: center; }
    .cover .logo-box { background: #070707; border-radius: 4mm; padding: 3mm; line-height: 0; }
    .cover .logo-box img { width: 30mm; height: auto; }
    .cover .team { margin-top: 2mm; font-size: 11pt; font-weight: bold; letter-spacing: 2px; }
    .cover .t1 { font-size: 14pt; letter-spacing: 1px; } .cover .t2 { font-size: 22pt; font-weight: bold; margin: 14mm 0 4mm; } .cover .t3 { font-size: 16pt; }
    h1.sec { font-size: 14pt; margin: 14pt 0 6pt; } h2.sec { font-size: 12pt; margin: 12pt 0 5pt; } h3.sec { font-size: 11pt; margin: 10pt 0 4pt; }
    section h1 { font-size: 12pt; } section h2 { font-size: 11.5pt; } section h3 { font-size: 11pt; }
    h1, h2, h3 { page-break-after: avoid; }
    p { margin: 0 0 5pt; text-align: justify; }
    ul, ol { margin: 0 0 5pt; padding-left: 18pt; }
    img { max-width: 100%; height: auto; display: block; margin: 6pt auto; page-break-inside: avoid; }
    table { border-collapse: collapse; width: 100%; margin: 6pt 0; page-break-inside: auto; font-size: 10pt; }
    tr { page-break-inside: avoid; }
    th, td { border: 0.6pt solid #000; padding: 3pt 5pt; vertical-align: top; }
    th { background: #e5e7eb; } td p, th p { margin: 0; text-align: left; }
    pre { background: #f3f4f6; border: 0.5pt solid #ccc; padding: 6pt; font-size: 8.5pt; white-space: pre-wrap; page-break-inside: avoid; }
    code { font-family: "Courier New", monospace; font-size: 9.5pt; }
    blockquote { border-left: 2pt solid #999; margin: 0 0 5pt; padding-left: 8pt; color: #333; }
    a { color: #000; }
  </style></head><body>
  ${withCover ? `<div class="cover">${logo ? `<div class="brand"><div class="logo-box"><img src="${logo}" alt="ARGUN EH logosu"></div><div class="team">ARGUN EH</div></div>` : ""}<div class="t1">TEKNOFEST 2026<br>ELEKTRONİK HARP YARIŞMASI</div><div class="t2">${esc(report.title)}</div><div class="t3">ARGUN EH</div><div style="margin-top:20mm">${date}</div></div>` : ""}
  ${body}
  </body></html>`;
}

/**
 * Raporu (veya ?section=ID ile tek bölümü) PDF'e çevirir.
 * Yerelde Playwright Chromium kullanır. Gerçek sayfa sayısı X-Page-Count başlığında döner.
 * ?cover=0 ile kapak sayfası, ?logo=0 ile kapaktaki logo kapatılabilir.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/pdf/[id]">) {
  const me = await getMember();
  if (!me) return unauthorized();
  const { id } = await ctx.params;
  const url = new URL(req.url);
  const sectionId = url.searchParams.get("section");
  const withCover = !sectionId && url.searchParams.get("cover") !== "0";
  const withLogo = withCover && url.searchParams.get("logo") !== "0";

  const sb = await supabaseServer();
  const { data: report } = await sb.from("reports").select("code,title").eq("id", id).maybeSingle();
  if (!report) return NextResponse.json({ error: "Rapor bulunamadı" }, { status: 404 });
  let q = sb.from("report_sections").select("number,title,content_html,sort_order").eq("report_id", id).order("sort_order");
  if (sectionId) q = q.eq("id", sectionId);
  const { data: sections } = await q;

  const hydrated = await Promise.all((sections ?? []).map(async (s) => ({ ...s, content_html: await hydrate(s.content_html) })));
  const html = buildHtml(report, hydrated, withCover, withLogo ? await logoDataUri().catch(() => null) : null);

  let browser;
  try {
    const { chromium } = await import("playwright");
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle", timeout: 45_000 });
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      // Şartname rapor düzeni: üst bilgi yarışma adı, alt bilgi takım adı + sayfa no (uygulama temasından bağımsız)
      headerTemplate: `<div style="font-size:8pt;width:100%;padding:0 20mm;color:#333;font-family:serif;text-align:center">ELEKTRONİK HARP YARIŞMASI 2026</div>`,
      footerTemplate: `<div style="font-size:9pt;width:100%;padding:0 20mm;font-family:serif;display:flex;justify-content:space-between;color:#000"><span>ARGUN EH</span><span class="pageNumber"></span></div>`,
    });
    const doc = await PDFDocument.load(pdf);
    const pages = doc.getPageCount();
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(report.code)}.pdf"`,
        "X-Page-Count": String(pages),
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    const msg = (e as Error).message || "";
    return NextResponse.json(
      { error: msg.includes("Executable doesn't exist") ? "Chromium kurulu değil: npx playwright install chromium" : `PDF oluşturulamadı: ${msg.slice(0, 200)}` },
      { status: 500 }
    );
  } finally {
    await browser?.close();
  }
}
