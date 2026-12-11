-- =====================================================================
-- ARGUN EH — Supabase şeması
-- Supabase SQL Editor'e olduğu gibi yapıştırıp çalıştırın.
-- Tekrar çalıştırılabilir (idempotent) yazılmıştır.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1) Uygulama ayarları (tek satır) — ilk kurulum kilidi
-- ---------------------------------------------------------------------
create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  setup_completed boolean not null default false,
  team_name text not null default 'ARGUN EH',
  page_limit int not null default 25,
  created_at timestamptz not null default now()
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 2) Profiller (üyeler)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'member' check (role in ('admin','member')),
  created_at timestamptz not null default now()
);

-- Yeni auth kullanıcısı -> profil.
-- GÜVENLİK: Profil SADECE sunucunun service role ile oluşturduğu
-- (app_metadata.invited = true) kullanıcılar için açılır. app_metadata'yı
-- tarayıcı değiştiremez. Biri bir şekilde kendi kendine kayıt olsa bile
-- profili olmaz ve hiçbir veriyi göremez.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce((new.raw_app_meta_data->>'invited')::boolean, false) then
    insert into public.profiles (id, email, full_name, role)
    values (
      new.id,
      new.email,
      coalesce(new.raw_user_meta_data->>'full_name', ''),
      case when new.raw_app_meta_data->>'role' = 'admin' then 'admin' else 'member' end
    )
    on conflict (id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
-- Not: Supabase admin API app_metadata'yı kullanıcıyı ekledikten SONRA ayrı bir UPDATE ile yazar,
-- bu yüzden tetikleyici hem INSERT hem app_metadata UPDATE'inde çalışır.
create trigger on_auth_user_created
  after insert or update of raw_app_meta_data on auth.users
  for each row execute function public.handle_new_user();

-- Yardımcı fonksiyonlar (RLS içinde özyinelemeyi önlemek için security definer)
create or replace function public.is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid());
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Üyeler kendi adını değiştirebilir ama rolünü/e-postasını değiştiremez
create or replace function public.protect_profile_columns()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := old.role;
    new.email := old.email;
  end if;
  return new;
end $$;

drop trigger if exists protect_profile_columns on public.profiles;
create trigger protect_profile_columns
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

-- ---------------------------------------------------------------------
-- 3) Ortak tetikleyiciler: updated_at / updated_by
-- ---------------------------------------------------------------------
create or replace function public.set_audit_fields()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if auth.uid() is not null then
    new.updated_by := auth.uid();
    if tg_op = 'INSERT' then
      new.created_by := coalesce(new.created_by, auth.uid());
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 4) Ekipmanlar
-- ---------------------------------------------------------------------
create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'Ortak'
    check (category in ('ED','ET','Ortak','Mekanik','Güç','Test aleti','Yazılım')),
  brand_model text,
  purpose text,
  quantity int not null default 1 check (quantity >= 0),
  status text not null default 'Araştırılıyor'
    check (status in ('Araştırılıyor','Karar verildi','Sipariş edildi','Geldi','Test edildi')),
  responsible_id uuid references public.profiles(id) on delete set null,
  supplier_url text,
  price numeric(12,2),
  currency text default 'TRY',
  notes text,

  -- Teknik değerler (TYF / KTR)
  freq_min_mhz numeric,
  freq_max_mhz numeric,
  instant_bw_mhz numeric,
  channel_count int,
  output_power_w numeric,
  output_power_dbm numeric,
  antenna_gain_dbi numeric,
  size_mm text,               -- ör. "120 x 80 x 30"
  weight_kg numeric,
  power_draw_w numeric,
  power_type text check (power_type in ('AC','DC','AC/DC')),

  -- Hazır ürün riski
  risk_level text not null default 'Yok' check (risk_level in ('Yok','Gri alan','Riskli')),
  risk_reason text,

  -- 3D model (storage: models bucket)
  model_path text,
  model_format text check (model_format in ('glb','gltf','stl')),

  -- Karar kaydı (KTR bölüm 3.1)
  decision_reason text,
  decision_alternatives text,

  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists equipment_status_idx on public.equipment(status);
create index if not exists equipment_category_idx on public.equipment(category);

drop trigger if exists equipment_audit on public.equipment;
create trigger equipment_audit before insert or update on public.equipment
  for each row execute function public.set_audit_fields();

-- ---------------------------------------------------------------------
-- 5) Raporlar ve bölümler (KTR, TYF vb.)
-- ---------------------------------------------------------------------
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  code text not null unique,            -- 'KTR', 'TYF' ...
  page_limit int not null default 25,
  due_date date,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists reports_audit on public.reports;
create trigger reports_audit before insert or update on public.reports
  for each row execute function public.set_audit_fields();

create table if not exists public.report_sections (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete cascade,
  number text not null,                 -- '3.1'
  title text not null,
  content_html text not null default '',
  status text not null default 'Başlanmadı'
    check (status in ('Başlanmadı','Taslak','İncelemede','Tamamlandı')),
  assignee_id uuid references public.profiles(id) on delete set null,
  sort_order int not null default 0,
  estimated_pages numeric not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists report_sections_report_idx on public.report_sections(report_id, sort_order);
drop trigger if exists report_sections_audit on public.report_sections;
create trigger report_sections_audit before insert or update on public.report_sections
  for each row execute function public.set_audit_fields();

-- Bölüm sürüm geçmişi (içerik değiştikçe otomatik)
create table if not exists public.report_section_versions (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.report_sections(id) on delete cascade,
  content_html text not null,
  edited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists rsv_section_idx on public.report_section_versions(section_id, created_at desc);

-- Aynı kişi 10 dk içinde tekrar kaydederse yeni sürüm açmak yerine son sürümü günceller
create or replace function public.snapshot_section()
returns trigger language plpgsql security definer set search_path = public as $$
declare last_v record;
begin
  if auth.uid() is null then return new; end if; -- seed / service role: sürüm yazılmaz
  if new.content_html is distinct from old.content_html then
    select * into last_v from public.report_section_versions
      where section_id = new.id order by created_at desc limit 1;
    if last_v.id is not null and last_v.edited_by is not distinct from auth.uid()
       and last_v.created_at > now() - interval '10 minutes' then
      update public.report_section_versions
        set content_html = new.content_html where id = last_v.id;
    else
      insert into public.report_section_versions (section_id, content_html, edited_by)
      values (new.id, new.content_html, auth.uid());
    end if;
  end if;
  return new;
end $$;
drop trigger if exists report_sections_snapshot on public.report_sections;
create trigger report_sections_snapshot after update on public.report_sections
  for each row execute function public.snapshot_section();

-- ---------------------------------------------------------------------
-- 6) Görevler
-- ---------------------------------------------------------------------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  status text not null default 'Açık' check (status in ('Açık','Devam ediyor','Tamamlandı')),
  priority text not null default 'Normal' check (priority in ('Düşük','Normal','Yüksek')),
  assignee_id uuid references public.profiles(id) on delete set null,
  due_date date,
  equipment_id uuid references public.equipment(id) on delete set null,
  section_id uuid references public.report_sections(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists tasks_audit on public.tasks;
create trigger tasks_audit before insert or update on public.tasks
  for each row execute function public.set_audit_fields();

-- ---------------------------------------------------------------------
-- 7) Ekler (ekipmana / bölüme / göreve bağlı dosyalar)
-- ---------------------------------------------------------------------
create table if not exists public.attachments (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('equipment','report_section','task','general')),
  entity_id uuid,
  bucket text not null check (bucket in ('models','images','attachments')),
  path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists attachments_entity_idx on public.attachments(entity_type, entity_id);

-- ---------------------------------------------------------------------
-- 8) Değişiklik akışı (ana panel)
-- ---------------------------------------------------------------------
create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,              -- 'oluşturdu' | 'güncelledi' | 'sildi'
  entity_type text not null,         -- 'equipment' | 'report_section' | 'task' | 'report'
  entity_id uuid,
  entity_title text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists activity_created_idx on public.activity_log(created_at desc);

create or replace function public.log_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_action text;
  v_rec jsonb;
  v_old jsonb;
  v_title text;
  v_type text;
  v_changed text[] := '{}';
  v_key text;
  v_last record;
begin
  -- Seed, service role ve SQL Editor (auth.uid() boş) aktivite yazmaz; sadece gerçek kullanıcı eylemleri
  if auth.uid() is null then return null; end if;
  v_type := case tg_table_name
    when 'equipment' then 'equipment'
    when 'report_sections' then 'report_section'
    when 'tasks' then 'task'
    when 'reports' then 'report'
    else tg_table_name end;

  if tg_op = 'INSERT' then v_action := 'oluşturdu'; v_rec := to_jsonb(new);
  elsif tg_op = 'UPDATE' then v_action := 'güncelledi'; v_rec := to_jsonb(new); v_old := to_jsonb(old);
  else v_action := 'sildi'; v_rec := to_jsonb(old);
  end if;

  v_title := case tg_table_name
    when 'report_sections' then (v_rec->>'number') || ' ' || (v_rec->>'title')
    when 'equipment' then v_rec->>'name'
    else v_rec->>'title' end;

  if tg_op = 'UPDATE' then
    for v_key in select jsonb_object_keys(v_rec) loop
      if v_key not in ('updated_at','updated_by','estimated_pages')
         and (v_rec->v_key) is distinct from (v_old->v_key) then
        v_changed := v_changed || v_key;
      end if;
    end loop;
    if array_length(v_changed, 1) is null then return null; end if;

    -- Otomatik kayıt spam'ini önle: aynı kişi + aynı kayıt + 10 dk -> birleştir
    select * into v_last from public.activity_log
      where entity_id = (v_rec->>'id')::uuid and actor_id is not distinct from auth.uid()
        and action = 'güncelledi' and created_at > now() - interval '2 minutes'
      order by created_at desc limit 1;
    if v_last.id is not null then
      update public.activity_log set
        created_at = now(),
        entity_title = v_title,
        details = jsonb_build_object('changed',
          (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from (
             select jsonb_array_elements_text(coalesce(v_last.details->'changed','[]'::jsonb)) x
             union select unnest(v_changed)) s),
          'status', v_rec->>'status')
      where id = v_last.id;
      return null;
    end if;
  end if;

  insert into public.activity_log (actor_id, action, entity_type, entity_id, entity_title, details)
  values (auth.uid(), v_action, v_type, (v_rec->>'id')::uuid, v_title,
          jsonb_build_object('changed', to_jsonb(v_changed), 'status', v_rec->>'status'));
  return null;
end $$;

drop trigger if exists equipment_activity on public.equipment;
create trigger equipment_activity after insert or update or delete on public.equipment
  for each row execute function public.log_activity();
drop trigger if exists report_sections_activity on public.report_sections;
create trigger report_sections_activity after insert or update or delete on public.report_sections
  for each row execute function public.log_activity();
drop trigger if exists tasks_activity on public.tasks;
create trigger tasks_activity after insert or update or delete on public.tasks
  for each row execute function public.log_activity();
drop trigger if exists reports_activity on public.reports;
create trigger reports_activity after insert or update or delete on public.reports
  for each row execute function public.log_activity();

-- ---------------------------------------------------------------------
-- 9) RLS
-- ---------------------------------------------------------------------
alter table public.app_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.equipment enable row level security;
alter table public.reports enable row level security;
alter table public.report_sections enable row level security;
alter table public.report_section_versions enable row level security;
alter table public.tasks enable row level security;
alter table public.attachments enable row level security;
alter table public.activity_log enable row level security;

-- app_settings: üyeler okur, sadece admin yazar (setup_completed'ı sunucu service role ile değiştirir)
drop policy if exists app_settings_select on public.app_settings;
create policy app_settings_select on public.app_settings for select to authenticated using (public.is_member());
drop policy if exists app_settings_update on public.app_settings;
create policy app_settings_update on public.app_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- profiles: üyeler herkesi görür; kendi adını günceller; ekleme/silme sadece admin
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (public.is_member());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
drop policy if exists profiles_admin_insert on public.profiles;
create policy profiles_admin_insert on public.profiles for insert to authenticated with check (public.is_admin());
drop policy if exists profiles_admin_delete on public.profiles;
create policy profiles_admin_delete on public.profiles for delete to authenticated using (public.is_admin());

-- İçerik tabloları: tüm üyeler tam erişim
do $$
declare t text;
begin
  foreach t in array array['equipment','reports','report_sections','tasks','attachments'] loop
    execute format('drop policy if exists %I_member_all on public.%I', t, t);
    execute format('create policy %I_member_all on public.%I for all to authenticated
                    using (public.is_member()) with check (public.is_member())', t, t);
  end loop;
end $$;

-- Sürümler ve akış: üyeler okur; yazma sadece tetikleyicilerden (security definer)
drop policy if exists rsv_select on public.report_section_versions;
create policy rsv_select on public.report_section_versions for select to authenticated using (public.is_member());
drop policy if exists activity_select on public.activity_log;
create policy activity_select on public.activity_log for select to authenticated using (public.is_member());

-- anon rolünün hiçbir şeye erişimi olmasın (RLS'e ek olarak)
revoke all on all tables in schema public from anon;
revoke execute on function public.is_member(), public.is_admin() from anon;

-- ---------------------------------------------------------------------
-- 10) Storage (özel bucket'lar, imzalı URL ile servis)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values
  ('models', 'models', false, 104857600),       -- 100 MB
  ('images', 'images', false, 20971520),        -- 20 MB
  ('attachments', 'attachments', false, 52428800) -- 50 MB
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists argun_storage_select on storage.objects;
create policy argun_storage_select on storage.objects for select to authenticated
  using (bucket_id in ('models','images','attachments') and public.is_member());
drop policy if exists argun_storage_insert on storage.objects;
create policy argun_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('models','images','attachments') and public.is_member());
drop policy if exists argun_storage_update on storage.objects;
create policy argun_storage_update on storage.objects for update to authenticated
  using (bucket_id in ('models','images','attachments') and public.is_member());
drop policy if exists argun_storage_delete on storage.objects;
create policy argun_storage_delete on storage.objects for delete to authenticated
  using (bucket_id in ('models','images','attachments') and public.is_member());

-- ---------------------------------------------------------------------
-- 11) Realtime
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['activity_log','equipment','report_sections','tasks','profiles'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 12) Başlangıç verisi: KTR iskeleti (uygulamadan düzenlenebilir)
-- ---------------------------------------------------------------------
insert into public.reports (title, code, page_limit)
values ('Kritik Tasarım Raporu', 'KTR', 25)
on conflict (code) do nothing;

insert into public.report_sections (report_id, number, title, sort_order)
select r.id, s.number, s.title, s.ord
from public.reports r
cross join (values
  ('1',   'Proje Özeti', 1),
  ('2',   'Takım Organizasyonu ve İş Planı', 2),
  ('3',   'Sistem Tasarımı', 3),
  ('3.1', 'Ekipman Seçimi ve Gerekçeleri', 4),
  ('3.2', 'Elektronik Destek (ED) Alt Sistemi', 5),
  ('3.3', 'Elektronik Taarruz (ET) Alt Sistemi', 6),
  ('3.4', 'Mekanik ve Güç Tasarımı', 7),
  ('3.5', 'Yazılım Mimarisi', 8),
  ('4',   'Test ve Doğrulama', 9),
  ('5',   'Risk Analizi', 10),
  ('6',   'Bütçe ve Tedarik', 11),
  ('7',   'Kaynakça', 12)
) as s(number, title, ord)
where r.code = 'KTR'
  and not exists (select 1 from public.report_sections x where x.report_id = r.id);

-- Bitti.
