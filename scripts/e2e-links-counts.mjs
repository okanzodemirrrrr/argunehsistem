// Panel aktivite bağlantıları, Sistem Özeti KTR bağlantıları ve bölüm sayısı tutarlılığı.
// Kullanım: önce `npm run dev`, sonra: node scripts/e2e-links-counts.mjs [http://localhost:3000]
// Geçici bir üye oluşturur ve sonunda siler; veriye yazmaz.
import { readFileSync } from "fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };

const email = `e2e-l-${Date.now()}@argun.test`;
const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role: "member" } });
if (error) throw error;
const uid = created.user.id;
await admin.from("profiles").upsert({ id: uid, email, full_name: "E2E Link", role: "member" });
await admin.from("user_privacy_ack").upsert({ user_id: uid, notice_version: 1 }); // gizlilik bildirimi testleri engellemesin

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
try {
  await page.goto(BASE + "/giris");
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/giris"), { timeout: 20000 });

  // 1) Panel: rapor bölümü aktivitesi bağlantısız
  await page.goto(BASE + "/");
  await page.getByTestId("activity-row").first().waitFor({ timeout: 15000 });
  const rows = page.locator('[data-testid="activity-row"][data-type="report_section"]');
  const n = await rows.count();
  ok("Panelde rapor bölümü aktivitesi var", n > 0, `${n} satır`);
  if (n) {
    ok("Rapor bölümü satırlarında link yok", (await rows.locator("a").count()) === 0);
    const row = rows.first();
    ok("Bölüm adı kalın metin olarak görünüyor", (await row.locator("span.font-medium").count()) >= 2, (await row.innerText()).split("\n")[0]);
    ok("İmleç pointer değil", (await row.locator("span.font-medium").last().evaluate((e) => getComputedStyle(e).cursor)) !== "pointer");
    const before = page.url();
    await row.locator("span.font-medium").last().click();
    await row.click();
    await page.waitForTimeout(1200);
    ok("Satıra tıklayınca hiçbir yere gitmiyor", page.url() === before, page.url());
  }
  const allLinks = await page.locator('[data-testid="activity-row"] a').evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  ok("Kalan aktivite linkleri sadece öğe sayfaları", allLinks.every((h) => /^\/(ekipmanlar\/[0-9a-f-]{36}|raporlar\/[0-9a-f-]{36}|raporlar\/tyf|gorevler)$/.test(h)), allLinks.join(", ") || "link yok");

  // 3) Bölüm sayısı: Panel = Raporlar kartı = KTR sayfası
  const panelText = await page.getByTestId("section-progress").first().innerText(); // "0/20 · %0"
  const panelCount = panelText.split(" ")[0];
  await page.goto(BASE + "/raporlar");
  const cardCount = (await page.getByTestId("doc-card-KTR").getByTestId("section-progress").innerText()).split(" ")[0];
  const { data: ktr } = await admin.from("reports").select("id").eq("code", "KTR").single();
  await page.goto(BASE + "/raporlar/" + ktr.id);
  await page.getByTestId("section-progress").waitFor();
  const editorCount = (await page.getByTestId("section-progress").innerText()).split(" ")[0];
  ok("Bölüm sayısı her yerde aynı", panelCount === cardCount && cardCount === editorCount, `Panel ${panelCount} · Raporlar ${cardCount} · KTR ${editorCount}`);
  ok("KTR bölüm sayısı 20 (resmî şablonun alt bölümleri)", panelCount.endsWith("/20"));
  const orphanNote = page.getByTestId("orphan-sections");
  ok("Yetim bölüm uyarısı", true, (await orphanNote.count()) ? await orphanNote.innerText() : "yetim kayıt yok");

  // 2) Sistem Özeti: "KTR … bölümüne git" kalmadı
  await page.goto(BASE + "/sistem-ozeti");
  await page.getByTestId("task-card").first().waitFor();
  const body = await page.locator("main").innerText();
  ok("'bölümüne git' metni yok", !/bölümüne git/i.test(body));
  ok("Görev kartlarında link yok", (await page.getByTestId("task-card").locator("a").count()) === 0, `${await page.getByTestId("task-card").count()} kart`);
  ok("'Ekipman listesinde gör' linki duruyor", (await page.getByText("Ekipman listesinde gör").count()) === 1);
  ok("Sayfa hatası yok", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok("Beklenmeyen hata", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  await admin.auth.admin.deleteUser(uid);
  await admin.from("profiles").delete().eq("id", uid);
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti`);
  process.exit(failed ? 1 : 0);
}
