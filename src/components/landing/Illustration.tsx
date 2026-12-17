import { readFileSync } from "fs";
import path from "path";
import Image from "next/image";
import { DrawSvg } from "./motion";

/*
 * Tanıtım sayfası görselleri: yalnızca public/illustrations/ altındaki yerel SVG'ler.
 * width/height SVG'nin viewBox'ından alınır (yerleşim kayması olmasın); alt metin SVG içindeki <title> ile aynı.
 * Spektrum, yagi ve yön bulma SVG'leri derleme sırasında dosyadan okunup sayfaya satır içi gömülür; böylece çizgileri
 * ekrana girerken "çiziliyor" gibi canlandırılabilir (DrawSvg). Dosyalar yereldir, betik/harici referans içermez.
 * Dekoratif dalga next/image ile <img> olarak kalır.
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
  const markup = readFileSync(path.join(process.cwd(), "public", img.src), "utf8").replace(/^\s*<\?xml[^>]*>\s*/, "");
  const image = (
    <DrawSvg markup={markup}
      className={"[&>svg]:block [&>svg]:w-full " + (frameAspect ? "flex h-full w-full items-center [&>svg]:h-full" : "[&>svg]:h-auto")}
      data-illustration={name} />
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
