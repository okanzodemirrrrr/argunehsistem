-- =====================================================================
-- DEPRECATED SÜTUNLARIN KALDIRILMASI — ÇALIŞTIRMADAN ÖNCE ONAYLAYIN
-- Teknik değerler artık public.equipment_specs tablosunda. Uygulama bu
-- sütunları okumuyor ve yazmıyor. Önce:
--   1) node scripts/backup.mjs once-drop  (JSON yedek)
--   2) Aşağıdaki kontrol sorgusu 0 dönmeli.
-- Geri dönüşü yoktur.
-- =====================================================================

-- Kontrol: eski değeri olup teknik değere dönüşmemiş ekipman sayısı (0 olmalı)
select count(*) as donusmemis
from public.equipment e
where (e.freq_min_mhz is not null or e.freq_max_mhz is not null or e.output_power_w is not null
       or e.output_power_dbm is not null or e.antenna_gain_dbi is not null or e.size_mm is not null
       or e.weight_kg is not null or e.power_draw_w is not null or e.instant_bw_mhz is not null
       or e.channel_count is not null or e.power_type is not null)
  and not exists (select 1 from public.equipment_specs s where s.equipment_id = e.id);

alter table public.equipment
  drop column if exists freq_min_mhz,
  drop column if exists freq_max_mhz,
  drop column if exists instant_bw_mhz,
  drop column if exists channel_count,
  drop column if exists output_power_w,
  drop column if exists output_power_dbm,
  drop column if exists antenna_gain_dbi,
  drop column if exists size_mm,
  drop column if exists weight_kg,
  drop column if exists power_draw_w,
  drop column if exists power_type;
