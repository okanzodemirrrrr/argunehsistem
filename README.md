# ARGUN EH: Takım iç çalışma sitesi

TEKNOFEST 2026 Elektronik Harp yarışması takımı ARGUN EH için özel çalışma alanı. Ekipmanlar, rapor (KTR) yazımı, görevler ve değişiklik akışı tek yerde toplanır. Arayüz Türkçedir. Giriş yapmamış kimse hiçbir sayfayı veya dosyayı göremez.

**Yığın:** Next.js 16 (App Router) · TypeScript · Tailwind 4 · Supabase (Auth, Postgres + RLS, Realtime, Storage) · Tiptap 3 · @react-three/fiber + drei · Playwright + pdf-lib

---

## Kurulum (yerel)

1. Bağımlılıklar ve Chromium (PDF için):
   ```powershell
   npm install
   npx playwright install chromium
   ```
2. `.env.example` dosyasını `.env.local` olarak kopyalayıp üç değeri doldurun (Supabase → Project Settings → API).
3. Supabase **SQL Editor**'de sırasıyla çalıştırın (hepsi tekrar çalıştırılabilir):
   1. `supabase/schema.sql`
   2. `supabase/RUN_v2_hepsi.sql` (= `migrations/002_v2.sql` + `migrations/003_system_content_seed.sql`)

   `schema.sql`'i migration'lardan sonra tekrar çalıştırırsanız ardından `RUN_v2_hepsi.sql`'i de yeniden çalıştırın (tetikleyicilerin yeni hali onda).
   `migrations/004_deprecated_drop_equipment_columns.sql` eski sabit teknik sütunları siler; **çalıştırmayın**, uygulama artık o sütunları kullanmıyor, ileride temizlik için duruyor.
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
| `/` | Özet kartları (ekipman durumları, rapor tamamlanma, tahmini sayfa / 25, açık görevler) ve gerçek zamanlı değişiklik akışı |
| `/sistem-ozeti` | Tıklanabilir blok şema (ED turkuaz, ET turuncu), 9 görev kartı, sözlük, "30 saniyede anlat", güvenli test kuralları, mini quiz. Admin ve "içerik yetkisi" verilen üyeler düzenler |
| `/ekipmanlar` | Kart / tablo görünümü, arama (anahtar ve değerlerde de), filtreler, "Anahtar = X" filtresi ve sayısal sıralama, dinamik sütunlu CSV |
| `/ekipmanlar/[id]` | Dinamik teknik değerler (anahtar–değer–birim), hazır ürün riski uyarısı, 3D model önizleme, karar kaydı (KTR 3.1), ekler, görevler, geçmiş |
| `/swap` | ED ve ET için ayrı toplam ağırlık ve güç çekimi (× adet), eksik veri listesi, boyut listesi |
| `/raporlar` | KTR / TYF / Video kartları (durum, %, son düzenleyen, teslim) ve düzenlenebilir takvim (kalan gün sayacı) |
| `/raporlar/[id]` | KTR editörü: resmî şablon bölümleri, puan rozetleri, "Ne isteniyor?" kutuları, otomatik kayıt, sürüm geçmişi, sayfa tahmini, PDF |
| `/raporlar/tyf` (`/tyf`) | 23 soruluk TYF hazırlık alanı: karakter sayacı/sınırı, Kopyala, "Ekipmanlardan öner" |
| `/raporlar/video` | Sistem Tanımlama Videosu: amaç, teslim bilgileri, sahne tablosu (toplam süre / 15 dk), çekim kontrol listesi |
| `/gorevler` | Durum sütunları, ekipman ve rapor bölümüne bağlama, son tarih |
| `/uyeler` | Üye listesi; ekleme, silme ve rol değiştirme sadece admin |
| `/profil` | Ad ve şifre değiştirme |

## Güvenlik modeli

- **Proxy** (`src/proxy.ts`): oturumu olmayan her isteği `/giris`'e yönlendirir; API isteklerine 401 döner. Açık olan sayfalar sadece `/giris`, `/kurulum` ve `/api/setup`.
- **RLS:** Tüm tablolarda açık. Veriye sadece `profiles` tablosunda kaydı olan, giriş yapmış kullanıcılar erişir (`is_member()`). `anon` rolünün tablo yetkileri kaldırıldı.
- **Profil oluşturma:** Profil sadece sunucunun service role ile açtığı hesaplara (`app_metadata.invited = true`) verilir. Kayıt bir şekilde açık kalsa bile kendi kendine kayıt olan biri hiçbir veriyi göremez.
- **Rol yükseltme:** Bir tetikleyici, üyelerin kendi `role` ve `email` alanlarını değiştirmesini engeller. Üye ekleme, silme ve rol değiştirme `/api/members` üzerinden yapılır ve sunucuda admin kontrolünden geçer.
- **Service role key:** Sadece `src/lib/supabase/admin.ts` içinde kullanılır. Dosyanın başındaki `import "server-only"`, bu kodun tarayıcı paketine girmesini derleme hatasıyla engeller.
- **İlk kurulum:** `app_settings.setup_completed` bayrağı atomik olarak (`false → true`) çevrilir; eşzamanlı iki istekten sadece biri başarılı olur. Herhangi bir admin varsa kurulum kapalıdır.
- **Storage:** `models`, `images` ve `attachments` bucket'ları özeldir. Dosyalar kısa süreli imzalı URL ile sunulur. Editördeki görseller HTML'de `data-path` ile saklanır, sayfa açıldığında imzalı URL'leri yenilenir.
- **Akış:** `activity_log` sadece veritabanı tetikleyicileriyle yazılır, istemci buraya yazamaz. Oturumsuz yazımlar (seed, service role, SQL Editor) akışa hiç düşmez.
- **İçerik yetkisi:** `profiles.can_edit_content` sadece admin tarafından (`/api/members`) değiştirilebilir; Sistem Özeti'ne yazma RLS'te `can_edit_content()` ile korunur.

## Yayın (Vercel)

1. Depoyu Vercel'de **Import** edin ve üç ortam değişkenini ekleyin (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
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

Proje tarifi Ekipmanlar bölümünün ortasında ("KTR bölüm 3.1") kesilmiş olarak geldi. Kalan kısım için aşağıdaki makul kararlar verildi:

- **KTR şablonu:** Resmî yapı (1 Temel Sistem Özeti 10, 2 Organizasyon Özeti 5, 3 Detaylı Tasarım Özeti 25, 4 ED Görevleri 20, 5 ET Görevleri 20, 6 Simülasyon ve Test 15, 7 Referanslar; + 5 puan Rapor Düzeni). Eski 12 bölümlük taslak `002_v2.sql` ile dönüştürüldü: eşleşen bölümler aynı satırla (sürüm geçmişi korunarak) yeni numaraya taşındı, eşleşmeyenlerin içeriği "Eski taslaktan taşınan not" başlığıyla hedef bölümün sonuna eklendi, sürümleri/görevleri/ekleri hedefe bağlandı. Dönüşüm öncesi kopya `report_sections_backup_v2` ve `report_section_versions_backup_v2` tablolarında (uygulamadan okunamaz). "Ne isteniyor?" metinleri 2026 şartnamesinden özetlendi. Tamamlanma oranı alt bölümlerden hesaplanır (başlıklar hariç).
- **Takvim:** Şartname Tablo 2'deki 2026 tarihleri seed edilir (Başvuru 10.03, TYF 24.03 17:00, TYF sonuç 10.04, KTR 30.04 17:00, KTR sonuç 13.07, Video 29.07 17:00 TSİ, Finalist 07.08, Yarışma "Ağustos–Eylül 2026", TEKNOFEST 30.09–04.10). teknofest.org sayfasındaki tarihler farklı görünse de istek üzerine şartname esas alındı. Her satırın bir **türü** var (Başvuru, TYF teslim … TEKNOFEST, Diğer); kartların teslim tarihi `tyf_due` / `ktr_due` / `video_due` türlerinden gelir, aynı türden birden fazla satır varsa en erken tarih kullanılır. Kesin tarihi olmayan satırlar serbest metin (ör. "Ağustos–Eylül 2026") ve sıralama için yaklaşık bir aralık (01.08–30.09) tutar.
- **Kart sırası:** TYF, KTR ve Video kartları teslim tarihine göre otomatik sıralanır; tarih eşit veya boşsa TYF → KTR → Video. "Geçti" rozeti ve "YYYY takvimi" etiketi teslim tarihinin yılından gelir.
- **Yeni yıla kaydırma:** `shift_deadlines(yıl)` tüm tarihleri (ve serbest metindeki yılı) ileri alır; önce takvimin tam kopyası `deadline_shift_backups` tablosuna yazılır. "Kaydırmayı geri al" en son kaydırmayı geri yükler; kaydırmadan sonra yapılan takvim düzenlemeleri de geri alınır (onay penceresinde yazıyor). Yıl farkı 1–10.
- **Video:** Kurallar ve puanlama bölümleri şartname 6.1.3'ten. Her sahne bir bölüme (Sistem Özeti %20 / Geliştirme Süreci ve Testleri %40 / Sistem Seviyesi Testler %40) bağlıdır; süre dağılımı yalnızca öneri olarak, ±10 puandan fazla sapınca sarıyla gösterilir. KYS gönderim durumu "Gönderilmedi / Gönderildi" + tarih.
- **TYF:** Projede daha önce bir `/tyf` sayfası yoktu; sıfırdan yazıldı. Şartnamede TYF soruları ve karakter sınırları yazmıyor, bu yüzden soru uydurulmadı: 23 boş soru yuvası var, soru metni ve sınırı her sorunun ayarından resmî şablona göre girilir. Her soruya bir "Ekipmanlardan öner" türü (toplam güç, kanal sayısı, çalışma bandı, bant başına güç + dBi, SwaP) atanabilir.
- **Video dosya formatı/boyutu:** Şartnamede yok; sayfada "şartnameden doğrula" notu var. Başlangıç sahne süreleri öneridir.
- **Sistem Özeti:** Başlangıç içeriği `src/content/system-content.json` (veritabanına `003_system_content_seed.sql` ile yüklenir, ardından sitede düzenlenir). Sayı ve fiyat uydurulmadı; teknik ifadeler şartnamede geçenlerle sınırlı.
- **Teknik değerler:** Eski sabit sütunlar (`freq_min_mhz`, `output_power_w` …) silinmedi; `002_v2.sql` dolu olanları `equipment_specs` satırlarına çevirdi (doğrulama sorgusu dahil). Kod artık sadece `equipment_specs` kullanır. Standart anahtarlar: Boyut, Ağırlık, Güç çekimi, Besleme, Çıkış gücü, Frekans aralığı (ve Frekans min/maks), Anlık bant genişliği, Kanal sayısı, Anten kazancı. "Ortak/Mekanik/Güç…" kategorileri SwaP'ta ED/ET toplamlarına katılmaz, ayrı listelenir.
- **Sayfa tahmini:** A4, 11 pt, tek sütun varsayımıyla sayfa başına 450 kelime; görsel başına 0,35, tablo satırı başına 0,035 ve kod satırı başına 0,02 sayfa eklenir (`src/lib/pages.ts`). Kesin sayı için "PDF yap" düğmesi gerçek sayfa sayısını pdf-lib ile ölçer. Bu sayıya **kapak sayfası dahildir**; kapaksız ölçmek için `?cover=0` kullanılabilir.
- **PDF biçimi:** Times New Roman, A4, 2 cm kenar boşluğu, sağ üstte "ARGUN EH · KTR", altta sayfa numarası. Resmî TEKNOFEST şablonu verilmediği için bu sade bir varsayımdır.
- **Görevler:** Açık / Devam ediyor / Tamamlandı; öncelik Düşük / Normal / Yüksek. Görev bir ekipmana ve/veya rapor bölümüne bağlanabilir.
- **Eşzamanlı düzenleme:** Aynı bölümü iki kişi aynı anda düzenlerse son kaydeden kazanır. Diğer kişiye "X bu bölümü değiştirdi, güncel hali yükle" uyarısı çıkar. Gerçek zamanlı ortak yazım (CRDT) eklenmedi.
- **Sürüm geçmişi ve akış:** Aynı kişinin aynı kayıttaki 2 dakika içindeki düzenlemeleri tek akış satırında birleşir (teknik değer değişiklikleri "eski → yeni" listesiyle). Sürüm geçmişi 10 dakikalık pencereyle birleşir.
- **3D modeller:** GLB önerilir. GLTF dosyası dış `.bin` veya doku dosyalarına bağlıysa özel bucket'ta imzalı URL ile açılamaz; tek dosya (gömülü) GLTF veya GLB kullanın. Kart listesinde WebGL bağlamı sadece kart ekrandayken açılır (tarayıcıların bağlam sınırı için).
- **Fiyat:** Opsiyonel; para birimi TRY / USD / EUR.
- **Çıkış gücü:** Kullanıcının girdiği birim (W veya dBm) saklanır; diğeri gri etiketle hesaplanıp gösterilir (dBm = 10·log10(W·1000)).
- **"Ekipman karar tablosu":** Durumu "Araştırılıyor" dışında olan ekipmanların karar kayıtlarından KTR 3.1 için bir tablo üretip editöre ekler.
- **Üye silme:** Supabase Auth hesabı tamamen silinir. Üyenin yazdığı içerik kalır; "Silinmiş üye" olarak görünür.
- **Next.js 16:** `cacheComponents` kapalıdır. Uygulama oturuma bağlı olduğu için sayfalar istemcide çizilir ve veriyi doğrudan Supabase'den (RLS ile) çeker. Sunucu kodu sadece yetki gerektiren işlerde kullanılır: üye yönetimi, kurulum ve PDF.
- **Dosya boyutları:** Model 100 MB, görsel 20 MB, ek 50 MB (bucket ayarı).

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
`e2e-raporlar.mjs --mock` takvim/TYF/video isteklerini bellekte taklit eder; SQL çalıştırılmadan arayüzü sınamak için.
```powershell
npx eslint src
```
```powershell
npm run build
```
