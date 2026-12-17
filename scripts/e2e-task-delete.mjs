// Görev silme Playwright testi (canlı veritabanı). Kullanım: önce `npm run dev`, sonra `node scripts/e2e-task-delete.mjs`
// Geçici admin + 2 geçici üye oluşturur; yalnızca kendi oluşturduğu "E2E Sil ..." görevlerini kullanır, sonunda hepsini siler.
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

const stamp = Date.now();
const sfx = String(stamp).slice(-5);
const users = [];
async function mk(tag, role = "member") {
  const email = `e2e-sil-${tag.toLowerCase()}-${stamp}@argun.test`;
  const password = "E2e-" + Math.random().toString(36).slice(2) + "A1!";
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { invited: true, role } });
  if (error) throw error;
  await admin.from("profiles").upsert({ id: data.user.id, email, full_name: `E2E Sil ${tag} ${sfx}`, role });
  const u = { id: data.user.id, email, password };
  users.push(u);
  return u;
}
async function mkTask(title, creator, assignee) {
  const { data, error } = await admin.from("tasks").insert({ title, created_by: creator.id, status: "Açık", priority: "Normal" }).select("id").single();
  if (error) throw error;
  if (assignee) {
    const r = await admin.from("task_assignees").insert({ task_id: data.id, user_id: assignee.id, status: "Yapılacak", assigned_by: creator.id });
    if (r.error) throw r.error;
  }
  return data.id;
}
const exists = async (id) => !!(await admin.from("tasks").select("id").eq("id", id).maybeSingle()).data;

const browser = await chromium.launch();
async function login(u, viewport = { width: 1440, height: 950 }) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.errs = [];
  page.on("pageerror", (e) => page.errs.push(e.message));
  page.on("dialog", (d) => void d.accept());
  await page.goto(BASE + "/giris");
  await page.fill('input[type="email"]', u.email);
  await page.fill('input[type="password"]', u.password);
  await page.click('button[type="submit"]');
  await page.waitForURL((x) => !x.pathname.startsWith("/giris"), { timeout: 30000 });
  return page;
}
async function openTask(page, id) {
  await page.goto(`${BASE}/gorevler?gorev=${id}`);
  await page.locator(`[data-testid="task-detail"][data-task="${id}"]`).waitFor();
}

try {
  const ADM = await mk("Admin", "admin");
  const A = await mk("A");
  const B = await mk("B");
  const t1 = await mkTask(`E2E Sil Admin ${sfx}`, B, A);
  const t2 = await mkTask(`E2E Sil Kendi ${sfx}`, A, B);
  const t3 = await mkTask(`E2E Sil Baskasi ${sfx}`, B, A);
  const t4 = await mkTask(`E2E Sil Form ${sfx}`, A);

  // 1) Admin başkasının görevini detaydan siler; önce Vazgeç denenir
  const pa = await login(ADM);
  await openTask(pa, t1);
  ok("Admin detayda Sil butonunu görür", await pa.locator('[data-testid="task-delete"]').isVisible());
  await pa.click('[data-testid="task-delete"]');
  ok("Silmeden önce onay sorulur", await pa.locator('[data-testid="task-delete-confirm"]').isVisible());
  await pa.getByRole("button", { name: "Vazgeç" }).click();
  ok("Vazgeç: görev durur", (await exists(t1)) && await pa.locator('[data-testid="task-delete"]').isVisible());
  await pa.click('[data-testid="task-delete"]');
  await pa.click('[data-testid="task-delete-yes"]');
  ok("Admin silince görev veritabanından gider", await until(async () => !(await exists(t1))));
  ok("Atamalar da silinir", !((await admin.from("task_assignees").select("id").eq("task_id", t1)).data ?? []).length);
  ok("Detay penceresi kapanır", await until(async () => !(await pa.locator('[data-testid="task-detail"]').count())));
  ok("Görev listeden kalkar", await until(async () => !(await pa.locator(`[data-task-card="${t1}"]`).count())));
  ok("Silme akışa kaydedilir", await until(async () => ((await admin.from("activity_log").select("id").eq("entity_id", t1).eq("action", "sildi")).data ?? []).length > 0));

  // 2) Üye kendi oluşturduğu görevi mobil görünümde siler
  const pm = await login(A, { width: 375, height: 812 });
  await openTask(pm, t2);
  await pm.click('[data-testid="task-delete"]');
  await pm.click('[data-testid="task-delete-yes"]');
  ok("Üye kendi görevini siler (mobil)", await until(async () => !(await exists(t2))));
  ok("Mobilde yatay taşma yok", await pm.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  // 3) Üye başkasının görevini silemez: buton görünmez
  await openTask(pm, t3);
  ok("Başkasının görevinde Sil butonu yok", !(await pm.locator('[data-testid="task-delete"]').count()));

  // 4) RLS: üye API ile başkasının görevini silmeye çalışırsa hiçbir satır silinmez
  const ca = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
  await ca.auth.signInWithPassword({ email: A.email, password: A.password });
  const { data: del } = await ca.from("tasks").delete().eq("id", t3).select("id");
  ok("Veritabanı başkasının görevini silmeye izin vermez", !(del ?? []).length && (await exists(t3)));

  // 5) Düzenle formundaki Sil de çalışır
  await openTask(pm, t4);
  await pm.click('[data-testid="task-edit"]');
  await pm.getByRole("button", { name: "Sil", exact: true }).click();
  ok("Düzenle formundan silme çalışır", await until(async () => !(await exists(t4))));
  ok("Sayfa hatası yok", !pa.errs.length && !pm.errs.length, [...pa.errs, ...pm.errs].join(" | "));
} catch (e) {
  ok("Beklenmeyen hata", false, e.stack?.split("\n").slice(0, 3).join(" ") ?? JSON.stringify(e));
} finally {
  await browser.close();
  const ids = users.map((u) => u.id);
  const { data: made } = await admin.from("tasks").select("id").in("created_by", ids);
  const mine = (made ?? []).map((t) => t.id);
  const { data: logs } = await admin.from("activity_log").select("entity_id").in("actor_id", ids);
  const touched = [...new Set([...mine, ...(logs ?? []).map((l) => l.entity_id).filter(Boolean)])];
  if (touched.length) await admin.from("activity_log").delete().in("entity_id", touched);
  if (mine.length) await admin.from("tasks").delete().in("id", mine);
  for (const t of ["notifications", "activity_log", "member_events", "member_sessions", "member_daily_stats", "member_active_slots"]) {
    await admin.from(t).delete().in(t === "activity_log" ? "actor_id" : "user_id", ids);
  }
  await admin.from("member_reads").delete().in("reader_id", ids);
  for (const u of users) { await admin.auth.admin.deleteUser(u.id); await admin.from("profiles").delete().eq("id", u.id); }
  const left = (await admin.from("tasks").select("id", { count: "exact", head: true }).like("title", `%Sil%${sfx}`)).count;
  console.log(`temizlik: ${users.length} geçici kullanıcı silindi; kalan test görevi ${left ?? 0}`);
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} kontrol geçti`);
  process.exit(failed ? 1 : 0);
}
