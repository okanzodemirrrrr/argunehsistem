-- =====================================================================
-- ARGUN EH — 010: eski tek sorumlu sütununu sil (ONAYLA, sonra çalıştır)
-- 009 sonrası uygulama tasks.assignee_id'yi kullanmıyor; sorumlular task_assignees'te.
-- Bu dosya RUN_v2_hepsi.sql'e EKLENMEZ. Çalıştırmadan önce 009'un çalıştığından emin olun:
--   select count(*) from public.schema_flags where key = '009_legacy_assignees';  -- 1 olmalı
-- =====================================================================
do $$
begin
  if not exists (select 1 from public.schema_flags where key = '009_legacy_assignees') then
    raise exception '009_task_assignment.sql henüz çalıştırılmamış; eski sorumlular taşınmadan sütun silinmez';
  end if;
end $$;
alter table public.tasks drop column if exists assignee_id;
