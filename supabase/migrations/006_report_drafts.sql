-- =====================================================================
-- Rapor Taslakları (006). Tekrar çalıştırılabilir; mevcut verilere dokunmaz.
-- Kural: herkes okur; sadece sahip ve admin değiştirir. Arayüzün yanında
-- RLS + tetikleyici ile zorunlu: yetkisiz UPDATE/DELETE 42501 (HTTP 403) ile reddedilir.
-- =====================================================================

create table if not exists public.report_drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete set null default auth.uid(),
  title text not null default 'Adsız taslak',
  report_target text not null default 'Genel' check (report_target in ('KTR','TYF','Video','Genel')),
  section_ref text,
  content_html text not null default '',
  status text not null default 'Taslak' check (status in ('Taslak','Paylaşıma hazır','İncelendi')),
  word_count int not null default 0,
  version int not null default 1,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create index if not exists report_drafts_owner_idx on public.report_drafts(owner_id, updated_at desc);

create table if not exists public.report_draft_versions (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.report_drafts(id) on delete cascade,
  version int not null,
  title text not null default '',
  content_html text not null default '',
  saved_by uuid references public.profiles(id) on delete set null,
  saved_at timestamptz not null default now(),
  note text
);
create index if not exists rdv_draft_idx on public.report_draft_versions(draft_id, saved_at desc);

create table if not exists public.report_draft_comments (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.report_drafts(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null default auth.uid(),
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists rdc_draft_idx on public.report_draft_comments(draft_id, created_at);

-- ---------------------------------------------------------------- yardımcılar
create or replace function public.html_word_count(p_html text)
returns int language sql immutable as $$
  select coalesce(array_length(regexp_split_to_array(nullif(trim(
    regexp_replace(regexp_replace(coalesce(p_html, ''), '<[^>]+>', ' ', 'g'), '&nbsp;|&[a-z]+;|\s+', ' ', 'g')), ''), '\s+'), 1), 0);
$$;

-- Yetki + alan koruması + iyimser kilit sayacı (BEFORE)
create or replace function public.report_drafts_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_admin boolean := public.is_admin();
begin
  if v_uid is null then  -- sistem/servis (bakım, test temizliği)
    if tg_op = 'DELETE' then return old; end if;
  elsif tg_op = 'INSERT' then
    if new.owner_id is distinct from v_uid and not v_admin then
      raise exception 'Taslak sadece kendi adınıza oluşturulabilir' using errcode = '42501';
    end if;
  elsif tg_op = 'UPDATE' then
    if not v_admin and old.owner_id is distinct from v_uid then
      raise exception 'Bu taslağı sadece sahibi veya admin değiştirebilir' using errcode = '42501';
    end if;
    if new.owner_id is distinct from old.owner_id and not v_admin then
      raise exception 'Taslak sahibini sadece admin değiştirebilir' using errcode = '42501';
    end if;
    if new.status = 'İncelendi' and old.status is distinct from 'İncelendi' and not v_admin then
      raise exception '"İncelendi" durumunu sadece admin verebilir' using errcode = '42501';
    end if;
  elsif tg_op = 'DELETE' then
    if not v_admin then
      raise exception 'Kalıcı silme sadece admin içindir (arşivleyin)' using errcode = '42501';
    end if;
    return old;
  end if;

  new.word_count := public.html_word_count(new.content_html);
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  if v_uid is not null then new.updated_by := v_uid; end if;
  return new;
end $$;

drop trigger if exists report_drafts_guard on public.report_drafts;
create trigger report_drafts_guard before insert or update or delete on public.report_drafts
  for each row execute function public.report_drafts_guard();

-- Otomatik sürüm geçmişi (AFTER UPDATE): aynı kişi 5 dk içinde ve küçük değişiklikse son sürümü günceller,
-- aksi halde yeni sürüm açar. Taslak başına son 50 sürüm tutulur.
create or replace function public.report_drafts_snapshot()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); last_v record;
begin
  if v_uid is null then return null; end if;
  if new.content_html is not distinct from old.content_html and new.title is not distinct from old.title then return null; end if;
  select * into last_v from public.report_draft_versions where draft_id = new.id order by saved_at desc limit 1;
  if last_v.id is not null and last_v.note is null and last_v.saved_by is not distinct from v_uid
     and last_v.saved_at > now() - interval '5 minutes'
     and abs(length(new.content_html) - length(last_v.content_html)) < 400 then
    update public.report_draft_versions set content_html = new.content_html, title = new.title, version = new.version, saved_at = now()
      where id = last_v.id;
  else
    insert into public.report_draft_versions (draft_id, version, title, content_html, saved_by)
    values (new.id, new.version, new.title, new.content_html, v_uid);
  end if;
  delete from public.report_draft_versions where draft_id = new.id and id not in (
    select id from public.report_draft_versions where draft_id = new.id order by saved_at desc limit 50);
  return null;
end $$;

drop trigger if exists report_drafts_snapshot on public.report_drafts;
create trigger report_drafts_snapshot after update on public.report_drafts
  for each row execute function public.report_drafts_snapshot();

-- Aktivite: gerçek kullanıcı eylemleri; aynı kişi + aynı taslak + aynı tür 2 dk içinde tek satır
create or replace function public.log_draft_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_kind text; v_action text; v_draft record; v_last record;
  v_changed text[] := '{}'; v_key text; v_new jsonb; v_old jsonb;
begin
  if v_uid is null then return null; end if;
  if tg_table_name = 'report_draft_comments' then
    select id, title, owner_id into v_draft from public.report_drafts where id = new.draft_id;
    v_kind := 'comment'; v_action := 'yorum yazdı';
  else
    v_draft := new;
    if tg_op = 'INSERT' then
      v_kind := 'create'; v_action := 'oluşturdu';
    else
      v_new := to_jsonb(new); v_old := to_jsonb(old);
      for v_key in select jsonb_object_keys(v_new) loop
        if v_key not in ('updated_at','updated_by','version','word_count','created_at')
           and (v_new->v_key) is distinct from (v_old->v_key) then v_changed := v_changed || v_key; end if;
      end loop;
      if array_length(v_changed, 1) is null then return null; end if;
      v_action := 'güncelledi';
      v_kind := case when old.owner_id is distinct from v_uid and public.is_admin() then 'admin_edit' else 'update' end;
    end if;
  end if;

  select * into v_last from public.activity_log
    where entity_type = 'report_draft' and entity_id = v_draft.id and actor_id = v_uid
      -- Oluşturduktan hemen sonra yapılan düzenleme "oluşturdu" satırına katılır (başlık da güncellenir)
      and (details->>'kind' = v_kind or (v_kind = 'update' and details->>'kind' = 'create'))
      and created_at > now() - interval '2 minutes'
    order by created_at desc limit 1;
  if v_last.id is not null then
    update public.activity_log set created_at = now(), entity_title = v_draft.title,
      details = v_last.details || jsonb_build_object('changed', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from (
        select jsonb_array_elements_text(coalesce(v_last.details->'changed', '[]'::jsonb)) x union select unnest(v_changed)) s))
      where id = v_last.id;
  else
    insert into public.activity_log (actor_id, action, entity_type, entity_id, entity_title, details)
    values (v_uid, v_action, 'report_draft', v_draft.id, v_draft.title,
            jsonb_build_object('kind', v_kind, 'owner_id', v_draft.owner_id, 'changed', to_jsonb(v_changed)));
  end if;
  return null;
end $$;

drop trigger if exists report_drafts_activity on public.report_drafts;
create trigger report_drafts_activity after insert or update on public.report_drafts
  for each row execute function public.log_draft_activity();
drop trigger if exists report_draft_comments_activity on public.report_draft_comments;
create trigger report_draft_comments_activity after insert on public.report_draft_comments
  for each row execute function public.log_draft_activity();

-- Yorum yazarı her zaman giriş yapan kişi
create or replace function public.report_draft_comments_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then new.author_id := auth.uid(); end if;
  new.created_at := now();
  return new;
end $$;
drop trigger if exists report_draft_comments_guard on public.report_draft_comments;
create trigger report_draft_comments_guard before insert on public.report_draft_comments
  for each row execute function public.report_draft_comments_guard();

-- ---------------------------------------------------------------- RPC
-- Sürüm geri yükleme: önce mevcut hâl "Geri yükleme öncesi" sürümü olarak saklanır
create or replace function public.restore_draft_version(p_version uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v record; d record;
begin
  select * into v from public.report_draft_versions where id = p_version;
  if v.id is null then raise exception 'Sürüm bulunamadı'; end if;
  select * into d from public.report_drafts where id = v.draft_id;
  if not (public.is_admin() or d.owner_id = auth.uid()) then
    raise exception 'Bu taslağı sadece sahibi veya admin geri yükleyebilir' using errcode = '42501';
  end if;
  insert into public.report_draft_versions (draft_id, version, title, content_html, saved_by, note)
  values (d.id, d.version, d.title, d.content_html, auth.uid(), 'Geri yükleme öncesi');
  update public.report_drafts set content_html = v.content_html where id = d.id;
  return (select version from public.report_drafts where id = d.id);
end $$;

-- Admin: taslağı resmi KTR bölümüne ekle/üzerine yaz; hedefin mevcut içeriği önce sürüm geçmişine yedeklenir
create or replace function public.import_draft_to_section(p_draft uuid, p_section uuid, p_mode text)
returns void language plpgsql security definer set search_path = public as $$
declare d record; s record;
begin
  if not public.is_admin() then raise exception 'Sadece admin' using errcode = '42501'; end if;
  if p_mode not in ('append','replace') then raise exception 'Geçersiz mod'; end if;
  select * into d from public.report_drafts where id = p_draft;
  select * into s from public.report_sections where id = p_section;
  if d.id is null or s.id is null then raise exception 'Taslak veya bölüm bulunamadı'; end if;
  -- edited_by boş: bölüm sürüm tetikleyicisi bu yedeği sonraki kayıtla birleştirmesin
  insert into public.report_section_versions (section_id, content_html, edited_by) values (s.id, s.content_html, null);
  update public.report_sections set content_html = case when p_mode = 'replace' then d.content_html
    else s.content_html || d.content_html end where id = s.id;
end $$;

revoke all on function public.restore_draft_version(uuid) from anon;
revoke all on function public.import_draft_to_section(uuid, uuid, text) from anon;

-- ---------------------------------------------------------------- RLS
alter table public.report_drafts enable row level security;
alter table public.report_draft_versions enable row level security;
alter table public.report_draft_comments enable row level security;

drop policy if exists report_drafts_select on public.report_drafts;
create policy report_drafts_select on public.report_drafts for select to authenticated using (public.is_member());
drop policy if exists report_drafts_insert on public.report_drafts;
create policy report_drafts_insert on public.report_drafts for insert to authenticated
  with check (public.is_member() and (owner_id = auth.uid() or public.is_admin()));
-- UPDATE/DELETE satırı herkese "görünür" (USING is_member) ki yetkisiz deneme sessizce 0 satır dönmesin;
-- tetikleyici 42501 ile reddeder. WITH CHECK ek savunma katmanı.
drop policy if exists report_drafts_update on public.report_drafts;
create policy report_drafts_update on public.report_drafts for update to authenticated
  using (public.is_member()) with check (public.is_admin() or owner_id = auth.uid());
drop policy if exists report_drafts_delete on public.report_drafts;
create policy report_drafts_delete on public.report_drafts for delete to authenticated using (public.is_member());

drop policy if exists rdv_select on public.report_draft_versions;
create policy rdv_select on public.report_draft_versions for select to authenticated using (public.is_member());

drop policy if exists rdc_select on public.report_draft_comments;
create policy rdc_select on public.report_draft_comments for select to authenticated using (public.is_member());
drop policy if exists rdc_insert on public.report_draft_comments;
create policy rdc_insert on public.report_draft_comments for insert to authenticated with check (public.is_member());
drop policy if exists rdc_delete on public.report_draft_comments;
create policy rdc_delete on public.report_draft_comments for delete to authenticated
  using (public.is_member() and (author_id = auth.uid() or public.is_admin()));

revoke all on public.report_drafts, public.report_draft_versions, public.report_draft_comments from anon;

-- ---------------------------------------------------------------- Storage
-- images bucket'ında taslak görselleri "taslak/<kullanıcı-id>/..." altında. Herkes okur (mevcut select politikası),
-- sadece kendi klasörüne yazar; admin her yere. Diğer klasörlerin davranışı değişmez.
drop policy if exists argun_storage_insert on storage.objects;
create policy argun_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('models','images','attachments') and public.is_member()
    and (name not like 'taslak/%' or (storage.foldername(name))[2] = auth.uid()::text or public.is_admin()));
drop policy if exists argun_storage_update on storage.objects;
create policy argun_storage_update on storage.objects for update to authenticated
  using (bucket_id in ('models','images','attachments') and public.is_member()
    and (name not like 'taslak/%' or (storage.foldername(name))[2] = auth.uid()::text or public.is_admin()));
drop policy if exists argun_storage_delete on storage.objects;
create policy argun_storage_delete on storage.objects for delete to authenticated
  using (bucket_id in ('models','images','attachments') and public.is_member()
    and (name not like 'taslak/%' or (storage.foldername(name))[2] = auth.uid()::text or public.is_admin()));

-- ---------------------------------------------------------------- Realtime
do $$
declare t text;
begin
  foreach t in array array['report_drafts','report_draft_comments'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
