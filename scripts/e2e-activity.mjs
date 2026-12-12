// Üye Hareketleri Playwright testi (canlı veritabanı; 008_member_activity.sql çalıştırılmış olmalı).
// Kullanım: önce `npm run dev`, sonra `node scripts/e2e-activity.mjs`  (~7 dakika sürer: 3 dk gerçek etkileşim ölçülür)
// Geçici üyeler (A, B, C, D, E, P) ve geçici admin oluşturur; sonunda kullanıcıları, belgelerini, taslaklarını,
// tüm hareket kayıtlarını siler ve hareket ayarlarını eski değerlerine döndürür. Gerçek verilere dokunmaz.
import { readFileSync } from "fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SET_COLS = "activity_retention_days,activity_timeout_sec,activity_idle_sec,activity_heartbeat_sec,activity_mask_ip";

if ((await admin.from("member_sessions").select("id").limit(1)).error) {
  console.error("member_sessions tablosu yok: önce supabase/migrations/008_member_activity.sql çalıştırın."); process.exit(2);
}
const { data: settings0 } = await admin.from("app_settings").select(SET_COLS).eq("id", 1).single();
const setSettings = (s) => admin.from("app_settings").update(s).eq("id", 1);

const stamp = Date.now();
async function tempUser(tag, role = "member", ack = true) {
  const email = `e2e-hareket-${tag.toLowerCase()}-${stamp}@argun.test`;
  const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role } });
  if (error) throw error;
  await admin.from("profiles").upsert({ id: data.user.id, email, full_name: `E2E ${tag}`, role });
  if (ack) await admin.from("user_privacy_ack").upsert({ user_id: data.user.id, notice_version: 1 });
  return { id: data.user.id, email, password, name: `E2E ${tag}` };
}
const users = [];
const mk = async (...a) => { const u = await tempUser(...a); users.push(u); return u; };

const browser = await chromium.launch();
async function login(u, { viewport = { width: 1440, height: 950 }, ctx } = {}) {
  const c = ctx ?? (await browser.newContext({ viewport, acceptDownloads: true }));
  const page = await c.newPage();
  page.errs = [];
  page.on("pageerror", (e) => page.errs.push(e.message));
  await page.goto(BASE + "/giris");
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((x) => !x.pathname.startsWith("/giris"), { timeout: 30000 });
  return page;
}
async function apiClient(u) {
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: u.email, password: u.password });
  if (error) throw error;
  return c;
}
/** Sayfada periyodik etkileşim (fare hareketi): sadece "etkileşim oldu" bayrağını tetikler */
async function interact(pages, ms) {
  const end = Date.now() + ms;
  let i = 0;
  while (Date.now() < end) {
    for (const p of pages) await p.mouse.move(100 + (i % 7) * 30, 200 + (i % 5) * 20).catch(() => {});
    i++;
    await wait(Math.min(10_000, Math.max(0, end - Date.now())));
  }
}
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());
const daily = async (uid) => (await admin.from("member_daily_stats").select("*").eq("user_id", uid).eq("date", today()).maybeSingle()).data;
const sessionsOf = async (uid) => (await admin.from("member_sessions").select("*").eq("user_id", uid).order("started_at")).data ?? [];
const events = async (uid, type) => (await admin.from("member_events").select("*").eq("user_id", uid).eq("event_type", type).order("id")).data ?? [];

try {
  const ADM = await mk("Admin", "admin");
  const A = await mk("A"), B = await mk("B");

  // ================================================================ Aşama 1: varsayılan eşikler (30 sn sinyal, 2 dk etkileşim, 5 dk zaman aşımı)
  await setSettings({ activity_heartbeat_sec: 30, activity_idle_sec: 120, activity_timeout_sec: 300 });
  console.log("— Aşama 1: A ve B 3 dakika etkileşimde (B iki sekmeyle)");

  // Başarısız giriş: e-posta A'ya ait
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(BASE + "/giris");
    await p.fill('input[type="email"]', A.email);
    await p.fill('input[type="password"]', "yanlis-sifre-123");
    await p.click('button[type="submit"]');
    await p.getByText("E-posta veya şifre hatalı").waitFor();
    await wait(1500);
    await ctx.close();
    ok("Başarısız giriş, e-posta eşleşen üyeye 'giris_basarisiz' olarak yazılır", (await events(A.id, "giris_basarisiz")).length === 1);
  }

  const pa = await login(A);
  const pb1 = await login(B);
  const pb2 = await pb1.context().newPage();
  await pb2.goto(BASE + "/belgelerim");
  const t0 = Date.now();
  await Promise.all([interact([pa], 182_000), interact([pb1, pb2], 182_000)]);
  const elapsedB = (Date.now() - t0) / 1000;

  // Test 1: çıkış
  await pa.getByRole("button", { name: "Çıkış" }).first().click();
  await pa.waitForURL((x) => x.pathname.startsWith("/giris"), { timeout: 20000 });
  await wait(1500);
  const sa = await sessionsOf(A.id);
  const dA = await daily(A.id);
  ok("Test 1: A'nın girişi oturum ve 'giris' olayı açtı", sa.length === 1 && (await events(A.id, "giris")).length === 1, `oturum: ${sa.length}`);
  ok("Test 1: çıkış 'çıkış yaptı' nedeniyle kapandı", sa[0]?.end_reason === "çıkış yaptı" && !!sa[0]?.ended_at);
  ok("Test 1: 3 dk etkileşim ≈ 3 dk aktif süre (150–240 sn)", dA?.active_seconds >= 150 && dA?.active_seconds <= 240, `${dA?.active_seconds} sn`);
  ok("Test 1: cihaz/tarayıcı ve maskeli IP kaydedildi", sa[0]?.device_type === "masaüstü" && sa[0]?.browser === "Chrome" && (!sa[0]?.ip_full || /x/.test(sa[0]?.ip_masked ?? "")), `${sa[0]?.device_type}/${sa[0]?.browser}/${sa[0]?.ip_masked}`);
  ok("Test 1: sayfa görüntüleme kaydedildi", (await events(A.id, "sayfa_goruntuleme")).length >= 1);

  // Test 4: iki sekme süreyi ikiye katlamaz
  const dB = await daily(B.id);
  const sb = await sessionsOf(B.id);
  ok("Test 4: iki sekme tek oturum kullanır", sb.length === 1, `${sb.length} oturum`);
  ok("Test 4: iki sekmede aktif süre geçen süreyi aşmaz (iki katı değil)", dB?.active_seconds <= elapsedB + 30 && dB?.active_seconds >= 120, `${dB?.active_seconds} sn / geçen ${Math.round(elapsedB)} sn`);

  // Admin özetinde A
  const pad = await login(ADM);
  await pad.goto(BASE + "/yonetim/uye-hareketleri");
  const rowA = pad.getByTestId(`row-${A.id}`);
  await rowA.waitFor({ timeout: 20000 });
  await pad.waitForFunction((id) => document.querySelector(`[data-testid="row-${id}"] [data-cell="today"]`)?.textContent !== "—", A.id, { timeout: 20000 }).catch(() => {});
  const cells = await rowA.evaluate((r) => Object.fromEntries([...r.querySelectorAll("[data-cell]")].map((c) => [c.dataset.cell, c.textContent])));
  ok("Test 1: admin özetinde son giriş görünür", /\d{1,2} \S{3} \d{4}, \d{2}:\d{2}/.test(cells["last-login"] ?? ""), cells["last-login"]);
  ok("Test 1: admin özetinde son çıkış + neden görünür", (cells["last-end"] ?? "").includes("çıkış yaptı"), cells["last-end"]);
  ok("Test 1: admin özetinde bugün ≈ 3 dk", /^(2|3|4) dk$/.test(cells.today ?? ""), cells.today);
  ok("Özet: 'Son güncelleme' etiketi", /Son güncelleme: \d{2}:\d{2}:\d{2}/.test(await pad.getByTestId("updated-at").innerText()));
  ok("Özet: B çevrimiçi rozetli", (await pad.getByTestId(`row-${B.id}`).innerText()).includes("Çevrimiçi"));

  // ================================================================ Test 5: okuma
  console.log("— Test 5: okuma ve indirme");
  const pa2 = await login(A);
  const path = `${A.id}/e2e-hareket-${stamp}.txt`;
  await admin.storage.from("documents").upload(path, Buffer.from("ARGUN hareket testi"), { contentType: "text/plain" });
  const { data: doc } = await admin.from("member_documents").insert({ owner_id: A.id, title: `Hareket Belgesi ${stamp}`, kind: "dosya", file_path: path, original_filename: "hareket.txt", mime_type: "text/plain", size_bytes: 19 }).select().single();
  const ca = await apiClient(A);
  const { data: draft } = await ca.from("report_drafts").insert({ title: `Hareket Taslağı ${stamp}` }).select().single();
  ok("Taslak oluşturma tetikleyiciyle A adına yazılır", (await events(A.id, "taslak_olusturuldu")).some((e) => e.target_id === draft?.id));

  await pb1.goto(BASE + `/belgelerim/${doc.id}`); await wait(2500);
  const r1 = (await admin.from("member_reads").select("*").eq("reader_id", B.id).eq("target_id", doc.id).single()).data;
  ok("B, A'nın belgesini açtı: 1 okuma, sahibi A", r1?.read_count === 1 && r1?.target_owner_id === A.id);
  await wait(1200);
  await pb1.reload(); await wait(2500);
  const r2 = (await admin.from("member_reads").select("*").eq("reader_id", B.id).eq("target_id", doc.id).single()).data;
  ok("10 dk içinde tekrar açma sayıyı artırmaz, son okuma zamanı güncellenir", r2?.read_count === 1 && r2?.last_read_at > r1?.last_read_at, `${r1?.last_read_at} → ${r2?.last_read_at}`);
  await pa2.goto(BASE + `/belgelerim/${doc.id}`); await wait(2500);
  ok("A'nın kendi belgesini açması okuma sayılmaz", !(await admin.from("member_reads").select("*").eq("reader_id", A.id)).data?.length);
  ok("A'nın kendi açması olayda 'kendi' olarak işaretli", (await events(A.id, "belge_acildi")).some((e) => e.metadata?.kendi === true));
  const dl = await pb1.request.post(BASE + `/api/documents/${doc.id}/download`);
  const dlj = await dl.json();
  ok("İndirme ucu imzalı bağlantı verir", dl.ok() && /\/storage\/v1\/object\/sign\/documents\//.test(dlj.url ?? ""));
  const r3 = (await admin.from("member_reads").select("*").eq("reader_id", B.id).eq("target_id", doc.id).single()).data;
  ok("İndirme ayrı sayılır (okuma 1, indirme 1)", r3?.read_count === 1 && r3?.download_count === 1 && (await events(B.id, "belge_indirildi")).length === 1);
  await pb1.goto(BASE + `/rapor-taslaklari/${draft.id}`); await wait(2500);
  ok("B, A'nın taslağını açtı", (await admin.from("member_reads").select("read_count").eq("reader_id", B.id).eq("target_id", draft.id).single()).data?.read_count === 1);
  const prefetch = await pb1.request.post(BASE + "/api/activity/track", { headers: { "Next-Router-Prefetch": "1", "Content-Type": "application/json" }, data: { target: { type: "taslak", id: draft.id } } });
  ok("Prefetch istekleri olay üretmez", prefetch.status() === 204 && (await admin.from("member_reads").select("read_count").eq("reader_id", B.id).eq("target_id", draft.id).single()).data?.read_count === 1);
  const head = await pb1.request.head(BASE + "/api/activity/track");
  ok("HEAD isteği olay üretmez", head.status() >= 400 || head.status() === 405);

  await pad.goto(BASE + "/yonetim/uye-hareketleri/okuma");
  const cell = pad.locator(`[data-cell="${B.id}|${A.id}"]`);
  await cell.waitFor({ timeout: 20000 });
  ok("Okuma matrisi: B → A hücresi 2 okuma (1 indirme)", (await cell.innerText()).replace(/\s/g, "") === "2(1↓)", await cell.innerText());
  await cell.click();
  const detail = await pad.getByTestId("cell-detail").innerText();
  ok("Matris hücresi ayrıntısı belge ve taslağı listeler", detail.includes(`Hareket Belgesi ${stamp}`) && detail.includes(`Hareket Taslağı ${stamp}`) && detail.includes("indirdi"));
  await pad.keyboard.press("Escape");
  const trow = pad.locator(`[data-testid="target-row"][data-title="Hareket Belgesi ${stamp}"]`);
  ok("İçerik listesinde okuyan ve indirme görünür", (await trow.innerText()).includes("E2E B") && (await trow.innerText()).includes("indirdi (1)"));
  ok("A'nın kendi okuması matriste yok ('kendi' hücresi)", (await pad.locator(`[data-cell="${A.id}|${A.id}"]`).count()) === 0);
  await pad.goto(BASE + `/yonetim/uye-hareketleri/uye/${A.id}`);
  await pad.getByTestId("readers-of").getByText("okuyan: E2E B").first().waitFor({ timeout: 20000 }).catch(() => {});
  ok("A'nın detayında 'okuyanlar' listesinde B var", (await pad.getByTestId("readers-of").innerText()).includes("okuyan: E2E B"));
  ok("Detay: oturum listesi ve 'çıkış yaptı'", (await pad.getByTestId("session-list").innerText()).includes("çıkış yaptı"));
  ok("Detay: zaman çizelgesindeki hedefler bağlantı değil", (await pad.getByTestId("event-list").locator("a").count()) === 0 && (await pad.getByTestId("event-row").count()) > 0);

  // ================================================================ Test 6: yetki
  console.log("— Test 6: yetkiler");
  const cb = await apiClient(B);
  for (const t of ["member_sessions", "member_events", "member_reads", "member_daily_stats", "member_active_slots", "user_privacy_ack"]) {
    const r = await cb.from(t).select("*").limit(5);
    ok(`Üye ${t} tablosunu okuyamaz (kendi kaydı dahil)`, !r.error && r.data.length === 0, r.error?.message);
  }
  const ins = await cb.from("member_events").insert({ user_id: A.id, event_type: "giris" });
  ok("Üye olay tablosuna doğrudan yazamaz", !!ins.error, ins.error?.code);
  const ins2 = await cb.from("member_sessions").insert({ user_id: B.id });
  ok("Üye oturum tablosuna doğrudan yazamaz", !!ins2.error);
  const rpc = await cb.rpc("act_log", { p_user: A.id, p_type: "giris" });
  ok("Üye başkası adına olay fonksiyonu çağıramaz", !!rpc.error, rpc.error?.code);
  const rpc2 = await cb.rpc("act_close_stale");
  ok("Üye bakım fonksiyonunu çağıramaz", !!rpc2.error);
  const ov = await cb.rpc("act_overview");
  ok("Üye özet fonksiyonundan veri alamaz", !ov.error && ov.data.length === 0);
  const sA = (await sessionsOf(A.id)).find((s) => !s.ended_at);
  const endOther = await pb1.request.post(BASE + "/api/activity/session", { data: { action: "end", sid: sA.id } });
  ok("Üye başkasının oturumunu kapatamaz", (await endOther.json()).ok === false && !(await admin.from("member_sessions").select("ended_at").eq("id", sA.id).single()).data.ended_at);
  await pb1.request.post(BASE + "/api/activity/track", { data: { type: "quiz_tamamlandi", user_id: A.id, meta: { puan: 3, toplam: 4 } } });
  ok("Gövdedeki kullanıcı yok sayılır: olay çağıranın adına", (await events(B.id, "quiz_tamamlandi")).length === 1 && (await events(A.id, "quiz_tamamlandi")).length === 0);
  ok("Üye CSV dışa aktarmayı indiremez (403)", (await pb1.request.get(BASE + "/api/admin/activity/export")).status() === 403);
  const anonHb = await fetch(BASE + "/api/activity/heartbeat", { method: "POST", body: "{}" });
  ok("Oturumsuz heartbeat 401", anonHb.status === 401);
  const fake = await fetch(BASE + "/api/activity/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "tab_closed", sid: sA.id, token: "0".repeat(48) }) });
  ok("Yanlış anahtarla oturum kapatılamaz", (await fake.json()).ok === false);

  // ================================================================ Test 7: admin sayfaları üyeye kapalı
  await pb1.goto(BASE + "/yonetim/uye-hareketleri/akis");
  await pb1.waitForLoadState("networkidle");
  ok("Test 7: üye admin sayfasından yönlendirilir", !new URL(pb1.url()).pathname.startsWith("/yonetim"), pb1.url());
  ok("Test 7: üyenin menüsünde 'Üye Hareketleri' yok", (await pb1.getByRole("link", { name: "Üye Hareketleri" }).count()) === 0);
  ok("Test 7: adminin menüsünde 'Üye Hareketleri' var", (await pad.getByRole("link", { name: "Üye Hareketleri" }).count()) > 0);
  const mob = await login(B, { viewport: { width: 390, height: 844 } });
  await mob.getByRole("button", { name: "Menü" }).click();
  ok("Test 7: üyenin mobil menüsünde de yok", (await mob.getByRole("link", { name: "Üye Hareketleri" }).count()) === 0);
  await mob.context().close();

  // ================================================================ Test 9: bilgilendirme
  const P = await mk("P", "member", false);
  const pp = await login(P);
  const notice = pp.getByTestId("privacy-notice");
  await notice.waitFor({ timeout: 15000 }).catch(() => {});
  ok("Test 9: ilk girişte bilgilendirme görünür", await notice.isVisible());
  ok("Test 9: bilgilendirme toplanmayanları söyler", (await notice.innerText()).includes("tuş vuruşları"));
  await pp.getByRole("button", { name: "Anladım" }).click();
  await pp.reload(); await wait(3000);
  ok("Test 9: 'Anladım' sonrası bir daha görünmez", !(await notice.isVisible()) && !!(await admin.from("user_privacy_ack").select("user_id").eq("user_id", P.id).maybeSingle()).data);
  await pp.context().close();

  // ================================================================ Test 11: CSV filtreleri yansıtır
  await pad.goto(BASE + "/yonetim/uye-hareketleri/akis");
  await pad.getByTestId("feed-user").selectOption(A.id);
  await pad.getByTestId("feed-type").selectOption("giris");
  await pad.waitForFunction(() => /^\d+ hareket$/.test(document.querySelector('[data-testid="feed-count"]')?.textContent ?? ""), null, { timeout: 15000 });
  await wait(1500);
  const shown = Number((await pad.getByTestId("feed-count").innerText()).split(" ")[0]);
  const [download] = await Promise.all([pad.waitForEvent("download"), pad.getByTestId("csv-export").click()]);
  const csv = readFileSync(await download.path(), "utf8").replace(/^﻿/, "").trim().split(/\r?\n/);
  ok("Test 11: CSV satır sayısı ekrandaki filtreyle aynı", csv.length - 1 === shown && shown === 2, `${csv.length - 1} / ${shown}`);
  ok("Test 11: CSV'deki her satır seçilen üye ve tür", csv.slice(1).every((l) => l.includes("E2E A") && l.includes("Giriş yaptı")));
  ok("Akış satırları bağlantı içermez", (await pad.getByTestId("event-list").locator("a").count()) === 0);

  // ================================================================ Test 10: dar ekranlar
  for (const w of [360, 390, 768, 1024, 1440]) {
    const pm = await login(ADM, { viewport: { width: w, height: 900 } });
    let bad = [];
    for (const u of ["/yonetim/uye-hareketleri", `/yonetim/uye-hareketleri/uye/${A.id}`, "/yonetim/uye-hareketleri/okuma", "/yonetim/uye-hareketleri/akis", "/yonetim/uye-hareketleri/ayarlar"]) {
      await pm.goto(BASE + u);
      await pm.waitForLoadState("networkidle").catch(() => {});
      await wait(800);
      const o = await pm.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (o > 1) bad.push(`${u} +${o}px`);
    }
    ok(`Test 10: ${w}px genişlikte yatay taşma yok`, bad.length === 0, bad.join(", "));
    if (w === 360) {
      await pm.goto(BASE + "/yonetim/uye-hareketleri");
      await pm.getByTestId(`card-${A.id}`).waitFor({ timeout: 15000 }).catch(() => {});
      ok("Test 10: 360px'te üye tablosu karta dönüşür", await pm.getByTestId(`card-${A.id}`).isVisible());
      const small = await pm.evaluate(() => [...document.querySelectorAll("main button, main a, main select, main input")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 44 && !e.closest("table") && !e.closest(".sr-only"); }).map((e) => (e.textContent || e.getAttribute("aria-label") || e.tagName).trim().slice(0, 20)));
      ok("Test 10: dokunma hedefleri ≥ 44 px", small.length === 0, small.join(" | "));
    }
    await pm.context().close();
  }
  for (const p of [pa, pa2, pb1, pad]) if (p.errs.length) ok("Sayfa hatası yok", false, p.errs.join(" | "));

  // ================================================================ Aşama 2: düşük eşikler (5 sn sinyal, 10 sn etkileşim, 60 sn zaman aşımı)
  console.log("— Aşama 2: boşta sekme, sessiz kapanış, normal sekme kapanışı (~80 sn)");
  await setSettings({ activity_heartbeat_sec: 5, activity_idle_sec: 10, activity_timeout_sec: 60 });
  const C = await mk("C"), D = await mk("D"), E = await mk("E");
  const pc = await login(C);
  const pdd = await login(D);
  const pe = await login(E);
  await interact([pdd, pe], 12_000);
  // D: sinyal kesilir (sendBeacon devre dışı + istek engelli) ve sekme sessizce kapanır
  await pdd.evaluate(() => { navigator.sendBeacon = () => true; });
  await pdd.context().route("**/api/activity/**", (r) => r.abort());
  await pdd.context().close();
  // E: sekme normal kapanır (pagehide → "sekme kapandı" bildirimi)
  await pe.close({ runBeforeUnload: true });
  const idleStart = Date.now();
  await wait(80_000);
  const idleWall = (Date.now() - idleStart) / 1000;
  await admin.rpc("act_close_stale");
  const dC = await daily(C.id);
  const sC = await sessionsOf(C.id);
  ok("Test 3: boşta açık sekme süre biriktirmez (eşik + 1 sinyal kadar)", (dC?.active_seconds ?? 0) <= 20 && sC[0] && !sC[0].ended_at, `${dC?.active_seconds} sn aktif / ${Math.round(idleWall)} sn açık`);
  ok("Test 3: boşta sekme çevrimiçi kalır (sinyal sürer)", new Date(sC[0]?.last_seen_at).getTime() > Date.now() - 30_000);
  const sD = (await sessionsOf(D.id))[0];
  ok("Test 2: sessiz kapanış → 'zaman aşımı'", sD?.end_reason === "zaman aşımı", sD?.end_reason);
  ok("Test 2: bitiş zamanı = son sinyal zamanı", sD?.ended_at && sD.ended_at === sD.last_seen_at);
  const sE = (await sessionsOf(E.id))[0];
  ok("Sekme kapanışı bildirimi → 'sekme kapandı'", sE?.end_reason === "sekme kapandı", sE?.end_reason);
  await pad.goto(BASE + `/yonetim/uye-hareketleri/uye/${D.id}`);
  await pad.getByTestId("session-row").first().waitFor({ timeout: 15000 }).catch(() => {});
  ok("Test 2: admin detayında 'zaman aşımı' görünür", (await pad.getByTestId("session-list").innerText()).includes("zaman aşımı"));
  await pc.context().close();
} catch (e) {
  ok("Beklenmeyen hata", false, e.stack?.split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await setSettings(settings0);
  const ids = users.map((u) => u.id);
  const { data: docs } = await admin.from("member_documents").select("id,file_path").in("owner_id", ids);
  const paths = (docs ?? []).map((d) => d.file_path).filter(Boolean);
  if (paths.length) await admin.storage.from("documents").remove(paths);
  if (docs?.length) await admin.from("member_documents").delete().in("id", docs.map((d) => d.id));
  await admin.from("report_drafts").delete().in("owner_id", ids);
  await admin.from("activity_log").delete().in("actor_id", ids);
  // Hareket kayıtları profillere bağlı (cascade); yine de açıkça silinir
  await admin.from("member_events").delete().in("user_id", ids);
  await admin.from("member_reads").delete().in("reader_id", ids);
  await admin.from("member_sessions").delete().in("user_id", ids);
  await admin.from("member_daily_stats").delete().in("user_id", ids);
  await admin.from("member_active_slots").delete().in("user_id", ids);
  for (const u of users) { await admin.auth.admin.deleteUser(u.id); await admin.from("profiles").delete().eq("id", u.id); }
  const left = (await admin.from("member_events").select("id", { count: "exact", head: true }).in("user_id", ids)).count;
  const s1 = (await admin.from("app_settings").select(SET_COLS).eq("id", 1).single()).data;
  console.log(`temizlik: ${users.length} geçici kullanıcı ve kayıtları silindi, kalan olay ${left ?? 0}; ayarlar eski değerinde: ${JSON.stringify(s1) === JSON.stringify(settings0)}`);
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti`);
  process.exit(failed ? 1 : 0);
}
