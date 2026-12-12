-- =====================================================================
-- ARGUN EH — 009: Etiketler, çoklu görev ataması, kişi bazlı durum, bildirimler
--   team_tags / member_tags        : Sponsor, Donanım, Çizim, Yazılım, Tanıtım (+ admin'in ekledikleri)
--   task_assignees                 : her atananın kendi durumu (Yapılacak / Devam ediyor / Bitti)
--   tasks.completion_mode          : 'herkes' (hepsi bitirmeli) | 'biri' (biri bitirse yeter)
--   notifications                  : uygulama içi bildirim (zil)
--   Tüm yazmalar yetki kontrollü RPC'lerden geçer (başkasının durumunu değiştirme / izinsiz atama → 403).
-- 008'den SONRA SQL Editor'de çalıştırın. Tekrar çalıştırılabilir; mevcut veriye dokunmaz.
-- Eski tasks.assignee_id sütunu SİLİNMEZ (silme: 010_drop_task_assignee_id.sql, onayla ayrıca).
-- =====================================================================

-- ---------------------------------------------------------------- 0) ayar
alter table public.app_settings add column if not exists members_can_assign boolean not null default false;
alter table public.app_settings add column if not exists task_due_checked_at timestamptz;

-- Tek seferlik veri taşımalarını işaretlemek için (istemciye kapalı)
create table if not exists public.schema_flags (key text primary key, done_at timestamptz not null default now());
alter table public.schema_flags enable row level security;
revoke all on public.schema_flags from anon, authenticated;

-- ---------------------------------------------------------------- 1) etiketler
create table if not exists public.team_tags (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 40),
  -- tema palet belirteci (globals.css --color-*), sabit hex değil
  color_token text not null default 'neutral' check (color_token in ('neutral','accent','ember','ed','et','ok','warn','info')),
  sort_order int not null default 100,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);
create unique index if not exists team_tags_name_uq on public.team_tags (lower(btrim(name)));

-- Varsayılan etiketler (seed aktivite yazmaz: tetikleyici yok)
insert into public.team_tags (name, color_token, sort_order)
select v.name, v.color, v.ord from (values
  ('Sponsor', 'warn', 10), ('Donanım', 'ed', 20), ('Çizim', 'info', 30), ('Yazılım', 'ok', 40), ('Tanıtım', 'accent', 50)
) v(name, color, ord)
where not exists (select 1 from public.team_tags t where lower(btrim(t.name)) = lower(v.name));

create table if not exists public.member_tags (
  user_id uuid not null references public.profiles(id) on delete cascade,
  tag_id uuid not null references public.team_tags(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (user_id, tag_id)
);
create index if not exists member_tags_tag_idx on public.member_tags(tag_id);

-- ---------------------------------------------------------------- 2) görev atamaları
alter table public.tasks add column if not exists completion_mode text not null default 'herkes';
alter table public.tasks drop constraint if exists tasks_completion_mode_check;
alter table public.tasks add constraint tasks_completion_mode_check check (completion_mode in ('herkes','biri'));
alter table public.tasks add column if not exists created_batch uuid;

create table if not exists public.task_assignees (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'Yapılacak' check (status in ('Yapılacak','Devam ediyor','Bitti')),
  completed_at timestamptz,
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  assigned_via_tag_id uuid references public.team_tags(id) on delete set null,
  assigned_via_tag_name text,           -- etiket arşivlense/yeniden adlansa da kayıtta kalır
  batch_id uuid,                         -- "Geri al" için: aynı kaydetme işleminde eklenenler
  unique (task_id, user_id)
);
create index if not exists task_assignees_user_idx on public.task_assignees(user_id);
create index if not exists task_assignees_batch_idx on public.task_assignees(batch_id);

-- Eski tek sorumluyu taşı (bir kez; durum korunur)
do $$
begin
  if not exists (select 1 from public.schema_flags where key = '009_legacy_assignees') then
    insert into public.task_assignees (task_id, user_id, status, completed_at, assigned_by, assigned_at)
    select t.id, t.assignee_id,
           case t.status when 'Tamamlandı' then 'Bitti' when 'Devam ediyor' then 'Devam ediyor' else 'Yapılacak' end,
           case when t.status = 'Tamamlandı' then t.updated_at end,
           t.created_by, t.created_at
    from public.tasks t
    where t.assignee_id is not null and exists (select 1 from public.profiles p where p.id = t.assignee_id)
    on conflict (task_id, user_id) do nothing;
    insert into public.schema_flags (key) values ('009_legacy_assignees');
  end if;
end $$;

-- ---------------------------------------------------------------- 3) bildirimler
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('gorev_atandi','gorev_yaklasan','gorev_geciken')),
  task_id uuid references public.tasks(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  title text not null,
  tag_name text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);
create unique index if not exists notifications_due_once on public.notifications(user_id, task_id, kind)
  where kind in ('gorev_yaklasan','gorev_geciken');

-- ---------------------------------------------------------------- 4) RLS
alter table public.team_tags enable row level security;
alter table public.member_tags enable row level security;
alter table public.task_assignees enable row level security;
alter table public.notifications enable row level security;

drop policy if exists team_tags_select on public.team_tags;
create policy team_tags_select on public.team_tags for select to authenticated using (public.is_member());
drop policy if exists member_tags_select on public.member_tags;
create policy member_tags_select on public.member_tags for select to authenticated using (public.is_member());
drop policy if exists task_assignees_select on public.task_assignees;
create policy task_assignees_select on public.task_assignees for select to authenticated using (public.is_member());
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated using (user_id = auth.uid());

-- Doğrudan yazma yok: hepsi aşağıdaki RPC'lerden (izinsiz deneme 42501 → HTTP 403)
do $$
declare t text;
begin
  foreach t in array array['team_tags','member_tags','task_assignees','notifications'] loop
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- Görevler: herkes okur ve kendine görev oluşturabilir; düzenleme/silme admin veya oluşturan
drop policy if exists tasks_member_all on public.tasks;
drop policy if exists tasks_select on public.tasks;
create policy tasks_select on public.tasks for select to authenticated using (public.is_member());
drop policy if exists tasks_insert on public.tasks;
create policy tasks_insert on public.tasks for insert to authenticated with check (public.is_member());
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks for update to authenticated
  using (public.is_admin() or created_by = auth.uid()) with check (public.is_admin() or created_by = auth.uid());
drop policy if exists tasks_delete on public.tasks;
create policy tasks_delete on public.tasks for delete to authenticated using (public.is_admin() or created_by = auth.uid());

-- ---------------------------------------------------------------- 5) yardımcılar
create or replace function public.can_assign_others() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or (public.is_member() and coalesce((select members_can_assign from public.app_settings where id = 1), false));
$$;

-- Görev akışı satırı: aynı kişi + aynı görev + aynı eylem 2 dk içinde tek satır
create or replace function public.task_feed(p_kind text, p_action text, p_task uuid, p_title text, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_last record;
begin
  if v_uid is null then return; end if;
  select * into v_last from public.activity_log
    where entity_type = 'task' and entity_id = p_task and actor_id = v_uid and details->>'kind' = p_kind
      and created_at > now() - interval '2 minutes'
    order by created_at desc limit 1;
  if v_last.id is not null then
    update public.activity_log set created_at = now(), entity_title = p_title, action = p_action,
      details = case p_kind
        when 'assign' then v_last.details || jsonb_build_object(
          'users', (select coalesce(jsonb_agg(distinct u), '[]'::jsonb) from (
              select jsonb_array_elements_text(coalesce(v_last.details->'users','[]')) u
              union select jsonb_array_elements_text(coalesce(p_details->'users','[]'))) s),
          'tags', (select coalesce(jsonb_agg(distinct g), '[]'::jsonb) from (
              select jsonb_array_elements_text(coalesce(v_last.details->'tags','[]')) g
              union select jsonb_array_elements_text(coalesce(p_details->'tags','[]'))) s2))
        when 'update' then v_last.details || jsonb_build_object(
          'changed', (select coalesce(jsonb_agg(distinct c), '[]'::jsonb) from (
              select jsonb_array_elements_text(coalesce(v_last.details->'changed','[]')) c
              union select jsonb_array_elements_text(coalesce(p_details->'changed','[]'))) s3))
        else v_last.details || p_details end
    where id = v_last.id;
    if p_kind = 'assign' then
      update public.activity_log set details = details || jsonb_build_object('count', jsonb_array_length(details->'users')) where id = v_last.id;
    end if;
  else
    insert into public.activity_log (actor_id, action, entity_type, entity_id, entity_title, details)
    values (v_uid, p_action, 'task', p_task, p_title, jsonb_build_object('kind', p_kind) || p_details);
  end if;
end $$;

-- Üye Hareketleri (008) olayı; oturumsuz (seed/SQL) çağrılar yazmaz
create or replace function public.task_event(p_type text, p_task uuid, p_title text, p_meta jsonb default '{}'::jsonb, p_merge int default 0)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or to_regprocedure('public.act_log(uuid,text,text,uuid,uuid,text,text,jsonb,integer,uuid)') is null then return; end if;
  perform public.act_log(auth.uid(), p_type, 'gorev', p_task, null, p_title, null, p_meta, p_merge);
end $$;

-- Genel durum atananlardan hesaplanır; atanmamış görevde elle verilen durum korunur
create or replace function public.task_recompute(p_task uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_mode text; v_n int; v_done int; v_prog int; v_new text;
begin
  select completion_mode into v_mode from public.tasks where id = p_task;
  if not found then return; end if;
  select count(*), count(*) filter (where status = 'Bitti'), count(*) filter (where status = 'Devam ediyor')
    into v_n, v_done, v_prog from public.task_assignees where task_id = p_task;
  if v_n = 0 then return; end if;
  v_new := case
    when (v_mode = 'biri' and v_done > 0) or (v_mode = 'herkes' and v_done = v_n) then 'Tamamlandı'
    when v_done > 0 or v_prog > 0 then 'Devam ediyor'
    else 'Açık' end;
  perform set_config('argun.task_sync', '1', true);
  update public.tasks set status = v_new where id = p_task and status is distinct from v_new;
  perform set_config('argun.task_sync', '', true);
end $$;

create or replace function public.task_assignees_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.task_recompute(coalesce(new.task_id, old.task_id));
  return null;
end $$;
drop trigger if exists task_assignees_sync on public.task_assignees;
create trigger task_assignees_sync after insert or update or delete on public.task_assignees
  for each row execute function public.task_assignees_sync();

-- Atananı olan görevin durumu elle değişmez; tamamlanma şekli değişince yeniden hesaplanır
create or replace function public.tasks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('argun.task_sync', true), '') <> '1'
     and new.status is distinct from old.status
     and exists (select 1 from public.task_assignees where task_id = new.id) then
    new.status := old.status;
  end if;
  return new;
end $$;
drop trigger if exists tasks_guard on public.tasks;
create trigger tasks_guard before update on public.tasks for each row execute function public.tasks_guard();

create or replace function public.tasks_after_mode() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.completion_mode is distinct from old.completion_mode then perform public.task_recompute(new.id); end if;
  return null;
end $$;
drop trigger if exists tasks_after_mode on public.tasks;
create trigger tasks_after_mode after update on public.tasks for each row execute function public.tasks_after_mode();

-- Görev akışı (eski genel tetikleyicinin yerine): durum eşitlemesi ve sessiz oluşturma kayıt yazmaz
create or replace function public.log_task_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_changed text[] := '{}'; v_key text; n jsonb; o jsonb;
begin
  if auth.uid() is null or coalesce(current_setting('argun.task_sync', true), '') = '1' then return null; end if;
  if tg_op = 'INSERT' then
    perform public.task_event('gorev_olusturuldu', new.id, new.title);
    if coalesce(current_setting('argun.task_quiet', true), '') = '1' then return null; end if;
    perform public.task_feed('create', 'oluşturdu', new.id, new.title);
  elsif tg_op = 'DELETE' then
    if coalesce(current_setting('argun.task_quiet', true), '') = '1' then return null; end if;
    perform public.task_event('gorev_silindi', old.id, old.title);
    insert into public.activity_log (actor_id, action, entity_type, entity_id, entity_title, details)
    values (auth.uid(), 'sildi', 'task', old.id, old.title, jsonb_build_object('kind', 'delete'));
  else
    n := to_jsonb(new); o := to_jsonb(old);
    for v_key in select jsonb_object_keys(n) loop
      if v_key not in ('updated_at','updated_by','created_batch','assignee_id') and (n->v_key) is distinct from (o->v_key) then
        v_changed := v_changed || v_key;
      end if;
    end loop;
    if array_length(v_changed, 1) is null then return null; end if;
    -- atanmamış görev elle tamamlandı
    if new.status = 'Tamamlandı' and old.status is distinct from 'Tamamlandı' then
      perform public.task_event('gorev_tamamlandi', new.id, new.title);
      perform public.task_feed('complete', 'görevi tamamladı', new.id, new.title);
      if v_changed = array['status'] then return null; end if;
    end if;
    perform public.task_event('gorev_guncellendi', new.id, new.title, '{}'::jsonb, 600);
    perform public.task_feed('update', 'güncelledi', new.id, new.title, jsonb_build_object('changed', to_jsonb(v_changed), 'status', new.status));
  end if;
  return null;
end $$;
drop trigger if exists tasks_activity on public.tasks;
create trigger tasks_activity after insert or update or delete on public.tasks
  for each row execute function public.log_task_activity();
-- 008'in genel yakalayıcısı görevleri artık burada kaydediliyor
drop trigger if exists tasks_act_capture on public.tasks;

-- ---------------------------------------------------------------- 6) RPC: görev kaydet + atama
-- p_task: {title, description, priority, due_date, equipment_id, section_id, completion_mode, status}
-- p_assignees: [{user_id, tag_id|null}] — istenen tam liste; eksikler çıkarılır, yeniler eklenir
create or replace function public.task_save(p_id uuid, p_task jsonb, p_assignees jsonb, p_batch uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v_id uuid := p_id; v_batch uuid := coalesce(p_batch, gen_random_uuid());
  v_title text := btrim(coalesce(p_task->>'title', '')); v_old public.tasks;
  v_added uuid[]; v_removed uuid[]; v_others int; v_tags jsonb; v_mode text := coalesce(p_task->>'completion_mode', 'herkes');
begin
  if not public.is_member() then raise exception 'Giriş gerekli' using errcode = '42501'; end if;
  if v_title = '' then raise exception 'Başlık gerekli' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p_assignees, '[]')) <> 'array' or jsonb_array_length(coalesce(p_assignees, '[]')) > 100 then
    raise exception 'Geçersiz atama listesi' using errcode = '22023';
  end if;

  create temp table if not exists _want (user_id uuid primary key, tag_id uuid, tag_name text) on commit drop;
  delete from _want where true; -- Supabase pg_safeupdate: WHERE zorunlu
  insert into _want (user_id, tag_id, tag_name)
    select distinct on (x.user_id) x.user_id, x.tag_id, t.name
    from jsonb_to_recordset(coalesce(p_assignees, '[]')) as x(user_id uuid, tag_id uuid)
    left join public.team_tags t on t.id = x.tag_id
    where x.user_id is not null and exists (select 1 from public.profiles p where p.id = x.user_id)
    order by x.user_id, x.tag_id nulls last;

  if v_id is not null then
    select * into v_old from public.tasks where id = v_id for update;
    if not found then raise exception 'Görev bulunamadı' using errcode = 'P0002'; end if;
    if not (public.is_admin() or v_old.created_by = v_uid) then
      raise exception 'Bu görevi düzenleme yetkiniz yok' using errcode = '42501';
    end if;
  end if;

  select coalesce(array_agg(w.user_id), '{}') into v_added from _want w
    where v_id is null or not exists (select 1 from public.task_assignees a where a.task_id = v_id and a.user_id = w.user_id);
  select coalesce(array_agg(a.user_id), '{}') into v_removed from public.task_assignees a
    where v_id is not null and a.task_id = v_id and not exists (select 1 from _want w where w.user_id = a.user_id);

  if not public.can_assign_others() then
    if exists (select 1 from unnest(v_added || v_removed) u where u <> v_uid) then
      raise exception 'Başkasına görev atama yetkiniz yok' using errcode = '42501';
    end if;
    if exists (select 1 from _want w where w.user_id = any(v_added) and w.tag_id is not null) then
      raise exception 'Etiketle toplu atama yetkiniz yok' using errcode = '42501';
    end if;
  end if;

  select count(*) into v_others from unnest(v_added) u where u <> v_uid;

  if v_id is null then
    perform set_config('argun.task_quiet', case when v_others > 0 then '1' else '' end, true);
    insert into public.tasks (title, description, priority, due_date, equipment_id, section_id, completion_mode, status, created_batch)
    values (v_title, nullif(btrim(coalesce(p_task->>'description', '')), ''), coalesce(p_task->>'priority', 'Normal'),
            nullif(p_task->>'due_date', '')::date, nullif(p_task->>'equipment_id', '')::uuid, nullif(p_task->>'section_id', '')::uuid,
            v_mode, coalesce(nullif(p_task->>'status', ''), 'Açık'), v_batch)
    returning id into v_id;
    perform set_config('argun.task_quiet', '', true);
  else
    update public.tasks set
      title = v_title,
      description = nullif(btrim(coalesce(p_task->>'description', '')), ''),
      priority = coalesce(p_task->>'priority', priority),
      due_date = nullif(p_task->>'due_date', '')::date,
      equipment_id = nullif(p_task->>'equipment_id', '')::uuid,
      section_id = nullif(p_task->>'section_id', '')::uuid,
      completion_mode = v_mode,
      status = case when exists (select 1 from _want) then status else coalesce(nullif(p_task->>'status', ''), status) end
    where id = v_id;
  end if;

  delete from public.task_assignees where task_id = v_id and user_id = any(v_removed);
  insert into public.task_assignees (task_id, user_id, assigned_by, assigned_via_tag_id, assigned_via_tag_name, batch_id)
    select v_id, w.user_id, v_uid, w.tag_id, w.tag_name, v_batch from _want w where w.user_id = any(v_added);

  -- Bildirim: kendine atama hariç
  insert into public.notifications (user_id, kind, task_id, actor_id, title, tag_name)
    select w.user_id, 'gorev_atandi', v_id, v_uid, v_title, w.tag_name from _want w
    where w.user_id = any(v_added) and w.user_id <> v_uid;

  if v_others > 0 then
    select coalesce(jsonb_agg(distinct w.tag_name), '[]') into v_tags from _want w where w.user_id = any(v_added) and w.tag_name is not null;
    perform public.task_feed('assign', 'görev atadı', v_id, v_title,
      jsonb_build_object('users', to_jsonb(v_added), 'count', cardinality(v_added), 'tags', v_tags));
    perform public.task_event('gorev_atandi', v_id, v_title, jsonb_build_object('kisi', cardinality(v_added), 'etiket', v_tags));
  end if;
  return v_id;
end $$;

-- "Geri al": aynı kişinin 2 dk içindeki kaydetmesini geri çeker (yeni görevse görevi de siler)
create or replace function public.task_undo(p_batch uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_task uuid; v_users uuid[];
begin
  if not public.is_member() then raise exception 'Giriş gerekli' using errcode = '42501'; end if;
  select id into v_task from public.tasks
    where created_batch = p_batch and created_by = v_uid and created_at > now() - interval '2 minutes';
  if v_task is not null then
    perform set_config('argun.task_quiet', '1', true);
    delete from public.tasks where id = v_task;
    perform set_config('argun.task_quiet', '', true);
    delete from public.activity_log where entity_type = 'task' and entity_id = v_task and actor_id = v_uid and created_at > now() - interval '3 minutes';
    return 'gorev_silindi';
  end if;
  select coalesce(array_agg(user_id), '{}'), min(task_id::text)::uuid into v_users, v_task from public.task_assignees
    where batch_id = p_batch and assigned_by = v_uid and assigned_at > now() - interval '2 minutes';
  if cardinality(v_users) = 0 then raise exception 'Geri alınacak işlem yok veya süresi doldu' using errcode = 'P0002'; end if;
  delete from public.task_assignees where batch_id = p_batch and assigned_by = v_uid;
  delete from public.notifications where task_id = v_task and kind = 'gorev_atandi' and user_id = any(v_users) and actor_id = v_uid;
  delete from public.activity_log where entity_type = 'task' and entity_id = v_task and actor_id = v_uid
    and details->>'kind' = 'assign' and created_at > now() - interval '3 minutes';
  return 'atama_geri_alindi';
end $$;

-- Atama durumu: sadece kendi satırı (admin herkesinki)
create or replace function public.assignment_set_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.task_assignees; v_title text;
begin
  if not public.is_member() then raise exception 'Giriş gerekli' using errcode = '42501'; end if;
  if p_status not in ('Yapılacak','Devam ediyor','Bitti') then raise exception 'Geçersiz durum' using errcode = '22023'; end if;
  select * into a from public.task_assignees where id = p_id for update;
  if not found then raise exception 'Atama bulunamadı' using errcode = 'P0002'; end if;
  if a.user_id <> auth.uid() and not public.is_admin() then
    raise exception 'Sadece kendi atamanızın durumunu değiştirebilirsiniz' using errcode = '42501';
  end if;
  if a.status = p_status then return; end if;
  update public.task_assignees set status = p_status,
    completed_at = case when p_status = 'Bitti' then now() else null end
  where id = p_id;
  select title into v_title from public.tasks where id = a.task_id;
  perform public.task_event('gorev_durumu_degisti', a.task_id, v_title, jsonb_build_object('durum', p_status, 'kisi', a.user_id));
  if p_status = 'Bitti' then
    perform public.task_event('gorev_tamamlandi', a.task_id, v_title, jsonb_build_object('kisi', a.user_id));
    perform public.task_feed('complete', 'görevi tamamladı', a.task_id, v_title,
      case when a.user_id <> auth.uid() then jsonb_build_object('for', a.user_id) else '{}'::jsonb end);
  end if;
end $$;

-- ---------------------------------------------------------------- 7) RPC: etiket yönetimi (sadece admin)
create or replace function public.tag_save(p_id uuid, p_name text, p_color text default 'neutral') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'Etiketleri sadece admin yönetir' using errcode = '42501'; end if;
  if p_id is null then
    insert into public.team_tags (name, color_token, sort_order)
    values (btrim(p_name), coalesce(p_color, 'neutral'), coalesce((select max(sort_order) from public.team_tags), 0) + 10)
    returning id into v_id;
  else
    update public.team_tags set name = btrim(p_name), color_token = coalesce(p_color, color_token) where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Etiket bulunamadı' using errcode = 'P0002'; end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'Bu adla bir etiket zaten var' using errcode = '23505';
end $$;

create or replace function public.tag_set_archived(p_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Etiketleri sadece admin yönetir' using errcode = '42501'; end if;
  update public.team_tags set archived_at = case when p_archived then coalesce(archived_at, now()) end where id = p_id;
end $$;

create or replace function public.member_tag_set(p_user uuid, p_tag uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Etiketleri sadece admin atar' using errcode = '42501'; end if;
  if p_on then
    if exists (select 1 from public.team_tags where id = p_tag and archived_at is not null) then
      raise exception 'Arşivlenmiş etiket atanamaz' using errcode = '22023';
    end if;
    insert into public.member_tags (user_id, tag_id, assigned_by) values (p_user, p_tag, auth.uid()) on conflict do nothing;
  else
    delete from public.member_tags where user_id = p_user and tag_id = p_tag;
  end if;
end $$;

-- ---------------------------------------------------------------- 8) RPC: bildirimler
create or replace function public.notifications_mark_read(p_ids bigint[] default null) returns void
language sql security definer set search_path = public as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids));
$$;

-- Yaklaşan (bugün/yarın) ve geciken görevler: kişi başına görev başına bir kez. pg_cron her sabah,
-- yoksa uygulama açılışında çağrılır (saatte en çok bir kez tarar).
create or replace function public.task_due_notify(p_force boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare v_today date := (now() at time zone 'Europe/Istanbul')::date; n1 int; n2 int;
begin
  if auth.uid() is not null and not public.is_member() then raise exception 'Giriş gerekli' using errcode = '42501'; end if;
  if not p_force and coalesce((select task_due_checked_at from public.app_settings where id = 1), 'epoch') > now() - interval '1 hour' then
    return 0;
  end if;
  update public.app_settings set task_due_checked_at = now() where id = 1;
  insert into public.notifications (user_id, kind, task_id, title)
    select a.user_id, 'gorev_yaklasan', t.id, t.title from public.task_assignees a join public.tasks t on t.id = a.task_id
    where a.status <> 'Bitti' and t.status <> 'Tamamlandı' and t.due_date between v_today and v_today + 1
    on conflict (user_id, task_id, kind) where kind in ('gorev_yaklasan','gorev_geciken') do nothing;
  get diagnostics n1 = row_count;
  insert into public.notifications (user_id, kind, task_id, title)
    select a.user_id, 'gorev_geciken', t.id, t.title from public.task_assignees a join public.tasks t on t.id = a.task_id
    where a.status <> 'Bitti' and t.status <> 'Tamamlandı' and t.due_date < v_today
    on conflict (user_id, task_id, kind) where kind in ('gorev_yaklasan','gorev_geciken') do nothing;
  get diagnostics n2 = row_count;
  return n1 + n2;
end $$;

-- ---------------------------------------------------------------- 9) fonksiyon yetkileri
revoke all on function public.task_feed(text, text, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.task_event(text, uuid, text, jsonb, int) from public, anon, authenticated;
revoke all on function public.task_recompute(uuid) from public, anon, authenticated;
revoke all on function public.task_save(uuid, jsonb, jsonb, uuid), public.task_undo(uuid), public.assignment_set_status(uuid, text),
  public.tag_save(uuid, text, text), public.tag_set_archived(uuid, boolean), public.member_tag_set(uuid, uuid, boolean),
  public.notifications_mark_read(bigint[]), public.task_due_notify(boolean), public.can_assign_others() from public, anon;
grant execute on function public.task_save(uuid, jsonb, jsonb, uuid), public.task_undo(uuid), public.assignment_set_status(uuid, text),
  public.tag_save(uuid, text, text), public.tag_set_archived(uuid, boolean), public.member_tag_set(uuid, uuid, boolean),
  public.notifications_mark_read(bigint[]), public.task_due_notify(boolean), public.can_assign_others() to authenticated;

-- ---------------------------------------------------------------- 10) realtime
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['team_tags','member_tags','task_assignees','notifications'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- 11) günlük bitiş tarihi bildirimi (pg_cron varsa, 09:00 İstanbul)
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'argun-task-due';
    perform cron.schedule('argun-task-due', '0 6 * * *', 'select public.task_due_notify(true)');
  end if;
exception when others then
  raise notice 'pg_cron kurulamadı (%); bitiş bildirimleri uygulama açılışında üretilecek', sqlerrm;
end $$;
