import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  Antenna, AtSign, Check, Code2, ClipboardList, Cpu, Crosshair, Ear, FolderOpen, Funnel, Handshake, ListChecks, Mail,
  Megaphone, MonitorCog, NotebookPen, PenTool, Radio, RadioTower, Scale, ShieldCheck, Tags, Zap,
  Trophy, Layers, Wrench, Users, Briefcase, Bot, Target, Hammer, ArrowUpRight,
} from "lucide-react";
import { CONTACT, JOIN_FORM_URL, instagramHandle } from "@/lib/site-config";
import { FlowDiagram, type FlowStep } from "@/components/landing/FlowDiagram";
import { PlatformSchema } from "@/components/landing/PlatformSchema";
import { ILLUSTRATIONS, Illustration } from "@/components/landing/Illustration";
import { HeroBackdrop } from "@/components/landing/fx/HeroBackdrop";
import { CountUp, CtaLink, MotionProvider, Parallax, ParallaxWaves, Reveal, ScrambleText, StaggerItem, StaggerList, StickyHeader } from "@/components/landing/motion";

/*
 * Herkese açık tanıtım sayfası.
 * GİZLİLİK: Bu dosya Supabase'i, oturumu veya çerezleri HİÇ kullanmaz; tamamen statik derlenir.
 * Buraya üye, görev, rapor, belge, ekipman listesi veya sayaç gibi veritabanı verisi eklemeyin.
 */
export const dynamic = "force-static";

const TITLE = "ARGUN EH – TEKNOFEST Elektronik Harp Takımı";
const DESCRIPTION =
  "Samsun Üniversitesi TEKNOFEST Elektronik Harp takımı. Telsiz ve GPS sinyallerini bulan, dinleyen ve karıştıran bir sistemi yazılımı ve arayüzü kendimiz geliştirerek kuruyoruz.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "/",
    siteName: "ARGUN EH",
    locale: "tr_TR",
    type: "website",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "ARGUN EH logosu" }],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og-image.png"] },
};

const LISTEN_FLOW: FlowStep[] = [
  { icon: Antenna, label: "Anten", text: "Ortamdaki radyo sinyallerini yakalar." },
  { icon: Radio, label: "SDR", text: "Yakalanan sinyali sayısal veriye çevirir." },
  { icon: Funnel, label: "Filtre", text: "İlgilenilen bandı ayırır, gürültüyü azaltır." },
  { icon: MonitorCog, label: "Yazılımımız", text: "Veriyi işler, sonucu arayüzde gösterir." },
  { icon: Crosshair, label: "Sonuç", text: "Sinyal tespiti, parametre çıkarımı, yön ve konum tahmini." },
];

const JAM_FLOW: FlowStep[] = [
  { icon: MonitorCog, label: "Yazılımımız", text: "Bozucu veya aldatıcı sinyali üretir." },
  { icon: Radio, label: "SDR", text: "Sayısal sinyali radyo sinyaline çevirir." },
  { icon: Zap, label: "Güç yükselteci", text: "Sinyalin gücünü gereken seviyeye çıkarır." },
  { icon: Funnel, label: "Filtre", text: "Yayının yalnızca hedef bantta kalmasını sağlar." },
  { icon: RadioTower, label: "Anten", text: "Sinyali yayar; yalnızca kontrollü ortamda." },
];

const DONE = [
  "Yarışma şartnamesi analiz edildi.",
  "Rapor ve teknik form şablonlarına göre çalışma düzeni kuruldu.",
  "Ekipman planı hazırlandı.",
  "Takım içi çalışma platformu kuruldu.",
];

/** done: tamamlandı · current: şu an buradayız */
const ROADMAP: { label: string; state: "done" | "current" | "next" }[] = [
  { label: "Hazırlık", state: "done" },
  { label: "Yazılım geliştirme", state: "current" },
  { label: "Donanım temini", state: "next" },
  { label: "Kontrollü ortam testleri", state: "next" },
  { label: "Yarışma", state: "next" },
];

const UNITS = [
  { icon: Cpu, title: "Donanım", text: "Anten, SDR, filtre ve güç yükselteci gibi parçaları seçer, kurar ve birbirine bağlar." },
  { icon: Code2, title: "Yazılım", text: "Sinyal işleme yazılımını ve sistemin kullanıcı arayüzünü geliştirir." },
  { icon: PenTool, title: "Çizim ve tasarım", text: "Sistemin teknik çizimlerini, şemalarını ve rapor görsellerini hazırlar." },
  { icon: Handshake, title: "Sponsor ve iş birlikleri", text: "Ekipman, alan ve teknik destek için kurum ve firmalarla görüşür." },
  { icon: Megaphone, title: "Tanıtım", text: "Takımın çalışmalarını sosyal medyada ve etkinliklerde anlatır." },
];

const WHY_JOIN = [
  { icon: Trophy, title: "Prestijli bir kategori", text: "TEKNOFEST'in en yüksek ödüllü ve en itibarlı kategorilerinden birinde yarışıyoruz." },
  { icon: Layers, title: "Disiplinler arası çalışma", text: "Yazılım, elektronik, makine ve yapay zekâ bir arada; tek bir alanda değil, çok daha geniş bir bilgi ve pratik kümesi kazanıyorsun." },
  { icon: Wrench, title: "Teoride kalmıyoruz", text: "Gerçek donanımla, gerçek problemlerle, ezberleyerek değil deneyimleyerek öğreniyoruz." },
  { icon: Users, title: "Ekip ruhu", text: "Ortak bir hedef için birlikte mücadele ediyoruz; güçlü bir ekip ruhu ve aidiyet duygusu var." },
  { icon: Briefcase, title: "Gösterilebilir bir proje", text: "Elle tutulur bir proje üretiyoruz; CV'ne ve portfolyona somut bir iş olarak geçer." },
  { icon: Bot, title: "Yapay zekâ araçları", text: "Güncel yapay zekâ araçlarını kod, tasarım ve araştırmada profesyonel seviyede kullanmayı öğreniyoruz." },
  { icon: Target, title: "Küçük ekip, büyük sorumluluk", text: "Gerçek kararlar alıyor, hızlı öğreniyorsun." },
  { icon: Hammer, title: "Sıfırdan kendi sistemimiz", text: "Hazır ürün kullanmadan kendi sistemimizi kurmanın gururunu yaşıyoruz." },
];

/** Katılım formu butonu: accent, dolu; yeni sekmede açılır */
function JoinLink({ children, large, testId }: { children: React.ReactNode; large?: boolean; testId: string }) {
  return (
    <CtaLink glow href={JOIN_FORM_URL} target="_blank" rel="noopener noreferrer" data-join={testId}
      className={"inline-flex items-center justify-center gap-1.5 rounded-md bg-accent font-display font-semibold text-on-accent transition-colors hover:bg-accent-hover active:bg-accent-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent "
        + (large ? "min-h-12 px-6 text-base" : "min-h-9 px-3 text-xs sm:text-sm")}>
      {children}
      <ArrowUpRight size={large ? 18 : 14} aria-hidden className="shrink-0" />
      <span className="sr-only">(yeni sekmede açılır)</span>
    </CtaLink>
  );
}

const PLATFORM_FEATURES = [
  { icon: ListChecks, label: "Görev ataması ve takibi" },
  { icon: NotebookPen, label: "Rapor taslakları ve sürümleri" },
  { icon: FolderOpen, label: "Belge paylaşımı" },
  { icon: Tags, label: "Birim etiketleri" },
];

const SAFETY = [
  { icon: ShieldCheck, title: "Kontrollü ortamda test", text: "Karıştırma denemeleri yalnızca kablolu bağlantıda veya kapalı, kontrollü ortamda yapılır." },
  { icon: Scale, title: "Mevzuata uygun çalışma", text: "Yayın içeren her çalışma ilgili mevzuata ve yarışma kurallarına uygun, gerekli izinlerle yürütülür." },
  { icon: Code2, title: "Kendi geliştirmemiz", text: "Hazır bir sistem satın almak yerine yazılımı ve arayüzü kendimiz geliştiriyoruz." },
];

function SectionTitle({ kicker, children, id }: { kicker: string; children: string; id?: string }) {
  return (
    <div className="mb-6">
      <div className="font-display text-xs font-semibold uppercase tracking-[0.2em] text-accent">{kicker}</div>
      <h2 id={id} className="mt-1 text-2xl font-bold text-ink sm:text-3xl"><ScrambleText text={children} /></h2>
    </div>
  );
}

/** Bölüm kabuğu: zemin sırayla değişsin diye `alt` verilir */
function Section({ id, labelledBy, alt, children }: { id?: string; labelledBy: string; alt?: boolean; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={"scroll-mt-24 border-t border-line" + (alt ? " bg-surface/40" : "")}>
      <Reveal className="mx-auto max-w-5xl px-4 py-14 sm:px-6">{children}</Reveal>
    </section>
  );
}

export default function LandingPage() {
  return (
    <MotionProvider>
    <div data-landing className="min-h-screen bg-canvas text-ink">
      {/* JS yoksa animasyonların gizli başlangıç durumu içeriği saklamasın */}
      <noscript><style>{"[data-motion]{opacity:1!important;transform:none!important;filter:none!important}.hud-scan{display:none}"}</style></noscript>
      <StickyHeader>
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 sm:px-6">
        <span className="font-display text-sm font-bold tracking-[0.15em] text-ink-muted">ARGUN EH</span>
        <nav aria-label="Üst menü" className="ml-auto flex items-center gap-1 sm:gap-2">
          <Link href="/giris" className="whitespace-nowrap rounded-md px-2 py-1.5 text-sm text-ink-muted transition-colors hover:text-accent">
            Üye girişi
          </Link>
          <JoinLink testId="nav">Bize katılmak ister misin?</JoinLink>
        </nav>
      </div>
      </StickyHeader>

      <main>
        {/* Hero */}
        {/* arka planda canlı radar/sinyal ağı (masaüstü WebGL, mobil CSS); metin ve buton onu beklemez */}
        <div className="relative isolate -mt-[68px] overflow-hidden pt-[68px]" data-hero>
        <HeroBackdrop />
        <section className="relative z-10 mx-auto max-w-5xl px-4 pb-16 pt-6 text-center sm:px-6 sm:pb-24 sm:pt-10" aria-labelledby="hero-title">
          {/* hafif parallax: içerik hemen görünür, yalnızca kaydırınca en fazla 16 px kayar */}
          <Parallax>
            <Image src="/argun-eh-logo-720.png" alt="ARGUN EH logosu" width={320} height={312} priority
              className="logo-glow mx-auto h-auto w-[200px] sm:w-[260px]" />
          </Parallax>
          <h1 id="hero-title" className="mt-4 text-4xl font-bold tracking-wider sm:text-5xl">ARGUN EH</h1>
          <p className="mt-2 font-display text-sm tracking-[0.12em] text-ink-muted sm:text-base">
            Samsun Üniversitesi · TEKNOFEST Elektronik Harp Takımı
          </p>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-ink sm:text-lg">
            Telsiz ve GPS sinyallerini bulan, dinleyen ve karıştıran bir sistemi hazır cihaz kullanmadan, yazılımı ve
            arayüzü kendimiz geliştirerek sıfırdan kuruyoruz.
          </p>
          <CtaLink glow href="#iletisim"
            className="mt-8 inline-flex min-h-11 items-center justify-center rounded-md bg-accent px-6 py-2.5 font-medium text-on-accent transition-colors hover:bg-accent-hover active:bg-accent-pressed">
            İletişime geç
          </CtaLink>
          {/* dekoratif sinyal dalgası: 3 derinlik katmanı, farklı hızlarda kayar (ekran okuyuculardan gizli) */}
          <ParallaxWaves src={ILLUSTRATIONS.dalga.src} width={ILLUSTRATIONS.dalga.width} height={ILLUSTRATIONS.dalga.height} className="mx-auto mt-12 max-w-3xl" />
        </section>
        </div>

        {/* Elektronik harp nedir */}
        <Section labelledBy="eh-title" alt>
          <SectionTitle kicker="Kısaca" id="eh-title">Elektronik harp nedir?</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            {/* spektrum görseli Dinleme kartının üstünde; kartların kendisi değişmedi, masaüstünde alt kenarları hizalı */}
            <div className="flex flex-col gap-4">
              <Illustration name="spektrum" caption="Sinyalin frekansı, gücü ve bant genişliği spektrumda görülür." />
              <div className="tech-corner rounded-xl border border-line bg-surface p-5">
                <Ear className="text-ed" size={26} aria-hidden />
                <h3 className="mt-3 text-lg font-semibold">Dinleme</h3>
                <p className="mt-1 text-ink-muted">Sinyali bulur, özelliklerini çıkarır, yönünü ve yerini tahmin eder.</p>
              </div>
            </div>
            <div className="tech-corner rounded-xl border border-line bg-surface p-5 sm:self-end">
              <Radio className="text-et" size={26} aria-hidden />
              <h3 className="mt-3 text-lg font-semibold">Karıştırma</h3>
              <p className="mt-1 text-ink-muted">Kontrollü ortamda sinyali bozma ve aldatma.</p>
            </div>
          </div>
        </Section>

        {/* Sistem nasıl çalışır */}
        <Section id="sistem" labelledBy="system-title">
          <SectionTitle kicker="Şema" id="system-title">Sistem nasıl çalışır?</SectionTitle>
          <div className="space-y-4">
            <FlowDiagram id="flow-listen" title="Dinleme" tone="ed" steps={LISTEN_FLOW} />
            {/* dinleme akışının ilk (Anten) ve son (yön ve konum tahmini) adımlarının görselleri */}
            <div className="grid gap-4 md:grid-cols-2">
              <Illustration name="yagi" frameAspect="640 / 380" tag="Anten" caption="Belirli bir yönden gelen sinyali güçlendiren yönlü anten." />
              <Illustration name="yonBulma" frameAspect="640 / 380" tag="Yön ve konum" caption="İki istasyondan gelen yönlerin kesiştiği nokta, vericinin tahmini konumudur." />
            </div>
            <FlowDiagram id="flow-jam" title="Karıştırma" tone="et" steps={JAM_FLOW} note="Yalnızca kontrollü ortamda" />
          </div>
        </Section>

        {/* Nasıl çalışıyoruz */}
        <Section labelledBy="how-title" alt>
          <SectionTitle kicker="Yöntem" id="how-title">Nasıl çalışıyoruz?</SectionTitle>
          <StaggerList className="grid gap-4 sm:grid-cols-3">
            <StaggerItem tilt className="rounded-xl border border-line bg-surface p-5">
              <Code2 className="text-accent" size={24} aria-hidden />
              <p className="mt-3">Hazır cihaz kullanmıyoruz. Yazılım ve arayüz bize ait.</p>
            </StaggerItem>
            <StaggerItem tilt className="rounded-xl border border-line bg-surface p-5">
              <ShieldCheck className="text-accent" size={24} aria-hidden />
              <p className="mt-3">Testler yalnızca kablolu bağlantıda veya kontrollü, kapalı ortamda yapılır.</p>
            </StaggerItem>
            <StaggerItem tilt className="rounded-xl border border-line bg-surface p-5">
              <ClipboardList className="text-accent" size={24} aria-hidden />
              <p className="mt-3">Görevler, raporlar ve belgeler kendi kurduğumuz çalışma platformunda yönetilir.</p>
            </StaggerItem>
          </StaggerList>
          <p className="mt-4 text-sm text-ink-muted"><CountUp value={10} /> kişilik bir çalışma grubuyuz.</p>
        </Section>

        {/* Şu ana kadar */}
        <Section labelledBy="done-title">
          <SectionTitle kicker="Durum" id="done-title">Şu ana kadar</SectionTitle>
          <StaggerList className="space-y-3">
            {DONE.map((d) => (
              <StaggerItem key={d} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-glow text-accent">
                  <Check size={15} aria-hidden />
                </span>
                <span>{d}</span>
              </StaggerItem>
            ))}
          </StaggerList>
        </Section>

        {/* Yol haritası */}
        <Section labelledBy="road-title" alt>
          <SectionTitle kicker="Plan" id="road-title">Yol haritası</SectionTitle>
          <ol className="relative flex flex-col gap-0 md:flex-row md:items-start">
            {ROADMAP.map((s, i) => {
              const last = i === ROADMAP.length - 1;
              return (
                <li key={s.label} aria-current={s.state === "current" ? "step" : undefined}
                  className="relative flex gap-3 pb-6 md:flex-1 md:flex-col md:items-center md:gap-2 md:pb-0 md:text-center">
                  {/* bağlantı çizgisi: mobilde dikey, masaüstünde yatay */}
                  {!last && (
                    <span aria-hidden className={
                      "absolute left-[13px] top-7 h-[calc(100%-1.75rem)] w-0.5 md:left-1/2 md:top-[13px] md:h-0.5 md:w-full " +
                      (s.state === "done" ? "bg-accent" : "bg-line-strong")
                    } />
                  )}
                  <span className={
                    "relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold " +
                    (s.state === "done"
                      ? "border-accent bg-accent text-on-accent"
                      : s.state === "current"
                        ? "border-accent bg-canvas text-accent ring-4 ring-glow"
                        : "border-line-strong bg-canvas text-ink-muted")
                  }>
                    {s.state === "done" ? <Check size={14} aria-hidden /> : i + 1}
                  </span>
                  <div className="pt-0.5 md:px-2">
                    <div className={s.state === "next" ? "text-ink-muted" : "font-semibold text-ink"}>
                      {s.label}
                      {s.state === "done" && <span className="sr-only"> (tamamlandı)</span>}
                    </div>
                    {s.state === "current" && (
                      <div className="mt-0.5 font-display text-xs font-semibold uppercase tracking-wider text-accent">Şu an buradayız</div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </Section>

        {/* Takım yapısı */}
        <Section id="takim" labelledBy="team-title">
          <SectionTitle kicker="Ekip" id="team-title">Takım yapısı</SectionTitle>
          <StaggerList className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {UNITS.map(({ icon: Icon, title, text }) => (
              <StaggerItem tilt key={title} className="flex gap-3 rounded-xl border border-line bg-surface p-4">
                <Icon className="mt-0.5 shrink-0 text-accent" size={22} aria-hidden />
                <div>
                  <h3 className="font-semibold">{title}</h3>
                  <p className="mt-0.5 text-sm text-ink-muted">{text}</p>
                </div>
              </StaggerItem>
            ))}
          </StaggerList>

          <div className="mt-12" data-testid="why-join">
            <h3 id="why-join-title" className="text-xl font-bold text-ink sm:text-2xl">Bize neden katılmalısın?</h3>
            <StaggerList aria-labelledby="why-join-title" className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {WHY_JOIN.map(({ icon: Icon, title, text }) => (
                <StaggerItem tilt key={title} className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4">
                  <Icon className="shrink-0 text-accent" size={22} aria-hidden />
                  <h4 className="font-display font-semibold">{title}</h4>
                  <p className="text-sm text-ink-muted">{text}</p>
                </StaggerItem>
              ))}
            </StaggerList>
            <div className="mt-8 flex justify-center">
              <JoinLink large testId="team">Bize katıl</JoinLink>
            </div>
          </div>
        </Section>

        {/* Çalışma platformumuz */}
        <Section id="platform" labelledBy="platform-title" alt>
          <SectionTitle kicker="Altyapı" id="platform-title">Çalışma platformumuz</SectionTitle>
          <div className="grid items-start gap-6 md:grid-cols-2">
            <div>
              <p className="text-ink">
                Takımın günlük işini yürütmek için kendi iç platformumuzu kurduk. Yalnızca üyelerin giriş yapabildiği bu
                alanda işler tek yerde toplanır:
              </p>
              <StaggerList className="mt-4 space-y-2.5">
                {PLATFORM_FEATURES.map(({ icon: Icon, label }) => (
                  <StaggerItem key={label} className="flex items-center gap-3">
                    <Icon size={18} className="shrink-0 text-accent" aria-hidden /> {label}
                  </StaggerItem>
                ))}
              </StaggerList>
            </div>
            <PlatformSchema features={PLATFORM_FEATURES} />
          </div>
        </Section>

        {/* Güvenli ve sorumlu çalışma */}
        <Section labelledBy="safety-title">
          <SectionTitle kicker="İlkeler" id="safety-title">Güvenli ve sorumlu çalışma</SectionTitle>
          <StaggerList className="grid gap-4 sm:grid-cols-3">
            {SAFETY.map(({ icon: Icon, title, text }) => (
              <StaggerItem tilt key={title} className="rounded-xl border border-line bg-surface p-5">
                <Icon className="text-accent" size={24} aria-hidden />
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-ink-muted">{text}</p>
              </StaggerItem>
            ))}
          </StaggerList>
        </Section>

        {/* İletişim: değeri boş olan satır hiç gösterilmez, sahte bilgi yok */}
        <Section id="iletisim" labelledBy="contact-title" alt>
          <SectionTitle kicker="İletişim" id="contact-title">Bize ulaşın</SectionTitle>
          <p className="max-w-2xl text-ink-muted">Takımımızla tanışmak veya iş birliği yapmak isterseniz bize yazın.</p>
          {(CONTACT.email || CONTACT.instagramUrl) && (
            <ul className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              {CONTACT.email && (
                <li>
                  <CtaLink href={`mailto:${CONTACT.email}`}
                    className="inline-flex min-h-11 max-w-full items-center gap-2 break-all rounded-md border border-line-strong bg-surface px-4 py-2 text-ink transition-colors hover:border-accent hover:text-accent">
                    <Mail size={18} className="shrink-0" aria-hidden /> {CONTACT.email}
                  </CtaLink>
                </li>
              )}
              {CONTACT.instagramUrl && (
                <li>
                  <CtaLink href={CONTACT.instagramUrl} target="_blank" rel="noopener noreferrer"
                    className="inline-flex min-h-11 max-w-full items-center gap-2 break-all rounded-md border border-line-strong bg-surface px-4 py-2 text-ink transition-colors hover:border-accent hover:text-accent">
                    <AtSign size={18} className="shrink-0" aria-hidden /> Instagram: {instagramHandle(CONTACT.instagramUrl)}
                  </CtaLink>
                </li>
              )}
            </ul>
          )}
        </Section>
      </main>

      {/* Alt bilgi */}
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 py-6 text-sm text-ink-muted sm:flex-row sm:px-6">
          <span>ARGUN EH · Samsun Üniversitesi · TEKNOFEST</span>
          <Link href="/giris" className="hover:text-accent">Üye girişi</Link>
        </div>
      </footer>
    </div>
    </MotionProvider>
  );
}
