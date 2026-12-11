// public/argun-eh-logo.jpeg -> şeffaf PNG, ikonlar, favicon, og görseli ve yazısız rozet.
// Kullanım: node scripts/gen-logo.mjs   (orijinal JPEG'e dokunmaz)
import sharp from "sharp";
import { writeFileSync } from "fs";

const SRC = "public/argun-eh-logo.jpeg";
const BG = { r: 7, g: 7, b: 7, alpha: 1 }; // --bg #070707
const out = (f) => `public/${f}`;

const { data, info } = await sharp(SRC).raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H, channels: C } = info;

// 1) Siyahı çıkar: alfa = en parlak kanal, renk = rgb / alfa (siyah üzerine birleşince orijinali verir, halo bırakmaz).
//    JPEG gürültüsü için 0..FLOOR arası tam şeffaf, sonrası yumuşak rampa.
const FLOOR = 10;
const rgba = Buffer.alloc(W * H * 4);
for (let i = 0, j = 0; i < W * H * C; i += C, j += 4) {
  const r = data[i], g = data[i + 1], b = data[i + 2];
  const m = Math.max(r, g, b);
  const a = m <= FLOOR ? 0 : Math.min(255, Math.round(((m - FLOOR) / (255 - FLOOR)) * 255));
  if (a === 0) continue;
  const k = 255 / Math.max(m, 1);
  rgba[j] = Math.min(255, Math.round(r * k));
  rgba[j + 1] = Math.min(255, Math.round(g * k));
  rgba[j + 2] = Math.min(255, Math.round(b * k));
  rgba[j + 3] = a;
}
const transparent = () => sharp(rgba, { raw: { width: W, height: H, channels: 4 } });

// İçerik sınırları (ölçüldü: 53,68 – 1202,1189) + küçük pay
const PAD = 12;
const box = { left: 53 - PAD, top: 68 - PAD, width: 1202 - 53 + 2 * PAD, height: 1189 - 68 + 2 * PAD };
const trimmed = await transparent().extract(box).png().toBuffer();
await sharp(trimmed).png({ compressionLevel: 9 }).toFile(out("argun-eh-logo.png"));
// Arayüz için küçültülmüş (yan menü ~180 px, giriş ~340 px; retina için 2x)
await sharp(trimmed).resize({ width: 720 }).png({ compressionLevel: 9 }).toFile(out("argun-eh-logo-720.png"));
// PDF kapağı için küçük sürüm (30 mm ≈ 240 px @ 200 dpi)
await sharp(trimmed).resize({ width: 240 }).png({ compressionLevel: 9 }).toFile(out("argun-eh-logo-240.png"));

// 2) Kare ikonlar (opak #070707 zemin, logo ortada)
async function squareOnBg(buf, size, pad = 0.04) {
  const inner = Math.round(size * (1 - 2 * pad));
  const logo = await sharp(buf).resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: BG } }).composite([{ input: logo, gravity: "center" }]).png();
}
await (await squareOnBg(trimmed, 512)).toFile(out("argun-eh-logo-512.png"));
await (await squareOnBg(trimmed, 192)).toFile(out("argun-eh-logo-192.png"));

// 3) Yazısız rozet: çerçevenin üst yayı + anten (ARGUN EH bandının üstü). Kare değil.
const badgeBox = { left: 150, top: 60, width: 954, height: 600 };
const badge = await transparent().extract(badgeBox).png().toBuffer();
await sharp(badge).resize({ height: 240 }).png({ compressionLevel: 9 }).toFile(out("argun-eh-rozet.png"));

// 4) Favicon / apple-touch: anten çanağı + sinyal dalgaları (küçük boyutta okunur kalsın diye yakın kırpım)
const iconBox = { left: 350, top: 90, width: 570, height: 570 };
const icon = await transparent().extract(iconBox).png().toBuffer();
await (await squareOnBg(icon, 180, 0.06)).toFile(out("apple-touch-icon.png"));
const icoSizes = [16, 32, 48];
const icoPngs = await Promise.all(icoSizes.map(async (s) => (await squareOnBg(icon, s, 0.02)).toBuffer()));
writeFileSync("src/app/favicon.ico", ico(icoPngs, icoSizes));
writeFileSync(out("favicon.ico"), ico(icoPngs, icoSizes));

// 5) og-image 1200x630: siyah zemin, ortada logo
const ogLogo = await sharp(trimmed).resize({ height: 580 }).toBuffer();
await sharp({ create: { width: 1200, height: 630, channels: 4, background: BG } }).composite([{ input: ogLogo, gravity: "center" }]).png().toFile(out("og-image.png"));

// ICO kabı: PNG gömülü girdiler (tüm güncel tarayıcılar destekler)
function ico(pngs, sizes) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach((p, i) => {
    const e = 6 + 16 * i, s = sizes[i];
    head.writeUInt8(s >= 256 ? 0 : s, e); head.writeUInt8(s >= 256 ? 0 : s, e + 1);
    head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(p.length, e + 8); head.writeUInt32LE(off, e + 12);
    off += p.length;
  });
  return Buffer.concat([head, ...pngs]);
}
console.log("logo varyantları üretildi");
