-- =====================================================================
-- ARGUN EH — v2 migration
--  1) Aktivite: sadece oturum açmış kullanıcı eylemleri, 2 dk birleştirme
--  2) KTR: resmî şablon yapısına dönüşüm (içerik ve sürüm geçmişi korunur)
--  3) Belgeler: TYF (23 soru), Sistem Tanımlama Videosu, takvim
--  4) Sistem Özeti içerik tablosu + içerik yetkisi
--  5) Ekipman teknik değerleri: equipment_specs (dinamik anahtar-değer)
-- schema.sql'den SONRA, SQL Editor'de bir kez çalıştırın. Tekrar çalıştırılabilir.
-- Ardından 003_system_content_seed.sql dosyasını çalıştırın.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0) İçerik düzenleme yetkisi
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists can_edit_content boolean not null default false;

create or replace function public.can_edit_content()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and (role = 'admin' or can_edit_content));
$$;

-- Üye kendi içerik yetkisini de veremez
create or replace function public.protect_profile_columns()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := old.role;
    new.email := old.email;
    new.can_edit_content := old.can_edit_content;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 1) Aktivite tetikleyicileri
--    - auth.uid() boşsa (seed, service role, SQL editor) HİÇ kayıt yazılmaz
--    - aynı kullanıcı + aynı kayıt + 2 dakika içinde -> tek satırda birleşir
-- ---------------------------------------------------------------------
create or replace function public.log_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_action text; v_rec jsonb; v_old jsonb; v_title text; v_type text;
  v_changed text[] := '{}'; v_key text; v_last record;
begin
  if v_uid is null then return null; end if;

  v_type := case tg_table_name
    when 'equipment' then 'equipment' when 'report_sections' then 'report_section'
    when 'tasks' then 'task' when 'reports' then 'report' when 'tyf_answers' then 'tyf'
    else tg_table_name end;

  if tg_op = 'INSERT' then v_action := 'oluşturdu'; v_rec := to_jsonb(new);
  elsif tg_op = 'UPDATE' then v_action := 'güncelledi'; v_rec := to_jsonb(new); v_old := to_jsonb(old);
  else v_action := 'sildi'; v_rec := to_jsonb(old);
  end if;

  v_title := case tg_table_name
    when 'report_sections' then (v_rec->>'number') || ' ' || (v_rec->>'title')
    when 'equipment' then v_rec->>'name'
    when 'tyf_answers' then 'TYF Soru ' || (v_rec->>'question_no')
    else v_rec->>'title' end;

  if tg_op = 'UPDATE' then
    for v_key in select jsonb_object_keys(v_rec) loop
      if v_key not in ('updated_at','updated_by','estimated_pages','sort_order')
         and (v_rec->v_key) is distinct from (v_old->v_key) then
        v_changed := v_changed || v_key;
      end if;
    end loop;
    if array_length(v_changed, 1) is null then return null; end if;
  end if;

  if tg_op <> 'DELETE' then
    select * into v_last from public.activity_log
      where entity_id = (v_rec->>'id')::uuid and actor_id = v_uid
        and action <> 'sildi' and created_at > now() - interval '2 minutes'
      order by created_at desc limit 1;
    if v_last.id is not null then
      update public.activity_log set
        created_at = now(),
        entity_title = v_title,
        details = v_last.details || jsonb_build_object(
          'changed', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from (
             select jsonb_array_elements_text(coalesce(v_last.details->'changed','[]'::jsonb)) x
             union select unnest(v_changed)) s),
          'status', v_rec->>'status')
      where id = v_last.id;
      return null;
    end if;
  end if;

  insert into public.activity_log (actor_id, action, entity_type, entity_id, entity_title, details)
  values (v_uid, v_action, v_type, (v_rec->>'id')::uuid, v_title,
          jsonb_build_object('changed', to_jsonb(v_changed), 'status', v_rec->>'status'));
  return null;
end $$;

-- Sürüm anlık görüntüsü: sadece gerçek kullanıcı düzenlemesinde
create or replace function public.snapshot_section()
returns trigger language plpgsql security definer set search_path = public as $$
declare last_v record;
begin
  if auth.uid() is null then return new; end if;
  if new.content_html is distinct from old.content_html then
    select * into last_v from public.report_section_versions
      where section_id = new.id order by created_at desc limit 1;
    if last_v.id is not null and last_v.edited_by is not distinct from auth.uid()
       and last_v.created_at > now() - interval '10 minutes' then
      update public.report_section_versions set content_html = new.content_html where id = last_v.id;
    else
      insert into public.report_section_versions (section_id, content_html, edited_by)
      values (new.id, new.content_html, auth.uid());
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 2) KTR resmî şablon yapısı
-- ---------------------------------------------------------------------
alter table public.report_sections add column if not exists points int;
alter table public.report_sections add column if not exists guidance text;
alter table public.reports add column if not exists kind text not null default 'editor';

create temp table if not exists ktr_new (number text, title text, points int, ord int, guidance text);
truncate ktr_new;
insert into ktr_new values
 ('1',   'Temel Sistem Özeti', 10, 1, 'EH sisteminin bütününü kısa ve anlaşılır biçimde tanıtın: hangi alt sistemlerden oluştuğu, temel işlevleri ve sistemin nihai performansı.'),
 ('1.1', 'Sistem Tanımı', null, 2, 'Sistemin ne olduğunu, hangi ED ve ET alt sistemlerinden oluştuğunu ve temel işlevlerini anlatın. Hazır ürün/sistem kullanılmadığı, özgün geliştirme yapıldığı açıkça görülmeli (hazır ürünle katılım diskalifiye sebebidir).'),
 ('1.2', 'Sistem Nihai Performans Özellikleri', null, 3, 'Sistemin ulaşmayı hedeflediği/ulaştığı performans değerlerini (ör. frekans kapsaması, anlık bant genişliği, kanal sayısı, çıkış gücü, yön bulma doğruluğu) ölçülebilir şekilde, tercihen tablo ile verin. Şartname sistem performans analizlerine yer verilmesini istiyor.'),
 ('2',   'Organizasyon Özeti', 5, 4, 'Takımın iş bölümünü ve proje planını özetleyin.'),
 ('2.1', 'Takım Organizasyonu', null, 5, 'Görev dağılımını (ED, ET, yazılım, mekanik vb.) rol bazında anlatın. UYARI: Bu bölüme üye isimleri ve fotoğrafları konmaz.'),
 ('2.2', 'Zaman Akış Çizelgesi ve Bütçe', null, 6, 'İş paketlerini zaman çizelgesi (ör. Gantt) ile gösterin; planlanan bütçeyi ve tedarik durumunu özetleyin.'),
 ('3',   'Detaylı Tasarım Özeti', 25, 7, 'Detaylı sistem tasarımını en az donanım, yazılım ve mekanik tasarım esaslarıyla verin. Donanım Konfigürasyon Birimleri (DKB) ve Yazılım Konfigürasyon Birimlerinin (YKB) nicelik ve niteliklerini belirtin.'),
 ('3.1', 'Nihai Sistem Mimarisi ve Alt Sistemlerin Özeti', null, 8, 'Sistem mimarisini blok şema ile gösterin; her alt sistemi (anten, RF ön uç, SDR, yazılım, arayüz, ET zinciri) ve aralarındaki bağlantıları açıklayın. DKB ve YKB listesi bu bölümde yer almalı.'),
 ('3.2', 'Üç Boyutlu Tasarım', null, 9, 'Sistemin 3B mekanik tasarımını ve en az mekanik çizimleri ekleyin; yerleşim, taşınabilirlik ve montaj yaklaşımını anlatın.'),
 ('3.3', 'SWaP Bilgisi', null, 10, 'Boyut, ağırlık ve güç (SWaP) bilgilerini alt sistem bazında ve toplam olarak verin; güç tasarımını (besleme, tüketim) açıklayın.'),
 ('4',   'ED Görevleri ve Ekran Görselleri', 20, 11, 'Her Elektronik Destek görevi için kullanılan yöntemi, akışı ve arayüz ekran görüntülerini verin.'),
 ('4.1', 'Sinyal Tespiti', null, 12, 'Frekansı söylenmeyen, sahaya gizlenmiş kaynakların spektrumdan nasıl tespit edileceğini anlatın (gürültü tabanını aşan kararlı yayınların algılanması).'),
 ('4.2', 'Parametre Çıkarımı', null, 13, 'En az taşıyıcı frekansı, bant genişliği, güç seviyesi ve analog/sayısal ayrımının; tercihen modülasyon, protokol, çoklama türü ve FHSS/DSSS gibi EKKT tedbirlerinin nasıl çıkarılacağını anlatın. Her parametre ilave puan getirir.'),
 ('4.3', 'Sinyal İzleme/Dinleme', null, 14, 'Amatör telsizler için (en az 1 analog, 1 sayısal) sürekliliğin takibi, demodülasyon ve sese/veriye ulaşma yöntemini anlatın. Sayısal telsizi dinleme tercihe bağlı, ilave puanlıdır.'),
 ('4.4', 'Yön Bulma (DF)', null, 15, 'Seçtiğiniz yöntemi (genlik tabanlı, faz karşılaştırmalı veya varış zamanı farkı) gerekçesiyle anlatın. Doğruluk “derece RMS” ile ifade edilir; faz karşılaştırmalı yöntem faz-senkron çok kanallı alıcı gerektirir.'),
 ('4.5', 'Konum Belirleme', null, 16, 'LOB, TDOA, FDOA gibi ölçümleri birleştirerek kaynağın yaklaşık konumunu nasıl kestireceğinizi anlatın. Kaynaklar yerde veya havada olabilir; telsiz, ISM modülü veya drone kiti olabilir.'),
 ('5',   'ET Görevleri ve Ekran Görselleri', 20, 17, 'Her Elektronik Taarruz görevi için kullanılan tekniği, akışı ve arayüz ekran görüntülerini verin.'),
 ('5.1', 'Sürekli Karıştırma', null, 18, 'Almaç desteği olmadan, operatör kontrolünde başlatılıp kesintisiz sürdürülen karıştırmayı anlatın. En az tekli, çoklu ve baraj karıştırma tipleri beklenir; etkinlik JSR (karıştırma/sinyal oranı) ile ifade edilir.'),
 ('5.2', 'Arabakışlı Karıştırma', null, 19, 'Süre paylaşımlı tespit ve karıştırma fazlarını, karıştırma sistemiyle koordineli çalışan almacı ve gücün yalnızca tespit edilen sinyal bandına aktarılmasını anlatın.'),
 ('5.3', 'Analog Telsiz Aldatma', null, 20, 'Sesli analog amatör telsizler için hedefin frekans, zamanlama ve dalga şekline uygun sahte/değiştirilmiş sinyal üretimini anlatın (hedef “yanlış duymalı”).'),
 ('5.4', 'GNSS Aldatma', null, 21, 'En az GPS L1 için aldatma (spoofing) sinyali üretimini anlatın; bu geçer kriterdir. Ek GNSS servisleri ilave puan getirir. Testlerin kablolu/kapalı ortamda yapıldığını belirtin.'),
 ('6',   'Simülasyon ve Test', 15, 22, 'Etkinlik simülasyonlarını ve geliştirme sürecindeki testleri veri ve grafiklerle destekleyerek verin.'),
 ('6.1', 'Etkinlik Simülasyonları', null, 23, 'ED ve ET etkinliğini gösteren simülasyonları (ör. bağ bütçesi, JSR, DF doğruluğu) varsayımları ve sonuçlarıyla verin.'),
 ('6.2', 'Alt Sistem Geliştirme Testleri', null, 24, 'Her alt sistem için yapılan testleri, test düzeneğini, ölçüm verilerini ve grafiklerini verin.'),
 ('6.3', 'Görev Testleri', null, 25, 'Her görev için ölçeklendirilmiş senaryoda yapılan testleri ve sonuçlarını verin.'),
 ('7',   'Referanslar', null, 26, 'Kullanılan kaynakları listeleyin. Geçmiş yıl TEKNOFEST raporlarından alıntı yapıldıysa kaynak belirtilmelidir.');

create temp table if not exists ktr_map (old_title text, new_number text, mode text);
truncate ktr_map;
insert into ktr_map values
 ('Proje Özeti','1.1','primary'), ('Takım Organizasyonu ve İş Planı','2.1','primary'),
 ('Sistem Tasarımı','3.1','primary'), ('Mekanik ve Güç Tasarımı','3.3','primary'),
 ('Test ve Doğrulama','6.2','primary'), ('Bütçe ve Tedarik','2.2','primary'), ('Kaynakça','7','primary'),
 ('Ekipman Seçimi ve Gerekçeleri','3.1','note'), ('Elektronik Destek (ED) Alt Sistemi','3.1','note'),
 ('Elektronik Taarruz (ET) Alt Sistemi','3.1','note'), ('Yazılım Mimarisi','3.1','note'), ('Risk Analizi','2.2','note');

do $$
declare
  r_id uuid; n record; s record; v_target uuid; v_used uuid[] := '{}';
begin
  select id into r_id from public.reports where code = 'KTR';
  if r_id is null then return; end if;
  -- Zaten dönüştürülmüşse sadece puan/rehber metnini tazele
  if exists (select 1 from public.report_sections where report_id = r_id and number = '4.4' and guidance is not null) then
    update public.report_sections rs set points = k.points, guidance = k.guidance
      from ktr_new k where rs.report_id = r_id and rs.number = k.number;
    return;
  end if;

  -- Güvenlik ağı: dönüşüm öncesi kopya (RLS açık, politika yok -> uygulamadan okunamaz)
  create table if not exists public.report_sections_backup_v2 as select * from public.report_sections where false;
  insert into public.report_sections_backup_v2 select * from public.report_sections where report_id = r_id;
  create table if not exists public.report_section_versions_backup_v2 as select * from public.report_section_versions where false;
  insert into public.report_section_versions_backup_v2
    select v.* from public.report_section_versions v join public.report_sections s2 on s2.id = v.section_id where s2.report_id = r_id;
  alter table public.report_sections_backup_v2 enable row level security;
  alter table public.report_section_versions_backup_v2 enable row level security;

  create temp table if not exists ktr_target (number text primary key, id uuid);
  truncate ktr_target;

  -- A) Yeni yapıdaki her bölüm: eşleşen eski "primary" satırı yeniden kullan, yoksa oluştur
  for n in select * from ktr_new order by ord loop
    select rs.id into v_target from public.report_sections rs
      join ktr_map m on m.old_title = rs.title and m.mode = 'primary' and m.new_number = n.number
      where rs.report_id = r_id and not (rs.id = any(v_used)) limit 1;
    if v_target is not null then
      update public.report_sections set number = n.number, title = n.title, points = n.points,
        guidance = n.guidance, sort_order = n.ord where id = v_target;
    else
      insert into public.report_sections (report_id, number, title, points, guidance, sort_order)
      values (r_id, n.number, n.title, n.points, n.guidance, n.ord) returning id into v_target;
    end if;
    v_used := v_used || v_target;
    insert into ktr_target values (n.number, v_target);
    v_target := null;
  end loop;

  -- B) Eşleşmeyen / "note" eski bölümler: içeriği hedefe not olarak ekle, geçmişi bağla, sil
  for s in select rs.*, coalesce(m.new_number, '3.1') as tgt
           from public.report_sections rs left join ktr_map m on m.old_title = rs.title and m.mode = 'note'
           where rs.report_id = r_id and not (rs.id = any(v_used)) loop
    if s.tgt is null or (select id from ktr_target where number = s.tgt) is null then continue; end if;
    select id into v_target from ktr_target where number = s.tgt;
    if length(regexp_replace(coalesce(s.content_html, ''), '<[^>]*>|\s|&nbsp;', '', 'g')) > 0
       or s.content_html ilike '%<img%' then
      update public.report_sections set
        content_html = content_html || '<h3>Eski taslaktan taşınan not: ' || s.number || ' ' || s.title || '</h3>' || s.content_html,
        estimated_pages = estimated_pages + s.estimated_pages
      where id = v_target;
    end if;
    update public.report_section_versions set section_id = v_target where section_id = s.id;
    update public.tasks set section_id = v_target where section_id = s.id;
    update public.attachments set entity_id = v_target where entity_type = 'report_section' and entity_id = s.id;
    delete from public.report_sections where id = s.id;
  end loop;
end $$;

drop table if exists ktr_target;
drop table if exists ktr_map;
drop table if exists ktr_new;

-- ---------------------------------------------------------------------
-- 3) Belgeler: TYF, Sistem Tanımlama Videosu, takvim
-- ---------------------------------------------------------------------
create table if not exists public.tyf_answers (
  id uuid primary key default gen_random_uuid(),
  question_no int not null unique check (question_no between 1 and 99),
  question text not null default '',
  char_limit int check (char_limit is null or char_limit > 0),
  answer text not null default '',
  suggest_kind text not null default 'none'
    check (suggest_kind in ('none','toplam_guc','kanal_sayisi','calisma_bandi','bant_guc_dbi','swap')),
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists tyf_audit on public.tyf_answers;
create trigger tyf_audit before insert or update on public.tyf_answers
  for each row execute function public.set_audit_fields();
insert into public.tyf_answers (question_no) select g from generate_series(1, 23) g on conflict (question_no) do nothing;

create table if not exists public.video_info (
  id int primary key default 1 check (id = 1),
  purpose text not null default '',
  file_format text,
  max_size text,
  max_duration text,
  min_quality text,
  submission text,
  youtube_url text,
  notes text,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.video_info (id, purpose, max_duration, min_quality, submission, notes) values (1,
 'Sistem Tanımlama Videosu, yarışmaya getirilecek EH sistemini en az sistem, donanım, yazılım ve mekanik başlıklarında tanıtır ve mühendislik hesapları/analizleriyle birlikte sistemin tüm EH işlevleriyle yarışmaya hazır olduğunu gösterir. Videodaki sistem; KTR''de anlatılan ve yarışma günü teknik kontrole getirilen sistemle aynı olmalıdır (şartname 5.3.1 ve 6.1.3).',
 '15 dakikayı geçmemeli (şartname 6.1.3)',
 'En az 720p (şartname 6.1.3)',
 'Takımın kendi YouTube kanalına yüklenir, link KYS üzerinden hakem heyetine gönderilir. Herkese açık olması zorunlu değil ama linkle erişilebilmeli; erişilemeyen video değerlendirilmez.',
 'Dosya formatı ve boyut sınırı şartnamede belirtilmemiş: şartnameden / KYS duyurularından doğrulayın. Puanlama: Sistem Özeti %20, Geliştirme Süreci ve Testleri %40, Sistem Seviyesi Testler %40.')
on conflict (id) do nothing;

alter table public.video_info add column if not exists kys_status text not null default 'Gönderilmedi';
alter table public.video_info add column if not exists kys_sent_at date;

create table if not exists public.video_scenes (
  id uuid primary key default gen_random_uuid(),
  scene_no int not null default 1,
  duration_s int check (duration_s is null or duration_s >= 0),
  shows text not null default '',
  narration text not null default '',
  section text not null default 'ozet',
  responsible_id uuid references public.profiles(id) on delete set null,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Her sahne şartnamedeki puanlama bölümlerinden birine bağlı (6.1.3)
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='video_scenes' and column_name='section') then
    alter table public.video_scenes add column section text not null default 'ozet';
    -- v2'nin ilk taslağından gelen hazır sahneler: bölümlerini ata (sadece başlangıç sahneleri, metne göre)
    update public.video_scenes set section = 'gelistirme' where shows in (
      'DKB/YKB listesi, donanım yakın çekimleri', 'Mekanik çizimden prototipe geçiş, güç tasarımı',
      'Kullanıcı arayüzü ekran kaydı', 'Geliştirme testleri: ölçüm verileri ve grafikler');
    update public.video_scenes set section = 'sistem_test' where shows in (
      'ED görev testleri: tespit, parametre, dinleme, yön, konum', 'ET görev testleri (kablolu / Faraday odasında)', 'Kapanış');
  end if;
end $$;
alter table public.video_scenes drop constraint if exists video_scenes_section_check;
alter table public.video_scenes add constraint video_scenes_section_check check (section in ('ozet','gelistirme','sistem_test'));
insert into public.video_scenes (scene_no, duration_s, shows, narration, section, sort_order)
select * from (values
 (1, 60,  'Takım logosu, sistemin genel görüntüsü', 'EH sistemini ve amacını tek cümleyle tanıt.', 'ozet', 1),
 (2, 120, 'Blok şema: ED ve ET zincirleri, alt sistemler', 'Alt sistemler, temel işlevler, frekans kapsaması, boyut/ağırlık, görseller. Detaylı teknik açıklamadan kaçın.', 'ozet', 2),
 (3, 150, 'DKB/YKB listesi, donanım yakın çekimleri', 'Detaylı tasarım; donanım ve yazılım konfigürasyon birimlerinin nicelik/niteliği.', 'gelistirme', 3),
 (4, 120, 'Mekanik çizimden prototipe geçiş, güç tasarımı', 'Mekanik ve güç tasarımı; prototipe giden süreç.', 'gelistirme', 4),
 (5, 120, 'Kullanıcı arayüzü ekran kaydı', 'Sistem işlevleri arayüz üzerinden tanıtılır.', 'gelistirme', 5),
 (6, 90,  'Geliştirme testleri: ölçüm verileri ve grafikler', 'Geliştirme testleri örneklerle, performans analizleri; veri ve grafiklerle.', 'gelistirme', 6),
 (7, 150, 'ED görev testleri: tespit, parametre, dinleme, yön, konum', 'Her ED görevi için ölçeklendirilmiş senaryoda test.', 'sistem_test', 7),
 (8, 150, 'ET görev testleri (kablolu / Faraday odasında)', 'Her ET görevi için ölçeklendirilmiş senaryoda test.', 'sistem_test', 8),
 (9, 30,  'Kapanış', 'Yarışmaya hazır olduğumuzu test verileriyle özetle.', 'sistem_test', 9)
) v(scene_no, duration_s, shows, narration, section, sort_order)
where not exists (select 1 from public.video_scenes);

create table if not exists public.video_checklist (
  id uuid primary key default gen_random_uuid(),
  item text not null,
  done boolean not null default false,
  sort_order int not null default 0,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
-- v2'nin ilk taslağındaki hazır maddeler: hiç işaretlenmemiş ve düzenlenmemişse yeni listeyle değiştirilir
delete from public.video_checklist where done = false and updated_by is null and item in (
 'Senaryo KTR ile tutarlı (aynı sistem, aynı alt sistemler)',
 'Sistem Özeti bölümü hazır (alt sistemler, işlevler, frekans kapsaması, boyut/ağırlık)',
 'DKB ve YKB nicelik/nitelikleri anlatıldı', 'Mekanik çizimden prototipe süreç gösterildi',
 'Kullanıcı arayüzü üzerinden işlevler gösterildi', 'Geliştirme testleri veri ve grafiklerle desteklendi',
 'Her ED görevi için ölçeklendirilmiş senaryoda test çekildi', 'Her ET görevi için test çekildi (kablolu / Faraday odasında)',
 'Süre 15 dakikayı geçmiyor', 'Çözünürlük en az 720p', 'Ses net, altyazı/başlıklar okunaklı',
 'Videoda üye isimleri/kişisel bilgiler kontrol edildi', 'YouTube''a yüklendi, link gizli pencerede açılıyor');
-- Şartname 6.1.3 kurallarından türetilmiş maddeler (aynı madde varsa tekrar eklenmez)
insert into public.video_checklist (item, sort_order)
select v.item, v.sort_order from (values
 ('Süre 15 dakikayı geçmiyor (doğrulandı)', 1),
 ('Çözünürlük en az 720p (doğrulandı)', 2),
 ('Dört ana başlık var: Sistem, Donanım, Yazılım, Mekanik', 3),
 ('Mühendislik hesapları/analizleri gösterildi', 4),
 ('Tüm EH işlevlerinin hazır olduğu gösterildi', 5),
 ('Sistem Özeti (%20): alt sistemler, işlevler, frekans kapsaması, boyut/ağırlık, görseller', 6),
 ('Geliştirme Süreci ve Testleri (%40): DKB/YKB, testler veri ve grafiklerle, arayüz, mekanik ve güç tasarımı', 7),
 ('Sistem Seviyesi Testler (%40): her görev için ölçeklendirilmiş senaryoda test', 8),
 ('ET testleri kablolu düzenekte / Faraday odasında çekildi', 9),
 ('Videodaki sistem KTR ile ve yarışmaya getirilecek sistemle birebir aynı', 10),
 ('Takımın kendi YouTube kanalına yüklendi', 11),
 ('Link oturum açmadan (gizli pencerede) erişilebilir', 12),
 ('Link KYS üzerinden gönderildi', 13),
 ('Hakem heyeti çevrim içi sunum isterse hazırız', 14)
) v(item, sort_order)
where not exists (select 1 from public.video_checklist c where c.item = v.item);

-- Takvim: her satırın bir türü var; kartların teslim tarihi bu türlerden gelir
create table if not exists public.deadlines (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'diger',
  label text not null,
  date date,
  date_end date,
  date_text text,
  time_text text,
  note text,
  sort_order int not null default 0,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.deadlines add column if not exists kind text not null default 'diger';
alter table public.deadlines add column if not exists date_text text;
do $$ begin
  -- v2'nin ilk taslağını çalıştırmış kurulumlar: eski "key" sütunu artık zorunlu değil
  if exists (select 1 from information_schema.columns where table_schema='public' and table_name='deadlines' and column_name='key') then
    alter table public.deadlines alter column key drop not null;
    if not exists (select 1 from public.deadlines where kind <> 'diger') then delete from public.deadlines; end if;
  end if;
end $$;
alter table public.deadlines drop constraint if exists deadlines_kind_check;
alter table public.deadlines add constraint deadlines_kind_check check (kind in
  ('basvuru','tyf_due','tyf_result','ktr_due','ktr_result','video_due','finalist','yarisma','teknofest','diger'));

-- Kaynak: EH 2026 Yarışma Şartnamesi, Tablo 2
insert into public.deadlines (kind, label, date, date_end, date_text, time_text, note, sort_order)
select * from (values
 ('basvuru',    'Yarışma Son Başvuru Tarihi',                          date '2026-03-10', null::date, null, null, null, 1),
 ('tyf_due',    'Teknik Yeterlilik Formu Son Teslim Tarihi',           date '2026-03-24', null, null, '17:00', 'KYS üzerinde doldurulur', 2),
 ('tyf_result', 'Teknik Yeterlilik Formu Sonuçlarının Açıklanması',    date '2026-04-10', null, null, null, 'TYF''den başarılı olan takımlar KTR''ye geçer', 3),
 ('ktr_due',    'Kritik Tasarım Raporu Son Teslim Tarihi',             date '2026-04-30', null, null, '17:00', 'KYS''ye yüklenir', 4),
 ('ktr_result', 'Kritik Tasarım Raporu Sonuçlarının Açıklanması',      date '2026-07-13', null, null, null, 'KTR sonuçlarına göre başarılı olanlar sonraki aşamaya geçer', 5),
 ('video_due',  'Sistem Tanımlama Videosunun Son Teslim Tarihi',       date '2026-07-29', null, null, '17:00 TSİ', 'YouTube linki KYS''den gönderilir', 6),
 ('finalist',   'Finale Kalan (Finalist) Takımların Açıklanması',      date '2026-08-07', null, null, null, null, 7),
 ('yarisma',    'Yarışma Tarihi ve Yeri',                              date '2026-08-01', date '2026-09-30', 'Ağustos–Eylül 2026', null, 'Kesin tarih ve yer şartnamede yok', 8),
 ('teknofest',  'TEKNOFEST',                                           date '2026-09-30', date '2026-10-04', null, null, null, 9)
) v(kind, label, date, date_end, date_text, time_text, note, sort_order)
where not exists (select 1 from public.deadlines);

-- "Tarihleri yeni yıla kaydır": önce tüm takvimin kopyası saklanır, geri alınabilir
create table if not exists public.deadline_shift_backups (
  id uuid primary key default gen_random_uuid(),
  years int not null,
  data jsonb not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create or replace function public.shift_deadlines(p_years int)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_member() then raise exception 'Yetkisiz'; end if;
  if p_years is null or p_years = 0 or abs(p_years) > 10 then raise exception 'Yıl farkı 1–10 arasında olmalı'; end if;
  insert into public.deadline_shift_backups (years, data, created_by)
  values (p_years, coalesce((select jsonb_agg(to_jsonb(d)) from public.deadlines d), '[]'::jsonb), auth.uid())
  returning id into v_id;
  update public.deadlines set
    date = (date + make_interval(years => p_years))::date,
    date_end = (date_end + make_interval(years => p_years))::date,
    date_text = case when date_text is null then null
                else regexp_replace(date_text, '(19|20)[0-9]{2}', extract(year from (coalesce(date, date_end) + make_interval(years => p_years)))::int::text, 'g') end
  where id is not null; -- Supabase pg_safeupdate WHERE'siz UPDATE'i reddeder
  return v_id;
end $$;

create or replace function public.undo_deadline_shift(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_data jsonb;
begin
  if not public.is_member() then raise exception 'Yetkisiz'; end if;
  select data into v_data from public.deadline_shift_backups where id = p_id;
  if v_data is null then raise exception 'Yedek bulunamadı'; end if;
  delete from public.deadlines where id is not null; -- pg_safeupdate
  insert into public.deadlines (id, kind, label, date, date_end, date_text, time_text, note, sort_order, updated_by, updated_at)
  select id, kind, label, date, date_end, date_text, time_text, note, sort_order, updated_by, updated_at
  from jsonb_populate_recordset(null::public.deadlines, v_data);
  delete from public.deadline_shift_backups where id = p_id;
end $$;
revoke execute on function public.shift_deadlines(int) from anon, public;
revoke execute on function public.undo_deadline_shift(uuid) from anon, public;
grant execute on function public.shift_deadlines(int) to authenticated;
grant execute on function public.undo_deadline_shift(uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 4) Sistem Özeti içeriği (tek satır, jsonb). Seed: 003_system_content_seed.sql
-- ---------------------------------------------------------------------
create table if not exists public.system_content (
  key text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 5) Ekipman teknik değerleri (dinamik anahtar-değer)
-- ---------------------------------------------------------------------
create table if not exists public.equipment_specs (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  key text not null check (length(trim(key)) > 0),
  key_normalized text generated always as (lower(regexp_replace(trim(key), '\s+', ' ', 'g'))) stored,
  value_text text not null default '',
  value_number numeric,
  unit text,
  report_use text not null default 'none' check (report_use in ('none','tyf','ktr','both')),
  sort_order int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists equipment_specs_eq_idx on public.equipment_specs(equipment_id, sort_order);
create index if not exists equipment_specs_key_idx on public.equipment_specs(key_normalized);
drop trigger if exists equipment_specs_audit on public.equipment_specs;
create trigger equipment_specs_audit before insert or update on public.equipment_specs
  for each row execute function public.set_audit_fields();

-- Teknik değer değişiklikleri -> ekipmanın aktivite satırına "eski -> yeni" olarak
create or replace function public.log_spec_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_eq uuid := coalesce(new.equipment_id, old.equipment_id);
  v_name text; v_diff jsonb; v_last record;
  v_old text; v_new text;
begin
  if v_uid is null then return null; end if;
  select name into v_name from public.equipment where id = v_eq;
  if v_name is null then return null; end if; -- ekipman siliniyor (cascade)
  v_old := case when tg_op <> 'INSERT' then trim(old.value_text || ' ' || coalesce(old.unit, '')) end;
  v_new := case when tg_op <> 'DELETE' then trim(new.value_text || ' ' || coalesce(new.unit, '')) end;
  if tg_op = 'UPDATE' and v_old is not distinct from v_new and old.key = new.key then return null; end if;
  v_diff := jsonb_build_object('key', coalesce(new.key, old.key), 'old', v_old, 'new', v_new);

  select * into v_last from public.activity_log
    where entity_id = v_eq and actor_id = v_uid and action <> 'sildi'
      and created_at > now() - interval '2 minutes'
    order by created_at desc limit 1;
  if v_last.id is not null then
    update public.activity_log set
      created_at = now(),
      details = v_last.details || jsonb_build_object(
        'changed', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from (
           select jsonb_array_elements_text(coalesce(v_last.details->'changed','[]'::jsonb)) x
           union select 'teknik değerler') s),
        'diff', coalesce(v_last.details->'diff', '[]'::jsonb) || jsonb_build_array(v_diff))
    where id = v_last.id;
  else
    insert into public.activity_log (actor_id, action, entity_type, entity_id, entity_title, details)
    values (v_uid, 'güncelledi', 'equipment', v_eq, v_name,
            jsonb_build_object('changed', jsonb_build_array('teknik değerler'), 'diff', jsonb_build_array(v_diff)));
  end if;
  return null;
end $$;
drop trigger if exists equipment_specs_activity on public.equipment_specs;
create trigger equipment_specs_activity after insert or update or delete on public.equipment_specs
  for each row execute function public.log_spec_activity();

-- Eski sabit sütunlardan dönüşüm (sadece hiç teknik değeri olmayan ekipmanlar için)
create or replace function public._fmt_num(n numeric) returns text language sql immutable as $$
  select case when n is null then null
              when n = trunc(n) then trunc(n)::text
              else trim(trailing '0' from n::text) end;
$$;

insert into public.equipment_specs (equipment_id, key, value_text, value_number, unit, report_use, sort_order, created_by, updated_by)
select e.id, x.key, x.vt, x.vn, x.unit, x.ru, x.ord, e.created_by, e.updated_by
from public.equipment e
cross join lateral (values
  ('Frekans aralığı',       case when e.freq_min_mhz is not null and e.freq_max_mhz is not null then public._fmt_num(e.freq_min_mhz) || '-' || public._fmt_num(e.freq_max_mhz) end, null::numeric, 'MHz', 'both', 1),
  ('Frekans min',           case when e.freq_max_mhz is null then public._fmt_num(e.freq_min_mhz) end, case when e.freq_max_mhz is null then e.freq_min_mhz end, 'MHz', 'both', 2),
  ('Frekans maks',          case when e.freq_min_mhz is null then public._fmt_num(e.freq_max_mhz) end, case when e.freq_min_mhz is null then e.freq_max_mhz end, 'MHz', 'both', 3),
  ('Anlık bant genişliği',  public._fmt_num(e.instant_bw_mhz), e.instant_bw_mhz, 'MHz', 'both', 4),
  ('Kanal sayısı',          public._fmt_num(e.channel_count::numeric), e.channel_count::numeric, 'adet', 'both', 5),
  ('Çıkış gücü',            coalesce(public._fmt_num(e.output_power_w), public._fmt_num(e.output_power_dbm)), coalesce(e.output_power_w, e.output_power_dbm), case when e.output_power_w is not null then 'W' else 'dBm' end, 'both', 6),
  ('Anten kazancı',         public._fmt_num(e.antenna_gain_dbi), e.antenna_gain_dbi, 'dBi', 'both', 7),
  ('Boyut',                 e.size_mm, null, 'mm', 'ktr', 8),
  ('Ağırlık',               public._fmt_num(e.weight_kg), e.weight_kg, 'kg', 'ktr', 9),
  ('Güç çekimi',            public._fmt_num(e.power_draw_w), e.power_draw_w, 'W', 'ktr', 10),
  ('Besleme',               e.power_type, null, null, 'ktr', 11)
) as x(key, vt, vn, unit, ru, ord)
where x.vt is not null and trim(x.vt) <> ''
  and not exists (select 1 from public.equipment_specs s where s.equipment_id = e.id);

-- Doğrulama: dönüşümden sonra eski değeri olup teknik değeri olmayan ekipman kalmamalı
do $$
declare n int;
begin
  select count(*) into n from public.equipment e
  where (e.freq_min_mhz is not null or e.freq_max_mhz is not null or e.output_power_w is not null or e.output_power_dbm is not null
         or e.antenna_gain_dbi is not null or e.size_mm is not null or e.weight_kg is not null or e.power_draw_w is not null
         or e.instant_bw_mhz is not null or e.channel_count is not null or e.power_type is not null)
    and not exists (select 1 from public.equipment_specs s where s.equipment_id = e.id);
  if n > 0 then raise exception 'Teknik değer dönüşümü eksik: % ekipman', n; end if;
  raise notice 'Teknik değer dönüşümü doğrulandı';
end $$;

-- ---------------------------------------------------------------------
-- 5b) updated_by / updated_at (created_by sütunu olmayan tablolar)
-- ---------------------------------------------------------------------
alter table public.video_scenes add column if not exists updated_by uuid references public.profiles(id) on delete set null;
create or replace function public.set_updated_fields()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  if auth.uid() is not null then new.updated_by := auth.uid(); end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['video_info','video_scenes','video_checklist','deadlines','system_content'] loop
    execute format('drop trigger if exists %I_updated on public.%I', t, t);
    execute format('create trigger %I_updated before insert or update on public.%I for each row execute function public.set_updated_fields()', t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 6) Aktivite tetikleyicileri (yeni tablolar)
-- ---------------------------------------------------------------------
drop trigger if exists tyf_activity on public.tyf_answers;
create trigger tyf_activity after update on public.tyf_answers
  for each row execute function public.log_activity();

-- ---------------------------------------------------------------------
-- 7) RLS
-- ---------------------------------------------------------------------
alter table public.tyf_answers enable row level security;
alter table public.video_info enable row level security;
alter table public.video_scenes enable row level security;
alter table public.video_checklist enable row level security;
alter table public.deadlines enable row level security;
alter table public.system_content enable row level security;
alter table public.equipment_specs enable row level security;
alter table public.deadline_shift_backups enable row level security;
drop policy if exists deadline_shift_backups_select on public.deadline_shift_backups;
create policy deadline_shift_backups_select on public.deadline_shift_backups for select to authenticated using (public.is_member());

do $$
declare t text;
begin
  foreach t in array array['tyf_answers','video_info','video_scenes','video_checklist','deadlines','equipment_specs'] loop
    execute format('drop policy if exists %I_member_all on public.%I', t, t);
    execute format('create policy %I_member_all on public.%I for all to authenticated
                    using (public.is_member()) with check (public.is_member())', t, t);
  end loop;
end $$;

drop policy if exists system_content_select on public.system_content;
create policy system_content_select on public.system_content for select to authenticated using (public.is_member());
drop policy if exists system_content_write on public.system_content;
create policy system_content_write on public.system_content for all to authenticated
  using (public.can_edit_content()) with check (public.can_edit_content());

revoke all on all tables in schema public from anon;
revoke execute on function public.can_edit_content() from anon;

-- ---------------------------------------------------------------------
-- 8) Realtime
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['equipment_specs','tyf_answers','video_scenes','video_checklist','deadlines','system_content'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Bitti.
