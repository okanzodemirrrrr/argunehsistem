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
3. Supabase **SQL Editor**'de `supabase/schema.sql` dosyasının tamamını çalıştırın. Dosya tekrar çalıştırılabilir.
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
| `/ekipmanlar` | Kart / tablo görünümü, arama, filtreler (kategori, durum, risk, sorumlu), CSV dışa aktarma |
| `/ekipmanlar/[id]` | Teknik değerler, hazır ürün riski uyarısı, 3D model önizleme, karar kaydı (KTR 3.1), ekler, görevler, geçmiş |
| `/raporlar`, `/raporlar/[id]` | Bölüm bölüm zengin metin editörü: otomatik kayıt, sürüm geçmişi, sorumlu/durum, sayfa tahmini, "Ekipman karar tablosu" ekleme, PDF |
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
- **Akış:** `activity_log` sadece veritabanı tetikleyicileriyle yazılır, istemci buraya yazamaz.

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

- **Raporlar:** Tek bir rapor türü yerine birden çok rapor (KTR, TYF…) ve her biri için numaralı bölümler var. Başlangıçta 12 bölümlük örnek bir KTR iskeleti eklenir; bölüm adları tahmindir ve sitede düzenlenebilir. Bölüm durumları: Başlanmadı / Taslak / İncelemede / Tamamlandı. Tamamlanma oranı = Tamamlandı bölüm sayısı / tüm bölümler.
- **Sayfa tahmini:** A4, 11 pt, tek sütun varsayımıyla sayfa başına 450 kelime; görsel başına 0,35, tablo satırı başına 0,035 ve kod satırı başına 0,02 sayfa eklenir (`src/lib/pages.ts`). Kesin sayı için "PDF yap" düğmesi gerçek sayfa sayısını pdf-lib ile ölçer. Bu sayıya **kapak sayfası dahildir**; kapaksız ölçmek için `?cover=0` kullanılabilir.
- **PDF biçimi:** Times New Roman, A4, 2 cm kenar boşluğu, sağ üstte "ARGUN EH · KTR", altta sayfa numarası. Resmî TEKNOFEST şablonu verilmediği için bu sade bir varsayımdır.
- **Görevler:** Açık / Devam ediyor / Tamamlandı; öncelik Düşük / Normal / Yüksek. Görev bir ekipmana ve/veya rapor bölümüne bağlanabilir.
- **Eşzamanlı düzenleme:** Aynı bölümü iki kişi aynı anda düzenlerse son kaydeden kazanır. Diğer kişiye "X bu bölümü değiştirdi, güncel hali yükle" uyarısı çıkar. Gerçek zamanlı ortak yazım (CRDT) eklenmedi.
- **Sürüm geçmişi ve akış:** Aynı kişinin aynı kayıttaki 10 dakika içindeki düzenlemeleri tek sürüm ve tek akış satırında birleşir. Böylece otomatik kayıt akışı doldurmaz.
- **3D modeller:** GLB önerilir. GLTF dosyası dış `.bin` veya doku dosyalarına bağlıysa özel bucket'ta imzalı URL ile açılamaz; tek dosya (gömülü) GLTF veya GLB kullanın. Kart listesinde WebGL bağlamı sadece kart ekrandayken açılır (tarayıcıların bağlam sınırı için).
- **Fiyat:** Opsiyonel; para birimi TRY / USD / EUR.
- **Çıkış gücü:** W ve dBm alanlarından biri girilip diğeri boşsa, boş olan otomatik hesaplanır.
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
npx eslint src
```
```powershell
npm run build
```
