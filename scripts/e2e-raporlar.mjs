// /raporlar akışlarının Playwright kontrolü.
// Kullanım: önce `npm run dev`, sonra:
//   node scripts/e2e-raporlar.mjs            -> canlı veritabanı (v2 SQL çalıştırılmış olmalı)
//   node scripts/e2e-raporlar.mjs --mock     -> takvim/TYF/video istekleri bellekte taklit edilir (SQL çalıştırılmadan arayüz testi)
// Geçici bir üye oluşturur ve sonunda siler. Takvimde yaptığı değişiklikleri geri alır.
import { readFileSync } from "fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const MOCK = process.argv.includes("--mock");
const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };

if (!MOCK) {
  const pre = await admin.from("deadlines").select("kind").limit(1);
  if (pre.error) { console.error("deadlines tablosu yok: önce supabase/RUN_v2_hepsi.sql çalıştırın veya --mock kullanın."); process.exit(2); }
}

// ---- Bellek içi takvim (002_v2.sql seed'inin aynısı) ----
const uuid = () => crypto.randomUUID();
const mem = {
  deadlines: [
    ["basvuru", "Yarışma Son Başvuru Tarihi", "2026-03-10", null, null, null, null],
    ["tyf_due", "Teknik Yeterlilik Formu Son Teslim Tarihi", "2026-03-24", null, null, "17:00", "KYS üzerinde doldurulur"],
    ["tyf_result", "Teknik Yeterlilik Formu Sonuçlarının Açıklanması", "2026-04-10", null, null, null, null],
    ["ktr_due", "Kritik Tasarım Raporu Son Teslim Tarihi", "2026-04-30", null, null, "17:00", null],
    ["ktr_result", "Kritik Tasarım Raporu Sonuçlarının Açıklanması", "2026-07-13", null, null, null, null],
    ["video_due", "Sistem Tanımlama Videosunun Son Teslim Tarihi", "2026-07-29", null, null, "17:00 TSİ", null],
    ["finalist", "Finale Kalan (Finalist) Takımların Açıklanması", "2026-08-07", null, null, null, null],
    ["yarisma", "Yarışma Tarihi ve Yeri", "2026-08-01", "2026-09-30", "Ağustos–Eylül 2026", null, null],
    ["teknofest", "TEKNOFEST", "2026-09-30", "2026-10-04", null, null, null],
  ].map(([kind, label, date, date_end, date_text, time_text, note], i) => ({ id: uuid(), kind, label, date, date_end, date_text, time_text, note, sort_order: i + 1, updated_by: null, updated_at: new Date().toISOString() })),
  backups: [],
};
const addYears = (d, n) => (d ? `${Number(d.slice(0, 4)) + n}${d.slice(4)}` : d);
const eqId = (url) => decodeURIComponent(new URL(url).searchParams.get("id") ?? "").replace(/^eq\./, "");

async function mockRoutes(page) {
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route(/\/rest\/v1\/deadlines(\?|$)/, async (route) => {
    const r = route.request(); const m = r.method();
    if (m === "GET") return json(route, mem.deadlines);
    if (m === "PATCH") { const row = mem.deadlines.find((d) => d.id === eqId(r.url())); Object.assign(row, r.postDataJSON()); return route.fulfill({ status: 204 }); }
    if (m === "POST") { const row = { id: uuid(), date: null, date_end: null, date_text: null, time_text: null, note: null, updated_by: null, updated_at: new Date().toISOString(), ...r.postDataJSON() }; mem.deadlines.push(row); return json(route, row, 201); }
    if (m === "DELETE") { mem.deadlines = mem.deadlines.filter((d) => d.id !== eqId(r.url())); return route.fulfill({ status: 204 }); }
    return route.continue();
  });
  await page.route(/\/rest\/v1\/deadline_shift_backups/, (route) => json(route, mem.backups.slice(-1).map(({ id, years, created_at, created_by }) => ({ id, years, created_at, created_by }))));
  await page.route(/\/rest\/v1\/rpc\/shift_deadlines/, (route) => {
    const n = route.request().postDataJSON().p_years;
    const b = { id: uuid(), years: n, data: structuredClone(mem.deadlines), created_at: new Date().toISOString(), created_by: null };
    mem.backups.push(b);
    mem.deadlines.forEach((d) => {
      d.date = addYears(d.date, n); d.date_end = addYears(d.date_end, n);
      if (d.date_text) d.date_text = d.date_text.replace(/(19|20)\d{2}/g, String(Number((d.date ?? d.date_end).slice(0, 4))));
    });
    return json(route, b.id);
  });
  await page.route(/\/rest\/v1\/rpc\/undo_deadline_shift/, (route) => {
    const id = route.request().postDataJSON().p_id;
    const b = mem.backups.find((x) => x.id === id);
    mem.deadlines = b.data; mem.backups = mem.backups.filter((x) => x.id !== id);
    return route.fulfill({ status: 204 });
  });
  // v2 tabloları henüz yoksa boş liste
  await page.route(/\/rest\/v1\/(tyf_answers|video_checklist|video_scenes|video_info)(\?|$)/, (route) => {
    const u = route.request().url();
    if (u.includes("video_info") && route.request().headers()["accept"]?.includes("vnd.pgrst.object")) return json(route, null);
    return json(route, []);
  });
}

// ---- Beklenen gün sayısı (sayfayla aynı hesap) ----
const daysTo = (iso) => { const [y, m, d] = iso.split("-").map(Number); const n = new Date(); return Math.round((new Date(y, m - 1, d) - new Date(n.getFullYear(), n.getMonth(), n.getDate())) / 864e5); };
const label = (iso) => { const n = daysTo(iso); return n < 0 ? "Geçti" : n === 0 ? "bugün" : `${n} gün kaldı`; };

const email = `e2e-r-${Date.now()}@argun.test`;
const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
const { data: created, error: cErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role: "member" }, user_metadata: { full_name: "E2E Rapor" } });
if (cErr) throw cErr;
const uid = created.user.id;
await admin.from("profiles").upsert({ id: uid, email, full_name: "E2E Rapor", role: "member" });
await admin.from("user_privacy_ack").upsert({ user_id: uid, notice_version: 1 }); // gizlilik bildirimi testleri engellemesin

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
if (MOCK) await mockRoutes(page);

let realKtr = null; // canlı modda KTR tarihini geri yüklemek için
const order = async () => page.getByTestId("doc-steps").locator('[data-testid^="doc-card-"]').evaluateAll((els) => els.map((e) => e.dataset.testid.replace("doc-card-", "")));
const card = (c) => page.getByTestId(`doc-card-${c}`);
async function editDate(rowLabel, iso) {
  await page.getByRole("button", { name: `${rowLabel} düzenle` }).click();
  await page.getByLabel("Tarih", { exact: true }).fill(iso);
  await page.getByRole("button", { name: "Kaydet" }).click();
  await page.waitForTimeout(600);
}
const KTR_ROW = "Kritik Tasarım Raporu Son Teslim Tarihi";

try {
  await page.goto(BASE + "/giris");
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/giris"), { timeout: 20000 });

  await page.goto(BASE + "/raporlar");
  await page.getByTestId("doc-steps").waitFor();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true }); // isteğe bağlı ekran görüntüsü
  if (!MOCK) realKtr = (await admin.from("deadlines").select("date").eq("kind", "ktr_due").single()).data.date;
  ok("Kart sırası TYF, KTR, Video", (await order()).join(",") === "TYF,KTR,Video", (await order()).join(","));
  ok("Adım rozetleri 1, 2, 3", (await page.getByTestId("step-badge").allInnerTexts()).join(",") === "1,2,3");
  const tyfDue = await card("TYF").getByTestId("due").innerText();
  ok("TYF teslim tarihi takvimden geldi", tyfDue.includes("24 Mart 2026") && tyfDue.includes("17:00"), tyfDue.replace(/\n/g, " | "));
  ok("Geçmiş tarih: 'Geçti' rozeti + '2026 takvimi'", tyfDue.includes(label("2026-03-24")) && tyfDue.includes("2026 takvimi"));
  ok("TYF kartı notu", (await card("TYF").innerText()).includes("Sonuç puansız: başarılı/başarısız"));
  ok("KTR kartı puan bilgisi", (await card("KTR").innerText()).includes("%15'i, video %15'i, görevler %70'i"));
  ok("Sonraki adım bağlantı metni", (await card("TYF").innerText()).includes("Sonraki adım: KTR"));
  ok("Takvimde 9 şartname satırı", (await page.getByTestId("deadlines").locator("tbody tr[data-kind]").count()) === 9);
  ok("Süreç kapıları notu", (await page.getByTestId("deadlines-panel").innerText()).includes("TYF'den başarılı olan takımlar KTR'ye geçer"));
  ok("Takvim uyarısı", (await page.getByTestId("deadlines-panel").innerText()).includes("Bu tarihler geçti; yeni yılın şartnamesi çıkınca güncelle."));

  // Tarih düzenle -> sıra ve sayaç güncellenir
  await editDate(KTR_ROW, "2026-03-01");
  ok("KTR tarihi TYF'den önceye alınınca sıra KTR, TYF, Video", (await order()).join(",") === "KTR,TYF,Video", (await order()).join(","));
  const future = new Date(Date.now() + 30 * 864e5);
  const fIso = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, "0")}-${String(future.getDate()).padStart(2, "0")}`;
  await editDate(KTR_ROW, fIso);
  ok("KTR ileri tarihe alınınca en sona geçti", (await order()).join(",") === "TYF,Video,KTR", (await order()).join(","));
  const ktrDays = await card("KTR").getByTestId("days").innerText();
  ok("KTR gün sayacı güncellendi", ktrDays === label(fIso), `${ktrDays} (beklenen: ${label(fIso)})`);
  ok("Zaman çizgisinde yaklaşan tarih vurgulu", (await page.getByTestId("timeline").locator('li[data-next="true"]').innerText()).includes("KTR teslim"));
  await editDate(KTR_ROW, "2026-04-30");
  ok("Tarih geri alınınca sıra yine TYF, KTR, Video", (await order()).join(",") === "TYF,KTR,Video");

  // Yeni yıla kaydır + geri al
  await page.getByRole("button", { name: "Tarihleri yeni yıla kaydır" }).click();
  await page.getByLabel("Yıl farkı").fill("1");
  await page.getByRole("button", { name: "Onayla ve kaydır" }).click();
  await page.getByRole("button", { name: /Kaydırmayı geri al/ }).waitFor({ timeout: 10000 });
  const shifted = await card("TYF").getByTestId("due").innerText();
  ok("Kaydırma: TYF 24 Mart 2027 oldu", shifted.includes("24 Mart 2027") && shifted.includes(label("2027-03-24")), shifted.replace(/\n/g, " | "));
  ok("Kaydırma: serbest metindeki yıl da değişti", (await page.getByTestId("deadlines").innerText()).includes("Ağustos–Eylül 2027"));
  ok("Kaydırma sonrası yaklaşan tarih vurgulu (Başvuru)", (await page.getByTestId("timeline").locator('li[data-next="true"]').innerText()).includes("Başvuru"));
  await page.getByRole("button", { name: /Kaydırmayı geri al/ }).click();
  await page.getByRole("button", { name: /Kaydırmayı geri al/ }).waitFor({ state: "detached", timeout: 10000 });
  const restored = await card("TYF").getByTestId("due").innerText();
  ok("Geri alma: TYF yine 24 Mart 2026", restored.includes("24 Mart 2026"));
  ok("Geri alma: metin yine Ağustos–Eylül 2026", (await page.getByTestId("deadlines").innerText()).includes("Ağustos–Eylül 2026"));

  // Mobil: alt alta, aynı sıra
  await page.setViewportSize({ width: 375, height: 900 });
  await page.waitForTimeout(300);
  const ys = await page.getByTestId("doc-steps").locator('[data-testid^="doc-card-"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  ok("Mobilde kartlar alt alta ve aynı sırada", ys[0] < ys[1] && ys[1] < ys[2] && (await order()).join(",") === "TYF,KTR,Video");
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Video sayfası
  await page.goto(BASE + "/raporlar/video");
  await page.getByTestId("video-rules").waitFor();
  const rules = await page.getByTestId("video-rules").innerText();
  ok("Video kural kutusu", rules.includes("15 dakikayı geçmemeli") && rules.includes("birebir aynı") && rules.includes("çevrim içi sunum"));
  ok("Zorunlu dört başlık", ["Sistem", "Donanım", "Yazılım", "Mekanik"].every((h) => rules.includes(h)));
  ok("Süre dağılımı gösteriliyor", (await page.getByTestId("video-distribution").innerText()).includes("öneri %40"));
  ok("Sayfa hatası yok", errors.length === 0, errors.join(" | "));
} catch (e) {
  ok("Beklenmeyen hata", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  if (!MOCK && realKtr) await admin.from("deadlines").update({ date: realKtr }).eq("kind", "ktr_due");
  await admin.from("activity_log").delete().eq("actor_id", uid);
  await admin.auth.admin.deleteUser(uid);
  await admin.from("profiles").delete().eq("id", uid);
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti${MOCK ? " (mock modu)" : ""}`);
  process.exit(failed ? 1 : 0);
}
