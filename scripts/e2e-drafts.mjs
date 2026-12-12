// Rapor Taslakları Playwright testi (canlı veritabanı; 006_report_drafts.sql çalıştırılmış olmalı).
// Kullanım: önce `npm run dev`, sonra `node scripts/e2e-drafts.mjs`.
// İki geçici üye (A, B) + geçici admin oluşturur; sonunda kullanıcıları, taslaklarını, aktivite ve görsellerini siler.
// Gerçek KTR bölümlerine dokunmaz ("KTR bölümüne aktar" sadece görünürlük açısından sınanır).
import { readFileSync } from "fs";
import { chromium } from "playwright";
import { createClient } from "@supabase/supabase-js";

const BASE = process.argv.find((a) => a.startsWith("http")) ?? "http://localhost:3000";
const env = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, ANON = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const admin = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(`${cond ? "✔" : "✘"} ${name}${extra ? " — " + extra : ""}`); };

if ((await admin.from("report_drafts").select("id").limit(1)).error) {
  console.error("report_drafts tablosu yok: önce supabase/RUN_v2_hepsi.sql (veya migrations/006_report_drafts.sql) çalıştırın."); process.exit(2);
}

const stamp = Date.now();
async function tempUser(tag, role) {
  const email = `e2e-taslak-${tag}-${stamp}@argun.test`;
  const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role } });
  if (error) throw error;
  await admin.from("profiles").upsert({ id: data.user.id, email, full_name: `E2E ${tag}`, role });
  await admin.from("user_privacy_ack").upsert({ user_id: data.user.id, notice_version: 1 }); // gizlilik bildirimi testleri engellemesin
  return { id: data.user.id, email, password, name: `E2E ${tag}` };
}
const A = await tempUser("A", "member"), B = await tempUser("B", "member"), ADM = await tempUser("Admin", "admin");
const users = [A, B, ADM];
const TITLE = `E2E A taslağı ${stamp}`;
const TEXT_A = "Sinyal tespiti için ilk fikirlerim burada";

const browser = await chromium.launch();
async function session(u, viewport = { width: 1440, height: 950 }, isMobile = false) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, permissions: ["clipboard-read", "clipboard-write"] });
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
const saved = (page) => page.getByTestId("save-state").filter({ hasText: "Kaydedildi" }).waitFor({ timeout: 15000 });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
let draftId = null;

try {
  // 1) A taslak oluşturur ve yazar
  const pa = await session(A);
  await pa.goto(BASE + "/rapor-taslaklari");
  await pa.getByTestId("new-draft").first().click();
  await pa.waitForURL(/\/rapor-taslaklari\/[0-9a-f-]{36}$/);
  draftId = pa.url().split("/").pop();
  await pa.getByTestId("draft-title").fill(TITLE);
  await pa.locator(".tiptap").click();
  await pa.keyboard.type(TEXT_A);
  await saved(pa);
  let { data: row } = await admin.from("report_drafts").select("owner_id,title,content_html,word_count,version").eq("id", draftId).single();
  ok("1) A taslak oluşturdu ve yazdı (sahip A, içerik kaydedildi)", row.owner_id === A.id && row.title === TITLE && row.content_html.includes(TEXT_A) && row.word_count === 6, `kelime ${row.word_count}, sürüm ${row.version}`);
  ok("   Editörde görünürlük uyarısı", (await pa.getByTestId("visibility-note").innerText()).includes("Taslaklar ekibin tamamı tarafından okunabilir."));
  ok("9) Sahip (üye) 'KTR bölümüne aktar' görmüyor", (await pa.getByTestId("import-ktr").count()) === 0);

  // 2) B listede ve üye sayfasında görür, okur, düzenleyemez
  const pb = await session(B);
  await pb.goto(BASE + "/rapor-taslaklari");
  const groupA = pb.locator(`[data-testid="member-group"][data-member="${A.id}"]`);
  await groupA.getByText(TITLE).waitFor({ timeout: 15000 });
  ok("2) B, A'nın taslağını 'Üyeye göre' listesinde görüyor", true);
  ok("   B'nin kendi grubu en üstte 'Benim taslaklarım', taslaksız: 'Henüz taslak yok'", (await pb.getByTestId("member-group").first().innerText()).includes("Benim taslaklarım"));
  await pb.getByTestId("tab-tumu").click();
  ok("   'Tümü' tablosunda görünüyor", await pb.getByTestId("draft-row").filter({ hasText: TITLE }).isVisible());
  await pb.getByTestId("tab-uye").click();
  await groupA.getByRole("link", { name: A.name, exact: true }).click();
  await pb.waitForURL(`**/rapor-taslaklari/uye/${A.id}`);
  await pb.getByTestId("draft-row").filter({ hasText: TITLE }).waitFor();
  ok("   Üye sayfasında görünüyor", true);
  await pb.getByRole("link", { name: TITLE }).click();
  await pb.waitForURL(`**/rapor-taslaklari/${draftId}`);
  await pb.getByTestId("readonly-banner").waitFor();
  ok("   B okuyor: salt okunur şeridi", (await pb.getByTestId("readonly-banner").innerText()).includes(`Bu taslak ${A.name} adlı üyeye ait. Salt okunur.`));
  ok("   B'de düzenleme araçları yok", (await pb.locator('[role="toolbar"]').count()) === 0 && (await pb.locator('input[data-testid="draft-title"]').count()) === 0
    && (await pb.locator(".tiptap").getAttribute("contenteditable")) === "false" && (await pb.getByTestId("archive").count()) === 0);
  ok("   B içeriği okuyabiliyor", (await pb.locator(".tiptap").innerText()).includes(TEXT_A));
  ok("9) B 'KTR bölümüne aktar' görmüyor", (await pb.getByTestId("import-ktr").count()) === 0);

  // 3) B doğrudan API ile değiştirmeyi dener -> reddedilir
  const { c: cb, token: tb } = await apiClient(B);
  const up = await cb.from("report_drafts").update({ content_html: "<p>B yazdı</p>" }).eq("id", draftId).select();
  ok("3) B UPDATE (supabase-js) reddedildi", up.error?.code === "42501", up.error?.message);
  const del = await cb.from("report_drafts").delete().eq("id", draftId).select();
  ok("   B DELETE (supabase-js) reddedildi", del.error?.code === "42501", del.error?.message);
  const hdr = { apikey: ANON, Authorization: `Bearer ${tb}`, "Content-Type": "application/json" };
  const rawPatch = await fetch(`${URL_}/rest/v1/report_drafts?id=eq.${draftId}`, { method: "PATCH", headers: hdr, body: JSON.stringify({ title: "B ele geçirdi" }) });
  const rawDel = await fetch(`${URL_}/rest/v1/report_drafts?id=eq.${draftId}`, { method: "DELETE", headers: hdr });
  ok("   Ham REST: PATCH 403, DELETE 403", rawPatch.status === 403 && rawDel.status === 403, `${rawPatch.status} / ${rawDel.status}`);
  const steal = await cb.from("report_drafts").update({ owner_id: B.id }).eq("id", draftId).select();
  ok("   B sahipliği alamaz", steal.error?.code === "42501");
  const rv = await cb.rpc("restore_draft_version", { p_version: "00000000-0000-0000-0000-000000000000" });
  ok("   (RPC yetkisiz/olmayan sürüm reddedildi)", !!rv.error);
  const imp = await cb.rpc("import_draft_to_section", { p_draft: draftId, p_section: "00000000-0000-0000-0000-000000000000", p_mode: "append" });
  ok("   B KTR aktarım RPC'si reddedildi", imp.error?.code === "42501", imp.error?.message);
  const up2 = await cb.storage.from("images").upload(`taslak/${A.id}/b-${stamp}.txt`, new Blob(["x"]), { contentType: "text/plain" });
  ok("   B, A'nın görsel klasörüne yükleyemez", !!up2.error, up2.error?.message);
  ({ data: row } = await admin.from("report_drafts").select("title,content_html,owner_id").eq("id", draftId).single());
  ok("   Taslak değişmedi", row.title === TITLE && row.content_html.includes(TEXT_A) && row.owner_id === A.id);

  // 4) B yorum yazar, A gerçek zamanlı görür
  const COMMENT = `B'nin yorumu ${stamp}`;
  await pb.getByLabel("Yorum").fill(COMMENT);
  await pb.getByTestId("send-comment").click();
  await pa.getByTestId("comment").filter({ hasText: COMMENT }).waitFor({ timeout: 15000 });
  ok("4) A, B'nin yorumunu sayfayı yenilemeden gördü", true);
  ({ data: row } = await admin.from("report_drafts").select("content_html").eq("id", draftId).single());
  ok("   Yorum taslak metnini değiştirmedi", row.content_html.includes(TEXT_A) && !row.content_html.includes(COMMENT));

  // 5) Admin düzenler: uyarı şeridi, kayıt, aktivite
  const pc = await session(ADM);
  await pc.goto(`${BASE}/rapor-taslaklari/${draftId}`);
  await pc.getByTestId("admin-banner").waitFor();
  ok("5) Admin şeridi", (await pc.getByTestId("admin-banner").innerText()).includes(`Admin olarak ${A.name} adlı üyenin taslağını düzenliyorsun.`));
  ok("9) Admin 'KTR bölümüne aktar' görüyor", await pc.getByTestId("import-ktr").isVisible());
  await pc.locator(".tiptap").click();
  await pc.keyboard.press("End");
  await pc.keyboard.type(" ADMIN-EKLEDI");
  await saved(pc);
  ({ data: row } = await admin.from("report_drafts").select("content_html,updated_by").eq("id", draftId).single());
  ok("   Admin değişikliği kaydedildi", row.content_html.includes("ADMIN-EKLEDI") && row.updated_by === ADM.id);
  await pa.locator(".tiptap").filter({ hasText: "ADMIN-EKLEDI" }).waitFor({ timeout: 15000 });
  ok("   A'nın açık sayfası güncel hâli otomatik yükledi", true);
  await pc.goto(BASE + "/");
  const actRow = pc.locator('[data-testid="activity-row"][data-type="report_draft"]').filter({ hasText: TITLE });
  await actRow.first().waitFor({ timeout: 15000 });
  const actText = (await actRow.allInnerTexts()).join(" | ");
  ok("   Akışta 'Admin … adlı üyenin taslağını düzenledi'", actText.includes(`Admin ${ADM.name}, ${A.name} adlı üyenin taslağını düzenledi`), actText.slice(0, 200));
  ok("   Akışta oluşturma ve yorum satırları", actText.includes(`${A.name} yeni taslak oluşturdu`) && actText.includes(`${B.name} taslağa yorum yazdı`));
  ok("   Taslak akış satırları bağlantı değil", (await actRow.locator("a").count()) === 0);
  const { data: acts } = await admin.from("activity_log").select("actor_id,details").eq("entity_id", draftId);
  const aUpd = acts.filter((x) => x.actor_id === A.id && x.details?.kind === "update").length;
  ok("   A'nın ardışık düzenlemeleri tek satırda birleşti", aUpd <= 1, `${acts.length} satır`);

  // 6) Sürüm geçmişi ve geri yükleme (A)
  await pa.getByTestId("open-versions").click();
  await pa.getByTestId("version-item").first().waitFor();
  const nv = await pa.getByTestId("version-item").count();
  ok("6) Sürüm geçmişi listeleniyor (A ve admin sürümleri)", nv >= 2, `${nv} sürüm`);
  await pa.getByTestId("version-item").last().click();
  await pa.getByTestId("restore-version").click();
  await pa.getByTestId("versions-modal").waitFor({ state: "detached", timeout: 15000 });
  await pa.waitForTimeout(800);
  ({ data: row } = await admin.from("report_drafts").select("content_html").eq("id", draftId).single());
  const { data: vers } = await admin.from("report_draft_versions").select("note,content_html").eq("draft_id", draftId);
  ok("   Geri yüklendi; önceki hâl 'Geri yükleme öncesi' olarak saklandı", row.content_html.includes(TEXT_A) && !row.content_html.includes("ADMIN-EKLEDI") && vers.some((v) => v.note === "Geri yükleme öncesi" && v.content_html.includes("ADMIN-EKLEDI")));
  ok("   Editör geri yüklenen içeriği gösteriyor", !(await pa.locator(".tiptap").innerText()).includes("ADMIN-EKLEDI"));

  // 7) Çakışma: A yazarken admin kaydeder
  const { c: cadm } = await apiClient(ADM);
  await pa.locator(".tiptap").click();
  await pa.keyboard.press("End");
  await pa.keyboard.type(" A-CAKISMA");
  const adminSave = await cadm.from("report_drafts").update({ content_html: "<p>Admin aynı anda yazdı</p>" }).eq("id", draftId).select("version").single();
  await pa.getByTestId("conflict-modal").waitFor({ timeout: 15000 });
  ok("7) Çakışma uyarısı çıktı", !adminSave.error && (await pa.getByTestId("conflict-modal").innerText()).includes("kaybolmadı"));
  await pa.getByTestId("show-diff").click();
  const diffText = await pa.getByTestId("diff").innerText();
  ok("   Farkı gör: iki taraf da görünüyor", diffText.includes("Admin aynı anda yazdı") && diffText.includes("A-CAKISMA"));
  await pa.getByTestId("keep-mine").click();
  await saved(pa);
  ({ data: row } = await admin.from("report_drafts").select("content_html,version").eq("id", draftId).single());
  ok("   'Benim sürümümü koru' A'nın metnini kaydetti, veri kaybı yok", row.content_html.includes("A-CAKISMA") && row.version > adminSave.data.version, `sürüm ${row.version}`);

  // 8) Mobil: liste ve düzenleyici
  const mb = await session(B, { width: 390, height: 844 }, true);
  await mb.goto(BASE + "/rapor-taslaklari");
  await mb.locator(`[data-testid="member-group"][data-member="${A.id}"]`).getByText(TITLE).waitFor();
  ok("8) Mobil liste: taşma yok", (await overflow(mb)) <= 1);
  await mb.getByTestId("tab-tumu").click();
  ok("   Mobil 'Tümü' kart görünümü", await mb.getByTestId("draft-card").filter({ hasText: TITLE }).isVisible() && !(await mb.locator("table").isVisible()));
  const ma = await session(A, { width: 390, height: 844 }, true);
  await ma.goto(`${BASE}/rapor-taslaklari/${draftId}`);
  await ma.locator('[role="toolbar"]').waitFor();
  const tb2 = await ma.locator('[role="toolbar"]').evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, h: el.getBoundingClientRect().height }));
  ok("   Mobil editör: araç çubuğu tek satır, yatay kaydırılabilir", tb2.sw > tb2.cw && tb2.h < 70, JSON.stringify(tb2));
  ok("   Mobil editör: sayfa taşması yok", (await overflow(ma)) <= 1);
  const btnH = await ma.locator('[role="toolbar"] button').first().evaluate((b) => b.getBoundingClientRect().height);
  ok("   Mobil dokunma hedefi ≥ 44 px", btnH >= 44, `${btnH}px`);
  for (const w of [360, 768, 1024]) {
    await ma.setViewportSize({ width: w, height: 900 });
    await ma.goto(`${BASE}/rapor-taslaklari`); await ma.waitForTimeout(800);
    const o1 = await overflow(ma);
    await ma.goto(`${BASE}/rapor-taslaklari/${draftId}`); await ma.locator(".tiptap").waitFor(); await ma.waitForTimeout(500);
    const o2 = await overflow(ma);
    if (o1 > 1 || o2 > 1) ok(`   ${w}px taşma`, false, `liste +${o1}, taslak +${o2}`);
  }
  ok("   360/768/1024 px'de taşma yok", true);

  // Arşiv
  await pa.reload();
  await pa.getByTestId("archive").click();
  await saved(pa);
  await pb.goto(BASE + "/rapor-taslaklari");
  await pb.getByTestId("member-group").first().waitFor();
  await pb.waitForTimeout(800);
  ok("Arşivlenen taslak varsayılan listede gizli", (await pb.getByText(TITLE).count()) === 0);
  await pb.getByLabel("Arşivlenenleri göster").check();
  ok("'Arşivlenenleri göster' ile görünür", await pb.getByText(TITLE).first().isVisible());

  // Dışa aktarma (salt okunur kullanıcı)
  await pb.goto(`${BASE}/rapor-taslaklari/${draftId}`);
  await pb.getByTestId("copy-text").click();
  const clip = (await pb.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
  ok("Salt okunur: düz metni kopyala", clip.startsWith(TITLE) && clip.includes("A-CAKISMA"));
  const pdf = await pb.request.get(`${BASE}/api/draft-pdf/${draftId}`);
  ok("Salt okunur: PDF indirilebiliyor", pdf.status() === 200 && (await pdf.body()).subarray(0, 4).toString() === "%PDF");

  // Şablon: hedef/bölüm seçilince editöre yüklenir
  const content = async () => (await admin.from("report_drafts").select("content_html,report_target,section_ref").eq("id", draftId).single()).data;
  await pa.getByTestId("target-select").selectOption("Video");
  await pa.getByTestId("template-modal").waitFor();
  await pa.getByTestId("tpl-append").click();
  await saved(pa);
  let c = await content();
  ok("Şablon: metin varken sorar; 'Sona ekle' video iskeletini ekler, metin korunur", c.report_target === "Video" && c.content_html.includes("Sistem Özeti (%20)") && c.content_html.includes("A-CAKISMA") && c.content_html.includes("<table"));
  await pa.getByTestId("target-select").selectOption("TYF");
  await pa.getByTestId("tpl-replace").click();
  await saved(pa);
  c = await content();
  ok("Şablon: 'Metnin yerine koy' TYF'nin 23 sorusunu yükler", c.content_html.includes("Soru 1.") && c.content_html.includes("Soru 23.") && !c.content_html.includes("A-CAKISMA"));
  await pa.getByTestId("section-select").selectOption("Soru 10");
  await pa.getByTestId("tpl-replace").click();
  await saved(pa);
  c = await content();
  ok("Şablon: bölüm seçilince sadece o bölüm (Soru 10, 750 karakter notu)", c.section_ref === "Soru 10" && c.content_html.includes("Soru 10.") && c.content_html.includes("750") && !c.content_html.includes("Soru 1."));
  await pa.getByTestId("target-select").selectOption("KTR");
  await pa.getByTestId("tpl-replace").click();
  await saved(pa);
  c = await content();
  ok("Şablon: KTR bölüm başlıkları ve 'Ne isteniyor' rehberi", /<h2>1 /.test(c.content_html) && c.content_html.includes("Ne isteniyor") && /<h3>4\.1 /.test(c.content_html));
  await pa.getByTestId("target-select").selectOption("Genel");
  await pa.waitForTimeout(800);
  ok("Şablon: 'Genel' seçimi metne dokunmaz", (await pa.getByTestId("template-modal").count()) === 0);

  ok("Sayfalarda JS hatası yok", [pa, pb, pc, mb, ma].every((p) => p.errs.length === 0), [pa, pb, pc, mb, ma].flatMap((p) => p.errs).slice(0, 3).join(" | "));
} catch (e) {
  ok("Beklenmeyen hata", false, e.message.split("\n")[0]);
} finally {
  await browser.close();
  const ids = users.map((u) => u.id);
  const { data: ds } = await admin.from("report_drafts").select("id").or(`owner_id.in.(${ids.join(",")}),id.eq.${draftId ?? "00000000-0000-0000-0000-000000000000"}`);
  const dids = (ds ?? []).map((d) => d.id);
  if (dids.length) {
    await admin.from("activity_log").delete().in("entity_id", dids);
    await admin.from("report_drafts").delete().in("id", dids);
  }
  await admin.from("activity_log").delete().in("actor_id", ids);
  for (const u of users) {
    const { data: files } = await admin.storage.from("images").list(`taslak/${u.id}`);
    if (files?.length) await admin.storage.from("images").remove(files.map((f) => `taslak/${u.id}/${f.name}`));
    await admin.auth.admin.deleteUser(u.id);
    await admin.from("profiles").delete().eq("id", u.id);
  }
  const left = (await admin.from("report_drafts").select("id", { count: "exact", head: true }).in("id", dids.length ? dids : ["00000000-0000-0000-0000-000000000000"])).count;
  console.log(`temizlik: ${dids.length} test taslağı silindi, kalan ${left ?? 0}`);
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti`);
  process.exit(failed ? 1 : 0);
}
