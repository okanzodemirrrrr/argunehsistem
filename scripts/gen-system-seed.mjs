// src/content/system-content.json -> supabase/migrations/003_system_content_seed.sql
import { readFileSync, writeFileSync } from "fs";
const json = JSON.stringify(JSON.parse(readFileSync("src/content/system-content.json", "utf8")));
const tag = "$seed$";
if (json.includes(tag)) throw new Error("JSON içinde dolar-tırnak etiketi var");
const sql = `-- Sistem Özeti başlangıç içeriği (scripts/gen-system-seed.mjs ile üretildi; elle düzenlemeyin).
-- 002_v2.sql'den sonra çalıştırın. Mevcut içeriğin üzerine YAZMAZ.
insert into public.system_content (key, data)
values ('main', ${tag}${json}${tag}::jsonb)
on conflict (key) do nothing;
`;
writeFileSync("supabase/migrations/003_system_content_seed.sql", sql);
console.log("yazıldı", sql.length, "bayt");
