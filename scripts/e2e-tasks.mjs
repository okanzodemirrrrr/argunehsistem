// Görev atama + etiketler Playwright testi (canlı veritabanı; 009_task_assignment.sql çalıştırılmış olmalı).
// Kullanım: önce `npm run dev`, sonra `node scripts/e2e-tasks.mjs`  (~3-4 dk)
// Geçici admin + 6 geçici üye ve geçici etiketler ("E2E ..." adlı) oluşturur; gerçek üyelere görev/bildirim gitmez.
// Sonunda geçici kullanıcıları, etiketleri, görevleri, bildirimleri ve akış kayıtlarını siler; ayarı eski değerine döndürür.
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
async function until(fn, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch { /* yeniden dene */ } await wait(400); } return false; }

if ((await admin.from("task_assignees").select("id").limit(1)).error) {
  console.error("task_assignees tablosu yok: önce supabase/migrations/009_task_assignment.sql çalıştırın."); process.exit(2);
}
const setting0 = (await admin.from("app_settings").select("members_can_assign").eq("id", 1).single()).data.members_can_assign;

const stamp = Date.now();
const sfx = String(stamp).slice(-5);
const users = [];
async function mk(tag, role = "member") {
  const email = `e2e-gorev-${tag.toLowerCase()}-${stamp}@argun.test`;
  const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role } });
  if (error) throw error;
  await admin.from("profiles").upsert({ id: data.user.id, email, full_name: `E2E ${tag} ${sfx}`, role });
  const u = { id: data.user.id, email, password, name: `E2E ${tag} ${sfx}` };
  users.push(u);
  return u;
}
const tagIds = [];
async function mkTag(name, color) {
  const { data, error } = await admin.from("team_tags").insert({ name, color_token: color, sort_order: 900 }).select("id,name").single();
  if (error) throw error;
  tagIds.push(data.id);
  return data;
}

const browser = await chromium.launch();
async function login(u, viewport = { width: 1440, height: 950 }) {
  const c = await browser.newContext({ viewport });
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
async function api(u) {
  const c = createClient(URL_, ANON, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: u.email, password: u.password });
  if (error) throw error;
  return c;
}
const assigneesOf = async (taskId) => (await admin.from("task_assignees").select("*").eq("task_id", taskId)).data ?? [];
const taskStatus = async (taskId) => (await admin.from("tasks").select("status").eq("id", taskId).single()).data?.status;
const taskByTitle = async (title) => (await admin.from("tasks").select("*").eq("title", title).maybeSingle()).data;
async function noOverflow(page) { return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1); }

let ADM, U;
try {
  ADM = await mk("Admin", "admin");
  U = [];
  for (let i = 1; i <= 6; i++) U.push(await mk(`U${i}`));
  const TY = await mkTag(`E2E Yazılım ${sfx}`, "ok");
  const TD = await mkTag(`E2E Donanım ${sfx}`, "ed");
  const TS = await mkTag(`E2E Kalabalık ${sfx}`, "info");
  const TE = await mkTag(`E2E Boş ${sfx}`, "neutral");
  await admin.from("member_tags").insert(U.map((u) => ({ user_id: u.id, tag_id: TS.id })));

  // ======================================================= Test 1: Admin, Yazılım etiketine 3 üye atar
  const pa = await login(ADM);
  await pa.goto(BASE + "/uyeler");
  await pa.locator(`[data-member-row="${U[0].id}"]`).waitFor({ timeout: 20000 });
  for (const u of [U[0], U[1], U[2]]) {
    await pa.locator(`[data-member-row="${u.id}"] [data-member-tag="${TY.name}"]`).click();
    await until(async () => (await pa.locator(`[data-member-row="${u.id}"] [data-member-tag="${TY.name}"]`).getAttribute("aria-pressed")) === "true", 8000);
  }
  for (const u of [U[2], U[3]]) {
    await pa.locator(`[data-member-row="${u.id}"] [data-member-tag="${TD.name}"]`).click();
    await until(async () => (await pa.locator(`[data-member-row="${u.id}"] [data-member-tag="${TD.name}"]`).getAttribute("aria-pressed")) === "true", 8000);
  }
  const { count: tyCount } = await admin.from("member_tags").select("user_id", { count: "exact", head: true }).eq("tag_id", TY.id);
  ok("Test 1: Yazılım etiketi 3 üyede (veritabanı)", tyCount === 3);
  ok("Test 1: etiket sayacı 3", (await pa.getByTestId(`count-${TY.name}`).innerText()) === "3");
  await pa.locator(`[data-filter-tag="${TY.name}"]`).click();
  ok("Test 1: filtre sadece 3 üyeyi gösterir", (await pa.locator("tbody tr[data-member-row]").count()) === 3);
  ok("Test 1: 'Bu etiketteki herkese görev ver' görünür", await pa.getByTestId("tag-quick-task").isVisible());
  await pa.locator(`[data-filter-tag="${TE.name}"]`).click();
  ok("Boş etiket: 'Bu etikete sahip üye yok'", (await pa.locator("body").innerText()).includes("Bu etikete sahip üye yok"));
  await pa.locator('[data-filter-tag="Etiketsiz"]').click();
  ok("'Etiketsiz' filtresi ve rozeti", (await pa.locator(`tbody tr[data-member-row="${ADM.id}"] [data-testid="untagged"]`).count()) === 1);

  // ======================================================= Test 2-3: etiket rozetine tek tık, birleşim, bildirim
  const p1 = await login(U[0]);
  await p1.goto(BASE + "/gorevler");
  await p1.getByTestId("task-filters").waitFor({ timeout: 20000 });
  await wait(1500); // gerçek zamanlı abonelik
  const before = await p1.getByTestId("bell-count").count();
  await pa.goto(BASE + "/gorevler");
  await pa.getByTestId("task-new").click();
  const T2 = `E2E etiket görevi ${sfx}`;
  await pa.getByTestId("task-title").fill(T2);
  await pa.locator(`[data-tag-add="${TY.name}"]`).click();
  ok("Test 2: Yazılım rozetine tek tık → 3 kişi", (await pa.locator("[data-chip]").count()) === 3);
  const sum1 = await pa.getByTestId("tag-summary").innerText();
  ok("Test 2: özet metni", sum1.startsWith(`${TY.name} etiketiyle 3 kişi eklendi:`) && sum1.includes(U[0].name), sum1);
  await pa.locator(`[data-tag-add="${TD.name}"]`).click();
  ok("Test 3: Donanım eklenince birleşim (4 kişi, çift yok)", (await pa.locator("[data-chip]").count()) === 4);
  ok("Test 3: ikinci özet sadece yeni kişiyi sayar", (await pa.getByTestId("tag-summary").innerText()).includes("1 kişi eklendi"));
  await pa.locator(`[data-tag-add="${TY.name}"]`).click();
  ok("Rozete tekrar tıklamak kaldırmaz", (await pa.locator("[data-chip]").count()) === 4);
  ok("Çipte etiket işareti", (await pa.locator(`[data-chip="${U[0].id}"] [data-tag-badge="${TY.name}"]`).count()) === 1);
  ok("Üyesiz etiket pasif ve açıklamalı", (await pa.locator(`[data-tag-add="${TE.name}"]`).isDisabled()) && (await pa.locator(`[data-tag-add="${TE.name}"]`).innerText()).includes("üye yok"));
  await pa.getByTestId("task-save").click();
  await pa.getByTestId("undo-toast").waitFor({ timeout: 15000 });
  const t2 = await taskByTitle(T2);
  const a2 = await assigneesOf(t2.id);
  ok("Test 3: veritabanında 4 atama, tekil", a2.length === 4 && new Set(a2.map((a) => a.user_id)).size === 4);
  ok("Etiket anlık görüntüsü kaydedildi", a2.find((a) => a.user_id === U[2].id)?.assigned_via_tag_name === TY.name && a2.find((a) => a.user_id === U[3].id)?.assigned_via_tag_name === TD.name);
  const { count: nCount } = await admin.from("notifications").select("id", { count: "exact", head: true }).eq("task_id", t2.id).eq("kind", "gorev_atandi");
  ok("Test 2: atanan herkes bildirim aldı (4)", nCount === 4);
  ok("Test 2: bildirim gerçek zamanlı geldi (zil sayacı)", before === 0 && (await until(async () => (await p1.getByTestId("bell-count").innerText()) === "1", 15000)));
  await p1.getByTestId("bell").click();
  const nrow = p1.locator(`[data-notif="gorev_atandi"][data-task="${t2.id}"]`);
  const ntext = await nrow.innerText();
  ok("Bildirim metni", ntext.includes(`${ADM.name} sana görev atadı: ${T2}`) && ntext.includes(`(${TY.name} etiketiyle)`), ntext.split("\n")[0]);
  await nrow.click();
  ok("Test 12: bildirim satırı göreve gider", (await until(async () => p1.url().includes(`gorev=${t2.id}`) && (await p1.locator(`[data-testid="task-detail"][data-task="${t2.id}"]`).isVisible()))));
  await p1.keyboard.press("Escape");
  await p1.getByTestId("f-mine").click();
  ok("Test 2: görev 'Bana atananlar'da", (await p1.locator(`[data-task-card="${t2.id}"]`).count()) === 1);
  const p2 = await login(U[1]);
  await p2.goto(BASE + "/gorevler"); await p2.getByTestId("f-mine").click();
  ok("Test 2: ikinci atananın listesinde de var", await until(async () => (await p2.locator(`[data-task-card="${t2.id}"]`).count()) === 1));
  await p2.context().close();

  // ======================================================= Test 4: 6+ kişi onay penceresi ve "Geri al"
  await pa.getByTestId("task-new").click();
  const T4 = `E2E kalabalık ${sfx}`;
  await pa.getByTestId("task-title").fill(T4);
  await pa.locator(`[data-tag-add="${TS.name}"]`).click();
  await pa.getByTestId("task-save").click();
  const conf = pa.getByTestId("confirm-assign");
  ok("Test 4: 6 kişide onay penceresi (isimlerle)", (await conf.isVisible()) && (await conf.locator("li").count()) === 6 && (await conf.innerText()).includes(U[5].name));
  await pa.getByRole("button", { name: "Evet, ata" }).click();
  await pa.getByTestId("undo-toast").waitFor({ timeout: 15000 });
  const t4 = await taskByTitle(T4);
  ok("Test 4: kaydedildi (6 atama)", t4 && (await assigneesOf(t4.id)).length === 6);
  await pa.getByTestId("undo-btn").click();
  ok("Test 4: 'Geri al' görevi, atamaları ve bildirimleri geri çeker", await until(async () => !(await taskByTitle(T4)) && ((await admin.from("notifications").select("id", { count: "exact", head: true }).eq("title", T4)).count ?? 0) === 0));

  // ======================================================= Test 5: tamamlanma şekli
  const cA = await api(ADM), c1 = await api(U[0]), c2 = await api(U[1]);
  const save = (c, id, task, picks) => c.rpc("task_save", { p_id: id, p_task: task, p_assignees: picks, p_batch: null });
  const T5 = (await save(cA, null, { title: `E2E herkes ${sfx}`, completion_mode: "herkes" }, [{ user_id: U[0].id }, { user_id: U[1].id }])).data;
  await p1.goto(BASE + `/gorevler?gorev=${T5}`);
  await p1.locator(`[data-assignee-status="${U[0].id}"]`).selectOption("Bitti");
  await until(async () => (await assigneesOf(T5)).find((a) => a.user_id === U[0].id)?.status === "Bitti");
  ok("Test 5: herkes — biri bitirince görev Bitti olmaz", (await taskStatus(T5)) === "Devam ediyor");
  ok("Test 5: atanan başkasının satırını değiştiremez (seçici yok)", (await p1.locator(`[data-assignee-status="${U[1].id}"]`).count()) === 0);
  const a5 = (await assigneesOf(T5)).find((a) => a.user_id === U[1].id);
  await c2.rpc("assignment_set_status", { p_id: a5.id, p_status: "Bitti" });
  ok("Test 5: herkes — ikincisi bitirince Tamamlandı", (await taskStatus(T5)) === "Tamamlandı");
  const T5b = (await save(cA, null, { title: `E2E biri ${sfx}`, completion_mode: "biri" }, [{ user_id: U[0].id }, { user_id: U[1].id }])).data;
  await c2.rpc("assignment_set_status", { p_id: (await assigneesOf(T5b)).find((a) => a.user_id === U[1].id).id, p_status: "Bitti" });
  ok("Test 5: biri — biri bitirince görev biter", (await taskStatus(T5b)) === "Tamamlandı");

  // ======================================================= Test 6: atanan çıkar/ekle → yeniden hesap (arayüzden çıkarma)
  const T6 = (await save(cA, null, { title: `E2E yeniden hesap ${sfx}`, completion_mode: "herkes" }, [{ user_id: U[0].id }, { user_id: U[1].id }])).data;
  await c1.rpc("assignment_set_status", { p_id: (await assigneesOf(T6)).find((a) => a.user_id === U[0].id).id, p_status: "Bitti" });
  ok("Test 6: başlangıç Devam ediyor", (await taskStatus(T6)) === "Devam ediyor");
  await pa.goto(BASE + `/gorevler?gorev=${T6}`);
  await pa.getByTestId("task-edit").click();
  await pa.locator(`[data-chip="${U[1].id}"] button`).click();
  await pa.getByTestId("task-save").click();
  ok("Test 6: bitmemiş kişi çıkarılınca Tamamlandı", await until(async () => (await taskStatus(T6)) === "Tamamlandı"));
  await save(cA, T6, { title: `E2E yeniden hesap ${sfx}`, completion_mode: "herkes" }, [{ user_id: U[0].id }, { user_id: U[2].id }]);
  ok("Test 6: bitmemiş kişi eklenince Devam ediyor", (await taskStatus(T6)) === "Devam ediyor");

  // ======================================================= Test 7: doğrudan API ile yetki
  const otherRow = (await assigneesOf(T5b)).find((a) => a.user_id === U[1].id);
  let r = await c1.rpc("assignment_set_status", { p_id: otherRow.id, p_status: "Yapılacak" });
  ok("Test 7: üye başkasının durumunu RPC ile değiştiremez (403)", r.status === 403 && r.error?.code === "42501", `${r.status} ${r.error?.message}`);
  r = await c1.from("task_assignees").update({ status: "Yapılacak" }).eq("id", otherRow.id);
  ok("Test 7: doğrudan PATCH de 403", r.status === 403, `${r.status} ${r.error?.message}`);
  ok("Test 7: durum değişmedi", (await assigneesOf(T5b)).find((a) => a.user_id === U[1].id).status === "Bitti");
  r = await save(c1, null, { title: `E2E izinsiz ${sfx}` }, [{ user_id: U[1].id }]);
  ok("Test 7: ayar kapalıyken üye başkasına atayamaz (403)", r.status === 403, `${r.status} ${r.error?.message}`);
  r = await c1.from("task_assignees").insert({ task_id: T5, user_id: U[2].id });
  ok("Test 7: tabloya doğrudan atama eklenemez (403)", r.status === 403);
  r = await save(c1, null, { title: `E2E kendime ${sfx}` }, [{ user_id: U[0].id }]);
  ok("Üye kendine görev oluşturabilir", !r.error && !!r.data, r.error?.message);
  await admin.from("app_settings").update({ members_can_assign: true }).eq("id", 1);
  r = await save(c1, null, { title: `E2E izinli ${sfx}` }, [{ user_id: U[1].id }]);
  ok("Test 7: ayar açılınca üye atayabilir", !r.error && !!r.data, r.error?.message);
  r = await c1.rpc("tag_save", { p_id: null, p_name: `E2E Yasak ${sfx}`, p_color: "ok" });
  ok("Test 7: ayar açıkken de etiket yönetemez (403)", r.status === 403);
  r = await c1.rpc("member_tag_set", { p_user: U[0].id, p_tag: TY.id, p_on: false });
  ok("Test 7: ayar açıkken de etiket atayamaz (403)", r.status === 403);
  await admin.from("app_settings").update({ members_can_assign: setting0 }).eq("id", 1);

  // ======================================================= Test 8: etiketi sonradan alan üye geçmiş görevi almaz
  await cA.rpc("member_tag_set", { p_user: U[4].id, p_tag: TY.id, p_on: true });
  await wait(1000);
  ok("Test 8: sonradan etiket alan üye eski göreve eklenmez", (await assigneesOf(t2.id)).length === 4 && !(await assigneesOf(t2.id)).some((a) => a.user_id === U[4].id));

  // ======================================================= Test 9: Üyeler → "Bu etikete görev ver" → hızlı görev
  await pa.goto(BASE + "/uyeler");
  await pa.locator(`[data-filter-tag="${TY.name}"]`).click();
  await pa.getByTestId("tag-quick-task").click();
  await pa.getByTestId("quick-task").waitFor({ timeout: 15000 });
  ok("Test 9: hızlı görev etiket ön seçili açıldı", (await pa.getByTestId("quick-tag").inputValue()) === TY.id && pa.url().includes(`hizli=${TY.id}`));
  ok("Test 9: alıcılar önizlemede (4: 3 + sonradan eklenen)", (await pa.locator("[data-recipient]").count()) === 4);
  await pa.locator(`[data-recipient="${U[4].id}"] button`).click();
  ok("Test 9: alıcı tek tek çıkarılabilir", (await pa.locator("[data-recipient]").count()) === 3);
  const T9 = `E2E hızlı ${sfx}`;
  await pa.getByTestId("quick-title").fill(T9);
  await pa.getByTestId("quick-send").click();
  await pa.getByTestId("undo-toast").waitFor({ timeout: 15000 });
  const t9 = await taskByTitle(T9);
  const a9 = t9 ? await assigneesOf(t9.id) : [];
  ok("Test 9: etiketteki 3 kişiye tek seferde atandı", a9.length === 3 && a9.every((a) => a.assigned_via_tag_id === TY.id) && !a9.some((a) => a.user_id === U[4].id));
  await pa.goto(BASE + "/gorevler");
  await pa.getByTestId("quick-open").click();
  ok("Test 9: Görevler sayfasındaki 'Hızlı görev' düğmesi", await pa.getByTestId("quick-task").isVisible());
  await pa.keyboard.press("Escape");

  // ======================================================= Test 10: etiket arşivlenince eski atamalar bozulmaz
  await pa.goto(BASE + "/uyeler");
  await pa.getByTestId("manage-tags").click();
  await pa.getByTestId(`archive-${TD.name}`).click();
  await until(async () => !!(await admin.from("team_tags").select("archived_at").eq("id", TD.id).single()).data.archived_at);
  const a10 = await assigneesOf(t2.id);
  ok("Test 10: arşiv sonrası atamalar ve etiket adı duruyor", a10.length === 4 && a10.find((a) => a.user_id === U[3].id)?.assigned_via_tag_name === TD.name);
  await pa.keyboard.press("Escape");
  await pa.goto(BASE + "/gorevler");
  await pa.getByTestId("f-status").selectOption("");
  const card = pa.locator(`[data-task-card="${t2.id}"]`);
  await card.waitFor({ timeout: 15000 });
  ok("Test 10: kartta arşivlenmiş etiket adı görünür", (await card.locator(`[data-tag-badge="${TD.name}"]`).innerText()).includes("arşiv"));
  await pa.getByTestId("task-new").click();
  ok("Test 10: arşivlenen etiket yeni atamada yok", (await pa.locator(`[data-tag-add="${TD.name}"]`).count()) === 0);
  await pa.keyboard.press("Escape");

  // ======================================================= Test 11: eski tek sorumlu görevler
  const { data: legacy } = await admin.from("tasks").select("id,assignee_id,status").not("assignee_id", "is", null).not("title", "like", "E2E%");
  let legacyOk = 0;
  for (const t of legacy ?? []) {
    const { data: row } = await admin.from("task_assignees").select("user_id,status").eq("task_id", t.id).eq("user_id", t.assignee_id).maybeSingle();
    if (row && (t.status !== "Tamamlandı" || row.status === "Bitti")) legacyOk++;
  }
  ok("Test 11: eski sorumlular task_assignees'te, durum korunmuş", legacyOk === (legacy ?? []).length, `${legacyOk}/${(legacy ?? []).length} eski görev`);
  const { data: flag } = await admin.from("schema_flags").select("key").eq("key", "009_legacy_assignees").maybeSingle();
  ok("Test 11: taşıma bir kez çalıştı (işaret var)", !!flag);

  // ======================================================= Test 12: akış satırları link içermez
  await pa.goto(BASE + "/panel");
  const rows = pa.locator('[data-testid="activity-row"][data-type="task"]');
  await until(async () => (await rows.count()) > 0);
  const assignRow = pa.locator('[data-testid="activity-row"][data-type="task"] [data-kind="assign"]').filter({ hasText: T2 });
  ok("Test 12: akışta 'N kişiye görev atadı: başlık (etiket)'", (await assignRow.count()) === 1 && /4 kişiye görev atadı/.test(await assignRow.innerText()), await assignRow.first().innerText().catch(() => ""));
  ok("Test 12: görev akış satırlarında link yok", (await rows.locator("a").count()) === 0);
  const completeRow = pa.locator('[data-kind="complete"]').filter({ hasText: `E2E herkes ${sfx}` });
  ok("Akışta 'görevi tamamladı'", (await completeRow.count()) >= 1);
  const { data: ev } = await admin.from("member_events").select("event_type").in("user_id", [ADM.id, U[0].id]).in("event_type", ["gorev_olusturuldu", "gorev_atandi", "gorev_durumu_degisti", "gorev_tamamlandi"]);
  ok("Üye Hareketleri: 4 görev olayı türü kaydedildi", new Set((ev ?? []).map((e) => e.event_type)).size === 4);

  // ======================================================= Profilim: kendi etiketleri salt okunur
  await p1.goto(BASE + "/profil");
  ok("Profilim'de etiketler salt okunur", (await p1.getByTestId("my-tags").locator(`[data-tag-badge="${TY.name}"]`).count()) === 1 && (await p1.getByTestId("my-tags").locator("button").count()) === 0);

  // ======================================================= Test 13: mobil ve taşma
  const widths = [360, 390, 768, 1024, 1440];
  const over = [];
  for (const w of widths) {
    await pa.setViewportSize({ width: w, height: 900 });
    for (const path of ["/gorevler", "/uyeler"]) {
      await pa.goto(BASE + path); await wait(1500);
      if (!(await noOverflow(pa))) over.push(`${path}@${w}`);
    }
  }
  ok("Test 13: 5 genişlikte yatay taşma yok", !over.length, over.join(", "));
  const pm = await login(U[0], { width: 390, height: 844 });
  await pm.goto(BASE + "/gorevler"); await pm.getByTestId("task-filters").waitFor();
  await wait(1200);
  const small = await pm.evaluate(() => [...document.querySelectorAll("main button, main select, main input, header button")]
    .filter((e) => e.offsetParent && e.getBoundingClientRect().width > 0)
    .filter((e) => e.getBoundingClientRect().height < 43.5)
    .map((e) => (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 30)));
  ok("Test 13: mobilde dokunma hedefleri ≥ 44 px", !small.length, small.join(" | "));
  ok("Test 13: mobilde görevler kart görünümünde", (await pm.locator("[data-task-card]").count()) > 0);
  await pm.getByTestId("task-new").click();
  await pm.getByTestId("open-picker").click();
  const box = await pm.getByTestId("picker-panel").boundingBox();
  ok("Test 13: mobilde kişi seçici tam ekran panel", box && box.width >= 389 && box.height >= 840);
  ok("Sayfa hatası yok", !pa.errs.length && !p1.errs.length && !pm.errs.length, [...pa.errs, ...p1.errs, ...pm.errs].join(" | "));
  await pm.context().close();
} catch (e) {
  ok("Beklenmeyen hata", false, e.stack?.split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await admin.from("app_settings").update({ members_can_assign: setting0 }).eq("id", 1);
  const ids = users.map((u) => u.id);
  // Geçici kullanıcıların oluşturduğu veya atandığı görevler (gerçek görevlere dokunmaz)
  const { data: made } = await admin.from("tasks").select("id").in("created_by", ids);
  const { data: asg } = await admin.from("task_assignees").select("task_id").in("user_id", ids);
  const own = new Set((made ?? []).map((t) => t.id));
  for (const a of asg ?? []) {
    const { data: t } = await admin.from("tasks").select("id,title").eq("id", a.task_id).maybeSingle();
    if (t?.title?.startsWith("E2E")) own.add(t.id);
  }
  if (own.size) {
    await admin.from("activity_log").delete().in("entity_id", [...own]);
    await admin.from("tasks").delete().in("id", [...own]);
  }
  await admin.from("notifications").delete().in("user_id", ids);
  await admin.from("activity_log").delete().in("actor_id", ids);
  await admin.from("member_events").delete().in("user_id", ids);
  await admin.from("member_sessions").delete().in("user_id", ids);
  await admin.from("member_daily_stats").delete().in("user_id", ids);
  await admin.from("member_active_slots").delete().in("user_id", ids);
  await admin.from("member_reads").delete().in("reader_id", ids);
  if (tagIds.length) await admin.from("team_tags").delete().in("id", tagIds);
  for (const u of users) { await admin.auth.admin.deleteUser(u.id); await admin.from("profiles").delete().eq("id", u.id); }
  const leftTasks = (await admin.from("tasks").select("id", { count: "exact", head: true }).like("title", `%${sfx}%`)).count;
  const leftTags = (await admin.from("team_tags").select("id", { count: "exact", head: true }).like("name", `E2E%${sfx}`)).count;
  console.log(`temizlik: ${users.length} geçici kullanıcı, ${tagIds.length} etiket, ${own.size} görev silindi; kalan görev ${leftTasks ?? 0}, kalan etiket ${leftTags ?? 0}; ayar eski değerinde`);
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti`);
  process.exit(failed ? 1 : 0);
}
