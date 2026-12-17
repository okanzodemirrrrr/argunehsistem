"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { LayoutDashboard, Cpu, FileText, ListChecks, Users, UserCircle, LogOut, Menu, X, Radio, Scale, NotebookPen, FolderOpen, Activity, Library } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";
import { Spinner } from "./ui";
import { ActivityTracker } from "./ActivityTracker";
import { NotificationBell, NotificationsProvider } from "./Notifications";
import { endActivitySession } from "@/lib/activity-client";

type Ctx = {
  me: Profile;
  profiles: Profile[];
  nameOf: (id: string | null | undefined) => string;
  reloadProfiles: () => Promise<void>;
};
const AppCtx = createContext<Ctx | null>(null);

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp AppShell dışında kullanıldı");
  return c;
}

const NAV = [
  { href: "/panel", label: "Panel", icon: LayoutDashboard },
  { href: "/sistem-ozeti", label: "Sistem Özeti", icon: Radio },
  { href: "/ekipmanlar", label: "Ekipmanlar", icon: Cpu },
  { href: "/swap", label: "SwaP", icon: Scale },
  { href: "/raporlar", label: "Raporlar", icon: FileText },
  { href: "/rapor-taslaklari", label: "Rapor Taslakları", icon: NotebookPen },
  { href: "/belgelerim", label: "Belgelerim", icon: FolderOpen },
  { href: "/kaynaklar", label: "Kaynaklar", icon: Library },
  { href: "/gorevler", label: "Görevler", icon: ListChecks },
  { href: "/uyeler", label: "Üyeler", icon: Users },
  { href: "/profil", label: "Profilim", icon: UserCircle },
];
/** Sadece admin menüsünde (sayfa da sunucuda admin kontrolü yapar) */
const ADMIN_NAV = [{ href: "/yonetim/uye-hareketleri", label: "Üye Hareketleri", icon: Activity }];
let signingOut = false;

export function AppShell({ children }: { children: ReactNode }) {
  const sb = supabaseBrowser();
  const pathname = usePathname();
  const [me, setMe] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [state, setState] = useState<"loading" | "ok" | "noprofile">("loading");
  const [mobileOpen, setMobileOpen] = useState(false);

  const reloadProfiles = useCallback(async () => {
    const { data } = await sb.from("profiles").select("*").order("full_name");
    setProfiles((data as Profile[]) ?? []);
  }, [sb]);

  useEffect(() => {
    (async () => {
      const { data } = await sb.auth.getUser();
      if (!data.user) {
        window.location.href = "/giris";
        return;
      }
      const { data: p } = await sb.from("profiles").select("*").eq("id", data.user.id).maybeSingle();
      if (!p) {
        setState("noprofile");
        return;
      }
      setMe(p as Profile);
      await reloadProfiles();
      setState("ok");
    })();
    const { data: sub } = sb.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT") return;
      // Kullanıcı çıkış yapmadan oturum düştüyse (JWT süresi doldu)
      if (signingOut) window.location.href = "/giris";
      else void endActivitySession("expired").finally(() => { window.location.href = "/giris"; });
    });
    return () => sub.subscription.unsubscribe();
  }, [sb, reloadProfiles]);

  useEffect(() => setMobileOpen(false), [pathname]);

  const nameOf = useCallback(
    (id: string | null | undefined) => {
      if (!id) return "—";
      const p = profiles.find((x) => x.id === id);
      return p ? p.full_name || p.email : "Silinmiş üye";
    },
    [profiles]
  );

  const ctx = useMemo(() => (me ? { me, profiles, nameOf, reloadProfiles } : null), [me, profiles, nameOf, reloadProfiles]);

  async function signOut() {
    signingOut = true;
    await endActivitySession("end");
    await sb.auth.signOut();
    window.location.href = "/giris";
  }

  if (state === "loading")
    return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;
  if (state === "noprofile")
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="font-medium">Bu hesabın takım üyeliği yok.</p>
        <p className="text-sm text-ink-muted">Takım kaptanından sizi Üyeler sayfasından eklemesini isteyin.</p>
        <button onClick={signOut} className="text-sm text-accent underline">Çıkış yap</button>
      </div>
    );

  const isActive = (href: string) => (href === "/panel" ? pathname === "/panel" : pathname.startsWith(href));

  const nav = (
    <nav className="flex flex-col gap-0.5 p-3">
      {[...NAV, ...(me?.role === "admin" ? ADMIN_NAV : [])].map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={clsx(
            "relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors duration-150",
            isActive(href)
              ? "bg-glow text-ink before:absolute before:inset-y-1 before:left-0 before:w-0.5 before:rounded-full before:bg-accent"
              : "text-ink-muted hover:bg-surface-2 hover:text-ink"
          )}
          aria-current={isActive(href) ? "page" : undefined}
        >
          <Icon size={17} /> {label}
        </Link>
      ))}
    </nav>
  );

  return (
    <AppCtx.Provider value={ctx}>
      <NotificationsProvider userId={me!.id} nameOf={nameOf}>
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col overflow-y-auto border-r border-line bg-canvas md:flex">
          <div className="px-5 pb-2 pt-4">
            <Link href="/panel" aria-label="Panel'e git" className="block rounded-md" data-testid="sidebar-logo">
              <Image src="/argun-eh-logo-720.png" alt="ARGUN EH logosu" width={180} height={176} priority className="mx-auto h-auto w-[180px]" />
            </Link>
            <div className="mt-1 text-center font-display text-[11px] tracking-[0.2em] text-ink-muted">TEKNOFEST 2026</div>
          </div>
          {nav}
          <div className="mt-auto border-t border-line p-3">
            <div className="px-3 pb-2 text-xs text-ink-muted">
              {me!.full_name || me!.email}
              {me!.role === "admin" && <span className="ml-1 text-accent">· admin</span>}
            </div>
            <button onClick={signOut} className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm text-ink-muted hover:bg-surface-2">
              <LogOut size={17} /> Çıkış
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-line bg-canvas/95 px-3 backdrop-blur md:hidden">
            <Link href="/panel" className="flex items-center gap-2 rounded-md" aria-label="Panel'e git" data-testid="mobile-logo">
              <Image src="/argun-eh-rozet.png" alt="ARGUN EH logosu" width={60} height={38} priority className="h-[38px] w-auto" />
              <span className="font-display text-base font-bold tracking-wider text-ink">ARGUN EH</span>
            </Link>
            <div className="flex items-center gap-1">
            <NotificationBell className="h-11 w-11 justify-center" />
            <button onClick={() => setMobileOpen(!mobileOpen)} className="flex h-11 w-11 items-center justify-center rounded-md text-ink hover:bg-surface-2" aria-label="Menü" aria-expanded={mobileOpen}>
              {mobileOpen ? <X /> : <Menu />}
            </button>
            </div>
          </header>
          {mobileOpen && (
            <div className="border-b border-line bg-canvas md:hidden">
              {nav}
              <button onClick={signOut} className="mx-3 mb-3 flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-ink-muted">
                <LogOut size={17} /> Çıkış
              </button>
            </div>
          )}
          <div className="sticky top-0 z-40 hidden h-12 items-center justify-end border-b border-line bg-canvas/95 px-4 backdrop-blur md:flex">
            <NotificationBell className="h-10 w-10 justify-center" />
          </div>
          <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">{children}</main>
          <ActivityTracker />
        </div>
      </div>
      </NotificationsProvider>
    </AppCtx.Provider>
  );
}
