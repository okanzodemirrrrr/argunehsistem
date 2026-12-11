"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { LayoutDashboard, Cpu, FileText, ListChecks, Users, UserCircle, LogOut, Menu, X, Radio, Scale } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";
import { Spinner } from "./ui";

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
  { href: "/", label: "Panel", icon: LayoutDashboard },
  { href: "/sistem-ozeti", label: "Sistem Özeti", icon: Radio },
  { href: "/ekipmanlar", label: "Ekipmanlar", icon: Cpu },
  { href: "/swap", label: "SwaP", icon: Scale },
  { href: "/raporlar", label: "Raporlar", icon: FileText },
  { href: "/gorevler", label: "Görevler", icon: ListChecks },
  { href: "/uyeler", label: "Üyeler", icon: Users },
  { href: "/profil", label: "Profilim", icon: UserCircle },
];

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
      if (event === "SIGNED_OUT") window.location.href = "/giris";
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
    await sb.auth.signOut();
    window.location.href = "/giris";
  }

  if (state === "loading")
    return <div className="flex min-h-screen items-center justify-center"><Spinner /></div>;
  if (state === "noprofile")
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="font-medium">Bu hesabın takım üyeliği yok.</p>
        <p className="text-sm text-slate-500">Takım kaptanından sizi Üyeler sayfasından eklemesini isteyin.</p>
        <button onClick={signOut} className="text-sm text-teal-700 underline">Çıkış yap</button>
      </div>
    );

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const nav = (
    <nav className="flex flex-col gap-0.5 p-3">
      {NAV.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={clsx(
            "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm",
            isActive(href) ? "bg-slate-800 text-white" : "text-slate-300 hover:bg-slate-800/60 hover:text-white"
          )}
        >
          <Icon size={17} /> {label}
        </Link>
      ))}
    </nav>
  );

  return (
    <AppCtx.Provider value={ctx}>
      <div className="flex min-h-screen">
        <aside className="hidden w-56 shrink-0 flex-col bg-slate-900 md:flex">
          <div className="px-6 py-5">
            <div className="text-lg font-bold tracking-wider text-white">ARGUN EH</div>
            <div className="text-xs text-slate-400">TEKNOFEST 2026</div>
          </div>
          {nav}
          <div className="mt-auto border-t border-slate-800 p-3">
            <div className="px-3 pb-2 text-xs text-slate-400">
              {me!.full_name || me!.email}
              {me!.role === "admin" && <span className="ml-1 text-teal-400">· admin</span>}
            </div>
            <button onClick={signOut} className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">
              <LogOut size={17} /> Çıkış
            </button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between bg-slate-900 px-4 py-3 md:hidden">
            <span className="font-bold tracking-wider text-white">ARGUN EH</span>
            <button onClick={() => setMobileOpen(!mobileOpen)} className="text-white" aria-label="Menü">
              {mobileOpen ? <X /> : <Menu />}
            </button>
          </header>
          {mobileOpen && (
            <div className="bg-slate-900 md:hidden">
              {nav}
              <button onClick={signOut} className="mx-3 mb-3 flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-slate-300">
                <LogOut size={17} /> Çıkış
              </button>
            </div>
          )}
          <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">{children}</main>
        </div>
      </div>
    </AppCtx.Provider>
  );
}
