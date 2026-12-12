-- ARGUN EH v2 — TEK DOSYA: 002_v2.sql + 003_system_content_seed.sql + 005_tyf_template.sql + 006_report_drafts.sql + 007_member_documents.sql + 008_member_activity.sql + 009_task_assignment.sql (otomatik birleştirildi)
-- Supabase > SQL Editor > New query > hepsini yapıştır > Run. Tekrar çalıştırılabilir.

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

-- Sistem Özeti başlangıç içeriği (scripts/gen-system-seed.mjs ile üretildi; elle düzenlemeyin).
-- 002_v2.sql'den sonra çalıştırın. Mevcut içeriğin üzerine YAZMAZ.
insert into public.system_content (key, data)
values ('main', $seed${"pitch":"Sistemimiz iki parçadan oluşur. Elektronik Destek tarafı radyo ortamını dinler, sinyalleri bulur, özelliklerini çıkarır ve nereden geldiğini belirler. Elektronik Taarruz tarafı ise seçilen sinyali bozar veya kandırır. İkisi de yazılım tabanlı radyo (SDR) üzerine kurulu; hazır ürün kullanmıyoruz, yazılımı ve arayüzü kendimiz geliştiriyoruz.","safety":["GNSS aldatma, karıştırma ve telsiz aldatma testleri SADECE kablolu düzenekte (zayıflatıcı ile) veya Faraday odasında yapılır.","Üniversitenin yanında havalimanı var: dışarıya hiçbir şekilde yayın (karıştırma/aldatma) yapılmaz.","ED testleri (sadece dinleme, yayın yok) serbesttir.","Güç yükselteci çıkışı hiçbir zaman açık bırakılmaz: anten veya uygun güçte bir yük (dummy load) takılı olmadan PA çalıştırılmaz.","Şartnameye göre yarışmada da karıştırma ve aldatma testleri sadece TEKNOFEST Yarışmalar Komitesinin belirlediği zaman aralıklarında yapılabilir."],"blocks":[{"id":"ed-anten","chain":"ED","title":"Anten","what":"Havadaki elektromanyetik dalgaları yakalayıp kabloda ilerleyen elektrik sinyaline çevirir.","why":"Sinyal önce antene ulaşmazsa hiçbir şey yapılamaz. Antenin çalıştığı frekans aralığı, dinleyebileceğimiz bantları belirler. Yön bulma için ya birden çok anten (dizi) ya da döndürülen yönlü bir anten gerekir.","mistake":"Antenin frekans aralığının hedef bantları kapsayıp kapsamadığını kontrol etmemek; kablo ve konnektör kayıplarını hesaba katmamak.","equipment":{"category":"ED","keyword":"anten"}},{"id":"ed-lna","chain":"ED","title":"Filtre + LNA","what":"Filtre istenmeyen frekansları bastırır. LNA (düşük gürültülü yükselteç) zayıf sinyali, üzerine çok az gürültü ekleyerek yükseltir.","why":"Uzaktaki kaynakların sinyali çok zayıftır; LNA alıcının hassasiyetini artırır. Filtre ise güçlü bant dışı sinyallerin alıcıyı doyurmasını (sağırlaştırmasını) engeller.","mistake":"Güçlü sinyallerin olduğu ortamda filtresiz LNA kullanıp alıcıyı doyurmak; kendi ET vericimiz yakında çalışırken LNA'yı korumasız bırakmak.","equipment":{"category":"ED","keyword":"LNA"}},{"id":"ed-sdr","chain":"ED","title":"SDR (alıcı)","what":"Radyo frekanslı sinyali sayısal örneklere (I/Q verisi) çevirip bilgisayara aktarır.","why":"Tek bir donanımla, yazılımı değiştirerek farklı bantları ve sinyal türlerini işleyebiliriz. Şartnameye göre faz karşılaştırmalı yön bulma, faz-senkron çalışan çok kanallı alıcı ister.","mistake":"Anlık bant genişliğini toplam frekans aralığıyla karıştırmak; bilgisayar bağlantısının (USB vb.) veri hızını yetersiz bırakmak; çok kanallı kullanımda kanallar arası faz senkronunu ihmal etmek.","equipment":{"category":"ED","keyword":"SDR"}},{"id":"ed-yazilim","chain":"ED","title":"Yazılım (tespit, parametre, yön)","what":"Spektrumu (FFT, waterfall) izleyerek sinyali tespit eder; taşıyıcı frekansı, bant genişliği, güç seviyesi, analog/sayısal ayrımı ve modülasyon gibi parametreleri çıkarır; yön bulma algoritmasını çalıştırır.","why":"ED görevlerinin puanı burada kazanılır: şartnameye göre çıkarılan her parametre ilave puan getirir. Yapay zekâ kullanımı ayrı bir ödül kategorisidir.","mistake":"Gürültü tabanını sabit bir eşikle varsaymak; ölçümleri kalibre etmemek; sadece tek bir sinyal türüyle test etmek.","equipment":{"category":"Yazılım","keyword":""}},{"id":"ed-arayuz","chain":"ED","title":"Arayüz","what":"Operatöre spektrumu, bulunan sinyallerin listesini, parametreleri, yön ve konum bilgisini gösterir; ET'ye görev atamayı sağlar.","why":"Teknik kontrolde ED sisteminin taramalı bir yayını kesintisiz alıp arayüzde gösterebildiği gözlenir. Ayrıca En İyi Kullanıcı Arayüz Yazılımı ödülü vardır.","mistake":"Sadece geliştiricinin anlayacağı, sahada hızlı kullanılamayan bir ekran tasarlamak.","equipment":{"category":"Yazılım","keyword":"arayüz"}},{"id":"et-yazilim","chain":"ET","title":"Yazılım (sinyal üretimi)","what":"Karıştırma sinyallerini (tekli, çoklu, baraj) ve aldatma dalga biçimlerini (analog telsiz sesi, GPS L1) sayısal olarak üretir; arabakışlı karıştırmada almaçla birlikte çalışır.","why":"Hangi sinyalin, hangi frekansta, ne zaman üretileceğine yazılım karar verir. ED'den gelen bilgiyle sınırlı gücü sadece hedef sinyalin bandına yönlendirmek etkinliği artırır.","mistake":"Arabakışlı karıştırmada dinleme ve karıştırma zamanlamasını koordine etmemek; aldatma sinyalini hedefin modülasyonuna uygun üretmemek.","equipment":{"category":"Yazılım","keyword":""}},{"id":"et-txsdr","chain":"ET","title":"TX SDR","what":"Yazılımın ürettiği sayısal sinyali radyo frekanslı sinyale çevirir (verici).","why":"Farklı bantlarda ve farklı dalga biçimlerinde yayını tek donanımla yapmamızı sağlar.","mistake":"SDR çıkışının doğrudan antene yetecek güçte olduğunu sanmak; istenmeyen yan yayınları (harmonik, LO sızıntısı) kontrol etmemek.","equipment":{"category":"ET","keyword":"SDR"}},{"id":"et-pa","chain":"ET","title":"Güç Yükselteci (PA)","what":"SDR'dan gelen düşük seviyeli sinyali, anteni sürecek güce yükseltir.","why":"Karıştırmanın etkili olması için hedef alıcıda yeterli karıştırma/sinyal oranı (JSR) gerekir. Teknik kontrolde ET sisteminin RF çıkış güçleri ölçülür.","mistake":"PA'yı anten veya yük takmadan çalıştırıp yakmak; soğutmayı ihmal etmek; doyumda çalıştırıp bozuk ve geniş bantlı yayın üretmek.","equipment":{"category":"ET","keyword":"yükselteç"}},{"id":"et-filtre","chain":"ET","title":"Filtre","what":"Güç yükseltecinin ürettiği harmonikleri ve istenmeyen bant dışı yayınları bastırır.","why":"Sadece hedef banda yayın yapmamızı sağlar; kendi ED alıcımızı ve çevredeki diğer sistemleri korur.","mistake":"Filtrenin dayanabileceği gücü kontrol etmemek; filtrenin geçirme bandını hedef frekanslarla eşleştirmemek.","equipment":{"category":"ET","keyword":"filtre"}},{"id":"et-anten","chain":"ET","title":"Anten","what":"Yükseltilmiş sinyali havaya yayar. Yönlü anten kullanılırsa güç hedef yöne yoğunlaşır.","why":"Şartnameye göre yön bulma bilgisi yönlü ET anteninin hedefe çevrilmesinde kullanılabilir.","mistake":"ET antenini ED antenine çok yakın koyup kendi alıcımızı körleştirmek.","equipment":{"category":"ET","keyword":"anten"}}],"tasks":[{"id":"t-tespit","side":"ED","title":"Sinyal Tespiti","ktr":"4.1","definition":"Spektrumda gürültü tabanını aşan kararlı yayınları bulup varlıklarını ortaya koymak.","expectation":"Sahaya gizlenmiş, farklı bantlarda sırayla yayın yapan kaynakların frekansları söylenmeden takım tarafından bulunması beklenir.","subsystem":"ED anten + Filtre/LNA + SDR + tespit yazılımı"},{"id":"t-parametre","side":"ED","title":"Parametre Çıkarımı","ktr":"4.2","definition":"Tespit edilen sinyalin ölçülebilir teknik özelliklerini elde etmek.","expectation":"En az taşıyıcı frekansı, bant genişliği, güç seviyesi ve analog/sayısal ayrımı; tercihen modülasyon, protokol, çoklama türü ve FHSS/DSSS. Her parametre ilave puan getirir.","subsystem":"SDR + sinyal işleme yazılımı"},{"id":"t-dinleme","side":"ED","title":"Sinyal İzleme/Dinleme","ktr":"4.3","definition":"Yayını sürekli takip etmek, demodüle edip sese veya veriye ulaşmak.","expectation":"Sadece amatör telsizlerle yapılır: en az 1 analog ve 1 sayısal telsiz. Sayısal telsizi dinlemek zorunlu değil, ilave puanlıdır.","subsystem":"SDR + demodülasyon yazılımı + arayüz"},{"id":"t-yon","side":"ED","title":"Yön Bulma (DF)","ktr":"4.4","definition":"Kaynağın sensöre göre hangi yönde olduğunu ölçmek.","expectation":"Genlik tabanlı, faz karşılaştırmalı veya varış zamanı farkı yöntemlerinden biri seçilir. Doğruluk derece RMS ile ifade edilir.","subsystem":"Anten dizisi/yönlü anten + (çok kanallı) SDR + DF yazılımı"},{"id":"t-konum","side":"ED","title":"Konum Belirleme","ktr":"4.5","definition":"Yön (LOB), TDOA, FDOA gibi ölçümleri birleştirip kaynağın yaklaşık yerini bulmak.","expectation":"Kaynaklar telsiz, ISM modülü veya drone kiti olabilir; yerde veya havada bulunabilir.","subsystem":"DF zinciri + konum kestirim yazılımı + harita arayüzü"},{"id":"t-surekli","side":"ET","title":"Sürekli Karıştırma","ktr":"5.1","definition":"Hedef haberleşmeyi alıcı girişindeki gürültüyü yükselterek kesintisiz bozmak.","expectation":"Almaç desteği beklenmez; operatör başlatır, kesintisiz sürer, operatör veya süreyle biter. En az tekli, çoklu ve baraj karıştırma tipleri beklenir.","subsystem":"ET yazılımı + TX SDR + PA + filtre + anten"},{"id":"t-arabakis","side":"ET","title":"Arabakışlı Karıştırma","ktr":"5.2","definition":"Kısa dinleme ve karıştırma fazlarını sırayla uygulamak; sinyal varken karıştırmak.","expectation":"Karıştırma sistemiyle koordineli çalışan en az bir almaç gerekir.","subsystem":"ET zinciri + ED almacı + zamanlama yazılımı"},{"id":"t-telsiz","side":"ET","title":"Analog Telsiz Aldatma","ktr":"5.3","definition":"Hedefin frekans, zamanlama ve modülasyonuna uygun sahte ses yayınıyla telsizin “yanlış duymasını” sağlamak.","expectation":"Sadece sesle haberleşen analog amatör telsizler için yapılır.","subsystem":"ET yazılımı (modülatör) + TX SDR + PA + anten"},{"id":"t-gnss","side":"ET","title":"GNSS Aldatma","ktr":"5.4","definition":"Uydu konum sinyallerini taklit ederek alıcıya yanlış konum/zaman hesaplatmak (spoofing).","expectation":"En az GPS L1 aldatma sinyali üretmek geçer kriterdir; her ek GNSS servisi ilave puan getirir.","subsystem":"GNSS sinyal üretim yazılımı + TX SDR (kablolu test)"}],"glossary":[{"term":"SDR","definition":"Yazılım Tabanlı Radyo. Filtreleme, demodülasyon gibi işlerin büyük kısmını donanım yerine yazılımda yapan radyo; aynı cihaz farklı bant ve sinyallerde kullanılabilir."},{"term":"LNA","definition":"Düşük Gürültülü Yükselteç. Antenden gelen zayıf sinyali, üzerine çok az gürültü ekleyerek yükseltir; alıcı zincirinin başına konur."},{"term":"PA (Güç Yükselteci)","definition":"Vericide düşük seviyeli sinyali anteni sürecek güce çıkaran yükselteç. Anten veya yük takılmadan çalıştırılmamalıdır."},{"term":"dBm","definition":"1 miliwatta göre desibel cinsinden güç. 0 dBm = 1 mW, 30 dBm = 1 W; her +10 dB gücü 10 katına çıkarır."},{"term":"dBi","definition":"Anten kazancının, her yöne eşit yayan ideal (izotropik) antene göre desibel cinsinden ifadesi. Yüksek dBi, gücün belli yönlere yoğunlaştığı anlamına gelir."},{"term":"DF (Yön Bulma)","definition":"Direction Finding. Bir yayın kaynağının alıcıya göre hangi yönde olduğunu ölçme işlemi; doğruluğu derece RMS ile ifade edilir."},{"term":"LOB","definition":"Line of Bearing (kerteriz hattı). Bir DF ölçümünün haritada alıcıdan kaynağa doğru çizilen doğrusu; farklı noktalardan alınan LOB'ların kesişimi konumu verir."},{"term":"TDOA","definition":"Time Difference of Arrival (varış zamanı farkı). Sinyalin dağıtık alıcılara ulaşma zamanları arasındaki farktan konum bulma yöntemi; alıcılar arasında hassas zaman senkronu gerekir."},{"term":"FHSS / DSSS","definition":"Frekans atlamalı (FHSS) ve doğrudan dizili (DSSS) yayılı spektrum teknikleri. Sinyali tespit etmeyi ve karıştırmayı zorlaştırmak için kullanılan EKKT yöntemleridir."},{"term":"Waterfall","definition":"Spektrumun zaman içindeki değişimini renklerle gösteren grafik (şelale). Kısa süreli veya frekans atlayan sinyaller burada kolayca görülür."},{"term":"SWaP","definition":"Size, Weight and Power: boyut, ağırlık ve güç tüketimi. Taşınabilir sistem tasarımında birlikte değerlendirilen üç kısıt."},{"term":"Faraday odası","definition":"Duvarları iletken malzemeyle kaplanmış, dışarıdan gelen ve dışarı çıkan elektromanyetik dalgaları engelleyen oda. Karıştırma ve aldatma testleri dışarıya yayın yapmadan burada yapılabilir."}],"quiz":[{"question":"Elektronik Destek (ED) tarafının temel amacı nedir?","options":["Hedef haberleşmeyi bozmak","Bilgi toplamak ve durumsal farkındalık sağlamak","GPS sinyali üretmek","Antenleri yönlendirmek"],"answer":1,"explanation":"Şartnameye göre ED'nin amacı doğrudan müdahale etmek değil, yayınları tespit edip bilgi toplamaktır."},{"question":"Alıcı zincirinde LNA'nın görevi nedir?","options":["Sinyali sayısallaştırmak","Zayıf sinyali az gürültü ekleyerek yükseltmek","Vericinin gücünü artırmak","Harmonikleri bastırmak"],"answer":1,"explanation":"LNA, düşük gürültülü yükselteçtir; alıcının hassasiyetini artırır."},{"question":"1 W kaç dBm'dir?","options":["0 dBm","10 dBm","30 dBm","100 dBm"],"answer":2,"explanation":"dBm = 10·log10(mW). 1 W = 1000 mW, 10·log10(1000) = 30 dBm."},{"question":"Parametre Çıkarımı görevinde şartnamenin istediği EN AZ parametrelerden biri hangisidir?","options":["Protokol türü","Çoklama türü","Taşıyıcı frekansı","EKKT tedbiri"],"answer":2,"explanation":"Taşıyıcı frekansı, bant genişliği, güç seviyesi ve analog/sayısal ayrımı en az istenenlerdir; diğerleri tercihe bağlıdır."},{"question":"Faz karşılaştırmalı yön bulma neye ihtiyaç duyar?","options":["Tek kanallı alıcı","Faz-senkron çalışan çok kanallı alıcı","GPS aldatıcı","Güç yükselteci"],"answer":1,"explanation":"Antenler arasındaki faz farkını ölçmek için kanalların faz-senkron olması gerekir."},{"question":"Yön bulma doğruluğu şartnamede nasıl ifade edilir?","options":["dBm","Derece RMS","Metre","MHz"],"answer":1,"explanation":"RMS, ölçülen yön ile gerçek yön arasındaki hataların karelerinin ortalamasının kareköküdür."},{"question":"Sürekli karıştırma ile arabakışlı karıştırmanın farkı nedir?","options":["Arabakışlıda karıştırma ile koordineli çalışan bir almaç vardır","Sürekli karıştırma sadece GNSS içindir","Arabakışlı karıştırma hiç yayın yapmaz","Fark yoktur"],"answer":0,"explanation":"Arabakışlıda verici kısa süre kapanır, almaçla sinyal varlığı ölçülür; sürekli karıştırmada almaç desteği beklenmez."},{"question":"GNSS Aldatma görevinde geçer kriter nedir?","options":["GLONASS L1 aldatma","En az GPS L1 aldatma sinyali üretmek","Tüm GNSS servislerini aldatmak","Sadece karıştırma yapmak"],"answer":1,"explanation":"Şartnameye göre en az GPS L1'de aldatma sinyali üretmek geçer kriterdir; ek servisler ilave puandır."},{"question":"Karıştırma veya GNSS aldatma testini nerede yapabiliriz?","options":["Kampüs bahçesinde","Çatıda, anten yukarı bakarken","Kablolu düzenekte veya Faraday odasında","Havalimanı yakınında açık alanda"],"answer":2,"explanation":"Dışarıya yayın yapılmaz; yanımızda havalimanı var. Sadece dinleme yapan ED testleri serbesttir."},{"question":"Hazır (piyasadan alınmış) bir EH ürünüyle yarışmaya katılırsak ne olur?","options":["Ek puan alırız","Bir şey olmaz","Diskalifiye ediliriz","Sadece raporda belirtmemiz gerekir"],"answer":2,"explanation":"Şartnameye göre hazır ürün/sistem olduğu tespit edilen projeler diskalifiye edilir."}]}$seed$::jsonb)
on conflict (key) do nothing;

-- =====================================================================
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
  (1, $t$Genel$t$, $t$Yarışmaya katılacak olan Elektronik Harp (EH) Sistemi hangi alt sistemlerden oluşmaktadır?$t$, $t$(Yarışmacıların hem Elektronik Destek hem de Elektronik Taarruz alanında alt sistemler ile yarışmaya katılmaları beklenmektedir.)$t$, $t$[{"key":"secim","type":"radio","options":["Sadece Elektronik Destek","Sadece Elektronik Taarruz","Elektronik Destek ve Elektronik Taarruz"]}]$t$::jsonb, null, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (2, $t$Genel$t$, $t$Yarışmaya katılacak olan EH Sistemi kaç adet Sistem'den oluşmaktadır?$t$, $t$(Özellikle Elektronik Destek (ED) alanında konum belirleme için birden fazla ED sistemine ihtiyaç duyulabilecektir; yarışmaya birden fazla sistem ile katılım sağlanacaksa, burada belirtilmesi beklenmektedir; benzer şekilde, ET Alt Sistemi için de bant paylaşımlı karıştırma benzeri çoklu sistemler bir uygulama planı var ise toplam sistem adetleri burada belirtilmelidir.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 300, null, $t$ozet_sistem$t$, $t$EH 2026 TYF Örnek Şablonu$t$),
  (3, $t$Genel$t$, $t$Yarışmaya katılacak olan EH Sistemi hangi işlevleri yerine getirmektedir?$t$, $t$(Aşağıda sıralı yeteneklerden işaretleme yapılabilir, (varsa) ilave yetenekler yazılabilir.)$t$, $t$[{"key":"ed","type":"checkbox","label":"Elektronik Destek","options":["Sinyal Tespiti","Parametre Çıkarımı","Sinyal İzleme/Dinleme","Yön Bulma (DF)","Konum Belirleme","Diğer"]},{"key":"ed_diger","type":"text","label":"Elektronik Destek: Diğer","max":300,"showIf":{"key":"ed","includes":"Diğer"}},{"key":"et","type":"checkbox","label":"Elektronik Taarruz","options":["Sürekli Karıştırma","Ara-Bakışlı Karıştırma","Analog Telsiz Aldatma","GNSS Aldatma","Diğer"]},{"key":"et_diger","type":"text","label":"Elektronik Taarruz: Diğer","max":300,"showIf":{"key":"et","includes":"Diğer"}}]$t$::jsonb, null, null, $t$ozet_islev$t$, $t$EH 2026 TYF Örnek Şablonu$t$),
  (4, $t$Genel$t$, $t$Yarışmaya katılacak olan EH Sistemini tanıtınız.$t$, $t$(Yarışmaya katılım sağlanacak olan EH Sisteminin SDR temelli mi geliştirileceği, yoksa özgün bir tasarım mı olacağını belirtiniz ve bir paragrafla tasarımı özetleyiniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, $t$Not: Piyasadan tedarik edilmiş tümüyle hazır bir ürün/sistem ile yarışmaya katılım sağlanamaz. Hazır ürün/sistem olduğu tespit edilen projeler yarışmadan diskalifiye edilecektir. Öte yandan, altyapı/donanım olarak SDR kullanılmasına ise izin verilecektir. Tümüyle hazır sistem çözümleri ve SDR'ların hazır kullanıcı arayüzleri ile kullanılmasına izin verilmemektedir; efor aranacaktır; yarışmacıların kendi kullanıcı arayüzlerini geliştirmeleri beklenmektedir. SDR kullanılacak ise, marka ve modelinin burada belirtilmesi, kullanımın yerinin/amacının burada anlatılarak, sistem mimarisinin açıklandığı blok şemada da belirtilmesi beklenmektedir.$t$, $t$ozet_tanitim$t$, $t$EH 2026 TYF Örnek Şablonu$t$),
  (5, $t$Genel$t$, $t$Sistem mimarinizi açıklayınız.$t$, $t$(Kullanacağınız sistem mimarisini, detaylı blok şema olarak oluşturup, görsel olarak sisteme yükleyiniz.)$t$, $t$[{"key":"blok_sema","type":"image","label":"Detaylı Sistem Blok Şeması"}]$t$::jsonb, null, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (6, $t$Genel$t$, $t$Sistemin entegre olacağı platformu açıklayınız.$t$, $t$(Yarışmaya katılım sağlanacak olan EH Sisteminin entegre olacağı platformu aşağıdaki seçeneklerden belirleyip, kullanım şeklini anlatınız, (varsa) görsel ekleyiniz.)$t$, $t$[{"key":"platform","type":"radio","options":["Karada, Taşınabilir (kullanım sırasında sabit)","Karada, Taşınabilir (kullanım sırasında hareketli)","Karada, Mobil","Havada (İHA vb.)","Diğer"]},{"key":"mobil","type":"text","label":"Mobil ise platformu belirtiniz","max":300,"showIf":{"key":"platform","equals":"Karada, Mobil"}},{"key":"hava","type":"text","label":"Havada ise platformu belirtiniz","max":300,"showIf":{"key":"platform","equals":"Havada (İHA vb.)"}},{"key":"diger","type":"text","label":"Diğer ise platformu belirtiniz","max":300,"showIf":{"key":"platform","equals":"Diğer"}},{"key":"kullanim","type":"text","label":"Kullanım Şekli","primary":true},{"key":"gorsel","type":"image","label":"(Varsa) Kullanım şeklini belirten görsel","optional":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (7, $t$ED$t$, $t$Elektronik Destek Sisteminin "Çalışma Frekans Bandı" nedir?$t$, $t$Sayı (MHz cinsinden yazılacaktır.)$t$, $t$[{"key":"mhz","type":"number","label":"Çalışma Frekans Bandı","unit":"MHz"},{"key":"ekip_notu","type":"text","label":"Ekip içi not (KYS'ye kopyalanmaz)","internal":true,"note":"Şablon tek sayı istiyor; aralık (ör. 70-6000 MHz) gerekiyorsa TEKNOFEST'e sorulacak."}]$t$::jsonb, null, null, $t$band_ED$t$, $t$EH 2026 TYF Örnek Şablonu$t$),
  (8, $t$ED$t$, $t$Elektronik Destek Sistemi kaç kanaldan oluşacaktır? Almaç anlık bant genişliği için ne öngörülmektedir?$t$, $t$(DF ve Monitör/İzleme Alt Sistemlerinin kaçar kanaldan oluştuğu ve öngörülen almaç anlık bant genişlikleri belirtilecektir. DF ve Monitör/İzleme Alt Sistemleri için ortak donanım öngörüldü ise tek bir alt sistem için giriş yapılabilir.)$t$, $t$[{"key":"df_kanal","type":"number","label":"DF için Kanal Sayısı","unit":"adet"},{"key":"df_bw","type":"number","label":"DF için Almaç Anlık Bant Genişliği","unit":"MHz"},{"key":"mon_kanal","type":"number","label":"Monitör/İzleme için Kanal Sayısı","unit":"adet"},{"key":"mon_bw","type":"number","label":"Monitör/İzleme için Anlık Bant Genişliği","unit":"MHz"}]$t$::jsonb, null, null, $t$kanal_ED$t$, $t$EH 2026 TYF Örnek Şablonu$t$),
  (9, $t$ED$t$, $t$Elektronik Destek Sistemi'nde "Sinyal Tespiti" görevinin nasıl yapılacağı hakkında bilgi veriniz.$t$, $t$(Verinin nasıl işleneceği, kullanılması planlanan sinyal işleme algoritması hakkında bilgi veriniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (10, $t$ED$t$, $t$Elektronik Destek Sistemi'nde "Parametre Çıkarımı" görevinin nasıl yapılacağı hakkında bilgi veriniz.$t$, $t$(Verinin nasıl işleneceği, kullanılması planlanan sinyal işleme algoritması hakkında bilgi veriniz ve çıkarılması planlanan teknik parametreleri listeleyiniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 750, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (11, $t$ED$t$, $t$Elektronik Destek Sistemi'nde "Sinyal İzleme/Dinleme" görevinin nasıl yapılacağı hakkında bilgi veriniz.$t$, $t$(Verinin nasıl işleneceği, kullanılması planlanan sinyal işleme algoritması hakkında bilgi veriniz ve söz konusu yeteneğin hem analog hem de sayısal sinyaller için sağlanabilmesi durumunu belirtiniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (12, $t$ED$t$, $t$Elektronik Destek Sistemi'nde "Yön Bulma" görevinin nasıl yapılacağı hakkında bilgi veriniz.$t$, $t$(Verinin nasıl işleneceği, kullanılması planlanan yön bulma algoritması hakkında bilgi veriniz ve öngörülen RMS yön doğruluğunu belirtiniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (13, $t$ED$t$, $t$Elektronik Destek Sistemi'nde "Konum Bulma" görevinin nasıl yapılacağı hakkında bilgi veriniz.$t$, $t$(Verinin nasıl işleneceği, kullanılması planlanan konum bulma algoritması hakkında bilgi veriniz, yetenek birden fazla sistem kullanımı ile gerçekleşecekse öngörülen sistem adedi ve yerleşimini belirtiniz; istenirse, yerleşim için görsel eklenebilir.)$t$, $t$[{"key":"cevap","type":"text","primary":true},{"key":"yerlesim","type":"image","label":"(İstenirse) Konum belirleme görevine ilişkin öngörülen sistem yerleşimi","optional":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (14, $t$ED$t$, $t$Elektronik Destek Sistemi'nde Yapay Zekâ kullanım hakkında bilgi veriniz.$t$, $t$(Yarışmaya katılacak ED alt sistemde "yapay zekâ" uygulamalarına yer verilecekse, ED kapsamında öngörülen algoritmalar hakkında bilgi veriniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (15, $t$ED$t$, $t$Yarışmaya katılacak olan Elektronik Destek Alt Sistemi'nin SwaP (Size, Weight and Power) bilgilerini belirtiniz.$t$, $t$(Yarışmaya katılacak olan Elektronik Destek Alt Sistemi'nin öngörülen fiziksel boyutlarını En x Boy x Yükseklik, mm cinsinden olacak şekilde; sistem ağırlığını, kg cinsinden olacak şekilde ve çekilen güç bilgisini, AC/DC ayrımı ile birlikte W cinsinde olacak şekilde belirtiniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, $t$swap_ED$t$, $t$EH 2026 TYF Örnek Şablonu$t$),
  (16, $t$ET$t$, $t$Elektronik Taarruz Sisteminin Çalışma Frekans Bandı nedir?$t$, $t$Sayı (MHz cinsinden yazılacaktır.)$t$, $t$[{"key":"mhz","type":"number","label":"Çalışma Frekans Bandı","unit":"MHz"},{"key":"ekip_notu","type":"text","label":"Ekip içi not (KYS'ye kopyalanmaz)","internal":true,"note":"Şablon tek sayı istiyor; aralık (ör. 70-6000 MHz) gerekiyorsa TEKNOFEST'e sorulacak."}]$t$::jsonb, null, null, $t$band_ET$t$, $t$EH 2026 TYF Örnek Şablonu$t$),
  (17, $t$ET$t$, $t$Elektronik Taarruz Sistemi kaç Alt Banttan oluşacaktır? Bant başına RF çıkışı gücü için ne öngörülmektedir?$t$, $t$(Karıştırma ve Aldatma Alt Sistemlerinin kaçar alt banttan oluştuğu ve bant başına öngörülen RF çıkış gücü belirtilecektir. Karıştırma ve Aldatma Alt Sistemleri için ortak donanım öngörüldü ise tek bir alt sistem için giriş yapılabilir.)$t$, $t$[{"key":"kar_bant","type":"number","label":"Karıştırma için Alt Bant Sayısı","unit":"adet"},{"key":"kar_guc","type":"text","label":"Karıştırma için Bant Başına RF Çıkış Gücü","max":500,"note":"Bu bölümde, bant başına güç yükselteç çıkış gücünün W cinsinden belirtilmesi, yönlü ve eşyönlü anten kullanımı durumu hakkında bilgi verilmesi, yönlü anten kullanılıyor ise anten kazancının dBi cinsinden belirtilmesi beklenmektedir."},{"key":"ald_bant","type":"number","label":"Aldatma için Alt Bant Sayısı","unit":"adet"},{"key":"ald_guc","type":"text","label":"Aldatma için Bant Başına RF Çıkış Gücü","max":500,"note":"Bu bölümde, bant başına güç yükselteç çıkış gücünün W cinsinden belirtilmesi, yönlü ve eşyönlü anten kullanımı durumu hakkında bilgi verilmesi, yönlü anten kullanılıyor ise anten kazancının dBi cinsinden belirtilmesi beklenmektedir."}]$t$::jsonb, null, null, $t$guc_ET$t$, $t$EH 2026 TYF Örnek Şablonu$t$),
  (18, $t$ET$t$, $t$Elektronik Taarruz Sistemi'nde "Sürekli Karıştırma" görevinin nasıl yapılacağı hakkında bilgi veriniz.$t$, $t$(Hedef sinyallere uygulanabilecek karıştırma tipleri (tekli, çoklu, baraj vb.) ve sınırlamaları (çoklu için toplam kaç hedefe kadar, baraj için toplam hangi bant genişliğine kadar vb.) hakkında bilgi veriniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (19, $t$ET$t$, $t$Elektronik Taarruz Sistemi'nde "Arabakışlı Karıştırma" görevinin nasıl yapılacağı hakkında bilgi veriniz.$t$, $t$(Arabakışlı karıştırma görevinin nasıl yapılacağı; kullanılacak almacın –anlık bant genişliği- başta olmak üzere özellikleri, tespit ve karıştırmaya ayrılan süreler hakkında bilgi veriniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (20, $t$ET$t$, $t$Elektronik Taarruz Sistemi'nde "Analog Telsiz Aldatma" görevinin nasıl yapılacağı hakkında bilgi veriniz.$t$, $t$(Analog Telsiz Aldatma amaçlı kullanılacak teknikler ve altyapı (kayıt, ses üretme, ses şekillendirme vb.) hakkında bilgi veriniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (21, $t$ET$t$, $t$Elektronik Taarruz Sistemi'nde "GNSS Aldatma" görevinin nasıl yapılacağı hakkında bilgi veriniz.$t$, $t$(GNSS Aldatma amaçlı kullanılacak teknikler, hangi GNSS servislerine aldatma uygulanabileceği ve altyapı hakkında bilgi veriniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (22, $t$ET$t$, $t$Elektronik Taarruz Sistemi'nde Yapay Zekâ kullanım hakkında bilgi veriniz.$t$, $t$(Yarışmaya katılacak ET alt sistemde "yapay zekâ" uygulamalarına yer verilecekse, ET kapsamında öngörülen algoritmalar hakkında bilgi veriniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, null, $t$EH 2026 TYF Örnek Şablonu$t$),
  (23, $t$ET$t$, $t$Yarışmaya katılacak olan Elektronik Taarruz Alt Sistemi'nin SwaP (Size, Weight and Power) bilgilerini belirtiniz.$t$, $t$(Yarışmaya katılacak olan Elektronik Taarruz Alt Sistemi'nin öngörülen fiziksel boyutlarını En x Boy x Yükseklik, mm cinsinden olacak şekilde; sistem ağırlığını, kg cinsinden olacak şekilde ve çekilen güç bilgisini, AC/DC ayrımı ile birlikte W cinsinde olacak şekilde belirtiniz.)$t$, $t$[{"key":"cevap","type":"text","primary":true}]$t$::jsonb, 500, null, $t$swap_ET$t$, $t$EH 2026 TYF Örnek Şablonu$t$)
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

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tyf_questions') then
    alter publication supabase_realtime add table public.tyf_questions;
  end if;
end $$;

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

-- =====================================================================
-- 007: Belgelerim (üye belgeleri ve kaynak linkleri)
-- Tekrar çalıştırılabilir. Var olan veriye dokunmaz.
--
-- Yetki özeti
--   * Okuma: her üye tüm belgeleri görür (RLS select is_member()).
--   * Dosya kaydı: sadece sunucu (service role) ekler: /api/documents/finalize dosyanın
--     gerçek içeriğini, boyutunu ve kotayı doğruladıktan sonra. İstemci doğrudan sadece
--     'link' türü ekleyebilir (kendi adına).
--   * Düzenleme / silme: sahibi veya admin. Yetkisiz istek tetikleyicide 42501 ile
--     reddedilir (PostgREST -> HTTP 403). Sahip değişikliği sadece admin.
--   * Dosya alanları (yol, boyut, tür, hash) istemciden değiştirilemez.
--   * Storage 'documents' bucket'ı özel: üyeler okur, sadece kendi klasörüne
--     ({uid}/...) izinli uzantıyla yazar, admin her yere yazar ve siler.
-- =====================================================================

-- ---------------------------------------------------------------- ayarlar
-- Var olan tek satırlık app_settings (id = 1) tablosuna üye başına kota eklenir.
-- RLS zaten var: üyeler okur, sadece admin günceller.
alter table public.app_settings add column if not exists doc_quota_bytes bigint not null default 1073741824
  check (doc_quota_bytes >= 0);

-- ---------------------------------------------------------------- tablo
create table if not exists public.member_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete set null default auth.uid(),
  title text not null default 'Adsız belge' check (char_length(title) between 1 and 300),
  description text not null default '' check (char_length(description) <= 4000),
  category text not null default 'Diğer' check (category in
    ('Şartname','Makale/Kaynak','Veri sayfası (datasheet)','Rapor','Not','Görsel','Tablo','Diğer')),
  tags text[] not null default '{}',
  kind text not null default 'dosya' check (kind in ('dosya','link')),
  file_path text unique,
  original_filename text,
  mime_type text,
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  sha256 text,
  external_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint member_documents_kind_fields check (
    (kind = 'dosya' and file_path is not null and original_filename is not null)
    or (kind = 'link' and external_url ~* '^https?://[^\s]+$' and file_path is null)
  )
);
create index if not exists member_documents_owner_idx on public.member_documents(owner_id);
create index if not exists member_documents_sha_idx on public.member_documents(owner_id, sha256);
create index if not exists member_documents_created_idx on public.member_documents(created_at desc);

-- ---------------------------------------------------------------- yetki tetikleyicisi
create or replace function public.member_documents_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_admin boolean;
begin
  if v_uid is null then  -- service role / SQL Editor: sunucu tarafı, kısıtsız
    if tg_op = 'UPDATE' then new.updated_at := now(); end if;
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  v_admin := public.is_admin();

  if tg_op = 'INSERT' then
    if new.kind <> 'link' then
      raise exception 'Dosyalar sadece yükleme servisiyle eklenir' using errcode = '42501';
    end if;
    if new.owner_id is distinct from v_uid and not v_admin then
      raise exception 'Belge sadece kendi adınıza eklenebilir' using errcode = '42501';
    end if;
    new.created_at := now(); new.updated_at := now(); new.size_bytes := 0; new.sha256 := null;
    return new;
  end if;

  if old.owner_id is distinct from v_uid and not v_admin then
    raise exception 'Bu belgeyi sadece sahibi veya admin değiştirebilir' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then return old; end if;

  if new.owner_id is distinct from old.owner_id and not v_admin then
    raise exception 'Sahip değişikliği sadece admin içindir' using errcode = '42501';
  end if;
  if new.kind is distinct from old.kind or new.file_path is distinct from old.file_path
     or new.original_filename is distinct from old.original_filename or new.mime_type is distinct from old.mime_type
     or new.size_bytes is distinct from old.size_bytes or new.sha256 is distinct from old.sha256 then
    raise exception 'Dosya alanları sadece yükleme servisiyle değişir' using errcode = '42501';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists member_documents_guard on public.member_documents;
create trigger member_documents_guard before insert or update or delete on public.member_documents
  for each row execute function public.member_documents_guard();

-- ---------------------------------------------------------------- aktivite
-- "X bir belge yükledi: [başlık]"; aynı kişi 2 dk içinde birden çok yüklerse tek satır ("X 3 belge yükledi").
-- Dosyalar service role ile eklendiği için sunucu bu fonksiyonu yükleyenin id'siyle çağırır;
-- linkler için tetikleyici çağırır. Seed/sistem (auth.uid() boş, çağrı yok) aktivite yazmaz.
create or replace function public.log_document_activity(p_actor uuid, p_doc uuid, p_title text)
returns void language plpgsql security definer set search_path = public as $$
declare v_last record; v_n int;
begin
  if p_actor is null then return; end if;
  select * into v_last from public.activity_log
    where entity_type = 'member_document' and actor_id = p_actor and created_at > now() - interval '2 minutes'
    order by created_at desc limit 1;
  if v_last.id is not null then
    v_n := coalesce((v_last.details->>'count')::int, 1) + 1;
    update public.activity_log set created_at = now(), entity_title = p_title, action = v_n || ' belge yükledi',
      details = v_last.details || jsonb_build_object('count', v_n,
        'doc_ids', coalesce(v_last.details->'doc_ids', '[]'::jsonb) || to_jsonb(p_doc::text))
      where id = v_last.id;
  else
    insert into public.activity_log (actor_id, action, entity_type, entity_id, entity_title, details)
    values (p_actor, 'bir belge yükledi', 'member_document', p_doc, p_title,
            jsonb_build_object('count', 1, 'doc_ids', jsonb_build_array(p_doc::text)));
  end if;
end $$;
revoke all on function public.log_document_activity(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.log_document_activity(uuid, uuid, text) to service_role;

create or replace function public.member_documents_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.kind = 'link' then
    perform public.log_document_activity(auth.uid(), new.id, new.title);
  end if;
  return null;
end $$;
drop trigger if exists member_documents_activity on public.member_documents;
create trigger member_documents_activity after insert on public.member_documents
  for each row execute function public.member_documents_activity();

-- ---------------------------------------------------------------- RLS
alter table public.member_documents enable row level security;
drop policy if exists member_documents_select on public.member_documents;
create policy member_documents_select on public.member_documents for select to authenticated using (public.is_member());
drop policy if exists member_documents_insert on public.member_documents;
create policy member_documents_insert on public.member_documents for insert to authenticated
  with check (public.is_member() and kind = 'link' and (owner_id = auth.uid() or public.is_admin()));
-- USING sadece üyeliği kontrol eder; sahip/admin kuralı tetikleyicide 42501 (403) ile uygulanır.
drop policy if exists member_documents_update on public.member_documents;
create policy member_documents_update on public.member_documents for update to authenticated
  using (public.is_member()) with check (public.is_admin() or owner_id = auth.uid());
drop policy if exists member_documents_delete on public.member_documents;
create policy member_documents_delete on public.member_documents for delete to authenticated using (public.is_member());

-- Üye başına kullanılan alan (admin paneli ve kendi kota göstergesi)
create or replace view public.member_document_usage with (security_invoker = true) as
  select owner_id, count(*)::int as doc_count, coalesce(sum(size_bytes), 0)::bigint as total_bytes
  from public.member_documents where kind = 'dosya' group by owner_id;

revoke all on public.member_documents, public.member_document_usage from anon;
grant select, insert, update, delete on public.member_documents to authenticated;
grant select on public.member_document_usage to authenticated;

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 52428800)  -- 50 MB (DOC_MAX_MB'yi büyütürseniz bunu da büyütün)
on conflict (id) do update set public = false;

drop policy if exists argun_docs_select on storage.objects;
create policy argun_docs_select on storage.objects for select to authenticated
  using (bucket_id = 'documents' and public.is_member());
drop policy if exists argun_docs_insert on storage.objects;
create policy argun_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.is_member()
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
    and lower(storage.extension(name)) in
      ('pdf','docx','doc','xlsx','xls','pptx','ppt','txt','md','csv','png','jpg','jpeg','webp','svg','zip','glb','gltf','stl'));
drop policy if exists argun_docs_update on storage.objects;
create policy argun_docs_update on storage.objects for update to authenticated
  using (bucket_id = 'documents' and public.is_member()
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists argun_docs_delete on storage.objects;
create policy argun_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and public.is_member()
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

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


-- ---------------------------------------------------------------- RLS: sadece admin okur, kimse doğrudan yazmaz
do $$
declare t text;
begin
  foreach t in array array['member_sessions','member_events','member_reads','member_active_slots','member_daily_stats'] loop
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
  foreach t in array array['equipment','report_sections','tyf_answers','report_drafts','member_documents','report_draft_comments','attachments'] loop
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
