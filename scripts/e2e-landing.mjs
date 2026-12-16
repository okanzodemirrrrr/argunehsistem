// Tanıtım sayfası ve /admin yönlendirmesi (Playwright).
// Kullanım: önce `npm run dev` (veya `npm start`), sonra: node scripts/e2e-landing.mjs [http://localhost:3000]
// Geçici bir üye oluşturur, testleri yapar, sonunda üyeyi siler. Admin hesabına dokunmaz.
import { readFileSync } from "fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const SUPA_HOST = new URL(env.NEXT_PUBLIC_SUPABASE_URL).host;
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const results = [];
const ok = (name, cond, extra = "") => { results.push({ name, ok: !!cond }); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };

const SECTIONS = [
  "Elektronik harp nedir?", "Sistem nasıl çalışır?", "Nasıl çalışıyoruz?", "Şu ana kadar", "Yol haritası",
  "Takım yapısı", "Çalışma platformumuz", "Güvenli ve sorumlu çalışma", "Bize ulaşın",
];

const browser = await chromium.launch();
let uid = null;
try {
  // ---- 1) Oturumsuz ziyaretçi ----
  const anon = await browser.newContext();
  const page = await anon.newPage();
  const supaReqs = [];
  const pageErrors = [];
  page.on("request", (r) => { if (new URL(r.url()).host === SUPA_HOST) supaReqs.push(r.url()); });
  page.on("pageerror", (e) => pageErrors.push(e.message));
  const badResponses = [];
  page.on("response", (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`); });
  const extReqs = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (r.resourceType() === "image" && u.origin !== new URL(BASE).origin) extReqs.push(r.url());
  });

  // Lazy görseller yüklensin diye sayfayı adım adım sonuna kadar kaydırır
  const scrollThrough = async () => {
    await page.evaluate(async () => {
      document.documentElement.style.scrollBehavior = "auto";
      for (let y = 0; y < document.documentElement.scrollHeight; y += 400) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
      window.scrollTo(0, 0);
    });
    await page.waitForLoadState("networkidle");
  };

  const ILLU = { dalga: "/illustrations/dalga.svg", spektrum: "/illustrations/spektrum.svg", yagi: "/illustrations/yagi-anten.svg", yonBulma: "/illustrations/yon-bulma.svg" };

  for (const [w, h] of [[360, 780], [375, 812], [768, 1024], [1280, 800], [1440, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await scrollThrough();
    const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    ok(`${w}px: yatay taşma yok`, sw <= cw, `${sw} / ${cw}`);
    // Görseller ekrana sığıyor (genişliği görünür alanı aşmıyor)
    const wide = await page.evaluate(() => [...document.querySelectorAll("[data-illustration]")].filter((i) => i.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map((i) => i.dataset.illustration));
    ok(`${w}px: görseller ekrana sığıyor`, wide.length === 0, wide.join(", "));
  }

  // 4 görsel: hepsi yüklendi, src doğru, alt metinler
  const imgs = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-illustration]")].map((i) => [i.dataset.illustration, {
    src: new URL(i.currentSrc || i.src).pathname, loaded: i.complete && i.naturalWidth > 0, alt: i.getAttribute("alt"),
    hidden: !!i.closest('[aria-hidden="true"]'), loading: i.getAttribute("loading"), w: i.getAttribute("width"), h: i.getAttribute("height"),
  }])));
  for (const [k, src] of Object.entries(ILLU)) {
    const im = imgs[k];
    ok(`Görsel yüklendi: ${src}`, im && im.src === src && im.loaded, im ? `${im.src} loaded=${im.loaded}` : "yok");
    ok(`Görselde width/height var: ${k}`, im && im.w && im.h);
  }
  ok("dalga.svg dekoratif (alt=\"\", aria-hidden)", imgs.dalga?.alt === "" && imgs.dalga?.hidden);
  ok("Diğer görsellerin alt metni SVG title ile aynı",
    imgs.spektrum?.alt === "Sinyal spektrumu çizimi" && imgs.yagi?.alt === "Yagi anten çizimi" &&
    imgs.yonBulma?.alt === "İki istasyonla yön bulma ve konum tahmini çizimi");
  ok("Hero dışı görseller lazy", ["spektrum", "yagi", "yonBulma"].every((k) => imgs[k]?.loading === "lazy"));
  const dalgaOpacity = await page.evaluate(() => Number(getComputedStyle(document.querySelector('[data-illustration="dalga"]').parentElement).opacity));
  ok("dalga.svg düşük opaklıkta (%15-25)", dalgaOpacity >= 0.15 && dalgaOpacity <= 0.25, String(dalgaOpacity));
  for (const [cap, k] of [["Belirli bir yönden gelen sinyali güçlendiren yönlü anten.", "yagi"], ["İki istasyondan gelen yönlerin kesiştiği nokta, vericinin tahmini konumudur.", "yonBulma"], ["Sinyalin frekansı, gücü ve bant genişliği spektrumda görülür.", "spektrum"]]) {
    ok(`Açıklama görünüyor: ${k}`, await page.getByText(cap, { exact: false }).isVisible());
  }
  ok("Tanıtım sayfasında 404 / hata yanıtı yok", badResponses.length === 0, badResponses.slice(0, 5).join(", "));
  ok("Harici görsel isteği yok", extReqs.length === 0, extReqs.slice(0, 3).join(", "));

  const text = await page.locator("body").innerText();
  ok("\"Destek ihtiyaçlarımız\" metni yok", !/Destek ihtiyaçlarımız/i.test(text));
  ok("\"yakında burada olacak\" metni yok", !/yakında burada olacak/i.test(text));
  ok("\"Destek olmak istiyorum\" metni yok", !/Destek olmak istiyorum/i.test(text));
  ok("İletişim cümlesi doğru", text.includes("Takımımızla tanışmak veya iş birliği yapmak isterseniz bize yazın."));

  // Bölümler görünür ve doğru sırada
  const order = [];
  for (const s of SECTIONS) {
    const hd = page.getByRole("heading", { level: 2, name: s, exact: true });
    const vis = await hd.isVisible();
    ok(`Bölüm görünüyor: ${s}`, vis);
    order.push(vis ? (await hd.boundingBox()).y : -1);
  }
  ok("Bölüm sırası doğru", order.every((y, i) => i === 0 || y > order[i - 1]));
  ok("İki akış şeması var (5'er adım)",
    (await page.locator("#flow-listen").locator("xpath=ancestor::figure").locator("ol > li").count()) === 5 &&
    (await page.locator("#flow-jam").locator("xpath=ancestor::figure").locator("ol > li").count()) === 5);
  ok("Takım yapısında 5 kart", (await page.locator("#takim ul > li").count()) === 5);

  // İletişime geç → #iletisim
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("link", { name: "İletişime geç" }).click();
  await page.waitForTimeout(1200);
  ok("\"İletişime geç\" iletişim bölümüne kaydırıyor", await page.getByRole("heading", { name: "Bize ulaşın" }).isVisible() && page.url().endsWith("#iletisim"));

  // Boş iletişim değişkenleri: o satır hiç yok
  if (!env.NEXT_PUBLIC_CONTACT_EMAIL) ok("E-posta boşken mailto bağlantısı yok", (await page.locator('a[href^="mailto:"]').count()) === 0);
  if (!env.NEXT_PUBLIC_INSTAGRAM_URL) ok("Instagram boşken bağlantı yok", (await page.locator('a[href*="instagram"]').count()) === 0);

  ok("Tanıtım sayfasında Supabase isteği yok", supaReqs.length === 0, supaReqs.slice(0, 3).join(", "));
  ok("Tanıtım sayfasında JS hatası yok", pageErrors.length === 0, pageErrors.join(" | "));

  // Korumalı sayfalar ve /admin (oturumsuz)
  await page.goto(BASE + "/admin");
  ok("/admin oturumsuz → /giris", new URL(page.url()).pathname === "/giris");
  for (const p of ["/panel", "/ekipmanlar", "/gorevler", "/raporlar"]) {
    await page.goto(BASE + p);
    ok(`${p} oturumsuz → /giris`, new URL(page.url()).pathname === "/giris");
  }
  const api = await page.request.get(BASE + "/api/members");
  ok("/api/members oturumsuz → 401", api.status() === 401);
  await anon.close();

  // ---- 2) Giriş yapmış üye ----
  const email = `e2e-landing-${Date.now()}@argun.test`;
  const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
  const { data: created, error: cErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role: "member" }, user_metadata: { full_name: "E2E Landing" } });
  if (cErr) throw cErr;
  uid = created.user.id;
  await admin.from("profiles").upsert({ id: uid, email, full_name: "E2E Landing", role: "member" });

  const auth = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const ap = await auth.newPage();
  await ap.goto(BASE + "/giris");
  await ap.fill('input[type="email"]', email);
  await ap.fill('input[type="password"]', password);
  await ap.click('button[type="submit"]');
  await ap.waitForURL((u) => !u.pathname.startsWith("/giris"), { timeout: 30000 });
  ok("Giriş sonrası /panel", new URL(ap.url()).pathname === "/panel");

  await ap.goto(BASE + "/admin");
  await ap.waitForLoadState("networkidle");
  ok("/admin oturumlu → /panel", new URL(ap.url()).pathname === "/panel");

  // Oturum açıkken de tanıtım sayfası Supabase'e gitmez
  const supa2 = [];
  const lp = await auth.newPage();
  lp.on("request", (r) => { if (new URL(r.url()).host === SUPA_HOST) supa2.push(r.url()); });
  await lp.goto(BASE + "/", { waitUntil: "networkidle" });
  ok("Oturumluyken de tanıtım sayfasında Supabase isteği yok", supa2.length === 0);
  await lp.close();

  // Çıkış → /giris
  await ap.goto(BASE + "/panel");
  await ap.getByRole("button", { name: "Çıkış" }).first().click();
  await ap.waitForURL((u) => u.pathname === "/giris", { timeout: 20000 });
  ok("Çıkış → /giris", new URL(ap.url()).pathname === "/giris");
  await auth.close();
} catch (e) {
  ok("Beklenmeyen hata", false, e.message);
} finally {
  await browser.close();
  if (uid) { await admin.auth.admin.deleteUser(uid); await admin.from("profiles").delete().eq("id", uid); }
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} geçti`);
process.exit(failed.length ? 1 : 0);
