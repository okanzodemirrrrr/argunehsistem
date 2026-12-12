// TYF sayfasının Playwright kontrolü.
// Kullanım: önce `npm run dev`, sonra:
//   node scripts/e2e-tyf.mjs          -> canlı veritabanı (RUN_v2_hepsi.sql çalıştırılmış olmalı); dokunduğu cevapları geri yükler
//   node scripts/e2e-tyf.mjs --mock   -> tyf_questions / tyf_answers bellekte taklit edilir
// Geçici bir üye ve geçici bir admin oluşturur, sonunda siler.
import { readFileSync } from "fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const MOCK = process.argv.includes("--mock");
const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const tpl = JSON.parse(readFileSync("src/content/tyf-2026.json", "utf8"));
const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };
const norm = (s) => s.replace(/\s+/g, " ").trim();

if (!MOCK && (await admin.from("tyf_questions").select("id").limit(1)).error) {
  console.error("tyf_questions yok: önce supabase/RUN_v2_hepsi.sql çalıştırın veya --mock kullanın."); process.exit(2);
}

// ---- bellek içi tablolar ----
const mem = {
  questions: tpl.questions.map((q) => ({ id: crypto.randomUUID(), question_no: q.no, grp: q.group, title: q.title, help: q.help, fields: q.fields, char_limit: q.char_limit, warning: q.warning ?? null, suggest: q.suggest, template: tpl.source, updated_by: null, updated_at: new Date().toISOString() })),
  answers: new Map(),
};
async function mockRoutes(page) {
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const one = (route) => route.request().headers()["accept"]?.includes("vnd.pgrst.object");
  await page.route(/\/rest\/v1\/tyf_questions(\?|$)/, async (route) => {
    const r = route.request();
    if (r.method() === "GET") return json(route, mem.questions);
    if (r.method() === "PATCH") {
      const id = new URL(r.url()).searchParams.get("id").replace(/^eq\./, "");
      const q = mem.questions.find((x) => x.id === id); Object.assign(q, r.postDataJSON(), { updated_at: new Date().toISOString() });
      return json(route, one(route) ? q : [q]);
    }
    return route.continue();
  });
  await page.route(/\/rest\/v1\/tyf_answers(\?|$)/, async (route) => {
    const r = route.request();
    if (r.method() === "GET") return json(route, [...mem.answers.values()]);
    if (r.method() === "POST") {
      const body = r.postDataJSON(); const rows = Array.isArray(body) ? body : [body];
      const out = rows.map((b) => { const cur = mem.answers.get(b.question_no) ?? { id: crypto.randomUUID() }; const row = { ...cur, ...b, updated_by: null, updated_at: new Date().toISOString() }; mem.answers.set(b.question_no, row); return row; });
      return json(route, one(route) ? out[0] : out, 201);
    }
    return route.continue();
  });
}

// ---- geçici kullanıcılar ----
async function tempUser(role) {
  const email = `e2e-tyf-${role}-${Date.now()}@argun.test`;
  const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role } });
  if (error) throw error;
  await admin.from("profiles").upsert({ id: data.user.id, email, full_name: `E2E TYF ${role}`, role });
  await admin.from("user_privacy_ack").upsert({ user_id: data.user.id, notice_version: 1 }); // gizlilik bildirimi testleri engellemesin
  return { id: data.user.id, email, password };
}
const member = await tempUser("member");
const adminUser = await tempUser("admin");
const liveBackup = MOCK ? null : (await admin.from("tyf_answers").select("question_no,values,ready").in("question_no", [2, 3, 6, 15])).data;
const liveQ2 = MOCK ? null : (await admin.from("tyf_questions").select("char_limit").eq("question_no", 2).single()).data;

const browser = await chromium.launch();
async function login(u) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  if (MOCK) await mockRoutes(page);
  await page.goto(BASE + "/giris");
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((x) => !x.pathname.startsWith("/giris"), { timeout: 20000 });
  return page;
}
const clip = async (page) => (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
const card = (page, n) => page.getByTestId(`tyf-${n}`);

try {
  const page = await login(member);
  await page.goto(BASE + "/raporlar/tyf");
  await card(page, 23).waitFor({ timeout: 15000 });

  // Şablon metinleri ve limitler
  ok("23 soru kartı", (await page.locator('[data-testid^="tyf-"][id^="soru-"]').count()) === 23);
  let allMatch = true; const bad = [];
  for (const q of tpl.questions) {
    const t = norm(await card(page, q.no).getByTestId("tyf-question").innerText());
    if (!t.includes(norm(q.title)) || (q.help && !t.includes(norm(q.help)))) { allMatch = false; bad.push(q.no); }
  }
  ok("23 sorunun tam metni ve yardım metni şablonla birebir", allMatch, bad.length ? `farklı: ${bad.join(",")}` : "");
  ok("Soru 10 limiti 750", (await card(page, 10).getByTestId("count-cevap").innerText()) === "0 / 750");
  ok("Soru 2 limiti 300", (await card(page, 2).getByTestId("count-cevap").innerText()) === "0 / 300");
  ok("Soru 17 alan limitleri 500", (await card(page, 17).getByTestId("count-kar_guc").innerText()) === "0 / 500");
  ok("Üyeye soru metni/limit girişi yok", (await page.getByLabel("Soru metni").count()) === 0 && (await page.getByLabel("Karakter sınırı").count()) === 0);
  ok("Eski 'şablondan girin' uyarısı yok", !(await page.locator("main").innerText()).includes("şablondan girin"));
  ok("Bilgi kutusu", (await page.getByTestId("tyf-info").innerText()).includes("Kaynak: EH 2026 TYF Örnek Şablonu"));
  ok("Soru 4 sarı not kutusu", (await card(page, 4).innerText()).includes("Tümüyle hazır sistem çözümleri ve SDR'ların hazır kullanıcı arayüzleri"));
  ok("Şablonu düzenle düğmesi üyede yok", (await page.getByRole("button", { name: /Şablonu düzenle/ }).count()) === 0);
  ok("Gruplar ve hızlı gezinme", (await page.getByTestId("tyf-nav").locator("a").count()) === 23 && (await page.locator("main").innerText()).includes("ELEKTRONİK TAARRUZ (16–23)"));

  // Soru 3: onay kutuları ve "Diğer"
  const q3 = card(page, 3);
  await q3.getByLabel("Elektronik Destek: Sinyal Tespiti").check();
  await q3.getByLabel("Elektronik Destek: Yön Bulma (DF)").check();
  ok("Diğer seçilmeden ek alan yok", (await q3.getByLabel("Elektronik Destek: Diğer", { exact: true }).count()) === 1 && (await q3.locator('textarea[aria-label="Elektronik Destek: Diğer"]').count()) === 0);
  await q3.getByLabel("Elektronik Destek: Diğer", { exact: true }).check();
  await q3.locator('textarea[aria-label="Elektronik Destek: Diğer"]').fill("Spektrum kaydı");
  ok("Diğer seçilince metin alanı açıldı (limit 300)", (await q3.getByTestId("count-ed_diger").innerText()) === "14 / 300");
  await q3.getByLabel("Elektronik Taarruz: GNSS Aldatma").check();

  // Soru 6: koşullu alanlar
  const q6 = card(page, 6);
  await q6.getByLabel("Karada, Mobil").check();
  ok("Mobil seçilince 'Mobil ise platformu belirtiniz' göründü", await q6.getByLabel("Mobil ise platformu belirtiniz").isVisible());
  await q6.getByLabel("Havada (İHA vb.)").check();
  ok("Havada seçilince mobil alanı gizlendi, hava alanı göründü", (await q6.getByLabel("Mobil ise platformu belirtiniz").count()) === 0 && await q6.getByLabel("Havada ise platformu belirtiniz").isVisible());
  await q6.getByLabel("Havada ise platformu belirtiniz").fill("Çok rotorlu İHA");
  ok("Kullanım Şekli ve görsel alanı her zaman var", await q6.getByLabel("Kullanım Şekli").isVisible() && (await q6.innerText()).includes("Kullanım şeklini belirten görsel"));

  // Soru 2: sayaç, limit aşımı ve kopyalama
  const q2 = card(page, 2);
  const long = "x".repeat(310);
  await q2.getByLabel("Soru 2 cevabı").fill(long);
  ok("Sayaç limit aşımında kırmızı", (await q2.getByTestId("count-cevap").innerText()) === "310 / 300 (10 fazla)" && (await q2.getByTestId("count-cevap").getAttribute("class")).includes("text-err"));
  await q2.getByRole("button", { name: "Kopyala" }).click();
  ok("Limit aşımında kopyala uyarı veriyor (engellemiyor)", (await q2.getByTestId("tyf-msg").innerText()).includes("limit aşıldı") && (await clip(page)) === long);
  const answer2 = "Sistem 1 adet ED ve 1 adet ET sisteminden oluşur.";
  await q2.getByLabel("Soru 2 cevabı").fill(answer2);
  await q2.getByRole("button", { name: "Kopyala" }).click();
  ok("Kopyala panoya cevabı yazdı", (await clip(page)) === answer2);
  ok("Durum Taslak", (await q2.getByTestId("tyf-status").innerText()) === "Taslak");
  await q2.getByLabel("Soru 2 hazır").check();
  ok("Hazır işaretlenince durum ve ilerleme güncellendi", (await q2.getByTestId("tyf-status").innerText()) === "Hazır" && (await page.locator("main").innerText()).includes("1/23 soru hazır"));

  // Ekipmanlardan öner (veri yoksa uydurmaz)
  const { count: eqCount } = await admin.from("equipment").select("id", { count: "exact", head: true });
  await card(page, 15).getByRole("button", { name: "Ekipmanlardan öner" }).click();
  const msg15 = await card(page, 15).getByTestId("tyf-msg").innerText();
  ok("Ekipmanlardan öner", eqCount ? msg15.includes("Taslak eklendi") || msg15.includes("Henüz ekipman verisi yok") : msg15 === "Henüz ekipman verisi yok.", msg15);
  ok("Öneri olmayan soruda düğme yok", (await card(page, 9).getByRole("button", { name: "Ekipmanlardan öner" }).count()) === 0);

  // Tümünü kopyala
  await page.waitForTimeout(1500); // otomatik kayıt
  await page.getByRole("button", { name: "Tümünü KYS formatında kopyala" }).click();
  const all = await clip(page);
  ok("Tümünü KYS formatında kopyala", all.includes("Soru 2 - Yarışmaya katılacak olan EH Sistemi kaç adet Sistem'den oluşmaktadır?\n" + answer2) && all.includes("Elektronik Destek: Sinyal Tespiti, Yön Bulma (DF), Diğer") && all.includes("Soru 23 - "));
  ok("Ekip içi not KYS metnine girmiyor", !all.includes("Ekip içi not"));

  // Yenile: kayıt duruyor mu
  await page.reload();
  await card(page, 23).waitFor();
  ok("Yenileme sonrası Soru 2 cevabı duruyor", (await card(page, 2).getByLabel("Soru 2 cevabı").inputValue()) === answer2);
  ok("Yenileme sonrası Hazır durumu duruyor", (await card(page, 2).getByTestId("tyf-status").innerText()) === "Hazır");
  ok("Yenileme sonrası onay kutuları duruyor", await card(page, 3).getByLabel("Elektronik Destek: Yön Bulma (DF)").isChecked() && (await card(page, 3).locator('textarea[aria-label="Elektronik Destek: Diğer"]').inputValue()) === "Spektrum kaydı");
  ok("Yenileme sonrası koşullu alan duruyor", await card(page, 6).getByLabel("Havada (İHA vb.)").isChecked() && (await card(page, 6).getByLabel("Havada ise platformu belirtiniz").inputValue()) === "Çok rotorlu İHA");

  // Raporlar kartı
  await page.goto(BASE + "/raporlar");
  ok("Raporlar TYF kartı '1/23 soru hazır'", (await page.getByTestId("tyf-ready").innerText()) === "1/23 soru hazır");
  ok("Üye sayfasında hata yok", page.errors.length === 0, page.errors.join(" | "));

  // Admin: şablonu düzenle
  const ap = await login(adminUser);
  await ap.goto(BASE + "/raporlar/tyf");
  await card(ap, 2).waitFor();
  await ap.getByRole("button", { name: "Şablonu düzenle" }).click();
  const ed = card(ap, 2).getByTestId("tyf-template-editor");
  ok("Admin şablon düzenleyicisi açıldı", await ed.isVisible());
  await ed.getByLabel("Karakter limiti").fill("350");
  await ed.getByRole("button", { name: "Şablonu kaydet" }).click();
  await ed.getByText("Kaydedildi").waitFor();
  await ap.getByRole("button", { name: /Şablon düzenleme açık/ }).click();
  ok("Admin limiti değiştirince sayaç güncellendi", (await card(ap, 2).getByTestId("count-cevap").innerText()).endsWith("/ 350"));
  ok("Admin sayfasında hata yok", ap.errors.length === 0, ap.errors.join(" | "));
} catch (e) {
  ok("Beklenmeyen hata", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  if (!MOCK) {
    for (const r of liveBackup ?? []) await admin.from("tyf_answers").update({ values: r.values, ready: r.ready }).eq("question_no", r.question_no);
    if (liveQ2) await admin.from("tyf_questions").update({ char_limit: liveQ2.char_limit }).eq("question_no", 2);
  }
  for (const u of [member, adminUser]) {
    await admin.from("activity_log").delete().eq("actor_id", u.id);
    await admin.auth.admin.deleteUser(u.id);
    await admin.from("profiles").delete().eq("id", u.id);
  }
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti${MOCK ? " (mock modu)" : ""}`);
  process.exit(failed ? 1 : 0);
}
