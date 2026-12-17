# ARGUN EH: Takım iç çalışma sitesi

TEKNOFEST 2026 Elektronik Harp yarışması takımı ARGUN EH için özel çalışma alanı. Ekipmanlar, rapor (KTR) yazımı, görevler ve değişiklik akışı tek yerde toplanır. Arayüz Türkçedir. Ana adres (`/`) herkese açık, statik bir tanıtım sayfasıdır; çalışma alanı `/admin` → `/giris` → `/panel` üzerinden açılır. Giriş yapmamış kimse tanıtım sayfası ve giriş sayfası dışında hiçbir sayfayı veya dosyayı göremez.

**Yığın:** Next.js 16 (App Router) · TypeScript · Tailwind 4 · Supabase (Auth, Postgres + RLS, Realtime, Storage) · Tiptap 3 · @react-three/fiber + drei · Playwright + pdf-lib

---

## Kurulum (yerel)

1. Bağımlılıklar ve Chromium (PDF için):
   ```powershell
   npm install
   npx playwright install chromium
   ```
2. `.env.example` dosyasını `.env.local` olarak kopyalayıp üç Supabase değerini doldurun (Supabase → Project Settings → API). Tanıtım sayfasındaki iletişim satırları için isteğe bağlı olarak `NEXT_PUBLIC_CONTACT_EMAIL` ve `NEXT_PUBLIC_INSTAGRAM_URL` değerlerini de girin (boş bırakılan satır sayfada görünmez).
3. Supabase **SQL Editor**'de sırasıyla çalıştırın (hepsi tekrar çalıştırılabilir):
   1. `supabase/schema.sql`
   2. `supabase/RUN_v2_hepsi.sql` (= `migrations/002_v2.sql` + `migrations/003_system_content_seed.sql` + `migrations/005_tyf_template.sql` + `migrations/006_report_drafts.sql` + `migrations/007_member_documents.sql` + `migrations/008_member_activity.sql` + `migrations/009_task_assignment.sql`)

   `schema.sql`'i migration'lardan sonra tekrar çalıştırırsanız ardından `RUN_v2_hepsi.sql`'i de yeniden çalıştırın (tetikleyicilerin yeni hali onda).
   `migrations/004_deprecated_drop_equipment_columns.sql` eski sabit teknik sütunları siler; **çalıştırmayın**, uygulama artık o sütunları kullanmıyor, ileride temizlik için duruyor.
   `migrations/011_project_resources.sql` Kaynaklar sayfasının tablosunu ekler; RUN dosyasında yoktur, ayrıca çalıştırın (tekrar çalıştırılabilir, mevcut veriye dokunmaz).
   `migrations/010_drop_task_assignee_id.sql` eski tek "sorumlu" sütununu (`tasks.assignee_id`) siler; RUN dosyasında yoktur, **onay verilene kadar çalıştırmayın** (009 sonrası kod bu sütunu kullanmıyor).
4. Supabase → **Authentication → Sign In / Providers** altında **"Allow new users to sign up"** seçeneğini kapatın.
5. Uygulamayı başlatın:
   ```powershell
   npm run dev
   ```
6. http://localhost:3000/kurulum adresinde ilk admin hesabını (takım kaptanı) oluşturun. Bu sayfa tek seferliktir; admin oluşunca kapanır.
7. Diğer üyeleri **Üyeler** sayfasından e-posta ve geçici şifreyle ekleyin. Üyeler ilk girişte **Profilim** sayfasından şifrelerini değiştirir.

## Sayfalar

| Yol | İçerik |
|---|---|
| `/` | **Herkese açık tanıtım sayfası** (statik; Supabase'e hiç istek atmaz). İçerik `src/app/page.tsx`, iletişim bilgileri `src/lib/site-config.ts` |
| `/admin` | Üye girişi kısayolu: oturum varsa `/panel`, yoksa `/giris` |
| `/giris` | Giriş; başarılı girişte `/panel`. Çıkış her zaman `/giris`'e döner |
| `/panel` | Özet kartları (ekipman durumları, rapor tamamlanma, tahmini sayfa / 25, açık görevler) ve gerçek zamanlı değişiklik akışı |
| `/sistem-ozeti` | Tıklanabilir blok şema (ED turkuaz, ET turuncu), 9 görev kartı, sözlük, "30 saniyede anlat", güvenli test kuralları, mini quiz. Admin ve "içerik yetkisi" verilen üyeler düzenler |
| `/ekipmanlar` | Kart / tablo görünümü, arama (anahtar ve değerlerde de), filtreler, "Anahtar = X" filtresi ve sayısal sıralama, dinamik sütunlu CSV |
| `/ekipmanlar/[id]` | Dinamik teknik değerler (anahtar–değer–birim), hazır ürün riski uyarısı, 3D model önizleme, karar kaydı (KTR 3.1), ekler, görevler, geçmiş |
| `/swap` | ED ve ET için ayrı toplam ağırlık ve güç çekimi (× adet), eksik veri listesi, boyut listesi |
| `/raporlar` | KTR / TYF / Video kartları (durum, %, son düzenleyen, teslim) ve düzenlenebilir takvim (kalan gün sayacı) |
| `/raporlar/[id]` | KTR editörü: resmî şablon bölümleri, puan rozetleri, "Ne isteniyor?" kutuları, otomatik kayıt, sürüm geçmişi, sayfa tahmini, PDF |
| `/raporlar/tyf` (`/tyf`) | EH 2026 resmî TYF şablonunun 23 sorusu: seçenek/onay kutusu/metin/sayı/görsel alanları, karakter sayacı, Kopyala, Boş/Taslak/Hazır durumu, "Ekipmanlardan öner", admin için "Şablonu düzenle" |
| `/raporlar/video` | Sistem Tanımlama Videosu: amaç, teslim bilgileri, sahne tablosu (toplam süre / 15 dk), çekim kontrol listesi |
| `/rapor-taslaklari` | Rapor Taslakları: "Üyeye göre" (üye kartları, en üstte "Benim taslaklarım") ve "Tümü" (arama, üye/hedef/durum/arşiv filtresi, sıralama; mobilde kart) |
| `/rapor-taslaklari/uye/[id]` | Bir üyenin taslakları |
| `/rapor-taslaklari/[id]` | Taslak: herkes okur ve yorum yazar; sahibi ve admin düzenler (otomatik kayıt, sürüm çakışması uyarısı, sürüm geçmişi ve geri yükleme, durum, arşiv). PDF ve düz metin herkese açık; admin için sahip devri, kalıcı silme, "KTR bölümüne aktar" |
| `/belgelerim` | Belgelerim: "Benim belgelerim" (kartlar) ve "Ekip belgeleri" ("Üyeye göre" / "Tümü"); çoklu yükleme (sürükle-bırak, ilerleme, iptal, yeniden dene), link ekleme, arama, üye/kategori/etiket/tür/tarih filtresi, sıralama, kota göstergesi; admin için "Depolama ayarları" (kota, üye başına kullanım) |
| `/kaynaklar` | Kaynaklar: projeyle ilgili linkler, kategori ve "bu kaynakta neler var" açıklaması; arama ve kategori filtresi. Tüm üyeler görür ve ekler; düzenleme/silme ekleyen kişi ve admin. Linkler yalnızca http/https (arayüz + veritabanı), yeni sekmede `noopener` ile açılır |
| `/belgelerim/uye/[id]` | Bir üyenin belgeleri |
| `/belgelerim/[id]` | Belge: PDF görüntüleyici (sayfa, yakınlaştırma, iki parmakla yakınlaştırma), görsel, 3D model, metin önizleme; diğer türlerde "Önizleme yok, indir"; link kartı. Sahip/admin: düzenle, dosyayı değiştir, arşivle, sil; admin: sahibini değiştir |
| `/gorevler` | Görevler: "Liste" (kart) ve "Kişiye göre" görünüm; etiket özet kartları (açık, geciken, tamamlanma oranı); filtreler (Bana atananlar, Benim oluşturduklarım, Gecikenler, etiket, kişi, durum, öncelik, arama). Görev formunda aranabilir çoklu "Atananlar" seçici ve "Etikete göre ekle" (tek tık, birleşim), tamamlanma şekli, 6+ kişide onay, 30 sn "Geri al". "Hızlı görev" (etikete/kişiye tek seferde). Görev detayında atananlar tablosu ve kişi bazlı durum. Admin: "Görev ayarları" (Üyeler başkalarına görev atayabilir). `?gorev=ID` görevi açar, `?hizli=ETİKET` hızlı görevi o etiketle açar |
| `/uyeler` | Üye listesi; etiket filtresi (sayaçlı, "Etiketsiz"), seçili etikette "Bu etiketteki herkese görev ver". Ekleme, silme, rol, üyelere etiket verme ve "Etiketleri yönet" (ekle, yeniden adlandır, renk belirteci, arşivle) sadece admin. Mobilde kart |
| `/profil` | Ad ve şifre değiştirme; kendi etiketleri (salt okunur) |
| `/yonetim/uye-hareketleri` | **Sadece admin.** Üye Hareketleri özeti: çevrimiçi, son giriş, son çıkış (nedeniyle), bugün / bu hafta aktif süre kartları; üye tablosu (durum, son giriş/çıkış, bugün, seçili aralık, toplam, oturum, aktif gün, okunan belge/taslak, düzenleme, 7 günlük grafik), sıralama, tarih aralığı, "7+ gündür / hiç / bugün girmeyenler" filtreleri; 30 sn'de bir yenilenir. Mobilde kart |
| `/yonetim/uye-hareketleri/uye/[id]` | Üye detayı: toplamlar, ortalama oturum, ilk/son giriş, en aktif saat/gün, 30 günlük grafik, oturumlar (aktif / toplam süre, neden, cihaz, tarayıcı, maskeli IP), filtreli ve sayfalı zaman çizelgesi, okudukları, okuyanları, değişiklik özeti |
| `/yonetim/uye-hareketleri/okuma` | Belge/taslak/rapor bölümü bazında okuyanlar (ilk/son okuma, sayı, indirme), "hiç okunmadı" rozeti, okuyan × sahip matrisi (hücre ayrıntısı), tür/tarih/üye filtresi, admin okumalarını dahil etme |
| `/yonetim/uye-hareketleri/akis` | Tüm hareketler: canlı akış, üye/tür/tarih filtresi, arama, sayfalama, filtreyi yansıtan CSV |
| `/yonetim/uye-hareketleri/ayarlar` | Saklama süresi, zaman aşımı, etkileşim eşiği, sinyal aralığı, IP maskeleme; bayat oturumları kapatma ve temizliği elle çalıştırma |

## Güvenlik modeli

- **Proxy** (`src/proxy.ts`): oturumu olmayan her isteği `/giris`'e yönlendirir; API isteklerine 401 döner. Herkese açık olanlar: tanıtım sayfası `/` ve `/robots.txt` (bu ikisinde proxy Supabase'e hiç gitmez), marka dosyaları / favicon / OG görseli / manifest (matcher'da uzantıyla hariç), `/giris`, `/kurulum` ve `/api/setup`; ayrıca kendi kimlik doğrulamasını yapan `/api/activity/session` (oturum süresi dolunca kapanış bildirimi) ve `/api/activity/login-failed` (oran sınırlı).
- **RLS:** Tüm tablolarda açık. Veriye sadece `profiles` tablosunda kaydı olan, giriş yapmış kullanıcılar erişir (`is_member()`). `anon` rolünün tablo yetkileri kaldırıldı.
- **Profil oluşturma:** Profil sadece sunucunun service role ile açtığı hesaplara (`app_metadata.invited = true`) verilir. Kayıt bir şekilde açık kalsa bile kendi kendine kayıt olan biri hiçbir veriyi göremez.
- **Rol yükseltme:** Bir tetikleyici, üyelerin kendi `role` ve `email` alanlarını değiştirmesini engeller. Üye ekleme, silme ve rol değiştirme `/api/members` üzerinden yapılır ve sunucuda admin kontrolünden geçer.
- **Service role key:** Sadece `src/lib/supabase/admin.ts` içinde kullanılır. Dosyanın başındaki `import "server-only"`, bu kodun tarayıcı paketine girmesini derleme hatasıyla engeller.
- **İlk kurulum:** `app_settings.setup_completed` bayrağı atomik olarak (`false → true`) çevrilir; eşzamanlı iki istekten sadece biri başarılı olur. Herhangi bir admin varsa kurulum kapalıdır.
- **Storage:** `models`, `images` ve `attachments` bucket'ları özeldir. Dosyalar kısa süreli imzalı URL ile sunulur. Editördeki görseller HTML'de `data-path` ile saklanır, sayfa açıldığında imzalı URL'leri yenilenir.
- **Akış:** `activity_log` sadece veritabanı tetikleyicileriyle yazılır, istemci buraya yazamaz. Oturumsuz yazımlar (seed, service role, SQL Editor) akışa hiç düşmez. Tek istisna: belge yükleme kaydı service role ile eklendiği için `/api/documents/finalize` yükleyenin id'siyle `log_document_activity` fonksiyonunu çağırır (bu fonksiyon sadece service role'e açıktır).
- **Belgelerim:** `documents` bucket'ı özeldir (üye okur; sadece kendi `{uid}/` klasörüne, izinli uzantıyla yazar; admin her yere yazar/siler). `member_documents` tablosunda başkasının belgesini değiştirme/silme `member_documents_guard` tetikleyicisinde 42501 ile reddedilir (HTTP 403); sahip değişikliği sadece admin; dosya alanları (yol, boyut, tür, hash) istemciden değişmez; dosya kaydını sadece sunucu doğrulamadan sonra ekler.
- **Üye Hareketleri:** `member_sessions`, `member_events`, `member_reads`, `member_daily_stats`, `member_active_slots` tablolarında tek politika `select ... using (is_admin())`; üye kendi kaydını da okuyamaz, istemcinin insert/update/delete yetkisi geri alınmıştır. Yazma sadece iki yoldan olur: (1) `/api/activity/*` ve indirme uçları kullanıcıyı oturum çerezinden doğrular ve sadece service role'e açık `act_*` fonksiyonlarını o kullanıcının id'siyle çağırır (gövdede gelen kullanıcı yok sayılır); (2) içerik tabloları üzerindeki `act_capture` tetikleyicisi kullanıcıyı `auth.uid()`'den alır. Oturum kapatma bildirimi oturumun sahibi ya da oturuma verilen gizli anahtarla (veritabanında SHA-256 özeti) doğrulanır. Heartbeat'e veritabanında oran sınırı vardır (aynı oturum 3 sn'den sık → 429), başarısız giriş kaydına IP başına 10 dk'da 20. Admin sayfaları sunucu `layout.tsx`'te rol kontrolüyle korunur (üye panele yönlendirilir) ve menüde sadece admine görünür. Tam IP sadece giriş anında tutulur, ekranda varsayılan maskelidir.
- **Görevler ve etiketler (009):** `team_tags`, `member_tags`, `task_assignees`, `notifications` tablolarına istemcinin doğrudan insert/update/delete yetkisi yoktur (deneme → HTTP 403); yazmalar `security definer` RPC'lerden geçer ve her biri yetkiyi kendisi kontrol eder: `task_save` (görev + atananlar tek işlemde; başkasını ekleme/çıkarma ve etiketle atama sadece admin ya da "Üyeler başkalarına görev atayabilir" açıkken; düzenleme admin veya oluşturan), `task_undo` (sadece kendi işlemi, 2 dk), `assignment_set_status` (sadece kendi satırı, admin herkesinki; aksi 42501 → 403), `tag_save` / `tag_set_archived` / `member_tag_set` (sadece admin), `notifications_mark_read` (sadece kendi bildirimleri). Okuma: tüm üyeler görevleri, atamaları ve etiketleri görür; bildirimleri sadece sahibi. `tasks` tablosunda `tasks_member_all` kaldırıldı: herkes okur ve görev ekleyebilir, güncelleme/silme admin veya oluşturan. Atananı olan görevin genel durumu elle değiştirilemez, atananların durumundan hesaplanır.
- **İçerik yetkisi:** `profiles.can_edit_content` sadece admin tarafından (`/api/members`) değiştirilebilir; Sistem Özeti'ne yazma RLS'te `can_edit_content()` ile korunur.

## Yayın (Vercel)

1. Depoyu Vercel'de **Import** edin ve üç ortam değişkenini ekleyin (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
   Tanıtım sayfası için ayrıca şunları doldurun (boş bırakılan satır sayfada hiç görünmez; `NEXT_PUBLIC_` değerleri derlemede gömülür, değiştirince **yeniden deploy** edin):
   - `NEXT_PUBLIC_CONTACT_EMAIL`: iletişim e-postası, örn. takımın resmi adresi
   - `NEXT_PUBLIC_INSTAGRAM_URL`: Instagram profil adresinin tamamı, örn. `https://instagram.com/kullaniciadi`
   - `NEXT_PUBLIC_SITE_URL`: sitenin yayın adresi (OG görseli ve canonical için tam adres üretir), örn. `https://alanadiniz.com`
2. **PDF notu:** `/api/pdf/[id]` yerelde Playwright'ın tam Chromium'unu kullanır. Vercel'in serverless ortamında bu Chromium yoktur, bu yüzden yayında PDF büyük ihtimalle "Chromium kurulu değil" hatası verir. Çözüm seçenekleri:
   - `npm i @sparticuz/chromium playwright-core` kurun ve route'ta Vercel'deyken şu şekilde başlatın:
     ```ts
     const chromium = (await import("@sparticuz/chromium")).default;
     const { chromium: pw } = await import("playwright-core");
     browser = await pw.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
     ```
     Fonksiyon boyutu ve süresi için Vercel planındaki sınırlara dikkat edin (`maxDuration = 60` ayarlı).
   - Ya da PDF'i yerelde üretin (bu proje yerelde tam çalışır), veya Browserless gibi uzak bir Chromium servisine bağlanın (`chromium.connect(wsUrl)`).
3. Supabase → Authentication → URL Configuration altına Vercel alan adını ekleyin.

## Varsayımlar

- **Üye Hareketleri:**
  - **Kaydedilenler:** giriş, çıkış (neden: çıkış yaptı / zaman aşımı / sekme kapandı / oturum süresi doldu), başarısız giriş (e-posta bir üyeyle eşleşirse o üye adına; eşleşmezse yazılan e-posta saklanmaz), sayfa görüntüleme (aynı sayfa 10 sn içinde tekrar sayılmaz), belge/taslak açma ve indirme, rapor bölümü görüntüleme, Sistem Özeti görüntüleme, quiz sonucu, ekipman/görev/rapor bölümü/TYF/taslak/belge oluşturma-düzenleme-silme-arşivleme, yorum, dosya yükleme ve link ekleme. Aynı hedefte 10 dk içindeki düzenlemeler tek satırda birleşir ("3 kez, son 14:35"). **Kaydedilmeyenler:** tuş vuruşu, fare konumu, pano, ekran görüntüsü, form içeriği, konum, okuma süresi.
  - **Aktif süre:** sekme görünürken her 30 sn'de bir sinyal gider; son 2 dk içinde etkileşim (tıklama, tuş, kaydırma, fare/dokunma) olduysa o 30 sn'lik dilim sayılır. Dilim (kullanıcı, zaman) başına tekil tutulduğu için birden fazla sekme/cihaz aynı süreyi iki kez sayamaz. Aynı tarayıcıdaki sekmeler tek oturumu paylaşır; farklı cihazlar ayrı oturumdur.
  - **Oturum kapanışı:** Çıkış düğmesi → "çıkış yaptı". Sekme kapanınca `sendBeacon` bildirimi gelir, oturum 60 sn bekletilir (yenileme ya da başka sekme sinyal verirse kapanmaz), sonra "sekme kapandı" (bitiş = bildirim anı). Hiç sinyal gelmezse son sinyalden 5 dk sonra "zaman aşımı" (bitiş = son sinyal). Oturum çerezi düşerse (JWT/yenileme anahtarı geçersiz) "oturum süresi doldu". Çevrimiçi = son 2 dk içinde sinyal.
  - **Kayıtlı oturumla dönüş:** Tarayıcı açık kalan bir oturumla geri gelinirse (giriş formu kullanılmadan) ilk sinyalde yeni bir site oturumu açılır, giriş olayı "kayıtlı oturumla döndü" notuyla yazılır. Supabase API'sine doğrudan (site dışından) giriş kayıt üretmez.
  - **Okuma:** Okuma ve indirme sunucuda kaydedilir; başlık ve sahip sunucuda, okuyanın kendi yetkisiyle okunur (göremediği şey kaydedilmez). Sahibin kendi açması "kendi" olarak olaya yazılır, okuma sayısına ve matrise girmez. Aynı kişi aynı hedefi 10 dk içinde tekrar açarsa sayı artmaz, son okuma zamanı güncellenir. Prefetch (`Purpose`/`Sec-Purpose`/`Next-Router-Prefetch`) ve HEAD istekleri sayılmaz; botlar giriş yapamadığı için kayıt üretemez. Belge indirme bağlantısı artık sunucuda (`/api/documents/[id]/download`) üretilir; link türü belgelerde "aç" okuma sayılır. Taslak PDF indirme de indirme olarak sayılır. Okuma sayfasındaki tarih filtresi okumanın son zamanına göredir (özet tablo okuma başına ilk/son zamanı ve sayıyı tutar).
  - **Özet ve süre gösterimi:** Özet tablo günlük özetlerden (`member_daily_stats`) üretilir, ham olaylar taranmaz. Gün ve saatler Europe/Istanbul. Süre: 0 → "—", 1 dk'dan az → "1 dk'dan az", "45 dk", "1 sa 20 dk", "2 sa" (dakika aşağı yuvarlanır). "Bu hafta" pazartesiden başlar. "En aktif saat" son 90 günün oturum başlangıçlarından (aktif süreyle ağırlıklı) hesaplanır.
  - **Saklama:** Ham olaylar ve bitmiş oturumlar varsayılan 180 gün saklanır (Ayarlar'dan 7–3650 gün), günlük özetler ve okuma özeti süresiz. Veritabanında `pg_cron` varsa 008 iki iş kurar: her dakika `act_close_stale()` (bayat oturumları kapatır) ve her gece 03:15'te `act_cleanup()`. `pg_cron` yoksa veya kurulamazsa: her heartbeat ve girişte bayat oturumlar kapatılır, admin Üye Hareketleri'ni her açtığında `act_admin_refresh()` günde en fazla bir kez temizlik yapar; Ayarlar'da elle çalıştırma düğmeleri de vardır. pg_cron'u sonradan açarsanız (Supabase → Database → Extensions → pg_cron) 008'i tekrar çalıştırmanız yeterli.
  - Giriş/çıkış olayları "Son değişiklikler" akışına (`activity_log`) yazılmaz; iki kayıt ayrıdır.

Proje tarifi Ekipmanlar bölümünün ortasında ("KTR bölüm 3.1") kesilmiş olarak geldi. Kalan kısım için aşağıdaki makul kararlar verildi:

- **KTR şablonu:** Resmî yapı (1 Temel Sistem Özeti 10, 2 Organizasyon Özeti 5, 3 Detaylı Tasarım Özeti 25, 4 ED Görevleri 20, 5 ET Görevleri 20, 6 Simülasyon ve Test 15, 7 Referanslar; + 5 puan Rapor Düzeni). Eski 12 bölümlük taslak `002_v2.sql` ile dönüştürüldü: eşleşen bölümler aynı satırla (sürüm geçmişi korunarak) yeni numaraya taşındı, eşleşmeyenlerin içeriği "Eski taslaktan taşınan not" başlığıyla hedef bölümün sonuna eklendi, sürümleri/görevleri/ekleri hedefe bağlandı. Dönüşüm öncesi kopya `report_sections_backup_v2` ve `report_section_versions_backup_v2` tablolarında (uygulamadan okunamaz). "Ne isteniyor?" metinleri 2026 şartnamesinden özetlendi. Tamamlanma oranı alt bölümlerden hesaplanır (başlıklar hariç).
- **Takvim:** Şartname Tablo 2'deki 2026 tarihleri seed edilir (Başvuru 10.03, TYF 24.03 17:00, TYF sonuç 10.04, KTR 30.04 17:00, KTR sonuç 13.07, Video 29.07 17:00 TSİ, Finalist 07.08, Yarışma "Ağustos–Eylül 2026", TEKNOFEST 30.09–04.10). teknofest.org sayfasındaki tarihler farklı görünse de istek üzerine şartname esas alındı. Her satırın bir **türü** var (Başvuru, TYF teslim … TEKNOFEST, Diğer); kartların teslim tarihi `tyf_due` / `ktr_due` / `video_due` türlerinden gelir, aynı türden birden fazla satır varsa en erken tarih kullanılır. Kesin tarihi olmayan satırlar serbest metin (ör. "Ağustos–Eylül 2026") ve sıralama için yaklaşık bir aralık (01.08–30.09) tutar.
- **Kart sırası:** TYF, KTR ve Video kartları teslim tarihine göre otomatik sıralanır; tarih eşit veya boşsa TYF → KTR → Video. "Geçti" rozeti ve "YYYY takvimi" etiketi teslim tarihinin yılından gelir.
- **Yeni yıla kaydırma:** `shift_deadlines(yıl)` tüm tarihleri (ve serbest metindeki yılı) ileri alır; önce takvimin tam kopyası `deadline_shift_backups` tablosuna yazılır. "Kaydırmayı geri al" en son kaydırmayı geri yükler; kaydırmadan sonra yapılan takvim düzenlemeleri de geri alınır (onay penceresinde yazıyor). Yıl farkı 1–10.
- **Video:** Kurallar ve puanlama bölümleri şartname 6.1.3'ten. Her sahne bir bölüme (Sistem Özeti %20 / Geliştirme Süreci ve Testleri %40 / Sistem Seviyesi Testler %40) bağlıdır; süre dağılımı yalnızca öneri olarak, ±10 puandan fazla sapınca sarıyla gösterilir. KYS gönderim durumu "Gönderilmedi / Gönderildi" + tarih.
- **Belgelerim:** Projede ayrı bir `/belgeler` sayfası ve "Ayarlar" sayfası yoktu; korunacak bir şey olmadığından Belgelerim yeni bir bölüm olarak eklendi, kota ayarı admin'e `/belgelerim` üzerindeki "Depolama ayarları" penceresinde verildi (değer var olan tek satırlık `app_settings` tablosunda, `doc_quota_bytes`, varsayılan 1 GB). Dosya başına sınır `NEXT_PUBLIC_DOC_MAX_MB` (varsayılan 50); bucket'ın `file_size_limit`'i de 50 MB'tır, sınırı büyütürseniz 007'deki değeri de büyütün (Supabase ücretsiz planda tek dosya üst sınırı 50 MB). Dosya tarayıcıdan doğrudan Storage'a yüklenir (Vercel fonksiyonlarının 4,5 MB gövde sınırı yüzünden sunucudan geçirilmez); yolu `/api/documents/prepare` üretir (`{sahip}/{uuid}-{temiz-ad}`), kayıt sadece `/api/documents/finalize` tarafından eklenir: dosyanın ilk 4 KB'ı depodan okunur, uzantı + gerçek içerik imzası (PDF `%PDF-`, Office ZIP/OLE, PNG/JPG/WEBP imzaları, metin dosyalarında NUL yok, ikili STL boyut tutarlılığı), depodaki içerik türü, gerçek boyut ve kota denetlenir; uymazsa dosya silinir. Yürütülebilir/betik uzantıları ve MZ/ELF/`#!` imzaları reddedilir; depo politikası da sadece izinli uzantılara yazmaya izin verir. RLS istemcinin dosya kaydı eklemesine izin vermez (sadece `link`). SVG depoya `text/plain` olarak yazılır ve sayfada sadece `<img>` içinde gösterilir (betik çalışmaz). ZIP açılmaz. glTF'nin harici dosyaya bağlı (`.bin`, doku) sürümleri önizlemede eksik görünebilir; GLB önerilir. Aynı içerik (SHA-256, tarayıcıda hesaplanır) tekrar yüklenirse uyarılır, engellenmez. İndirme bağlantıları 2 dk, önizleme bağlantıları 5 dk geçerli imzalı URL'dir. Üye kendi belgesini arşivleyebilir ve silebilir (kural: düzenleme/silme sahibi ve admin); kalıcı silme dosyayı da kaldırır (`/api/documents/[id]`). Aktivite: "X bir belge yükledi: [başlık]", aynı kişinin 2 dk içindeki yüklemeleri "X N belge yükledi" olarak tek satır; link eklemek de yükleme sayılır. Yükleme yarıda kesilir ve doğrulama hiç çağrılmazsa depoda sahipsiz dosya kalabilir (kotaya sayılmaz).
- **Rapor Taslakları:** Yetkiler veritabanında: `report_drafts_guard` tetikleyicisi yetkisiz UPDATE/DELETE'i 42501 ile reddeder (PostgREST bunu HTTP 403 yapar; sadece RLS olsaydı istek sessizce 0 satır dönerdi). Sahibi olmayan üye düzenleyemez, sahipliği değiştiremez; "İncelendi" durumunu ve kalıcı silmeyi sadece admin yapar (sahip arşivler). Üye silinince taslakları kalır (`owner_id` boşalır, "Silinmiş üye" görünür), admin düzenler veya başka üyeye devreder. Eşzamanlı düzenleme `version` sütunu ile iyimser kilitlenir: kayıt `version = okunan` koşuluyla yapılır, 0 satır dönerse çakışma penceresi açılır, yerel metin kaybolmaz. Sürümler her içerik/başlık değişiminde yazılır; aynı kişinin 5 dk içindeki küçük (<400 karakter fark) düzenlemeleri son sürümle birleşir, taslak başına son 50 sürüm saklanır; geri yüklemeden önce mevcut hâl "Geri yükleme öncesi" notuyla saklanır. Aktivite: oluşturma, güncelleme, admin düzenlemesi ve yorum; aynı kişi + aynı taslak + aynı tür 2 dk içinde tek satırda birleşir; sistem/servis yazmaları aktivite üretmez; satırlar bağlantı değildir. Banner ekleri Türkçe ünlü uyumuna takılmasın diye "Bu taslak [Ad] adlı üyeye ait" biçiminde yazıldı. Taslak görselleri `images/taslak/<yükleyenin id>/` altında: herkes okur, üye sadece kendi klasörüne, admin her yere yazar. "Kim açık" etiketi Supabase Realtime presence ile (bağlantı yoksa görünmez). "KTR bölümüne aktar" önce hedef bölümün içeriğini `report_section_versions`'a yedekler (`edited_by` boş, böylece 10 dk birleştirme kuralı yedeği ezmez). Hedef rapor seçilince o raporun şablonu editöre yüklenir: KTR bölüm başlıkları ve "Ne isteniyor?" rehberi (veritabanındaki güncel bölümler), TYF'nin 23 sorusu (seçenekler, karakter limitleri), video için şartname bölümleri ve sahne tablosu; "Bağlı bölüm" listesinden tek bölüm/soru seçilirse sadece o parça yüklenir. Editör boşsa doğrudan yüklenir, metin varsa "Sona ekle / Metnin yerine koy / Yükleme" diye sorulur; "Genel" metne dokunmaz. Aynı kişinin oluşturduktan sonraki 2 dk içindeki düzenlemeleri "oluşturdu" satırına katılır ve satırdaki başlık güncellenir. Taslak PDF'i açık zeminli ve sadedir (başlık, sahip, hedef, sürüm). SQL'i bu ortamdan çalıştıramadığım için (`.env.local`'de veritabanı bağlantısı yok) `RUN_v2_hepsi.sql`'i SQL Editor'de siz çalıştırırsınız; tablolar yokken sayfa bir uyarı gösterir.
- **TYF:** Sorular "EH 2026 TYF Örnek Şablonu"ndan birebir alındı; tek kaynak `src/content/tyf-2026.json`, SQL seed'i `node scripts/gen-tyf-seed.mjs` ile üretilir (`005_tyf_template.sql` ve `RUN_v2_hepsi.sql` yeniden yazılır). Sorular `tyf_questions` tablosunda (üyeler okur, sadece admin yazar; RLS), cevaplar `tyf_answers.values` (alan anahtarı → değer, jsonb) ve `ready` sütununda. Seed tekrar çalıştırılabilir: var olan soruyu ezmez (admin düzenlemesi korunur), cevap silmez; eski düz metin cevaplar sorunun ana metin alanına, ana metin alanı olmayan sorularda "Eski taslaktan taşınan cevap" notuna taşınır. Eski `question`/`char_limit`/`suggest_kind` sütunları silinmedi, kullanılmıyor.
  - Durum: alan boşsa **Boş**, en az bir KYS alanı doluysa **Taslak**, kullanıcı "Hazır olarak işaretle" derse **Hazır**. Sayfa başı ve Raporlar kartı "N/23 soru hazır" sayar.
  - Limit aşımı kaydı engellemez; sayaç kırmızı olur, Kopyala uyarı verir. Sayısal alanlar virgül ve nokta kabul eder, metin olarak saklanır (KYS'ye yazıldığı gibi gider).
  - "Ekip içi not" alanları (Soru 7/16) ve görseller KYS metnine kopyalanmaz; görsel yerine "[Görsel: dosya — KYS'ye ayrıca yükleyin]" yazılır. Görseller özel `images` bucket'ında `tyf/<soru>/` altında, imzalı URL ile gösterilir.
  - "Ekipmanlardan öner" yalnızca ekipman teknik değerlerinden yazar, veri yoksa "Henüz ekipman verisi yok" der. Metin alanı olan sorularda taslak cevaba eklenir (Soru 17: karıştırma gücü alanına; Soru 7/16: ekip içi nota); Soru 3 ve 8'de (onay kutusu / sayı) öneri kutuda gösterilir, alanlar elle doldurulur.
  - Admin "Şablonu düzenle" ile soru/yardım metni, ana alan limiti, uyarı notu ve (ileri düzey) alan tanımlarını JSON olarak değiştirebilir; yeni yıl şablonu için.
- **Video dosya formatı/boyutu:** Şartnamede yok; sayfada "şartnameden doğrula" notu var. Başlangıç sahne süreleri öneridir.
- **Sistem Özeti:** Başlangıç içeriği `src/content/system-content.json` (veritabanına `003_system_content_seed.sql` ile yüklenir, ardından sitede düzenlenir). Sayı ve fiyat uydurulmadı; teknik ifadeler şartnamede geçenlerle sınırlı.
- **Teknik değerler:** Eski sabit sütunlar (`freq_min_mhz`, `output_power_w` …) silinmedi; `002_v2.sql` dolu olanları `equipment_specs` satırlarına çevirdi (doğrulama sorgusu dahil). Kod artık sadece `equipment_specs` kullanır. Standart anahtarlar: Boyut, Ağırlık, Güç çekimi, Besleme, Çıkış gücü, Frekans aralığı (ve Frekans min/maks), Anlık bant genişliği, Kanal sayısı, Anten kazancı. "Ortak/Mekanik/Güç…" kategorileri SwaP'ta ED/ET toplamlarına katılmaz, ayrı listelenir.
- **Sayfa tahmini:** A4, 11 pt, tek sütun varsayımıyla sayfa başına 450 kelime; görsel başına 0,35, tablo satırı başına 0,035 ve kod satırı başına 0,02 sayfa eklenir (`src/lib/pages.ts`). Kesin sayı için "PDF yap" düğmesi gerçek sayfa sayısını pdf-lib ile ölçer. Bu sayıya **kapak sayfası dahildir**; kapaksız ölçmek için `?cover=0` kullanılabilir.
- **PDF biçimi:** Times New Roman, A4, 2 cm kenar boşluğu. Üst bilgi ortada "ELEKTRONİK HARP YARIŞMASI 2026"; alt bilgide solda takım adı (ARGUN EH), sağda sayfa numarası. Kapakta üstte küçük logo (koyu kutu içinde şeffaf PNG) ve takım adı yer alır. Logo seçeneği KTR editöründe "Ayarlar" → "Kapak sayfasında takım logosu" ile açılıp kapanır; varsayılan açık. Veritabanı değişmesin diye bu tercih tarayıcıda (localStorage) saklanır ve PDF isteğine `?logo=0` olarak gider. PDF uygulama temasından bağımsızdır, açık zeminde kalır; logo sayfa sayısını değiştirmez.
- **Görevler:** Genel durum Açık / Devam ediyor / Tamamlandı (eski değerler korunarak); öncelik Düşük / Normal / Yüksek. Görev bir ekipmana ve/veya rapor bölümüne bağlanabilir.
- **Görev atama (009):**
  - Her atananın kendi durumu vardır: Yapılacak / Devam ediyor / Bitti. Genel durum bundan hesaplanır: "herkes" modunda hepsi Bitti → Tamamlandı, "biri" modunda biri Bitti → Tamamlandı; en az biri başlamışsa Devam ediyor, değilse Açık. Atananı olmayan görev "Atanmadı" görünür ve durumu elle seçilir; son atanan çıkarılırsa son hesaplanan durum kalır.
  - Etiketle atama anlık görüntüdür: atama anında etiketi olanlar eklenir, etiketin adı atamaya yazılır (`assigned_via_tag_name`). Etiket sonradan yeniden adlandırılsa veya arşivlense de görevde eski adı görünür; arşivli etiket "(arşiv)" ile gösterilir. Bir kişi iki etiketle eklenirse ilk etiket kaydedilir.
  - Etiketler silinmez, arşivlenir. Renk sabit hex değil tema belirtecidir (`neutral, accent, ember, ed, et, ok, warn, info`); ad her zaman yazılıdır.
  - Varsayılan kural: üye kendine görev oluşturur ve kendi atamasının durumunu değiştirir; başkasına atayamaz. Admin ayarı açılırsa üyeler (etiketle de) atayabilir ama etiket yönetemez ve sadece kendi oluşturdukları görevleri düzenler. Önceden her üye her görevi düzenleyebiliyordu; şartname gereği artık düzenleme/silme admin veya oluşturana açık.
  - 6 veya daha fazla kişi ekleniyorsa (yeni eklenen varsa) kaydetmeden önce isimli onay istenir. "Geri al" 30 sn görünür; sunucu 2 dk içinde, sadece işlemi yapan kişi için kabul eder. Yeni görevi tamamen siler (akış satırıyla birlikte); düzenlemede sadece o işlemde eklenen atamaları ve bildirimlerini geri çeker, çıkarılanları geri getirmez.
  - Kendine atamada bildirim ve "N kişiye görev atadı" satırı oluşmaz. Eski görevlerin tek sorumlusu 009 ile bir kez `task_assignees`'e taşındı (Tamamlandı → Bitti, Devam ediyor → Devam ediyor, diğerleri Yapılacak); `tasks.assignee_id` silinmedi ama kodda kullanılmıyor.
- **Bildirimler:** Sadece uygulama içi (zil, okunmamış sayısı, gerçek zamanlı); e-posta yok. Görev atanınca "[Ad] sana görev atadı: [başlık] ([Etiket] etiketiyle)". Bitiş tarihi bugün/yarın olan bitmemiş atamalar için "yaklaşıyor", geçmiş olanlar için "gecikti" bildirimi kişi ve görev başına bir kez. pg_cron varsa her sabah 09:00 (İstanbul) üretilir (`argun-task-due`); yoksa uygulama açılışında üretilir (sunucu saatte en çok bir kez tarar). Bildirime tıklayınca `/gorevler?gorev=ID` açılır.
- **Görev akışı:** Panel akışında görev satırları metindir, bağlantı yoktur: "X görev oluşturdu", "Admin 4 kişiye görev atadı: başlık (Yazılım)", "X görevi tamamladı". Aynı kişi + aynı görev + aynı eylem 2 dk içinde tek satır. Durum eşitlemesi, seed ve SQL Editor işlemleri akışa yazmaz. Üye Hareketleri'ne `gorev_olusturuldu`, `gorev_atandi` (kişi sayısı, etiket), `gorev_durumu_degisti`, `gorev_tamamlandi` kaydedilir (008'in genel görev yakalayıcısı 009'da kaldırıldı).
- **Eşzamanlı düzenleme:** Aynı bölümü iki kişi aynı anda düzenlerse son kaydeden kazanır. Diğer kişiye "X bu bölümü değiştirdi, güncel hali yükle" uyarısı çıkar. Gerçek zamanlı ortak yazım (CRDT) eklenmedi.
- **Sürüm geçmişi ve akış:** Aynı kişinin aynı kayıttaki 2 dakika içindeki düzenlemeleri tek akış satırında birleşir (teknik değer değişiklikleri "eski → yeni" listesiyle). Sürüm geçmişi 10 dakikalık pencereyle birleşir.
- **3D modeller:** GLB önerilir. GLTF dosyası dış `.bin` veya doku dosyalarına bağlıysa özel bucket'ta imzalı URL ile açılamaz; tek dosya (gömülü) GLTF veya GLB kullanın. Kart listesinde WebGL bağlamı sadece kart ekrandayken açılır (tarayıcıların bağlam sınırı için).
- **Fiyat:** Opsiyonel; para birimi TRY / USD / EUR.
- **Çıkış gücü:** Kullanıcının girdiği birim (W veya dBm) saklanır; diğeri gri etiketle hesaplanıp gösterilir (dBm = 10·log10(W·1000)).
- **"Ekipman karar tablosu":** Durumu "Araştırılıyor" dışında olan ekipmanların karar kayıtlarından KTR 3.1 için bir tablo üretip editöre ekler.
- **Üye silme:** Supabase Auth hesabı tamamen silinir. Üyenin yazdığı içerik kalır; "Silinmiş üye" olarak görünür.
- **Next.js 16:** `cacheComponents` kapalıdır. Uygulama oturuma bağlı olduğu için sayfalar istemcide çizilir ve veriyi doğrudan Supabase'den (RLS ile) çeker. Sunucu kodu sadece yetki gerektiren işlerde kullanılır: üye yönetimi, kurulum ve PDF.
- **Dosya boyutları:** Model 100 MB, görsel 20 MB, ek 50 MB (bucket ayarı).
- **Tema ve logo:**
  - Logo varyantları `node scripts/gen-logo.mjs` ile `public/argun-eh-logo.jpeg`'den üretilir; orijinal dosya korunur.
  - Şeffaflaştırmada alfa = en parlak kanal, renk = rgb/alfa kullanıldı. Logo siyah zemin üzerine konunca orijinalle birebir aynı görünür ve kenarda halo kalmaz. Logonun kenar rengi tam siyah (#000); uygulama zemini istenen #070707'de bırakıldı (fark gözle ayırt edilmez).
  - Şeffaf logo açık zeminde soluk görünür; bu yüzden açık zeminde (PDF) koyu kutu içinde kullanılır.
  - Favicon/apple-touch ikonu için logonun tamamı küçük boyutta okunmadığından anten çanağı ve sinyal dalgaları kırpıldı. Yazısız rozet, çerçevenin üst yayı ile anteni içerir.
  - Tek renk kaynağı `src/app/globals.css` içindeki `@theme` bloğudur (Tailwind sınıfları: `bg-canvas`, `bg-surface`, `text-ink`, `text-accent`, `ring-ok` …). 3D sahne renkleri de çalışma anında bu değişkenlerden okunur (`src/lib/theme.ts`).
  - Fontlar: başlıklar Chakra Petch, gövde Inter, kod Geist Mono.
  - `--text-faint` (#6B665D) koyu zeminde AA kontrastı vermediği için metinde kullanılmadı; soluk metinler `--text-muted` (#9A9488) ile yazılır.
  - Ekipman durumunda "Geldi" eskiden mordu; palette mor olmadığından turuncu yapıldı ("Karar verildi" bilgi mavisi, "Sipariş edildi" uyarı sarısı). Rozetlerde durum yazısı her zaman görünür.
  - ED kehribar (#FFB347), ET sıcak kırmızı-turuncu (#FF5A1F). Ayrım renge bağlı kalmasın diye her yerde yazılı "ED"/"ET" rozeti var (`src/components/SideBadge.tsx`); diğer kategoriler nötr.
  - Projede ayrı bir "Ayarlar" sayfası yok; PDF logo seçeneği KTR editöründeki mevcut "Rapor ayarları" penceresine kondu.
  - `manifest.webmanifest`, giriş yapmamış kullanıcıya da açıktır (proxy dışında). Logo ve ikon görselleri zaten önceden de giriş gerektirmiyordu.

## Geliştirme

```powershell
npm run dev
```
```powershell
npx tsc --noEmit
```
```powershell
node scripts/backup.mjs etiket
```
```powershell
node scripts/e2e-check.mjs
```
```powershell
node scripts/e2e-raporlar.mjs
```
`e2e-raporlar.mjs --mock` takvim/TYF/video isteklerini bellekte taklit eder; SQL çalıştırılmadan arayüzü sınamak için. `e2e-tyf.mjs` (veya `--mock`) TYF sayfasını sınar: 23 tam metin, limitler, koşullu alanlar, sayaç, kopyalama, yenileme sonrası kalıcılık, admin şablon düzenleme. `e2e-theme.mjs` logo yerleşimini, 5 genişlikte yatay taşmayı, axe (WCAG 2 A/AA) taramasını ve KTR PDF kapağını sınar; masaüstü ve 390 px ekran görüntülerini `test-screenshots/` klasörüne kaydeder (git dışı). `e2e-documents.mjs` (007 çalıştırıldıktan sonra) iki geçici üye ve geçici admin ile Belgelerim'i sınar: PDF/çoklu yükleme, ekip görünümü, PDF önizleme ve indirme, doğrudan API ile UPDATE/DELETE'in 403 ile reddi, girişsiz erişim, yasaklı ve sahte uzantılı dosyalar, boyut ve kota sınırı, admin düzenleme/silme, link, mobil; sonunda her şeyi siler ve kotayı eski değerine döndürür. `e2e-activity.mjs` (008 çalıştırıldıktan sonra, ~7 dk) geçici üyelerle Üye Hareketleri'ni sınar: 3 dk gerçek etkileşim + çıkış ve admin özetinde son giriş/çıkış/"3 dk", başarısız giriş, iki sekmede sürenin ikiye katlanmaması, düşük eşiklerle boşta sekme, sessiz kapanışta "zaman aşımı", normal kapanışta "sekme kapandı", okuma/indirme/tekrar açma/kendi açma ve matris, üyenin tabloları doğrudan okuyamaması ve başkası adına yazamaması, admin sayfalarının üyeye kapalı olması, 5 genişlikte taşma ve 44 px dokunma hedefi, filtreyi yansıtan CSV; sonunda kullanıcıları ve tüm kayıtlarını siler, ayarları geri koyar. `e2e-drafts.mjs` (006 çalıştırıldıktan sonra) iki geçici üye ve geçici admin ile taslakları sınar: oluşturma, salt okunur görünüm, doğrudan API UPDATE/DELETE'in 403 ile reddi, gerçek zamanlı yorum, admin düzenlemesi ve aktivitesi, sürüm geri yükleme, çakışma penceresi, mobil liste/editör, "KTR bölümüne aktar" görünürlüğü; sonunda kullanıcıları, taslakları, aktiviteyi ve görselleri siler.
`e2e-tasks.mjs` (009 çalıştırıldıktan sonra, ~4 dk) geçici admin, 6 geçici üye ve "E2E …" adlı geçici etiketlerle görev atamayı sınar: Üyeler'de etiket verme, filtre ve sayaç; etiket rozetine tek tık, özet, birleşim, çift kayıt yok; gerçek zamanlı bildirim ve bildirimden göreve gitme; "Bana atananlar"; 6+ kişide onay ve "Geri al"; herkes/biri tamamlanma; çıkar/ekle sonrası yeniden hesap; doğrudan API ile 403'ler ve ayar açıkken izin; etiket anlık görüntüsü; hızlı görev ve Üyeler kısayolu; arşivlenen etiket; eski sorumluların taşınması; akışta link olmaması; 5 genişlikte taşma, 44 px hedef ve mobil tam ekran seçici. Gerçek üyelere görev/bildirim gitmez; sonunda her şeyi siler.
```powershell
node scripts/e2e-tasks.mjs
```
```powershell
npx eslint src
```
```powershell
npm run build
```

## Varsayımlar (tanıtım sayfası)

- Panelin eski adresi `/` artık tanıtım sayfası; panel `/panel`'de. Diğer iç adresler (`/ekipmanlar`, `/raporlar`, `/gorevler` …) değişmedi ve giriş korumalı.
- `/kurulum` ve `/api/setup` açık bırakıldı: ilk admin oluştuktan sonra kendini kapatan mevcut tek seferlik kurulum akışı bozulmasın diye.
- Giriş yapmış biri `/giris`'e girerse eskisi gibi giriş formunu görür (otomatik panele atılmaz); `/admin` her zaman doğru yere yönlendirir.
- Yol haritasında "Hazırlık" tamamlandı, **"Yazılım geliştirme" şu anki aşama** kabul edildi. Değiştirmek için `src/app/page.tsx` içindeki `ROADMAP` dizisinde `state` değerlerini düzenleyin.
- Yol haritası masaüstünde yatay, dar ekranda (md altı) okunabilirlik için dikey çizilir.
- Takım büyüklüğü "10 kişilik bir çalışma grubuyuz" olarak, "Nasıl çalışıyoruz" bölümünün altında tek satır yazıldı.
- İletişim bilgileri sadece `.env.local` / Vercel ortam değişkenlerinden okunur (`NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_INSTAGRAM_URL`). Boş olan satır gösterilmez; ikisi de boşsa bölümde yalnızca davet cümlesi kalır. Sahte bilgi yok, telefon alanı yok.
- Sayfa bölümleri: Hero → Elektronik harp nedir → Sistem nasıl çalışır (iki akış şeması, marka/model adı yok) → Nasıl çalışıyoruz → Şu ana kadar → Yol haritası → Takım yapısı (5 birim, isim ve kişi sayısı yok) → Çalışma platformumuz (ekran görüntüsü yerine içi boş, ikonlu şema) → Güvenli ve sorumlu çalışma → İletişim. "Destek ihtiyaçlarımız" bölümü kaldırıldı.
- Akış şemaları ve platform şeması `src/components/landing/` altında; sunucuda çizilir, istemciye JS göndermez.
- Tanıtım sayfası testi: `node scripts/e2e-landing.mjs [http://localhost:3000]` (geçici bir üye açar, `/admin` yönlendirmesini oturumlu ve oturumsuz dener, sonra üyeyi siler).
- Open Graph görseli olarak mevcut `public/og-image.png` (logo) kullanıldı. Kök layout'taki `noindex` iç sayfalar için korunur; sadece `/` dizine açık (`robots.txt` `/api/`, `/panel`, `/admin`'i dışlar).
- PWA manifest'inin `start_url`'i `/panel` yapıldı (ana ekrana eklenen uygulama doğrudan çalışma alanını açar).
- `scripts/e2e-*.mjs` testlerindeki panel adresi `/panel` olarak güncellendi.

