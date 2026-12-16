import Image from "next/image";

/*
 * Tanıtım sayfası görselleri: yalnızca public/illustrations/ altındaki yerel SVG'ler.
 * width/height SVG'nin viewBox'ından alınır (yerleşim kayması olmasın); alt metin SVG içindeki <title> ile aynı.
 * SVG'ler optimize edilmez (next/image SVG'yi dönüştürmez), doğrudan statik dosya olarak sunulur.
 */
export const ILLUSTRATIONS = {
  spektrum: { src: "/illustrations/spektrum.svg", width: 640, height: 320, alt: "Sinyal spektrumu çizimi" },
  yagi: { src: "/illustrations/yagi-anten.svg", width: 640, height: 320, alt: "Yagi anten çizimi" },
  yonBulma: { src: "/illustrations/yon-bulma.svg", width: 640, height: 380, alt: "İki istasyonla yön bulma ve konum tahmini çizimi" },
  dalga: { src: "/illustrations/dalga.svg", width: 1200, height: 140 },
} as const;

type Key = Exclude<keyof typeof ILLUSTRATIONS, "dalga">;

/**
 * frameAspect: yan yana duran ve oranları farklı görsellerde (ör. 640×320 ile 640×380) görsel alanını aynı
 * orana sabitler; görsel bu alana kırpılmadan ortalanır. Böylece iki kartta görsel alanı ve alt yazı çizgisi hizalı kalır,
 * kısa görselin kartında alt yazının altında boşluk oluşmaz.
 */
export function Illustration({ name, caption, tag, className = "", frameAspect }: {
  name: Key; caption: string; tag?: string; className?: string; frameAspect?: string;
}) {
  const img = ILLUSTRATIONS[name];
  const image = (
    <Image src={img.src} alt={img.alt} width={img.width} height={img.height} loading="lazy" unoptimized
      sizes="(min-width: 768px) 480px, 100vw" data-illustration={name}
      className={frameAspect ? "block h-full w-full object-contain" : "block h-auto w-full"} />
  );
  return (
    <figure className={"flex flex-col overflow-hidden rounded-xl border border-line bg-canvas " + className}>
      {frameAspect ? <div className="flex w-full items-center justify-center" style={{ aspectRatio: frameAspect }}>{image}</div> : image}
      <figcaption className="flex-1 border-t border-line px-4 py-3 text-sm text-ink-muted">
        {tag && <span className="mr-2 font-display text-xs font-semibold uppercase tracking-wider text-accent">{tag}</span>}
        {caption}
      </figcaption>
    </figure>
  );
}

/** Hero altındaki dekoratif dalga ayracı: ekran okuyuculardan gizli */
export function WaveDivider({ className = "" }: { className?: string }) {
  const d = ILLUSTRATIONS.dalga;
  return (
    <div aria-hidden className={"pointer-events-none select-none opacity-20 " + className}>
      <Image src={d.src} alt="" aria-hidden width={d.width} height={d.height} unoptimized
        className="block h-auto w-full" data-illustration="dalga" />
    </div>
  );
}
