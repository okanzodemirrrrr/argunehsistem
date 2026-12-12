// Tema / logo Playwright kontrolü: logo yerleşimi, yatay taşma, axe erişilebilirlik taraması,
// tüm ana sayfaların ekran görüntüleri (masaüstü + 390 px) ve KTR PDF'inin açık zeminli kalması.
// Kullanım: önce `npm run dev`, sonra `node scripts/e2e-theme.mjs`. Geçici üye oluşturur, sonunda siler.
import { readFileSync, mkdirSync, writeFileSync } from "fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument } from "pdf-lib";

const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000";
const OUT = "test-screenshots";
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const AXE = readFileSync("node_modules/axe-core/axe.min.js", "utf8");
const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };

const email = `e2e-theme-${Date.now()}@argun.test`;
const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
const { data: cu, error: ce } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role: "member" } });
if (ce) throw ce;
const uid = cu.user.id;
await admin.from("profiles").upsert({ id: uid, email, full_name: "E2E Tema", role: "member" });
await admin.from("user_privacy_ack").upsert({ user_id: uid, notice_version: 1 }); // gizlilik bildirimi testleri engellemesin
const { data: ktr } = await admin.from("reports").select("id").eq("code", "KTR").maybeSingle();
const { data: anyEq } = await admin.from("equipment").select("id").limit(1).maybeSingle();

const PAGES = [
  ["panel", "/"], ["sistem-ozeti", "/sistem-ozeti"], ["ekipmanlar", "/ekipmanlar"], ["ekipman-yeni", "/ekipmanlar/yeni"],
  ...(anyEq ? [["ekipman-detay", `/ekipmanlar/${anyEq.id}`]] : []),
  ["swap", "/swap"], ["raporlar", "/raporlar"], ...(ktr ? [["ktr-editor", `/raporlar/${ktr.id}`]] : []),
  ["tyf", "/raporlar/tyf"], ["video", "/raporlar/video"], ["rapor-taslaklari", "/rapor-taslaklari"], ["belgelerim", "/belgelerim"], ["gorevler", "/gorevler"], ["uyeler", "/uyeler"], ["profil", "/profil"],
];

const browser = await chromium.launch();
async function newPage(width, height = 900, isMobile = false) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile, hasTouch: isMobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.errs = [];
  page.on("pageerror", (e) => page.errs.push(e.message));
  return page;
}
async function login(page) {
  await page.goto(BASE + "/giris");
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/giris"), { timeout: 20000 });
}
async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForFunction(() => !document.querySelector(".animate-spin"), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(400);
}
const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const imgLoaded = (loc) => loc.evaluate((img) => img.complete && img.naturalWidth > 0);
async function axe(page) {
  await page.addScriptTag({ content: AXE });
  return page.evaluate(async () => {
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] }, resultTypes: ["violations"] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes.slice(0, 3).map((x) => x.target.join(" ") + " :: " + (x.failureSummary || "").split("\n").slice(1, 2).join("")) }));
  });
}
const axeReport = {};

try {
  // ---- Giriş sayfası (oturumsuz) ----
  const g = await newPage(1440);
  await g.goto(BASE + "/giris");
  const authLogo = g.getByTestId("auth-logo");
  ok("Giriş: logo görünür ve yüklendi", (await authLogo.isVisible()) && (await imgLoaded(authLogo)));
  ok("Giriş: alt metin", (await authLogo.getAttribute("alt")) === "ARGUN EH logosu");
  const lw = (await authLogo.boundingBox()).width;
  ok("Giriş: logo genişliği 280–360 px", lw >= 280 && lw <= 360, `${lw}px`);
  ok("Giriş: zemin #070707", (await g.evaluate(() => getComputedStyle(document.body).backgroundColor)) === "rgb(7, 7, 7)");
  ok("Giriş: birincil düğme turuncu, yazı koyu", await g.locator('button[type="submit"]').evaluate((b) => { const s = getComputedStyle(b); return s.backgroundColor === "rgb(255, 122, 26)" && s.color === "rgb(10, 10, 10)"; }));
  await g.screenshot({ path: `${OUT}/giris-desktop.png` });
  axeReport.giris = await axe(g);
  await g.goto(BASE + "/kurulum"); await settle(g);
  await g.screenshot({ path: `${OUT}/kurulum-desktop.png` });
  // metadata
  const head = await g.evaluate(() => ({
    title: document.title,
    icon: [...document.querySelectorAll('link[rel~="icon"]')].map((l) => l.getAttribute("href")),
    apple: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href"),
    og: document.querySelector('meta[property="og:image"]')?.getAttribute("content"),
    manifest: document.querySelector('link[rel="manifest"]')?.getAttribute("href"),
  }));
  ok("Metadata: başlık, favicon, apple-touch, og:image, manifest", head.title === "ARGUN EH" && head.icon.some((h) => h.includes("favicon.ico")) && head.apple?.includes("apple-touch-icon.png") && head.og?.includes("og-image.png") && !!head.manifest, JSON.stringify(head));
  const man = await (await g.request.get(BASE + "/manifest.webmanifest")).json();
  ok("Manifest ikonları 192/512", man.icons?.some((i) => i.sizes === "512x512") && man.icons?.some((i) => i.sizes === "192x192"));
  for (const f of ["favicon.ico", "apple-touch-icon.png", "og-image.png", "argun-eh-logo.png", "argun-eh-logo-512.png", "argun-eh-logo-192.png", "argun-eh-rozet.png"]) {
    const r = await g.request.get(`${BASE}/${f}`);
    if (r.status() !== 200) ok(`Dosya sunuluyor: ${f}`, false, String(r.status()));
  }
  ok("Logo varyantları oturumsuz da sunuluyor", true);
  const gm = await newPage(390, 844, true);
  await gm.goto(BASE + "/giris");
  ok("Giriş 390 px: taşma yok", (await overflowX(gm)) <= 1);
  await gm.screenshot({ path: `${OUT}/giris-mobile.png`, fullPage: true });

  // ---- Masaüstü ----
  const d = await newPage(1440);
  await login(d);
  await settle(d);
  const sl = d.getByTestId("sidebar-logo");
  const sbox = await sl.boundingBox();
  ok("Panel: yan menü sol üstte logo", (await sl.isVisible()) && sbox.x < 40 && sbox.y < 40 && sbox.width >= 160 && sbox.width <= 190, JSON.stringify(sbox));
  ok("Panel: yan menü logosu yüklendi + alt metin", (await imgLoaded(sl.locator("img"))) && (await sl.locator("img").getAttribute("alt")) === "ARGUN EH logosu");
  ok("Seçili menü öğesi işaretli", (await d.locator('aside a[aria-current="page"]').innerText()).includes("Panel"));
  await d.goto(BASE + "/swap"); await settle(d);
  await sl.click(); await d.waitForURL(BASE + "/");
  ok("Logoya tıklayınca Panel", new URL(d.url()).pathname === "/");

  for (const [name, path] of PAGES) {
    await d.goto(BASE + path); await settle(d);
    await d.screenshot({ path: `${OUT}/${name}-desktop.png`, fullPage: true });
    axeReport[name] = await axe(d);
  }
  ok("Masaüstü sayfalarında JS hatası yok", d.errs.length === 0, d.errs.slice(0, 3).join(" | "));

  // ---- Mobil 390 ----
  const m = await newPage(390, 844, true);
  await login(m); await settle(m);
  const ml = m.getByTestId("mobile-logo");
  const hdr = await m.locator("header").boundingBox();
  ok("Mobil: üst çubuk rozeti görünür ve yüklendi", (await ml.isVisible()) && (await imgLoaded(ml.locator("img"))));
  ok("Mobil: üst çubuk yüksekliği 56–64 px", hdr.height >= 56 && hdr.height <= 64, `${hdr.height}px`);
  const hb = await m.getByRole("button", { name: "Menü" }).boundingBox();
  ok("Mobil: hamburger dokunma alanı ≥ 44 px", hb.width >= 44 && hb.height >= 44);
  await m.getByRole("button", { name: "Menü" }).click();
  ok("Mobil: menü açılıyor", await m.getByRole("link", { name: "Raporlar" }).isVisible());
  await m.screenshot({ path: `${OUT}/menu-mobile.png` });
  for (const [name, path] of PAGES) {
    await m.goto(BASE + path); await settle(m);
    await m.screenshot({ path: `${OUT}/${name}-mobile.png`, fullPage: true });
  }

  // ---- Yatay taşma: 360 / 390 / 768 / 1024 / 1440 ----
  const bad = [];
  for (const w of [360, 390, 768, 1024, 1440]) {
    const p = await newPage(w, 900, w < 768);
    await login(p);
    for (const [name, path] of PAGES) {
      await p.goto(BASE + path); await settle(p);
      const o = await overflowX(p);
      if (o > 1) bad.push(`${name}@${w}:+${o}px`);
    }
    await p.context().close();
  }
  ok("Yatay taşma yok (5 genişlik × tüm sayfalar)", bad.length === 0, bad.join(", "));

  // ---- axe ----
  const serious = [];
  for (const [pg, vs] of Object.entries(axeReport)) for (const v of vs) if (v.impact === "critical" || v.impact === "serious") serious.push(`${pg}: ${v.id} (${v.n}) ${v.sample[0] ?? ""}`);
  writeFileSync(`${OUT}/axe-report.json`, JSON.stringify(axeReport, null, 2));
  ok("axe: kritik/ciddi ihlal yok (WCAG 2 A/AA, kontrast dahil)", serious.length === 0, serious.slice(0, 12).join("\n   "));

  // ---- KTR PDF ----
  if (ktr) {
    const r1 = await d.request.get(`${BASE}/api/pdf/${ktr.id}`);
    const r0 = await d.request.get(`${BASE}/api/pdf/${ktr.id}?logo=0`);
    ok("PDF oluşturuldu (logolu ve logosuz)", r1.ok() && r0.ok(), `${r1.status()} ${r0.status()}`);
    if (r1.ok() && r0.ok()) {
      const b1 = await r1.body(), b0 = await r0.body();
      const [p1, p0] = [await PDFDocument.load(b1), await PDFDocument.load(b0)];
      ok("PDF sayfa sayısı logodan etkilenmiyor", p1.getPageCount() === p0.getPageCount(), `${p1.getPageCount()} / ${p0.getPageCount()} (X-Page-Count ${r1.headers()["x-page-count"]})`);
      const hasImg = (b) => b.toString("latin1").includes("/Subtype /Image");
      ok("Kapak logosu sadece seçenek açıkken", hasImg(b1) && !hasImg(b0));
      writeFileSync(`${OUT}/ktr.pdf`, b1);
      // Açık zemin: PDF'i tam Chromium'un PDF görüntüleyicisinde açıp piksel örnekle
      let shot = null;
      try {
        const full = await chromium.launch({ channel: "chromium" });
        const pp = await (await full.newContext({ viewport: { width: 1100, height: 1400 } })).newPage();
        await pp.goto("file:///" + process.cwd().replace(/\\/g, "/") + `/${OUT}/ktr.pdf`);
        await pp.waitForTimeout(3500);
        shot = await pp.screenshot({ path: `${OUT}/ktr-pdf-kapak.png` });
        await full.close();
      } catch (e) { console.log("  (PDF görüntüleyici açılamadı:", e.message.split("\n")[0], ")"); }
      if (shot) {
        const sharp = (await import("sharp")).default;
        const { data, info } = await sharp(shot).raw().toBuffer({ resolveWithObject: true });
        // Görüntünün orta şeridinde (kapak sayfası) açık piksel oranı
        let light = 0, n = 0;
        for (let y = Math.floor(info.height * 0.25); y < info.height * 0.95; y += 4) for (let x = Math.floor(info.width * 0.3); x < info.width * 0.7; x += 4) {
          const i = (y * info.width + x) * info.channels; n++; if (data[i] > 200 && data[i + 1] > 200 && data[i + 2] > 200) light++;
        }
        ok("PDF kapak sayfası açık zeminli", light / n > 0.6, `açık piksel %${Math.round((light / n) * 100)} (görsel: ${OUT}/ktr-pdf-kapak.png)`);
      }
    }
  }
} catch (e) {
  ok("Beklenmeyen hata", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  await admin.from("activity_log").delete().eq("actor_id", uid);
  await admin.auth.admin.deleteUser(uid);
  await admin.from("profiles").delete().eq("id", uid);
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti · ekran görüntüleri: ${OUT}/`);
  process.exit(failed ? 1 : 0);
}
