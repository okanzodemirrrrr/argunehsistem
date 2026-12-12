// Ana akışların uçtan uca kontrolü (Playwright).
// Kullanım: önce `npm run dev` (veya `npm start`), sonra: node scripts/e2e-check.mjs [http://localhost:3000]
// Geçici bir üye oluşturur, testleri yapar, oluşturduğu her şeyi ve üyeyi siler.
// Kurulum (/api/setup) ve admin hesabına dokunmaz.
import { readFileSync, readdirSync, unlinkSync } from "fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv[2] ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const results = [];
const ok = (name, cond, extra = "") => { results.push({ name, ok: !!cond, extra }); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };

// Ön koşul: migration çalıştırılmış mı?
const pre = await admin.from("equipment_specs").select("id").limit(1);
if (pre.error) { console.error("equipment_specs yok: önce supabase/migrations/002_v2.sql ve 003_system_content_seed.sql çalıştırılmalı."); process.exit(2); }

const email = `e2e-${Date.now()}@argun.test`;
const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
const { data: created, error: cErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role: "member" }, user_metadata: { full_name: "E2E Test" } });
if (cErr) throw cErr;
const uid = created.user.id;
await admin.from("profiles").upsert({ id: uid, email, full_name: "E2E Test", role: "member", can_edit_content: true });
await admin.from("user_privacy_ack").upsert({ user_id: uid, notice_version: 1 }); // gizlilik bildirimi testleri engellemesin

const browser = await chromium.launch();
const ctx = await browser.newContext({ acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let eqId = null;
const tyfBackup = await admin.from("tyf_answers").select("question_no,values,ready").in("question_no", [17, 23]);

try {
  // Giriş
  await page.goto(BASE + "/giris");
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/giris"), { timeout: 20000 });
  ok("Giriş", true);

  // SwaP başlangıç
  await page.goto(BASE + "/swap");
  const swapBefore = await page.getByTestId("swap-weight-ET").innerText();

  // Ekipman oluştur: kategori seç -> önerilen satırlar
  await page.goto(BASE + "/ekipmanlar/yeni");
  await page.getByLabel("Ad *").fill("E2E Test Vericisi");
  await page.getByLabel("Kategori").selectOption("ET");
  await page.waitForTimeout(200);
  const keys = await page.getByLabel("Anahtar").evaluateAll((els) => els.map((e) => e.value));
  ok("ET kategorisi önerilen satırları ekledi", ["Frekans aralığı", "Çıkış gücü", "Kazanç", "Anten kazancı", "Boyut", "Ağırlık", "Güç çekimi"].every((k) => keys.includes(k)), keys.join(", "));
  const row = (k) => page.getByTestId("spec-row").filter({ has: page.locator(`input[aria-label="Anahtar"][value="${k}"]`) });
  await row("Çıkış gücü").getByLabel("Değer").fill("2");
  ok("W→dBm karşılığı gösteriliyor", (await row("Çıkış gücü").innerText()).includes("33.01 dBm"));
  await row("Ağırlık").getByLabel("Değer").fill("1,5");
  await row("Güç çekimi").getByLabel("Değer").fill("12");
  await row("Boyut").getByLabel("Değer").fill("120 x 80");
  ok("Boyut biçim uyarısı (engellemeden)", (await row("Boyut").innerText()).includes("Biçim"));
  await row("Boyut").getByLabel("Değer").fill("120 x 80 x 30");
  await page.getByRole("button", { name: "Değer ekle" }).click();
  const last = page.getByTestId("spec-row").last();
  await last.getByLabel("Anahtar").fill("Tork");
  await last.getByLabel("Değer").fill("2.4");
  await last.getByLabel("Birim").fill("Nm");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await page.waitForURL(/\/ekipmanlar\/[0-9a-f-]{36}$/, { timeout: 20000 });
  eqId = page.url().split("/").pop();
  await page.getByTestId("spec-table").waitFor();
  const table = await page.getByTestId("spec-table").innerText();
  ok("Detayda Tork 2.4 Nm", table.includes("Tork") && table.includes("2.4 Nm"));
  ok("Boş önerilen satırlar kaydedilmedi", !table.includes("Kazanç") && !table.includes("Anten kazancı"));
  const { data: specs } = await admin.from("equipment_specs").select("*").eq("equipment_id", eqId);
  ok("value_number virgüllü değerden hesaplandı", specs.find((s) => s.key === "Ağırlık")?.value_number == 1.5);
  ok("Standart anahtarın raporda kullanımı otomatik", specs.find((s) => s.key === "Çıkış gücü")?.report_use === "both");

  // Kart: en fazla 4 satır ve "+N daha"
  await page.goto(BASE + "/ekipmanlar?q=E2E Test Vericisi");
  const card = page.getByTestId("equipment-card").filter({ hasText: "E2E Test Vericisi" });
  const cardText = await card.innerText();
  ok("Kartta öncelikli değerler ve +N daha", cardText.includes("Çıkış gücü") && cardText.includes("+1 daha"), cardText.replace(/\n/g, " | "));
  await page.getByPlaceholder("Ara (ad, anahtar, değer)…").fill("Nm");
  ok("Arama değer/birimde de çalışıyor", (await page.getByTestId("equipment-card").filter({ hasText: "E2E Test Vericisi" }).count()) === 1);

  // CSV dinamik sütun
  await page.getByPlaceholder("Ara (ad, anahtar, değer)…").fill("E2E Test Vericisi");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "CSV" }).click()]);
  const csv = readFileSync(await dl.path(), "utf8");
  const [head, line] = csv.replace(/^﻿/, "").split("\n");
  const cols = head.split(";").map((x) => x.replace(/"/g, ""));
  const vals = line.split(";").map((x) => x.replace(/"/g, ""));
  ok("CSV'de Tork sütunu = '2.4 Nm'", vals[cols.indexOf("Tork")] === "2.4 Nm");

  // SwaP toplamı
  await page.goto(BASE + "/swap");
  const swapAfter = await page.getByTestId("swap-weight-ET").innerText();
  const n = (s) => Number(s.replace(/[^\d,]/g, "").replace(",", "."));
  ok("SwaP ET ağırlığı 1,5 kg arttı", Math.abs(n(swapAfter) - n(swapBefore) - 1.5) < 1e-6, `${swapBefore} → ${swapAfter}`);

  // Aktivite: teknik değer farkı
  await page.goto(BASE + "/ekipmanlar/" + eqId);
  await page.getByRole("button", { name: /Düzenle/ }).first().click();
  await row("Çıkış gücü").getByLabel("Değer").fill("3");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await page.waitForTimeout(1500);
  const { data: act } = await admin.from("activity_log").select("*").eq("entity_id", eqId);
  ok("Aktivite 2 dk içinde tek satırda birleşti", act.length === 1, `${act.length} satır`);
  ok("Aktivitede eski → yeni farkı", (act[0]?.details?.diff ?? []).some((d) => d.key === "Çıkış gücü" && d.old === "2 W" && d.new === "3 W"), JSON.stringify(act[0]?.details?.diff ?? []).slice(0, 300));

  // Raporlar dizini
  await page.goto(BASE + "/raporlar");
  await page.getByTestId("doc-card-TYF").waitFor({ timeout: 15000 });
  for (const c of ["KTR", "TYF", "Video"]) ok(`Raporlar: ${c} kartı`, await page.getByTestId(`doc-card-${c}`).isVisible());
  await page.getByTestId("deadlines").locator("tr").nth(5).waitFor({ timeout: 15000 }).catch(() => {});
  ok("Takvim tablosu", (await page.getByTestId("deadlines").locator("tr").count()) >= 6);

  // /tyf yönlendirmesi + TYF önerisi
  await page.goto(BASE + "/tyf");
  ok("/tyf → /raporlar/tyf", page.url().endsWith("/raporlar/tyf"));
  const q17 = page.getByTestId("tyf-17");
  await q17.getByRole("button", { name: "Ekipmanlardan öner" }).click();
  const ans = await q17.getByLabel("Karıştırma için Bant Başına RF Çıkış Gücü").inputValue();
  ok("TYF Soru 17 önerisi eklendi", ans.includes("E2E Test Vericisi") && ans.includes("3 W"), ans.split("\n").find((l) => l.includes("E2E")) ?? "");
  ok("Karakter sayacı güncellendi", (await q17.getByTestId("count-kar_guc").innerText()).startsWith(String(ans.length)));
  const q23 = page.getByTestId("tyf-23");
  await q23.getByRole("button", { name: "Ekipmanlardan öner" }).click();
  ok("TYF Soru 23 SwaP önerisi", (await q23.getByLabel("Soru 23 cevabı").inputValue()).includes("Toplam ağırlık"));
  await page.waitForTimeout(1500);

  // Video
  await page.goto(BASE + "/raporlar/video");
  ok("Video sahne toplamı", (await page.getByTestId("video-total").innerText()).includes("/ 15:00"));

  // KTR: puan rozetleri + rehber
  const { data: ktr } = await admin.from("reports").select("id").eq("code", "KTR").single();
  const { data: s44 } = await admin.from("report_sections").select("id").eq("report_id", ktr.id).eq("number", "4.4").single();
  await page.goto(`${BASE}/raporlar/${ktr.id}#${s44.id}`);
  await page.getByTestId("points-badge").first().waitFor();
  ok("KTR puan rozetleri", (await page.getByTestId("points-badge").count()) === 6);
  await page.getByRole("button", { name: "Ne isteniyor?" }).click();
  ok("4.4 rehberi + ED/ET hatırlatması", (await page.getByTestId("guidance").innerText()).includes("alternatiflerle karşılaştır"));
  const pdf = await page.request.get(`${BASE}/api/pdf/${ktr.id}`);
  ok("KTR PDF", pdf.status() === 200 && (await pdf.body()).subarray(0, 4).toString() === "%PDF", `sayfa: ${pdf.headers()["x-page-count"]}`);

  // Sistem Özeti
  await page.goto(BASE + "/sistem-ozeti");
  await page.getByTestId("block-et-pa").click();
  ok("Blok paneli", (await page.getByTestId("block-panel").innerText()).includes("Güç Yükselteci"));
  ok("9 görev kartı", (await page.getByTestId("task-card").count()) === 9);
  await page.getByLabel("Sözlükte ara").fill("TDOA");
  await page.waitForTimeout(300);
  const gl = await page.getByTestId("glossary").innerText();
  ok("Sözlük araması", gl.toLocaleLowerCase("tr").includes("varış") && !gl.includes("Faraday"), gl.slice(0, 160).replace(/\n/g, " | "));
  ok("Güvenli test kutusu", (await page.getByTestId("safety-box").innerText()).includes("havalimanı"));
  const quiz = page.getByTestId("quiz");
  const qs = await quiz.locator("ol > li").count();
  for (let i = 0; i < qs; i++) await quiz.locator("ol > li").nth(i).locator('input[type="radio"]').first().check();
  await quiz.getByRole("button", { name: /Sonucu gör/ }).click();
  ok("Quiz sonuç ekranı", await page.getByTestId("quiz-result").isVisible());
  ok("Sayfa hatası yok", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok("Beklenmeyen hata", false, e.message);
} finally {
  await browser.close();
  // Temizlik: test ekipmanı (specs cascade), test aktiviteleri, TYF 17/23'ün eski hali, test üyesi
  if (eqId) await admin.from("equipment").delete().eq("id", eqId);
  for (const r of tyfBackup.data ?? []) await admin.from("tyf_answers").update({ values: r.values, ready: r.ready }).eq("question_no", r.question_no);
  await admin.from("activity_log").delete().eq("actor_id", uid);
  await admin.auth.admin.deleteUser(uid);
  await admin.from("profiles").delete().eq("id", uid);
  try { for (const f of readdirSync(".").filter((f) => f.endsWith(".tmp-e2e"))) unlinkSync(f); } catch {}
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti`);
  process.exit(failed ? 1 : 0);
}
