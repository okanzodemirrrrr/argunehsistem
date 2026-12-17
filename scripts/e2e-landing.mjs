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


  // ---- Animasyon: hero beklemeden görünür ----
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
  const heroNow = await page.evaluate(() => {
    const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); let o = 1, e = el; while (e) { o *= Number(getComputedStyle(e).opacity); e = e.parentElement; } return r.width > 0 && r.height > 0 && r.top < innerHeight && o > 0.99; };
    return { h1: vis(document.querySelector("#hero-title")), logo: vis(document.querySelector('img[alt="ARGUN EH logosu"]')), cta: vis([...document.querySelectorAll("a")].find((a) => a.textContent.trim() === "İletişime geç")), nav: vis(document.querySelector('[data-join="nav"]')) };
  });
  ok("Hero içeriği yüklenir yüklenmez DOM'da ve görünür (opaklık 1, animasyon beklemeden)", Object.values(heroNow).every(Boolean), JSON.stringify(heroNow));
  const ctaHit = await page.evaluate(() => {
    const a = [...document.querySelectorAll("a")].find((x) => x.textContent.trim() === "İletişime geç"); const r = a.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { onTop: !!hit && a.contains(hit), canvas: !!document.querySelector("[data-hero] canvas") };
  });
  ok("Hero CTA, WebGL sahnesi yüklenmeden tıklanabilir (üstünde başka katman yok)", ctaHit.onTop && !ctaHit.canvas, JSON.stringify(ctaHit));
  ok("Hero içinde gizli başlangıçlı animasyon yok", (await page.locator('section[aria-labelledby="hero-title"] [data-motion]').count()) === 0);
  const wiv = await page.locator('[data-motion="whileInView"]').count();
  ok("Bölümler whileInView ile açılıyor (data-motion=\"whileInView\")", wiv >= 9, String(wiv));
  ok("Ekran dışındaki bölüm başlangıçta gizli (opacity 0, y 40)", await page.evaluate(() => {
    const el = document.querySelector('#iletisim [data-motion="whileInView"]'); const cs = getComputedStyle(el);
    return Number(cs.opacity) < 0.05 && cs.transform !== "none";
  }));
  ok("Stagger grid'leri var (takım, neden katılmalısın, güvenlik…)", (await page.locator('[data-motion="stagger"]').count()) >= 5);
  const headerBg0 = await page.locator("[data-sticky-header]").evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = "auto"; window.scrollTo(0, 600); });
  await page.waitForTimeout(400);
  const headerBg1 = await page.locator("[data-sticky-header]").evaluate((e) => ({ bg: getComputedStyle(e).backgroundColor, blur: getComputedStyle(e).backdropFilter, top: e.getBoundingClientRect().top, pos: getComputedStyle(e).position }));
  ok("Nav kaydırınca şeffaftan koyu buzlu cama (backdrop blur) geçer, üstte sabit", /rgba\(7, 7, 7, 0\)/.test(headerBg0) && Number(headerBg1.bg.match(/[\d.]+\)$/)?.[0].slice(0, -1)) > 0.6 && /blur\((1[0-9]|[2-9][0-9])/.test(headerBg1.blur) && headerBg1.pos === "sticky" && headerBg1.top === 0, `${headerBg0} → ${JSON.stringify(headerBg1)}`);
  ok("Logo kaydırınca hafif kayar (parallax ≤ 30 px)", await page.locator("[data-parallax]").first().evaluate((e) => { const m = new DOMMatrix(getComputedStyle(e).transform); return m.m42 > 0 && m.m42 <= 30; }));
  const waves = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-wave-layer]")].map((e) => [e.dataset.waveLayer, Math.round(new DOMMatrix(getComputedStyle(e).transform).m42)])));
  ok("Dalga katmanları 3 derinlikte, belirgin farklı hızlarda (arka < orta < ön)", Object.keys(waves).length === 3 && Math.abs(waves.back) + 20 < Math.abs(waves.mid) && Math.abs(waves.mid) + 20 < Math.abs(waves.front), JSON.stringify(waves));
  ok("Lenis yumuşak kaydırma etkin", await page.evaluate(() => document.documentElement.classList.contains("lenis")));
  ok("CTA'larda nefes alan glow halkası (2,5 sn)", await page.evaluate(() => [...document.querySelectorAll(".cta-glow")].length >= 3 &&
    [...document.querySelectorAll(".cta-glow")].every((e) => getComputedStyle(e).animationName === "cta-breathe" && getComputedStyle(e).animationDuration === "2.5s")));
  const cnt = page.locator('[data-countup="10"]');
  await cnt.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1600);
  ok("Sayaç her artışta glow pulse yapar", Number(await cnt.locator('[aria-hidden="true"]').getAttribute("data-pulses")) >= 5);
  ok("Sayaç gerçek değere (10) ulaşır, ekran okuyucu metni 10", (await cnt.locator('[aria-hidden="true"]').innerText()) === "10" && (await cnt.locator(".sr-only").innerText()) === "10");
  await page.evaluate(() => window.scrollTo(0, 0));

  for (const [w, h] of [[360, 780], [375, 812], [768, 1024], [1280, 800], [1440, 900]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(BASE + "/", { waitUntil: "networkidle" });
    await scrollThrough();
    const { sw, cw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    ok(`${w}px: yatay taşma yok`, sw <= cw, `${sw} / ${cw}`);
    const allShown = await page.waitForFunction(() => [...document.querySelectorAll("[data-motion]")].every((e) => Number(getComputedStyle(e).opacity) > 0.99), null, { timeout: 8000 }).then(() => true, () => false);
    ok(`${w}px: kaydırınca tüm bölümler/kartlar görünür hale gelir`, allShown, allShown ? "" : await page.evaluate(() => [...document.querySelectorAll("[data-motion]")].filter((e) => Number(getComputedStyle(e).opacity) < 0.99).length + " gizli"));
    const drawn = await page.waitForFunction(() => [...document.querySelectorAll("div[data-illustration]")].every((d) => ["done", "skip"].includes(d.dataset.drawn)), null, { timeout: 8000 }).then(() => true, () => false);
    ok(`${w}px: SVG çizim efekti bir kez oynadı ve bitti`, drawn, drawn ? "" : await page.evaluate(() => [...document.querySelectorAll("div[data-illustration]")].map((d) => d.dataset.drawn).join(",")));
    // Görseller ekrana sığıyor (genişliği görünür alanı aşmıyor)
    const wide = await page.evaluate(() => [...document.querySelectorAll("[data-illustration]:not([data-illustration=dalga])")].filter((i) => i.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5).map((i) => i.dataset.illustration));
    ok(`${w}px: içerik görselleri ekrana sığıyor (dekoratif dalga hero içinde kırpılır)`, wide.length === 0, wide.join(", "));
    // Nav: "Bize katılmak ister misin?" görünür, ekrana sığar, "Üye girişi" ile çakışmaz
    const nav = await page.evaluate(() => {
      const j = document.querySelector('[data-join="nav"]')?.getBoundingClientRect();
      const g = [...document.querySelectorAll("header a")].find((a) => a.textContent.trim() === "Üye girişi")?.getBoundingClientRect();
      const cw = document.documentElement.clientWidth;
      return j && g ? { fits: j.left >= 0 && j.right <= cw + 0.5 && g.left >= 0, overlap: !(g.right <= j.left || j.right <= g.left || g.bottom <= j.top || j.bottom <= g.top), h: j.height } : null;
    });
    ok(`${w}px: nav katılım butonu sığıyor, çakışmıyor`, nav && nav.fits && !nav.overlap, JSON.stringify(nav));
    // "Bize neden katılmalısın?" kartları: mobilde tek sütun
    if (w < 640) {
      const lefts = await page.locator('[data-testid="why-join"] li').evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().left)))]);
      ok(`${w}px: neden katılmalısın kartları alt alta`, lefts.length === 1, lefts.join(","));
    }
  }

  // Katılım butonları → form linki, yeni sekme
  const FORM = "https://forms.gle/gGFQgXvKswfzMkF57";
  for (const [key, label] of [["nav", "Bize katılmak ister misin?"], ["team", "Bize katıl"]]) {
    const btn = page.locator(`[data-join="${key}"]`);
    ok(`"${label}" butonu tek ve görünür`, (await btn.count()) === 1 && (await btn.isVisible()));
    const visibleText = await btn.evaluate((e) => [...e.childNodes].filter((n) => !(n.nodeType === 1 && n.classList.contains("sr-only"))).map((n) => n.textContent).join("").trim());
    ok(`"${label}" görünen metni doğru`, visibleText === label, visibleText);
    ok(`"${label}" href form linki`, (await btn.getAttribute("href")) === FORM, await btn.getAttribute("href"));
    ok(`"${label}" yeni sekmede, noopener noreferrer`, (await btn.getAttribute("target")) === "_blank" && /noopener/.test(await btn.getAttribute("rel")) && /noreferrer/.test(await btn.getAttribute("rel")));
  }
  ok("Nav butonu accent renkte, dolu", await page.locator('[data-join="nav"]').evaluate((e) => getComputedStyle(e).backgroundColor === "rgb(255, 122, 26)"));
  ok("\"Bize katıl\" butonu nav butonundan büyük", await page.evaluate(() => {
    const n = document.querySelector('[data-join="nav"]').getBoundingClientRect(), t = document.querySelector('[data-join="team"]').getBoundingClientRect();
    return t.height > n.height;
  }));
  // Form sitesine gerçekten gidilmez: istek yakalanır, yeni sekmenin açtığı adres kontrol edilir
  await page.context().route("https://forms.gle/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>form</title>" }));
  const [popup] = await Promise.all([page.context().waitForEvent("page"), page.locator('[data-join="team"]').click()]);
  ok("\"Bize katıl\" tıklanınca yeni sekme form linkini açar", popup.url() === FORM, popup.url());
  await popup.close();
  ok("\"Bize neden katılmalısın?\" Takım yapısı içinde, 5 kartın altında", await page.evaluate(() => {
    const sec = document.querySelector("#takim"), why = document.querySelector('[data-testid="why-join"]');
    const units = sec.querySelector("ul:not([aria-labelledby])");
    return sec.contains(why) && units.getBoundingClientRect().bottom <= why.getBoundingClientRect().top;
  }));
  ok("8 neden kartı (ikon + başlık + açıklama)", await page.locator('[data-testid="why-join"] li').evaluateAll((els) =>
    els.length === 8 && els.every((e) => e.querySelector("svg") && e.querySelector("h4")?.textContent.trim() && e.querySelector("p")?.textContent.trim())));

  // Görseller: dalga <img> (dekoratif); spektrum/yagi/yön bulma çizim efekti için satır içi SVG
  const dalga = await page.evaluate(() => { const i = document.querySelector('img[data-illustration="dalga"]');
    return i && { src: new URL(i.currentSrc || i.src).pathname, loaded: i.complete && i.naturalWidth > 0, alt: i.getAttribute("alt"), hidden: !!i.closest('[aria-hidden="true"]'), w: i.getAttribute("width"), h: i.getAttribute("height") }; });
  ok("dalga.svg yüklendi, width/height var", dalga && dalga.src === "/illustrations/dalga.svg" && dalga.loaded && dalga.w && dalga.h, JSON.stringify(dalga));
  ok("dalga.svg dekoratif (alt=\"\", aria-hidden)", dalga?.alt === "" && dalga?.hidden);
  const inline = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("div[data-illustration]")].map((d) => {
    const svg = d.querySelector(":scope > svg");
    return [d.dataset.illustration, svg && { role: svg.getAttribute("role"), label: svg.getAttribute("aria-label"), title: svg.querySelector("title")?.textContent, w: svg.getBoundingClientRect().width, drawn: d.dataset.drawn ?? null, scripts: svg.querySelectorAll("script, foreignObject").length }];
  })));
  for (const [k, alt] of [["spektrum", "Sinyal spektrumu çizimi"], ["yagi", "Yagi anten çizimi"], ["yonBulma", "İki istasyonla yön bulma ve konum tahmini çizimi"]]) {
    const v = inline[k];
    ok(`Satır içi SVG: ${k} (role=img, erişilebilir ad, görünür)`, v && v.role === "img" && v.label === alt && v.title === alt && v.w > 100 && v.scripts === 0, JSON.stringify(v));
    ok(`Çizim efekti bitti / atlandı: ${k}`, v && (v.drawn === "done" || v.drawn === "skip"), v?.drawn);
  }
  const dalgaOps = await page.evaluate(() => [...document.querySelectorAll('img[data-illustration="dalga"]')].map((i) => Number(getComputedStyle(i).opacity)));
  ok("dalga.svg katmanları düşük opaklıkta (%10-25)", dalgaOps.length === 3 && dalgaOps.every((o) => o >= 0.09 && o <= 0.25), dalgaOps.join(","));
  ok("Başlık scramble efekti bitti, metinler doğru", await page.evaluate(() => [...document.querySelectorAll("h2 [data-scramble-text]")].every((e) => e.textContent === e.previousElementSibling.textContent)));
  const pulse = await page.evaluate(async () => {
    const d = document.querySelector('div[data-illustration="yagi"]'); d.scrollIntoView({ block: "center" });
    await new Promise((r) => setTimeout(r, 400));
    const dot = d.querySelector("[data-pulse-dot]"); if (!dot) return { dot: false, pulse: d.dataset.pulse };
    const a = dot.getAttribute("transform"); await new Promise((r) => setTimeout(r, 350)); return { dot: true, moved: a !== dot.getAttribute("transform") };
  });
  ok("SVG çiziminden sonra yol üzerinde dolaşan sinyal nabzı noktası var", pulse.dot && pulse.moved, JSON.stringify(pulse));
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
  ok("Takım yapısında 5 kart", (await page.locator("#takim ul:not([aria-labelledby]) > li").count()) === 5);

  // İletişime geç → #iletisim
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("link", { name: "İletişime geç" }).click();
  await page.waitForTimeout(2200);
  ok("\"İletişime geç\" iletişim bölümüne kaydırıyor", await page.getByRole("heading", { name: "Bize ulaşın" }).isVisible() && page.url().endsWith("#iletisim"));

  // Boş iletişim değişkenleri: o satır hiç yok
  if (!env.NEXT_PUBLIC_CONTACT_EMAIL) ok("E-posta boşken mailto bağlantısı yok", (await page.locator('a[href^="mailto:"]').count()) === 0);
  if (!env.NEXT_PUBLIC_INSTAGRAM_URL) ok("Instagram boşken bağlantı yok", (await page.locator('a[href*="instagram"]').count()) === 0);

  ok("Tanıtım sayfasında Supabase isteği yok", supaReqs.length === 0, supaReqs.slice(0, 3).join(", "));
  ok("Tanıtım sayfasında JS hatası yok", pageErrors.length === 0, pageErrors.join(" | "));

  // ---- "Hareketi azalt" tercihi: efektler kapalı, yalnızca sade fade-in ----
  const rmCtx = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1280, height: 800 } });
  const rm = await rmCtx.newPage();
  await rm.goto(BASE + "/", { waitUntil: "networkidle" });
  await rm.waitForTimeout(800);
  const rmState = await rm.evaluate(() => ({
    moved: [...document.querySelectorAll("[data-motion], [data-parallax], [data-tilt]")].filter((e) => { const cs = getComputedStyle(e); return cs.transform !== "none" || cs.filter !== "none"; }).length,
    items: [...document.querySelectorAll('[data-motion="item"]')].every((e) => Number(getComputedStyle(e).opacity) > 0.99),
    drawn: [...document.querySelectorAll("div[data-illustration]")].map((d) => d.dataset.drawn ?? "none"),
    dash: [...document.querySelectorAll("div[data-illustration] svg *")].filter((n) => n.style.strokeDashoffset).length,
    dots: document.querySelectorAll("[data-pulse-dot]").length,
    count: document.querySelector('[data-countup="10"] [aria-hidden="true"]').textContent,
    fx: document.querySelector("[data-hero-fx]").dataset.heroFx, canvas: !!document.querySelector("[data-hero] canvas"),
    lenis: document.documentElement.classList.contains("lenis"),
    glow: [...document.querySelectorAll(".cta-glow")].every((e) => getComputedStyle(e).animationName === "none"),
    scan: [...document.querySelectorAll(".hud-scan")].every((e) => getComputedStyle(e).display === "none"),
    scramble: document.querySelectorAll("[data-scramble]").length,
  }));
  ok("Hareketi azalt: kaydırma/blur/tilt/parallax yok", rmState.moved === 0, JSON.stringify(rmState));
  ok("Hareketi azalt: kartlar hemen görünür", rmState.items);
  ok("Hareketi azalt: SVG çizim ve nabız noktası yok", rmState.drawn.every((d) => d === "none") && rmState.dash === 0 && rmState.dots === 0, JSON.stringify(rmState.drawn));
  ok("Hareketi azalt: sayaç doğrudan 10", rmState.count === "10");
  ok("Hareketi azalt: hero durağan radar, WebGL yok", rmState.fx === "static" && !rmState.canvas);
  ok("Hareketi azalt: Lenis, CTA glow, HUD tarama, scramble kapalı", !rmState.lenis && rmState.glow && rmState.scan && rmState.scramble === 0, JSON.stringify(rmState));
  await rm.evaluate(() => document.querySelector("#iletisim").scrollIntoView());
  ok("Hareketi azalt: bölüm kaydırınca sade fade-in ile görünür olur", await rm.waitForFunction(() => Number(getComputedStyle(document.querySelector('#iletisim [data-motion="whileInView"]')).opacity) > 0.99, null, { timeout: 4000 }).then(() => true, () => false));
  await rmCtx.close();

  // ---- JavaScript kapalı: içerik yine görünür ----
  const njCtx = await browser.newContext({ javaScriptEnabled: false });
  const nj = await njCtx.newPage();
  await nj.goto(BASE + "/");
  ok("JS kapalıyken bölümler görünür (noscript)", await nj.evaluate(() => [...document.querySelectorAll("[data-motion]")].every((e) => Number(getComputedStyle(e).opacity) > 0.99)));
  await njCtx.close();

  // ---- Hero WebGL (masaüstü): hata vermeden mount olur; FPS düşükse sade sürüme döner ----
  const glCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const gl = await glCtx.newPage();
  const glErrs = [];
  gl.on("pageerror", (e) => glErrs.push(e.message));
  gl.on("console", (m) => { if (m.type() === "error") glErrs.push(m.text()); });
  await gl.goto(BASE + "/", { waitUntil: "networkidle" });
  const glOk = await gl.waitForFunction(() => { const f = document.querySelector("[data-hero-fx]"); return f && (f.dataset.webglCreated === "1" || f.dataset.heroFxReason === "low-fps" || f.dataset.heroFxReason === "no-webgl"); }, null, { timeout: 15000 }).then(() => true, () => false);
  const glState = await gl.evaluate(() => { const f = document.querySelector("[data-hero-fx]"); return { mode: f.dataset.heroFx, reason: f.dataset.heroFxReason, created: f.dataset.webglCreated, canvas: !!document.querySelector("[data-hero] canvas") }; });
  ok("Masaüstü: WebGL canvas hatasız mount oldu (veya FPS düşükse sade sürüme geçti)", glOk && (glState.created === "1" || glState.reason === "low-fps" || glState.reason === "no-webgl") && glErrs.length === 0, JSON.stringify(glState) + " " + glErrs.slice(0, 2).join(" | "));
  if (glState.mode === "webgl") {
    ok("Masaüstü: canvas hero'nun arkasında, tıklamaları engellemiyor", await gl.evaluate(() => { const c = document.querySelector("[data-hero] canvas"); return getComputedStyle(c.closest("[data-hero-fx]")).pointerEvents === "none"; }));
    await gl.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await gl.waitForTimeout(600);
    ok("Hero ekrandan çıkınca sade radar animasyonu duraklatılır", await gl.evaluate(() => document.querySelector(".hero-radar").classList.contains("is-paused")));
  }
  // kartta 3B tilt + glow border (fare)
  await gl.evaluate(() => { window.__lenis?.stop(); document.querySelector("#takim").scrollIntoView(); });
  await gl.waitForTimeout(1500);
  const card = gl.locator("#takim [data-tilt]").first();
  const cb = await card.boundingBox();
  await gl.mouse.move(cb.x + cb.width * 0.85, cb.y + cb.height * 0.2, { steps: 4 });
  await gl.waitForTimeout(500);
  const tilt = await card.evaluate((e) => ({ t: getComputedStyle(e).transform, shadow: getComputedStyle(e).boxShadow, border: getComputedStyle(e).borderColor }));
  ok("Kart hover'da 3B eğilir ve turuncu glow border alır", /matrix3d/.test(tilt.t) && /255, 122, 26/.test(tilt.shadow), JSON.stringify(tilt));
  await glCtx.close();

  // ---- Mobil: three.js yüklenmez, CSS radar sürümü ----
  const mbCtx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  const mb = await mbCtx.newPage();
  const mbErrs = [];
  mb.on("pageerror", (e) => mbErrs.push(e.message));
  await mb.goto(BASE + "/", { waitUntil: "networkidle" });
  await mb.waitForTimeout(2500);
  const mbState = await mb.evaluate(() => { const f = document.querySelector("[data-hero-fx]"); return { mode: f.dataset.heroFx, reason: f.dataset.heroFxReason, canvas: !!document.querySelector("canvas"), sweep: getComputedStyle(document.querySelector(".hero-radar-sweep")).animationName }; });
  ok("Mobil: WebGL yerine sade CSS radar (canvas yok), tarama dönüyor", mbState.mode === "lite" && mbState.reason === "mobile" && !mbState.canvas && mbState.sweep === "radar-spin", JSON.stringify(mbState));
  ok("Mobil: içerik blur'suz gelir", await mb.evaluate(() => [...document.querySelectorAll('[data-motion="whileInView"]')].every((e) => getComputedStyle(e).filter === "none")));
  ok("Mobil: sayfa hatası yok", mbErrs.length === 0, mbErrs.join(" | "));
  await mbCtx.close();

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
