-- =====================================================================
-- 008: Üye Hareketleri (sadece admin görür)
-- Tekrar çalıştırılabilir. Var olan veriye dokunmaz.
--
-- Yetki özeti
--   * Tüm hareket tablolarını sadece admin okur (RLS select is_admin()). Üye kendi kaydını da okuyamaz.
--   * İstemci hiçbir hareket tablosuna yazamaz (yazma politikası yok, yetkiler geri alındı).
--   * Yazma iki yoldan olur:
--       1) Sunucu uçları (/api/activity/*, /api/documents/*): kullanıcıyı oturum çerezinden doğrular ve
--          sadece service role'e açık act_* fonksiyonlarını o kullanıcının id'siyle çağırır.
--       2) Veritabanı tetikleyicileri (ekipman, görev, rapor bölümü, TYF, taslak, belge, yorum, ek):
--          kullanıcıyı auth.uid()'den alır. Oturumsuz yazımlar (seed, service role) kayıt üretmez.
--   * "Son değişiklikler" akışına (activity_log) giriş/çıkış yazılmaz; bu bölüm ayrıdır.
-- =====================================================================

-- ---------------------------------------------------------------- ayarlar (var olan tek satırlık app_settings)
alter table public.app_settings
  add column if not exists activity_retention_days int not null default 180,
  add column if not exists activity_timeout_sec int not null default 300,
  add column if not exists activity_idle_sec int not null default 120,
  add column if not exists activity_heartbeat_sec int not null default 30,
  add column if not exists activity_mask_ip boolean not null default true,
  add column if not exists activity_last_cleanup timestamptz;
do $$ begin
  alter table public.app_settings add constraint app_settings_activity_ranges check (
    activity_retention_days between 7 and 3650 and activity_timeout_sec between 30 and 7200
    and activity_idle_sec between 5 and 3600 and activity_heartbeat_sec between 5 and 300);
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- tablolar
create table if not exists public.member_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_active_at timestamptz,
  ended_at timestamptz,
  end_reason text check (end_reason in ('çıkış yaptı','zaman aşımı','sekme kapandı','oturum süresi doldu')),
  active_seconds int not null default 0,
  device_type text check (device_type in ('masaüstü','telefon','tablet')),
  browser text,
  ip_masked text,
  ip_full text,               -- sadece admin okur; arayüzde varsayılan olarak maskeli gösterilir
  closing_at timestamptz,     -- "sekme kapandı" bildirimi geldi; 60 sn içinde başka sekmeden sinyal gelmezse kapanır
  token_hash text,            -- oturum çerezi düşmüş olsa da sekme kapanış/oturum bitti bildirimini doğrulamak için
  resumed boolean not null default false
);
create index if not exists member_sessions_user_idx on public.member_sessions(user_id, started_at desc);
create index if not exists member_sessions_open_idx on public.member_sessions(last_seen_at) where ended_at is null;
create index if not exists member_sessions_ended_idx on public.member_sessions(ended_at desc);

create table if not exists public.member_events (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles(id) on delete cascade,  -- başarısız girişte e-posta eşleşmezse boş
  session_id uuid references public.member_sessions(id) on delete set null,
  event_type text not null,
  target_type text,
  target_id uuid,
  target_owner_id uuid references public.profiles(id) on delete set null,
  target_title text,
  route text,
  metadata jsonb not null default '{}'::jsonb check (pg_column_size(metadata) < 2048),
  repeat_count int not null default 1,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index if not exists member_events_user_idx on public.member_events(user_id, created_at desc);
create index if not exists member_events_type_idx on public.member_events(event_type, created_at desc);
create index if not exists member_events_target_idx on public.member_events(target_type, target_id);
create index if not exists member_events_owner_idx on public.member_events(target_owner_id);
create index if not exists member_events_created_idx on public.member_events(created_at desc);

-- Okuma özeti: okuyucu x hedef (sahibinin kendi açması buraya girmez)
create table if not exists public.member_reads (
  reader_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('belge','taslak','rapor_bolumu')),
  target_id uuid not null,
  target_owner_id uuid references public.profiles(id) on delete set null,
  target_title text,
  first_read_at timestamptz,
  last_read_at timestamptz,
  read_count int not null default 0,
  download_count int not null default 0,
  last_download_at timestamptz,
  primary key (reader_id, target_type, target_id)
);
create index if not exists member_reads_owner_idx on public.member_reads(target_owner_id);
create index if not exists member_reads_target_idx on public.member_reads(target_type, target_id);

-- Aktif süre dilimleri: (kullanıcı, dilim) tekil olduğu için iki sekme/cihaz aynı süreyi iki kez sayamaz (birleşim)
create table if not exists public.member_active_slots (
  user_id uuid not null references public.profiles(id) on delete cascade,
  slot bigint not null,       -- dilim başlangıcı (unix saniye, heartbeat aralığına yuvarlanmış)
  session_id uuid references public.member_sessions(id) on delete set null,
  primary key (user_id, slot)
);

create table if not exists public.member_daily_stats (
  user_id uuid not null references public.profiles(id) on delete cascade,
  date date not null,         -- Europe/Istanbul günü
  active_seconds int not null default 0,
  session_count int not null default 0,
  first_login_at timestamptz,
  last_seen_at timestamptz,
  page_views int not null default 0,
  documents_read int not null default 0,
  drafts_read int not null default 0,
  edits int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);
create index if not exists member_daily_stats_date_idx on public.member_daily_stats(date);

create table if not exists public.user_privacy_ack (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  acknowledged_at timestamptz not null default now(),
  notice_version int not null
);

-- ---------------------------------------------------------------- RLS: sadece admin okur, kimse doğrudan yazmaz
do $$
declare t text;
begin
  foreach t in array array['member_sessions','member_events','member_reads','member_active_slots','member_daily_stats','user_privacy_ack'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_select', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_admin())', t || '_admin_select', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- yardımcılar
create or replace function public.act_today() returns date language sql stable as $$
  select (now() at time zone 'Europe/Istanbul')::date
$$;

create or replace function public.act_bump(p_user uuid, p_active int default 0, p_sessions int default 0, p_views int default 0,
  p_docs int default 0, p_drafts int default 0, p_edits int default 0, p_login timestamptz default null)
returns void language sql security definer set search_path = public as $$
  insert into public.member_daily_stats as d (user_id, date, active_seconds, session_count, page_views, documents_read, drafts_read, edits, first_login_at, last_seen_at)
  values (p_user, public.act_today(), p_active, p_sessions, p_views, p_docs, p_drafts, p_edits, p_login, now())
  on conflict (user_id, date) do update set
    active_seconds = d.active_seconds + excluded.active_seconds,
    session_count = d.session_count + excluded.session_count,
    page_views = d.page_views + excluded.page_views,
    documents_read = d.documents_read + excluded.documents_read,
    drafts_read = d.drafts_read + excluded.drafts_read,
    edits = d.edits + excluded.edits,
    first_login_at = coalesce(d.first_login_at, excluded.first_login_at),
    last_seen_at = now(), updated_at = now();
$$;

create or replace function public.act_current_session(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.member_sessions where user_id = p_user and ended_at is null order by last_seen_at desc limit 1
$$;

-- Olay yaz. p_merge_sec > 0 ise aynı kişi + tür + hedef için o süre içindeki son kayda katılır (sayaç ve son zaman güncellenir).
create or replace function public.act_log(p_user uuid, p_type text, p_target_type text default null, p_target_id uuid default null,
  p_owner uuid default null, p_title text default null, p_route text default null, p_meta jsonb default '{}'::jsonb,
  p_merge_sec int default 0, p_session uuid default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if p_merge_sec > 0 then
    select id into v_id from public.member_events
      where user_id is not distinct from p_user and event_type = p_type
        and target_type is not distinct from p_target_type and target_id is not distinct from p_target_id
        and route is not distinct from p_route
        and last_at > now() - make_interval(secs => p_merge_sec)
      order by last_at desc limit 1;
    if v_id is not null then
      update public.member_events set repeat_count = repeat_count + 1, last_at = now(),
        target_title = coalesce(p_title, target_title), metadata = metadata || coalesce(p_meta, '{}'::jsonb)
        where id = v_id;
      return v_id;
    end if;
  end if;
  insert into public.member_events (user_id, session_id, event_type, target_type, target_id, target_owner_id, target_title, route, metadata)
  values (p_user, coalesce(p_session, case when p_user is not null then public.act_current_session(p_user) end), p_type,
          p_target_type, p_target_id, p_owner, left(p_title, 300), left(p_route, 300), coalesce(p_meta, '{}'::jsonb))
  returning id into v_id;
  if p_user is not null and (p_type like '%\_duzenlendi' or p_type like '%\_olusturuldu' or p_type like '%\_guncellendi'
      or p_type like '%\_silindi' or p_type like '%\_arsivlendi' or p_type like '%\_tamamlandi' or p_type in ('yorum_yazildi','dosya_yuklendi','link_eklendi')) then
    perform public.act_bump(p_user, p_edits => 1);
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------- oturumlar
-- Sinyal kesilen oturumları kapatır: "sekme kapandı" bildirimi + 60 sn sessizlik, ya da zaman aşımı eşiği.
create or replace function public.act_close_stale() returns int
language plpgsql security definer set search_path = public as $$
declare v_timeout int; r record; n int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Sadece admin' using errcode = '42501';
  end if;
  select activity_timeout_sec into v_timeout from public.app_settings where id = 1;
  for r in
    update public.member_sessions s set
      ended_at = case when s.closing_at is not null and s.closing_at < now() - interval '60 seconds' then s.closing_at else s.last_seen_at end,
      end_reason = case when s.closing_at is not null and s.closing_at < now() - interval '60 seconds' then 'sekme kapandı' else 'zaman aşımı' end
    where s.ended_at is null and (
      (s.closing_at is not null and s.closing_at < now() - interval '60 seconds')
      or s.last_seen_at < now() - make_interval(secs => coalesce(v_timeout, 300)))
    returning s.id, s.user_id, s.ended_at, s.end_reason
  loop
    insert into public.member_events (user_id, session_id, event_type, metadata, created_at, last_at)
    values (r.user_id, r.id, 'cikis', jsonb_build_object('neden', r.end_reason), r.ended_at, r.ended_at);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.act_session_start(p_user uuid, p_device text, p_browser text, p_ip_full text, p_ip_masked text,
  p_token_hash text, p_resumed boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public.act_close_stale();
  insert into public.member_sessions (user_id, device_type, browser, ip_full, ip_masked, token_hash, resumed)
  values (p_user, p_device, left(p_browser, 40), left(p_ip_full, 64), left(p_ip_masked, 64), p_token_hash, p_resumed)
  returning id into v_id;
  perform public.act_log(p_user, 'giris', p_meta => jsonb_build_object('cihaz', p_device, 'tarayici', p_browser, 'kayitli_oturum', p_resumed), p_session => v_id);
  perform public.act_bump(p_user, p_sessions => 1, p_login => now());
  return v_id;
end $$;

-- Heartbeat: oturumu canlı tutar; p_active ise o anki dilimi (kullanıcı başına tekil) aktif sayar.
-- Dönüş: 'ok' | 'yeni' (oturum yok/bitmiş, yenisi açılmalı) | 'sinir' (çok sık)
create or replace function public.act_heartbeat(p_user uuid, p_session uuid, p_active boolean)
returns text language plpgsql security definer set search_path = public as $$
declare s record; v_hb int; v_slot bigint; v_new int;
begin
  select * into s from public.member_sessions where id = p_session and user_id = p_user for update;
  if s.id is null or s.ended_at is not null then return 'yeni'; end if;
  -- Oran sınırı: aynı oturum (sekmeler ortak) 3 sn içinde tekrar sinyal verirse sadece henüz sayılmamış aktif dilim eklenebilir
  select activity_heartbeat_sec into v_hb from public.app_settings where id = 1;
  v_hb := coalesce(v_hb, 30);
  v_slot := floor(extract(epoch from now()) / v_hb)::bigint * v_hb;
  if s.last_seen_at > now() - interval '3 seconds' and s.started_at < now() - interval '3 seconds'
     and (not p_active or exists (select 1 from public.member_active_slots where user_id = p_user and slot = v_slot)) then
    return 'sinir';
  end if;
  update public.member_sessions set last_seen_at = now(), closing_at = null where id = s.id;
  if p_active then
    insert into public.member_active_slots (user_id, slot, session_id) values (p_user, v_slot, s.id) on conflict do nothing;
    get diagnostics v_new = row_count;
    if v_new > 0 then
      update public.member_sessions set active_seconds = active_seconds + v_hb, last_active_at = now() where id = s.id;
      perform public.act_bump(p_user, p_active => v_hb);
      return 'ok';
    end if;
  end if;
  perform public.act_bump(p_user);
  return 'ok';
end $$;

-- Oturumu bitirir. Kimlik: oturumun sahibi (p_user) veya oturuma verilen gizli anahtarın özeti.
-- 'sekme kapandı' hemen kapatmaz: closing_at yazar (yenileme/diğer sekmeler heartbeat ile geri alır).
create or replace function public.act_session_end(p_session uuid, p_user uuid, p_token_hash text, p_reason text)
returns boolean language plpgsql security definer set search_path = public as $$
declare s record;
begin
  select * into s from public.member_sessions where id = p_session
    and ((p_user is not null and user_id = p_user) or (p_token_hash is not null and token_hash = p_token_hash));
  if s.id is null or s.ended_at is not null then return false; end if;
  if p_reason = 'sekme kapandı' then
    update public.member_sessions set closing_at = now() where id = s.id;
    return true;
  end if;
  if p_reason not in ('çıkış yaptı','oturum süresi doldu') then return false; end if;
  update public.member_sessions set ended_at = now(), end_reason = p_reason, last_seen_at = now() where id = s.id;
  perform public.act_log(s.user_id, 'cikis', p_meta => jsonb_build_object('neden', p_reason), p_session => s.id);
  return true;
end $$;

-- Okuma/indirme. Sahibin kendi açması "kendi" olarak olay yazar, okuma sayılmaz.
-- Aynı okuyucu aynı hedefi 10 dk içinde tekrar açarsa sadece son okuma zamanı güncellenir.
create or replace function public.act_read(p_user uuid, p_target_type text, p_target uuid, p_owner uuid, p_title text,
  p_download boolean, p_route text default null)
returns text language plpgsql security definer set search_path = public as $$
declare v_type text; r record;
begin
  v_type := case
    when p_target_type = 'belge' and p_download then 'belge_indirildi'
    when p_target_type = 'belge' then 'belge_acildi'
    when p_target_type = 'taslak' and p_download then 'taslak_indirildi'
    when p_target_type = 'taslak' then 'taslak_acildi'
    else 'rapor_bolumu_goruntulendi' end;
  if p_owner is not null and p_owner = p_user then
    perform public.act_log(p_user, v_type, p_target_type, p_target, p_owner, p_title, p_route, jsonb_build_object('kendi', true), 600);
    return 'kendi';
  end if;
  if p_download then
    insert into public.member_reads as m (reader_id, target_type, target_id, target_owner_id, target_title, download_count, last_download_at)
    values (p_user, p_target_type, p_target, p_owner, p_title, 1, now())
    on conflict (reader_id, target_type, target_id) do update set download_count = m.download_count + 1, last_download_at = now(),
      target_title = coalesce(excluded.target_title, m.target_title), target_owner_id = excluded.target_owner_id;
    perform public.act_log(p_user, v_type, p_target_type, p_target, p_owner, p_title, p_route);
    return 'indirme';
  end if;
  select * into r from public.member_reads where reader_id = p_user and target_type = p_target_type and target_id = p_target;
  if r.reader_id is not null and r.last_read_at > now() - interval '10 minutes' then
    update public.member_reads set last_read_at = now(), target_title = coalesce(p_title, target_title)
      where reader_id = p_user and target_type = p_target_type and target_id = p_target;
    update public.member_events set last_at = now() where id = (
      select id from public.member_events where user_id = p_user and event_type = v_type and target_id = p_target order by created_at desc limit 1);
    return 'tekrar';
  end if;
  insert into public.member_reads as m (reader_id, target_type, target_id, target_owner_id, target_title, first_read_at, last_read_at, read_count)
  values (p_user, p_target_type, p_target, p_owner, p_title, now(), now(), 1)
  on conflict (reader_id, target_type, target_id) do update set read_count = m.read_count + 1, last_read_at = now(),
    first_read_at = coalesce(m.first_read_at, now()), target_title = coalesce(excluded.target_title, m.target_title), target_owner_id = excluded.target_owner_id;
  perform public.act_log(p_user, v_type, p_target_type, p_target, p_owner, p_title, p_route);
  perform public.act_bump(p_user, p_docs => case when p_target_type = 'belge' then 1 else 0 end,
                                  p_drafts => case when p_target_type = 'taslak' then 1 else 0 end);
  return 'okuma';
end $$;

-- İstemcinin bildirdiği basit olaylar (sayfa görüntüleme vb.). Tür listesi sunucu ucunda da kısıtlıdır.
create or replace function public.act_track(p_user uuid, p_type text, p_route text, p_meta jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_before bigint; v_id bigint;
begin
  if p_type not in ('sayfa_goruntuleme','sistem_ozeti_goruntulendi','quiz_tamamlandi') then
    raise exception 'Bilinmeyen olay türü';
  end if;
  select max(id) into v_before from public.member_events;
  v_id := public.act_log(p_user, p_type, p_route => p_route, p_meta => p_meta,
    p_merge_sec => case p_type when 'sayfa_goruntuleme' then 10 when 'sistem_ozeti_goruntulendi' then 600 else 0 end);
  if p_type = 'sayfa_goruntuleme' and v_id > coalesce(v_before, 0) then perform public.act_bump(p_user, p_views => 1); end if;
end $$;

-- Saklama temizliği: ham olaylar ve bitmiş oturumlar ayardaki günden eskiyse silinir; günlük özetler kalır.
create or replace function public.act_cleanup() returns int
language plpgsql security definer set search_path = public as $$
declare v_days int; n int;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Sadece admin' using errcode = '42501'; end if;
  select activity_retention_days into v_days from public.app_settings where id = 1;
  delete from public.member_events where created_at < now() - make_interval(days => coalesce(v_days, 180));
  get diagnostics n = row_count;
  delete from public.member_sessions where ended_at < now() - make_interval(days => coalesce(v_days, 180));
  delete from public.member_active_slots where slot < extract(epoch from now() - interval '3 days');
  update public.app_settings set activity_last_cleanup = now() where id = 1;
  return n;
end $$;

-- Admin sayfası açılınca: bayat oturumları kapat, günde bir temizlik yap (pg_cron yoksa da çalışsın diye)
create or replace function public.act_admin_refresh() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sadece admin' using errcode = '42501'; end if;
  perform public.act_close_stale();
  if coalesce((select activity_last_cleanup from public.app_settings where id = 1), 'epoch'::timestamptz) < now() - interval '1 day' then
    perform public.act_cleanup();
  end if;
end $$;

-- Özet tablosu için üye başına son giriş/çıkış ve toplamlar (günlük özet + oturum tablosu; ham olaylar taranmaz)
create or replace function public.act_overview()
returns table (user_id uuid, last_login_at timestamptz, last_end_at timestamptz, last_end_reason text, last_seen_at timestamptz,
  online boolean, total_active int, total_sessions int)
language sql stable security definer set search_path = public as $$
  select p.id,
    (select max(started_at) from public.member_sessions s where s.user_id = p.id),
    e.ended_at, e.end_reason,
    (select max(last_seen_at) from public.member_sessions s where s.user_id = p.id),
    exists (select 1 from public.member_sessions s where s.user_id = p.id and s.ended_at is null and s.last_seen_at > now() - interval '2 minutes'),
    coalesce((select sum(active_seconds) from public.member_daily_stats d where d.user_id = p.id), 0)::int,
    coalesce((select sum(session_count) from public.member_daily_stats d where d.user_id = p.id), 0)::int
  from public.profiles p
  left join lateral (select ended_at, end_reason from public.member_sessions s where s.user_id = p.id and s.ended_at is not null order by ended_at desc limit 1) e on true
  where public.is_admin();
$$;

-- ---------------------------------------------------------------- tetikleyiciler: içerik değişiklikleri
create or replace function public.act_capture()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid(); v jsonb; o jsonb; v_type text; v_tt text; v_title text; v_owner uuid; v_target uuid; v_merge int := 0;
begin
  if v_uid is null then return null; end if;
  v := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  o := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
  v_target := (v->>'id')::uuid;
  case tg_table_name
    when 'equipment' then
      v_tt := 'ekipman'; v_title := v->>'name';
      v_type := case tg_op when 'INSERT' then 'ekipman_olusturuldu' when 'DELETE' then 'ekipman_silindi' else 'ekipman_guncellendi' end;
      v_merge := case when tg_op = 'UPDATE' then 600 else 0 end;
    when 'tasks' then
      v_tt := 'gorev'; v_title := v->>'title';
      v_type := case
        when tg_op = 'INSERT' then 'gorev_olusturuldu'
        when tg_op = 'DELETE' then 'gorev_silindi'
        when v->>'status' = 'Tamamlandı' and o->>'status' is distinct from 'Tamamlandı' then 'gorev_tamamlandi'
        else 'gorev_guncellendi' end;
      v_merge := case when v_type = 'gorev_guncellendi' then 600 else 0 end;
    when 'report_sections' then
      if tg_op <> 'UPDATE' then return null; end if;
      v_tt := 'rapor_bolumu'; v_title := concat_ws(' ', v->>'number', v->>'title'); v_type := 'rapor_bolumu_duzenlendi'; v_merge := 600;
    when 'tyf_answers' then
      if tg_op = 'DELETE' then return null; end if;
      v_tt := 'tyf'; v_title := 'Soru ' || (v->>'question_no'); v_type := 'tyf_cevabi_duzenlendi'; v_merge := 600;
    when 'report_drafts' then
      v_tt := 'taslak'; v_title := v->>'title'; v_owner := (v->>'owner_id')::uuid;
      v_type := case
        when tg_op = 'INSERT' then 'taslak_olusturuldu'
        when tg_op = 'DELETE' then 'taslak_silindi'
        when v->>'archived_at' is not null and o->>'archived_at' is null then 'taslak_arsivlendi'
        else 'taslak_duzenlendi' end;
      v_merge := case when v_type = 'taslak_duzenlendi' then 600 else 0 end;
    when 'member_documents' then
      v_tt := 'belge'; v_title := v->>'title'; v_owner := (v->>'owner_id')::uuid;
      v_type := case
        when tg_op = 'INSERT' then 'link_eklendi'
        when tg_op = 'DELETE' then 'belge_silindi'
        when v->>'archived_at' is not null and o->>'archived_at' is null then 'belge_arsivlendi'
        else 'belge_duzenlendi' end;
      v_merge := case when v_type = 'belge_duzenlendi' then 600 else 0 end;
    when 'report_draft_comments' then
      v_tt := 'taslak'; v_target := (v->>'draft_id')::uuid; v_type := 'yorum_yazildi';
      select title, owner_id into v_title, v_owner from public.report_drafts where id = v_target;
    when 'attachments' then
      v_tt := 'ek'; v_title := v->>'file_name'; v_type := 'dosya_yuklendi';
    else return null;
  end case;
  perform public.act_log(v_uid, v_type, v_tt, v_target, v_owner, v_title, null, '{}'::jsonb, v_merge);
  return null;
end $$;

do $$
declare t text; ops text;
begin
  foreach t in array array['equipment','tasks','report_sections','tyf_answers','report_drafts','member_documents','report_draft_comments','attachments'] loop
    if to_regclass('public.' || t) is not null then
      ops := case t when 'report_draft_comments' then 'insert' when 'attachments' then 'insert' else 'insert or update or delete' end;
      execute format('drop trigger if exists %I on public.%I', t || '_act_capture', t);
      execute format('create trigger %I after %s on public.%I for each row execute function public.act_capture()', t || '_act_capture', ops, t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- fonksiyon yetkileri
revoke all on function public.act_bump(uuid, int, int, int, int, int, int, timestamptz) from public, anon, authenticated;
revoke all on function public.act_current_session(uuid) from public, anon, authenticated;
revoke all on function public.act_log(uuid, text, text, uuid, uuid, text, text, jsonb, int, uuid) from public, anon, authenticated;
revoke all on function public.act_session_start(uuid, text, text, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.act_heartbeat(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.act_session_end(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.act_read(uuid, text, uuid, uuid, text, boolean, text) from public, anon, authenticated;
revoke all on function public.act_track(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.act_capture() from public, anon, authenticated;
revoke all on function public.act_close_stale() from public, anon;
revoke all on function public.act_cleanup() from public, anon;
revoke all on function public.act_admin_refresh() from public, anon;
revoke all on function public.act_overview() from public, anon;
grant execute on function public.act_bump(uuid, int, int, int, int, int, int, timestamptz), public.act_current_session(uuid),
  public.act_log(uuid, text, text, uuid, uuid, text, text, jsonb, int, uuid),
  public.act_session_start(uuid, text, text, text, text, text, boolean), public.act_heartbeat(uuid, uuid, boolean),
  public.act_session_end(uuid, uuid, text, text), public.act_read(uuid, text, uuid, uuid, text, boolean, text),
  public.act_track(uuid, text, text, jsonb), public.act_close_stale(), public.act_cleanup() to service_role;
grant execute on function public.act_close_stale(), public.act_cleanup(), public.act_admin_refresh(), public.act_overview() to authenticated;

-- ---------------------------------------------------------------- realtime (admin akışı; RLS realtime'da da geçerli)
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'member_events') then
    alter publication supabase_realtime add table public.member_events;
  end if;
end $$;

-- ---------------------------------------------------------------- zamanlanmış işler (pg_cron varsa)
-- Yoksa: admin sayfası her açılışta act_admin_refresh() ile bayat oturumları kapatır ve günde bir temizler;
-- heartbeat ve giriş uçları da act_close_stale() çağırır.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname in ('argun-activity-close', 'argun-activity-cleanup');
    perform cron.schedule('argun-activity-close', '* * * * *', 'select public.act_close_stale()');
    perform cron.schedule('argun-activity-cleanup', '15 3 * * *', 'select public.act_cleanup()');
  end if;
exception when others then
  raise notice 'pg_cron kurulamadı (%); temizlik admin sayfası açılışında yapılacak', sqlerrm;
end $$;
