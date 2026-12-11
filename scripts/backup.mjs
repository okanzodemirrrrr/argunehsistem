// Kullanım: node scripts/backup.mjs [etiket]
// Tüm uygulama tablolarının JSON yedeğini backups/ klasörüne yazar (service role ile, RLS'siz).
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  readFileSync(".env.local", "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])
);
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const TABLES = [
  "profiles", "app_settings", "equipment", "equipment_specs", "reports", "report_sections", "report_section_versions",
  "tasks", "attachments", "activity_log", "tyf_answers", "video_info", "video_scenes", "video_checklist", "deadlines", "system_content",
];
const label = process.argv[2] ?? "yedek";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
mkdirSync("backups", { recursive: true });
const out = {};
for (const t of TABLES) {
  const { data, error } = await admin.from(t).select("*");
  if (error) { out[t] = { error: error.message }; continue; }
  out[t] = data;
}
const file = `backups/${stamp}_${label}.json`;
writeFileSync(file, JSON.stringify(out, null, 2));
console.log(file, Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Array.isArray(v) ? v.length : "yok"])));
