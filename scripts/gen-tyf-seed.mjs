// src/content/tyf-2026.json -> supabase/migrations/005_tyf_template.sql, ardından RUN_v2_hepsi.sql'i yeniden birleştirir.
// Kullanım: node scripts/gen-tyf-seed.mjs
import { readFileSync, writeFileSync } from "fs";

const tpl = JSON.parse(readFileSync("src/content/tyf-2026.json", "utf8"));
const TAG = "$t" + "$";
const lit = (v) => (v === null || v === undefined ? "null" : `${TAG}${String(v)}${TAG}`);
for (const q of tpl.questions) if (JSON.stringify(q).includes(TAG)) throw new Error("etiket çakışması");
const rows = tpl.questions.map((q) =>
  `  (${q.no}, ${lit(q.group)}, ${lit(q.title)}, ${lit(q.help)}, ${lit(JSON.stringify(q.fields))}::jsonb, ${q.char_limit ?? "null"}, ${lit(q.warning)}, ${lit(q.suggest)}, ${lit(tpl.source)})`
).join(",\n");

const sql = `-- =====================================================================
-- TYF resmî şablonu (scripts/gen-tyf-seed.mjs ile src/content/tyf-2026.json'dan üretildi; elle düzenlemeyin)
-- Sorular tyf_questions'ta (üyeler okur, sadece admin düzenler), cevaplar tyf_answers'ta.
-- Tekrar çalıştırılabilir: var olan soruları (admin düzenlemeleri dahil) ve cevapları ezmez.
-- =====================================================================
create table if not exists public.tyf_questions (
  id uuid primary key default gen_random_uuid(),
  question_no int not null unique,
  grp text not null default 'Genel' check (grp in ('Genel','ED','ET')),
  title text not null,
  help text,
  fields jsonb not null default '[]'::jsonb,
  char_limit int check (char_limit is null or char_limit > 0),
  warning text,
  suggest text,
  template text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
drop trigger if exists tyf_questions_updated on public.tyf_questions;
create trigger tyf_questions_updated before insert or update on public.tyf_questions
  for each row execute function public.set_updated_fields();

insert into public.tyf_questions (question_no, grp, title, help, fields, char_limit, warning, suggest, template) values
${rows}
on conflict (question_no) do nothing;

-- Cevaplar: alan bazlı değerler (jsonb) + "Hazır" işareti
alter table public.tyf_answers add column if not exists question_id uuid references public.tyf_questions(id) on delete set null;
alter table public.tyf_answers add column if not exists "values" jsonb not null default '{}'::jsonb;
alter table public.tyf_answers add column if not exists ready boolean not null default false;

-- Her şablon sorusu için bir cevap satırı (yoksa) ve soru kimliği eşlemesi
insert into public.tyf_answers (question_no) select q.question_no from public.tyf_questions q
on conflict (question_no) do nothing;
update public.tyf_answers a set question_id = q.id
  from public.tyf_questions q where q.question_no = a.question_no and a.question_id is distinct from q.id;

-- Eski düz metin cevaplar korunur: sorunun ana metin alanına, ana metin alanı yoksa "_eski" notuna taşınır
update public.tyf_answers a set "values" = jsonb_build_object(
    coalesce((select f->>'key' from public.tyf_questions q, jsonb_array_elements(q.fields) f
              where q.id = a.question_id and f->>'type' = 'text' and coalesce((f->>'internal')::boolean, false) = false
              order by coalesce((f->>'primary')::boolean, false) desc limit 1), '_eski'),
    a.answer)
  where coalesce(trim(a.answer), '') <> '' and a."values" = '{}'::jsonb;

alter table public.tyf_questions enable row level security;
drop policy if exists tyf_questions_select on public.tyf_questions;
create policy tyf_questions_select on public.tyf_questions for select to authenticated using (public.is_member());
drop policy if exists tyf_questions_admin on public.tyf_questions;
create policy tyf_questions_admin on public.tyf_questions for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.tyf_questions from anon;

do ${TAG}${TAG} begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tyf_questions') then
    alter publication supabase_realtime add table public.tyf_questions;
  end if;
end ${TAG}${TAG};
`.replaceAll(`${TAG}${TAG}`, () => "$" + "$");

writeFileSync("supabase/migrations/005_tyf_template.sql", sql);

const run = [
  "-- ARGUN EH v2 — TEK DOSYA: 002_v2.sql + 003_system_content_seed.sql + 005_tyf_template.sql + 006_report_drafts.sql + 007_member_documents.sql + 008_member_activity.sql + 009_task_assignment.sql (otomatik birleştirildi)",
  "-- Supabase > SQL Editor > New query > hepsini yapıştır > Run. Tekrar çalıştırılabilir.",
  "",
  readFileSync("supabase/migrations/002_v2.sql", "utf8"),
  readFileSync("supabase/migrations/003_system_content_seed.sql", "utf8"),
  sql,
  readFileSync("supabase/migrations/006_report_drafts.sql", "utf8"),
  readFileSync("supabase/migrations/007_member_documents.sql", "utf8"),
  readFileSync("supabase/migrations/008_member_activity.sql", "utf8"),
  readFileSync("supabase/migrations/009_task_assignment.sql", "utf8"),
].join("\n");
writeFileSync("supabase/RUN_v2_hepsi.sql", run);
console.log("yazıldı:", tpl.questions.length, "soru");
