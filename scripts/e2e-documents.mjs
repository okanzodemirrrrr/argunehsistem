// Belgelerim Playwright testi (canlı veritabanı; 007_member_documents.sql çalıştırılmış olmalı).
// Kullanım: önce `npm run dev`, sonra `node scripts/e2e-documents.mjs`.
// Geçici A, B üyeleri ve geçici admin oluşturur; sonunda kullanıcıları, belgelerini, dosyalarını ve
// aktivite satırlarını siler, kota ayarını eski değerine döndürür. Gerçek belgelere dokunmaz.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument, StandardFonts } from "pdf-lib";

const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };

if ((await admin.from("member_documents").select("id").limit(1)).error || !(await admin.storage.getBucket("documents")).data) {
  console.error("member_documents tablosu veya 'documents' bucket'ı yok: önce supabase/migrations/007_member_documents.sql çalıştırın."); process.exit(2);
}

// ---------------------------------------------------------------- test dosyaları
const dir = mkdtempSync(path.join(tmpdir(), "argun-docs-"));
const stamp = Date.now();
const pdfDoc = await PDFDocument.create();
const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
for (const t of ["Sayfa 1 - ARGUN test", "Sayfa 2 - ARGUN test"]) pdfDoc.addPage([595, 842]).drawText(t, { x: 60, y: 760, size: 24, font });
const PDF = path.join(dir, `Veri Sayfasi ${stamp}.pdf`); writeFileSync(PDF, await pdfDoc.save());
const MD = path.join(dir, "notlar.md"); writeFileSync(MD, "# Notlar\n\n- SDR kalibrasyonu\n- anten kazancı\n");
const PNG = path.join(dir, "gorsel.png");
writeFileSync(PNG, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
const EXE = path.join(dir, "kurulum.exe"); writeFileSync(EXE, Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200)]));
const FAKE = path.join(dir, "sahte.pdf"); writeFileSync(FAKE, "Bu aslında bir PDF değil, düz metin.");
const BIG = path.join(dir, "buyuk.pdf"); writeFileSync(BIG, Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(50 * 1024 * 1024 + 10)]));
const QUOTA_TXT = path.join(dir, "kota.txt"); writeFileSync(QUOTA_TXT, "a".repeat(1_200_000));

async function tempUser(tag, role) {
  const email = `e2e-belge-${tag}-${stamp}@argun.test`;
  const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role } });
  if (error) throw error;
  await admin.from("profiles").upsert({ id: data.user.id, email, full_name: `E2E ${tag}`, role });
  await admin.from("user_privacy_ack").upsert({ user_id: data.user.id, notice_version: 1 }); // gizlilik bildirimi testleri engellemesin
  return { id: data.user.id, email, password, name: `E2E ${tag}` };
}
const A = await tempUser("A", "member"), B = await tempUser("B", "member"), ADM = await tempUser("Admin", "admin");
const users = [A, B, ADM];
const { data: settings0 } = await admin.from("app_settings").select("doc_quota_bytes").eq("id", 1).single();

const browser = await chromium.launch();
async function session(u, viewport = { width: 1440, height: 950 }, mobile = false) {
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
  const page = await ctx.newPage();
  page.errs = [];
  page.on("pageerror", (e) => page.errs.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE + "/giris");
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((x) => !x.pathname.startsWith("/giris"), { timeout: 20000 });
  return page;
}
async function apiClient(u) {
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email: u.email, password: u.password });
  if (error) throw error;
  return { c, token: data.session.access_token };
}
async function uploadVia(page, files, { tags, category } = {}) {
  await page.getByTestId("upload-open").click();
  await page.getByTestId("file-input").setInputFiles(files);
  if (tags) await page.getByTestId("upload-tags").fill(tags);
  if (category) await page.getByTestId("upload-category").selectOption(category);
  await page.getByTestId("upload-start").click();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="upload-item"]')].every((e) => ["tamam", "hata", "iptal"].includes(e.dataset.status)), null, { timeout: 60000 });
  return page.locator('[data-testid="upload-item"]').evaluateAll((els) => els.map((e) => ({ status: e.dataset.status, text: e.innerText })));
}
const closeModal = (page) => page.keyboard.press("Escape");
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const docByTitle = async (owner, like) => (await admin.from("member_documents").select("*").eq("owner_id", owner).ilike("title", like)).data ?? [];

try {
  // 1) A PDF yükler
  const pa = await session(A);
  await pa.goto(BASE + "/belgelerim");
  await pa.getByTestId("docs-empty").waitFor();
  ok("Boş durum: 'Henüz belge yok. İlk belgeni yükle.'", (await pa.getByTestId("docs-empty").innerText()).includes("Henüz belge yok. İlk belgeni yükle."));
  let res = await uploadVia(pa, [PDF], { tags: "sdr, test", category: "Veri sayfası (datasheet)" });
  ok("1) A PDF yükledi", res[0]?.status === "tamam", res[0]?.text);
  await closeModal(pa);
  const [pdfRow] = await docByTitle(A.id, `Veri Sayfasi ${stamp}%`);
  ok("   Kayıt: sahip A, PDF, gerçek boyut, etiketler, kategori", pdfRow && pdfRow.mime_type === "application/pdf" && pdfRow.size_bytes === readFileSync(PDF).length && pdfRow.tags.includes("sdr") && pdfRow.category === "Veri sayfası (datasheet)" && pdfRow.original_filename === path.basename(PDF));
  ok("   Depo yolu {sahip}/{uuid}-{temiz-ad}", new RegExp(`^${A.id}/[0-9a-f-]{36}-Veri-Sayfasi-${stamp}\\.pdf$`).test(pdfRow?.file_path ?? ""), pdfRow?.file_path);
  await pa.locator(`[data-testid="doc-card"][data-doc="${pdfRow.id}"]`).waitFor();
  ok("   Kart 'Benim belgelerim'de görünüyor", true);

  // Çoklu yükleme + aynı içerik uyarısı
  await pa.reload();
  res = await uploadVia(pa, [MD, PNG, PDF]);
  ok("Çoklu yükleme (3 dosya)", res.length === 3 && res.every((r) => r.status === "tamam"), res.map((r) => r.status).join(","));
  ok("Aynı içerik tekrar yüklenince uyarı (engellemez)", res[2].text.includes("daha önce yüklemiştiniz"));
  await closeModal(pa);
  const { data: actA } = await admin.from("activity_log").select("action,details,entity_title").eq("actor_id", A.id).eq("entity_type", "member_document");
  ok("Aktivite: 2 dk içindeki yüklemeler tek satır ('4 belge yükledi')", actA.length === 1 && actA[0].details.count === 4 && actA[0].action === "4 belge yükledi", JSON.stringify(actA));
  await pa.goto(BASE + "/");
  const actRow = pa.locator('[data-testid="activity-row"][data-type="member_document"]').filter({ hasText: A.name });
  await actRow.first().waitFor({ timeout: 15000 });
  ok("   Panel akışında 'E2E A 4 belge yükledi', link değil", (await actRow.first().innerText()).includes(`${A.name} 4 belge yükledi`) && (await actRow.first().locator("a").count()) === 0);

  // 2) B ekip belgelerinde görür, açar, önizler, indirir; düzenleyemez
  const pb = await session(B);
  await pb.goto(BASE + "/belgelerim");
  await pb.getByTestId("tab-team").click();
  const groupA = pb.locator(`[data-testid="doc-group"][data-member="${A.id}"]`);
  await groupA.getByText(`Veri Sayfasi ${stamp}`).first().waitFor();
  ok("2) B, 'Ekip belgeleri > Üyeye göre'de A'nın belgesini görüyor", true);
  ok("   B'nin kendi grubu soluk 'Henüz belge yok'", (await pb.locator(`[data-testid="doc-group"][data-member="${B.id}"]`).innerText()).includes("Henüz belge yok"));
  await pb.getByTestId("view-tumu").click();
  const rowA = pb.locator(`[data-testid="doc-row"][data-doc="${pdfRow.id}"]`);
  await rowA.waitFor();
  ok("   'Tümü' tablosunda: sadece Aç ve İndir", (await rowA.getByTestId("doc-open").count()) === 1 && (await rowA.getByTestId("doc-download").count()) === 1
    && (await rowA.getByTestId("doc-edit").count()) === 0 && (await rowA.getByTestId("doc-archive").count()) === 0 && (await rowA.getByTestId("doc-delete").count()) === 0);
  await pb.getByTestId("view-uye").click();
  await groupA.getByRole("link", { name: A.name, exact: true }).click();
  await pb.waitForURL(`**/belgelerim/uye/${A.id}`);
  await pb.locator(`[data-testid="doc-row"][data-doc="${pdfRow.id}"]`).waitFor();
  ok("   Üye sayfası /belgelerim/uye/[id]", true);
  await pb.goto(`${BASE}/belgelerim/${pdfRow.id}`);
  await pb.getByTestId("pdf-viewer").waitFor({ timeout: 20000 });
  await pb.waitForFunction(() => { const c = document.querySelector('[data-testid="pdf-canvas"]'); return c && c.width > 100; }, null, { timeout: 20000 });
  await pb.getByTestId("pdf-pages").filter({ hasText: "2" }).waitFor({ timeout: 10000 }).catch(() => {});
  ok("   PDF önizlemesi çiziliyor, sayfa sayısı 2", (await pb.getByTestId("pdf-pages").innerText()).includes("2"));
  await pb.getByTestId("pdf-next").click();
  await pb.waitForTimeout(400);
  await pb.getByTestId("pdf-zoom-in").click();
  ok("   Sayfa gezinme ve yakınlaştırma", (await pb.getByLabel("Sayfa numarası").inputValue()) === "2" && (await pb.getByTestId("pdf-zoom").innerText()) === "%125");
  const [dl] = await Promise.all([pb.waitForEvent("download", { timeout: 20000 }), pb.getByTestId("detail-download").click()]);
  const dlPath = await dl.path();
  ok("   İndirme: orijinal dosya adı ve içerik", dl.suggestedFilename() === path.basename(PDF) && readFileSync(dlPath).length === readFileSync(PDF).length, dl.suggestedFilename());
  ok("   Detayda Düzenle/Arşivle/Sil yok", (await pb.getByTestId("detail-edit").count()) + (await pb.getByTestId("detail-archive").count()) + (await pb.getByTestId("detail-delete").count()) === 0);

  // 3) B doğrudan istekle değiştirmeyi dener
  const { c: cb, token: tb } = await apiClient(B);
  let r = await cb.from("member_documents").update({ title: "B değiştirdi" }).eq("id", pdfRow.id).select();
  ok("3) B UPDATE (supabase-js) 42501", r.error?.code === "42501", r.error?.message);
  r = await cb.from("member_documents").delete().eq("id", pdfRow.id).select();
  ok("   B DELETE (supabase-js) 42501", r.error?.code === "42501", r.error?.message);
  const hdr = { apikey: ANON, Authorization: `Bearer ${tb}`, "Content-Type": "application/json" };
  const p1 = await fetch(`${URL_}/rest/v1/member_documents?id=eq.${pdfRow.id}`, { method: "PATCH", headers: hdr, body: JSON.stringify({ title: "x" }) });
  const p2 = await fetch(`${URL_}/rest/v1/member_documents?id=eq.${pdfRow.id}`, { method: "DELETE", headers: hdr });
  ok("   Ham REST PATCH/DELETE 403", p1.status === 403 && p2.status === 403, `${p1.status}/${p2.status}`);
  const p3 = await pb.request.delete(`${BASE}/api/documents/${pdfRow.id}`);
  ok("   Uygulama API'si DELETE 403", p3.status() === 403, String(p3.status()));
  r = await cb.from("member_documents").update({ owner_id: B.id }).eq("id", pdfRow.id).select();
  ok("   B sahipliği alamaz", r.error?.code === "42501");
  r = await cb.from("member_documents").insert({ kind: "dosya", title: "hile", file_path: `${B.id}/x-a.exe`, original_filename: "a.exe" });
  ok("   B doğrudan dosya kaydı ekleyemez", !!r.error, r.error?.message);
  await cb.storage.from("documents").remove([pdfRow.file_path]);
  ok("   B, A'nın dosyasını depodan silemez", !!(await admin.storage.from("documents").createSignedUrl(pdfRow.file_path, 30)).data);
  r = await cb.storage.from("documents").upload(`${A.id}/b-${stamp}.pdf`, readFileSync(PDF), { contentType: "application/pdf" });
  ok("   B, A'nın klasörüne yükleyemez", !!r.error, r.error?.message);
  const fin = await pb.request.post(`${BASE}/api/documents/finalize`, { data: { path: pdfRow.file_path, original_filename: "a.pdf" } });
  ok("   B, A'nın dosyasını kendi adına kaydedemez (finalize 403)", fin.status() === 403, String(fin.status()));
  const { data: still } = await admin.from("member_documents").select("title,owner_id").eq("id", pdfRow.id).single();
  ok("   Belge değişmedi", still.title === pdfRow.title && still.owner_id === A.id);

  // 4) Giriş yapmadan erişim yok
  const anonGet = async (u, h = {}) => (await fetch(u, { headers: h })).status;
  const s1 = await anonGet(`${URL_}/storage/v1/object/public/documents/${pdfRow.file_path}`);
  const s2 = await anonGet(`${URL_}/storage/v1/object/documents/${pdfRow.file_path}`);
  const s3 = await anonGet(`${URL_}/storage/v1/object/authenticated/documents/${pdfRow.file_path}`, { apikey: ANON, Authorization: `Bearer ${ANON}` });
  const s4 = (await fetch(`${URL_}/storage/v1/object/list/documents`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" }, body: JSON.stringify({ prefix: A.id }) }).then((x) => x.json()).catch(() => []));
  const s5 = (await fetch(`${URL_}/rest/v1/member_documents?select=id`, { headers: { apikey: ANON } }).then((x) => x.json()).catch(() => null));
  ok("4) Herkese açık URL, imzasız yol, anon anahtarı: dosya açılmaz", ![s1, s2, s3].includes(200), `${s1}/${s2}/${s3}`);
  ok("   Anon depo listesi ve tablo boş/reddedildi", (!Array.isArray(s4) || s4.length === 0) && (!Array.isArray(s5) || s5.length === 0));
  const anonCtx = await browser.newContext();
  const anonPage = await anonCtx.newPage();
  await anonPage.goto(`${BASE}/belgelerim/${pdfRow.id}`);
  ok("   Uygulama sayfası girişe yönlendiriyor", anonPage.url().includes("/giris"));
  const anonApi = await anonPage.request.post(`${BASE}/api/documents/prepare`, { data: { name: "a.pdf", size: 10 } });
  ok("   Yükleme API'si 401", anonApi.status() === 401);
  const { data: shortUrl } = await (await apiClient(B)).c.storage.from("documents").createSignedUrl(pdfRow.file_path, 1);
  await new Promise((x) => setTimeout(x, 2500));
  ok("   İmzalı URL süresi dolunca açılmaz", (await anonGet(shortUrl.signedUrl)) !== 200);
  await anonCtx.close();

  // 5) Yasaklı ve sahte dosyalar
  await pa.goto(BASE + "/belgelerim");
  res = await uploadVia(pa, [EXE, FAKE]);
  ok("5) .exe reddedildi (anlamlı mesaj)", res[0].status === "hata" && /güvenlik|yürütülebilir/.test(res[0].text), res[0].text.split("\n").pop());
  ok("   Uzantısı .pdf, içeriği metin: reddedildi", res[1].status === "hata" && /uyuşmuyor/.test(res[1].text), res[1].text.split("\n").pop());
  await closeModal(pa);
  // Tarayıcı kontrolü atlatılsa bile sunucu reddeder
  const { c: ca } = await apiClient(A);
  const fakePath = `${A.id}/${crypto.randomUUID()}-sahte.pdf`;
  await ca.storage.from("documents").upload(fakePath, readFileSync(FAKE), { contentType: "application/pdf" });
  const finFake = await pa.request.post(`${BASE}/api/documents/finalize`, { data: { path: fakePath, original_filename: "sahte.pdf" } });
  ok("   Sunucu: sahte PDF 415 ve dosya depodan silindi", finFake.status() === 415 && !(await admin.storage.from("documents").createSignedUrl(fakePath, 30)).data, String(finFake.status()));
  const exeUp = await ca.storage.from("documents").upload(`${A.id}/x.exe`, readFileSync(EXE));
  ok("   Depo politikası .exe uzantısını reddeder", !!exeUp.error);

  // 6) Boyut ve kota
  res = await uploadVia(pa, [BIG]);
  ok("6) 50 MB üstü dosya reddedildi", res[0].status === "hata" && /çok büyük/.test(res[0].text), res[0].text.split("\n").pop());
  await closeModal(pa);
  const big = await pa.request.post(`${BASE}/api/documents/prepare`, { data: { name: "a.pdf", size: 60 * 1024 * 1024 } });
  ok("   Sunucu boyut sınırı 413", big.status() === 413);
  const pc = await session(ADM);
  await pc.goto(BASE + "/belgelerim");
  await pc.getByTestId("storage-settings").click();
  await pc.getByTestId("usage-row").first().waitFor();
  ok("   Admin üye başına kullanılan alanı görüyor", (await pc.getByTestId("storage-modal").innerText()).includes(A.name));
  await pc.getByTestId("quota-input").fill("1");
  await pc.getByTestId("quota-save").click();
  await pc.getByText("Kota kaydedildi.").waitFor();
  ok("   Admin kotayı 1 MB yaptı", (await admin.from("app_settings").select("doc_quota_bytes").eq("id", 1).single()).data.doc_quota_bytes === 1024 * 1024);
  await closeModal(pc);
  res = await uploadVia(pa, [QUOTA_TXT]);
  ok("   Kota dolunca yükleme engellendi, mesaj açık", res[0].status === "hata" && /Kota dolu/.test(res[0].text), res[0].text.split("\n").pop());
  await closeModal(pa);
  const { c: cm } = await apiClient(A);
  const q2 = await cm.from("app_settings").update({ doc_quota_bytes: 10 ** 12 }).eq("id", 1).select();
  ok("   Üye kotayı değiştiremez", !q2.data?.length);
  await admin.from("app_settings").update({ doc_quota_bytes: settings0.doc_quota_bytes }).eq("id", 1);

  // 7) Admin başkasının belgesini düzenler ve siler
  await pc.goto(`${BASE}/belgelerim/${pdfRow.id}`);
  await pc.getByTestId("detail-edit").click();
  await pc.getByTestId("edit-title").fill(`Admin düzenledi ${stamp}`);
  await pc.getByTestId("edit-save").click();
  await pc.getByTestId("doc-title").filter({ hasText: `Admin düzenledi ${stamp}` }).waitFor();
  ok("7) Admin A'nın belgesini düzenledi", (await admin.from("member_documents").select("title").eq("id", pdfRow.id).single()).data.title === `Admin düzenledi ${stamp}`);
  await pc.getByTestId("detail-delete").click();
  await pc.waitForURL("**/belgelerim");
  ok("   Admin kalıcı sildi: kayıt ve dosya yok", !(await admin.from("member_documents").select("id").eq("id", pdfRow.id).maybeSingle()).data
    && !(await admin.storage.from("documents").createSignedUrl(pdfRow.file_path, 30)).data);

  // 8) Link
  await pa.goto(BASE + "/belgelerim");
  await pa.getByTestId("add-link").click();
  await pa.getByTestId("link-title").fill(`Kaynak ${stamp}`);
  await pa.getByTestId("link-url").fill("javascript:alert(1)");
  await pa.getByTestId("link-save").click();
  ok("8) http/https olmayan link reddedildi", await pa.getByText("http:// veya https://").first().isVisible());
  await pa.getByTestId("link-url").fill("https://www.teknofest.org/tr/yarismalar/");
  await pa.getByTestId("link-save").click();
  await pa.getByTestId("link-modal").waitFor({ state: "detached" });
  const [lnk] = await docByTitle(A.id, `Kaynak ${stamp}`);
  ok("   Link eklendi", lnk?.kind === "link" && lnk.external_url.startsWith("https://"));
  await pa.goto(`${BASE}/belgelerim/${lnk.id}`);
  const rel = await pa.getByTestId("link-open").getAttribute("rel");
  ok("   Link kartı, yeni sekmede (noopener noreferrer)", rel === "noopener noreferrer" && (await pa.getByTestId("link-open").getAttribute("target")) === "_blank");
  const badLink = await (await apiClient(A)).c.from("member_documents").insert({ kind: "link", title: "x", external_url: "file:///etc/passwd" });
  ok("   Veritabanı da http/https dışını reddeder", !!badLink.error);

  // 9) Mobil
  const ma = await session(A, { width: 390, height: 844 }, true);
  await ma.goto(BASE + "/belgelerim");
  await ma.getByTestId("doc-card").first().waitFor();
  ok("9) Mobil liste kart görünümü, taşma yok", (await overflow(ma)) <= 1);
  const btn = await ma.getByTestId("doc-download").first().boundingBox();
  ok("   Mobil dokunma hedefi ≥ 44 px", btn.height >= 44 && btn.width >= 44, `${btn.width}x${btn.height}`);
  res = await uploadVia(ma, [PNG]);
  ok("   Mobilde dosya seçici ile yükleme", res[0].status === "tamam" || res[0].text.includes("daha önce"), res[0].status);
  await closeModal(ma);
  const [mdRow] = await docByTitle(A.id, "notlar");
  await ma.goto(`${BASE}/belgelerim/${mdRow.id}`);
  await ma.getByTestId("text-preview").waitFor();
  ok("   Mobil detay: metin önizlemesi, taşma yok", (await ma.getByTestId("text-preview").innerText()).includes("SDR kalibrasyonu") && (await overflow(ma)) <= 1);
  const [png] = await docByTitle(A.id, "gorsel");
  await ma.goto(`${BASE}/belgelerim/${png.id}`);
  await ma.getByTestId("image-preview").waitFor();
  ok("   Görsel önizlemesi", true);
  for (const w of [360, 768, 1024, 1440]) {
    await ma.setViewportSize({ width: w, height: 900 });
    for (const u of ["/belgelerim", `/belgelerim/${mdRow.id}`, `/belgelerim/uye/${A.id}`]) {
      await ma.goto(BASE + u); await ma.waitForTimeout(700);
      const o = await overflow(ma);
      if (o > 1) ok(`   ${w}px ${u} taşma`, false, `+${o}`);
    }
  }
  ok("   360/768/1024/1440 px'de taşma yok", true);

  // Arşiv
  await pa.goto(`${BASE}/belgelerim/${mdRow.id}`);
  await pa.getByTestId("detail-archive").click();
  await pa.waitForTimeout(800);
  ok("Sahip arşivler", !!(await admin.from("member_documents").select("archived_at").eq("id", mdRow.id).single()).data.archived_at);

  ok("Sayfalarda JS hatası yok", [pa, pb, pc, ma].every((p) => p.errs.length === 0), [pa, pb, pc, ma].flatMap((p) => p.errs).slice(0, 3).join(" | "));
} catch (e) {
  ok("Beklenmeyen hata", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  await admin.from("app_settings").update({ doc_quota_bytes: settings0.doc_quota_bytes }).eq("id", 1);
  const ids = users.map((u) => u.id);
  const { data: docs } = await admin.from("member_documents").select("id,file_path").in("owner_id", ids);
  for (const u of ids) {
    const { data: files } = await admin.storage.from("documents").list(u, { limit: 1000 });
    if (files?.length) await admin.storage.from("documents").remove(files.map((f) => `${u}/${f.name}`));
  }
  if (docs?.length) await admin.from("member_documents").delete().in("id", docs.map((d) => d.id));
  await admin.from("activity_log").delete().in("actor_id", ids);
  for (const u of users) { await admin.auth.admin.deleteUser(u.id); await admin.from("profiles").delete().eq("id", u.id); }
  rmSync(dir, { recursive: true, force: true });
  const left = (await admin.from("member_documents").select("id", { count: "exact", head: true }).in("owner_id", ids)).count;
  console.log(`temizlik: ${docs?.length ?? 0} test belgesi ve dosyaları silindi, kalan ${left ?? 0}; kota eski değerinde`);
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti`);
  process.exit(failed ? 1 : 0);
}
