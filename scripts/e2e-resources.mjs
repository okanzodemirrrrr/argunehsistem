// Kaynaklar sayfası Playwright testi (canlı veritabanı). Kullanım: önce `npm run dev`, sonra `node scripts/e2e-resources.mjs`
// 011_project_resources.sql çalıştırılmamışsa yalnızca uyarı mesajını kontrol eder.
// Geçici admin + 2 geçici üye oluşturur; yalnızca kendi eklediği kaynakları kullanır ve sonunda hepsini siler.
import { readFileSync } from "fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch { /* yeniden dene */ } await wait(400); } return false; }

const tableMissing = !!(await admin.from("project_resources").select("id").limit(1)).error;
const stamp = Date.now();
const sfx = String(stamp).slice(-5);
const users = [];
async function mk(tag, role = "member") {
  const email = `e2e-kaynak-${tag.toLowerCase()}-${stamp}@argun.test`;
  const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role } });
  if (error) throw error;
  await admin.from("profiles").upsert({ id: data.user.id, email, full_name: `E2E Kaynak ${tag} ${sfx}`, role });
  const u = { id: data.user.id, email, password };
  users.push(u);
  return u;
}
const byTitle = async (title) => (await admin.from("project_resources").select("*").eq("title", title).maybeSingle()).data;

const browser = await chromium.launch();
async function login(u, viewport = { width: 1440, height: 950 }) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.errs = [];
  page.on("pageerror", (e) => page.errs.push(e.message));
  await page.goto(BASE + "/giris");
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((x) => !x.pathname.startsWith("/giris"), { timeout: 30000 });
  return page;
}
async function addResource(page, { title, url, category, description }) {
  await page.click('[data-testid="resource-new"]');
  await page.fill('[data-testid="resource-title"]', title);
  await page.fill('[data-testid="resource-url"]', url);
  await page.selectOption('[data-testid="resource-category"]', category);
  await page.fill('[data-testid="resource-description"]', description);
  await page.click('[data-testid="resource-save"]');
}

try {
  // Giriş yapmadan erişilemez
  const anon = await (await browser.newContext()).newPage();
  await anon.goto(BASE + "/kaynaklar");
  ok("Giriş yapmadan /kaynaklar → /giris", new URL(anon.url()).pathname === "/giris");

  const A = await mk("A");
  const pa = await login(A);
  const navLink = pa.locator('a[href="/kaynaklar"]:visible').first();
  ok("Menüde Kaynaklar sekmesi var", await until(() => navLink.isVisible()));
  await navLink.click();
  await pa.waitForURL(BASE + "/kaynaklar");
  ok("Sekme /kaynaklar sayfasını açar", await pa.getByRole("heading", { name: "Kaynaklar", level: 1 }).isVisible());

  if (tableMissing) {
    ok("Tablo yokken SQL uyarısı görünür", await until(() => pa.locator('[data-testid="resources-missing"]').isVisible()));
    console.log("\n(011_project_resources.sql çalıştırılmamış: ekleme/düzenleme/silme testleri atlandı)");
  } else {
    const B = await mk("B");
    const ADM = await mk("Admin", "admin");
    const T1 = `E2E Kaynak Şartname ${sfx}`;
    const D1 = "Puanlama tablosu ve frekans bantları; 12. sayfada test senaryoları.";

    // Ekleme + geçersiz link
    await pa.click('[data-testid="resource-new"]');
    await pa.fill('[data-testid="resource-title"]', "Geçersiz");
    await pa.fill('[data-testid="resource-url"]', "javascript:alert(1)");
    await pa.click('[data-testid="resource-save"]');
    ok("javascript: linki reddedilir", await pa.getByText("Geçerli bir link girin").isVisible() && !(await byTitle("Geçersiz")));
    await pa.getByRole("button", { name: "Vazgeç" }).click();

    await addResource(pa, { title: T1, url: "www.example.com/sartname.pdf", category: "Şartname", description: D1 });
    ok("Kaynak eklenir", await until(async () => !!(await byTitle(T1))));
    const r1 = await byTitle(T1);
    ok("www. linke https eklenir", r1?.url === "https://www.example.com/sartname.pdf", r1?.url);
    ok("Ekleyen kişi kaydedilir", r1?.created_by === A.id);
    const card = pa.locator(`[data-resource="${r1.id}"]`);
    ok("Kart listede görünür", await until(() => card.isVisible()));
    ok("Açıklama kartta görünür", (await card.locator('[data-testid="resource-desc"]').innerText()) === D1);
    const link = card.locator('[data-testid="resource-link"]');
    ok("Link yeni sekmede, güvenli açılır", (await link.getAttribute("target")) === "_blank" && (await link.getAttribute("rel"))?.includes("noopener") && (await link.getAttribute("href")) === r1.url);

    // Arama ve kategori filtresi
    await addResource(pa, { title: `E2E Kaynak Video ${sfx}`, url: "https://example.org/video", category: "Video", description: "Anten ölçümü anlatımı" });
    await until(async () => !!(await byTitle(`E2E Kaynak Video ${sfx}`)));
    await pa.fill('[data-testid="resource-search"]', "frekans bant");
    ok("Arama açıklamada bulur", await until(async () => (await card.isVisible()) && !(await pa.getByText(`E2E Kaynak Video ${sfx}`).count())));
    await pa.fill('[data-testid="resource-search"]', "");
    await pa.selectOption('[data-testid="resource-filter"]', "Video");
    ok("Kategori filtresi çalışır", await until(async () => !(await card.count()) && (await pa.getByText(`E2E Kaynak Video ${sfx}`).isVisible())));
    await pa.selectOption('[data-testid="resource-filter"]', "");

    // Düzenleme
    await card.locator('[data-testid="resource-edit"]').click();
    await pa.fill('[data-testid="resource-description"]', D1 + " Güncellendi.");
    await pa.click('[data-testid="resource-save"]');
    ok("Ekleyen kişi düzenleyebilir", await until(async () => (await byTitle(T1))?.description === D1 + " Güncellendi."));

    // Başka üye: görür, düzenleyemez/silemez (arayüz + veritabanı)
    const pb = await login(B, { width: 375, height: 812 });
    await pb.goto(BASE + "/kaynaklar");
    const cardB = pb.locator(`[data-resource="${r1.id}"]`);
    ok("Diğer üye kaynağı görür (mobil)", await until(() => cardB.isVisible()));
    ok("Diğer üyede Düzenle/Sil yok", !(await cardB.locator('[data-testid="resource-edit"], [data-testid="resource-delete"]').count()));
    ok("Mobilde yatay taşma yok", await pb.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    const cb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    await cb.auth.signInWithPassword({ email: B.email, password: B.password });
    const upd = await cb.from("project_resources").update({ title: "hack" }).eq("id", r1.id).select("id");
    const del = await cb.from("project_resources").delete().eq("id", r1.id).select("id");
    ok("Veritabanı başkasının kaynağını değiştirtmez/sildirmez", !(upd.data ?? []).length && !(del.data ?? []).length && (await byTitle(T1)));
    const spoof = await cb.from("project_resources").insert({ title: "spoof", url: "https://x.y", created_by: A.id }).select("id");
    ok("Başkası adına kaynak eklenemez", !!spoof.error);
    const bad = await cb.from("project_resources").insert({ title: "kötü", url: "javascript:alert(1)" }).select("id");
    ok("Veritabanı http(s) dışı linki reddeder", !!bad.error);

    // Admin siler (önce Vazgeç)
    const pad = await login(ADM);
    await pad.goto(BASE + "/kaynaklar");
    const cardA = pad.locator(`[data-resource="${r1.id}"]`);
    await until(() => cardA.isVisible());
    await cardA.locator('[data-testid="resource-delete"]').click();
    ok("Silmeden önce onay sorulur", await cardA.locator('[data-testid="resource-delete-confirm"]').isVisible());
    await cardA.getByRole("button", { name: "Vazgeç" }).click();
    ok("Vazgeç: kaynak durur", !!(await byTitle(T1)));
    await cardA.locator('[data-testid="resource-delete"]').click();
    await cardA.locator('[data-testid="resource-delete-yes"]').click();
    ok("Admin başkasının kaynağını siler", await until(async () => !(await byTitle(T1))));
    ok("Diğer üyenin listesinden canlı kalkar", await until(async () => !(await cardB.count())));
    ok("Sayfa hatası yok", !pa.errs.length && !pb.errs.length && !pad.errs.length, [...pa.errs, ...pb.errs, ...pad.errs].join(" | "));
  }
  ok("Sayfa hatası yok (A)", !pa.errs.length, pa.errs.join(" | "));
} catch (e) {
  ok("Beklenmeyen hata", false, e.stack?.split("\n").slice(0, 3).join(" ") ?? JSON.stringify(e));
} finally {
  await browser.close();
  const ids = users.map((u) => u.id);
  if (!tableMissing) await admin.from("project_resources").delete().in("created_by", ids);
  for (const t of ["notifications", "activity_log", "member_events", "member_sessions", "member_daily_stats", "member_active_slots"]) {
    await admin.from(t).delete().in(t === "activity_log" ? "actor_id" : "user_id", ids);
  }
  await admin.from("member_reads").delete().in("reader_id", ids);
  for (const u of users) { await admin.auth.admin.deleteUser(u.id); await admin.from("profiles").delete().eq("id", u.id); }
  console.log(`temizlik: ${users.length} geçici kullanıcı ve eklediği kaynaklar silindi`);
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti`);
  process.exit(failed ? 1 : 0);
}
