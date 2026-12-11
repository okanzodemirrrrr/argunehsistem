-- =====================================================================
-- Sahte (seed / sistem / service role) aktivite kayıtlarını siler.
-- Gerçek kullanıcı eylemlerine (actor_id dolu ve profili olan) DOKUNMAZ.
-- Tekrar çalıştırılabilir. Önce kaç kayıt silineceğini görmek için
-- en alttaki SELECT'i tek başına çalıştırabilirsiniz.
-- =====================================================================

-- Güvenlik ağı: silinecek kayıtların kopyası
create table if not exists public.activity_log_removed_backup (like public.activity_log including all);
insert into public.activity_log_removed_backup
select a.* from public.activity_log a
where (a.actor_id is null
       or not exists (select 1 from public.profiles p where p.id = a.actor_id))
  and not exists (select 1 from public.activity_log_removed_backup b where b.id = a.id);
alter table public.activity_log_removed_backup enable row level security; -- kimse okuyamaz (politika yok)

-- Silme: actor'ı boş olanlar ("Sistem") ve profili olmayan aktörlerin kayıtları
delete from public.activity_log a
where a.actor_id is null
   or not exists (select 1 from public.profiles p where p.id = a.actor_id);

-- Kontrol
select count(*) as kalan_kayit,
       count(*) filter (where actor_id is null) as aktorsuz_kalan
from public.activity_log;
