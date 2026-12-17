/**
 * Tanıtım sayfasının iletişim bilgileri: TEK kaynak.
 * Değerler .env'den (Vercel → Environment Variables) gelir; boş olan satır sayfada hiç gösterilmez.
 * NEXT_PUBLIC_ değişkenleri derleme anında gömülür: değiştirdikten sonra yeniden deploy gerekir.
 */
const clean = (v: string | undefined) => (v ?? "").trim();

export const CONTACT = {
  email: clean(process.env.NEXT_PUBLIC_CONTACT_EMAIL),
  instagramUrl: clean(process.env.NEXT_PUBLIC_INSTAGRAM_URL),
};

/** https://instagram.com/kullanici → @kullanici (gösterim için) */
export function instagramHandle(url: string) {
  const m = url.match(/instagram\.com\/([^/?#]+)/i);
  return m ? "@" + m[1] : url;
}

/** Takıma katılım başvuru formu (sabit, herkese açık Google Form) */
export const JOIN_FORM_URL = "https://forms.gle/gGFQgXvKswfzMkF57";
