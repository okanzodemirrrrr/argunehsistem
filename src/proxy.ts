import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * Erişim kuralları (tek yer):
 * - STATIC_PUBLIC: herkese açık, Supabase'e hiç gidilmez (tanıtım sayfası ve robots.txt).
 * - PUBLIC_PATHS: oturumsuz açılır ama oturum çerezi yenilenir (giriş, ilk kurulum ve kendi kimlik kontrolünü yapan uçlar).
 *   /api/activity/session ve login-failed kendi kimlik kontrollerini yapar (oturum süresi dolunca kapanış bildirimi, başarısız giriş).
 * - Marka dosyaları, favicon, OG görseli ve manifest aşağıdaki matcher'da hariç tutulur (uzantıya göre statik dosyalar).
 * - Geri kalan HER ŞEY (panel, ekipmanlar, raporlar, görevler, belgeler, tüm /api) oturum ister.
 */
const STATIC_PUBLIC = new Set(["/", "/robots.txt"]);
const PUBLIC_PATHS = ["/giris", "/kurulum", "/api/setup", "/api/activity/session", "/api/activity/login-failed"];

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (STATIC_PUBLIC.has(path)) return NextResponse.next();

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  // Oturumu yeniler; getUser token'ı Supabase'de doğrular
  const { data } = await supabase.auth.getUser();
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p + "/"));

  // /admin: üye girişi kısayolu. Oturum varsa panele, yoksa giriş sayfasına.
  if (path === "/admin" || path.startsWith("/admin/")) {
    const url = request.nextUrl.clone();
    url.pathname = data.user ? "/panel" : "/giris";
    url.search = "";
    const r = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => r.cookies.set(c));
    return r;
  }

  if (!data.user && !isPublic) {
    if (path.startsWith("/api/")) {
      return NextResponse.json({ error: "Giriş gerekli" }, { status: 401 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/giris";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)"],
};
