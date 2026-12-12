"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import clsx from "clsx";
import { formatDistanceToNow } from "date-fns";
import { tr } from "date-fns/locale";
import { Bell, CheckCheck, X } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";

export type Notification = {
  id: number; user_id: string; kind: "gorev_atandi" | "gorev_yaklasan" | "gorev_geciken";
  task_id: string | null; actor_id: string | null; title: string; tag_name: string | null; created_at: string; read_at: string | null;
};
type Ctx = { nameOf: (id: string | null | undefined) => string; items: Notification[]; unread: number; open: boolean; setOpen: (v: boolean) => void; markRead: (ids?: number[]) => Promise<void>; available: boolean };
const NCtx = createContext<Ctx | null>(null);

export function NotificationsProvider({ userId, nameOf, children }: { userId: string; nameOf: (id: string | null | undefined) => string; children: ReactNode }) {
  const sb = supabaseBrowser();
  const [items, setItems] = useState<Notification[]>([]);
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(true);

  const load = useCallback(async () => {
    const { data, error } = await sb.from("notifications").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(40);
    if (error) { setAvailable(false); return; }
    setItems((data as Notification[]) ?? []);
  }, [sb, userId]);

  useEffect(() => {
    void load(); // eslint-disable-line react-hooks/set-state-in-effect
    // pg_cron yoksa bitiş tarihi bildirimleri burada üretilir (sunucu saatte en çok bir kez tarar)
    void sb.rpc("task_due_notify", { p_force: false }).then(() => load());
    const ch = sb.channel("notif-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, () => void load())
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, userId, load]);

  const markRead = useCallback(async (ids?: number[]) => {
    const now = new Date().toISOString();
    setItems((l) => l.map((n) => (!ids || ids.includes(n.id) ? { ...n, read_at: n.read_at ?? now } : n)));
    await sb.rpc("notifications_mark_read", { p_ids: ids ?? null });
  }, [sb]);

  const unread = items.filter((n) => !n.read_at).length;
  const value = useMemo(() => ({ nameOf, items, unread, open, setOpen, markRead, available }), [nameOf, items, unread, open, markRead, available]);
  return <NCtx.Provider value={value}>{children}<NotificationPanel /></NCtx.Provider>;
}

function useN() {
  const c = useContext(NCtx);
  if (!c) throw new Error("NotificationsProvider yok");
  return c;
}

/** Zil düğmesi (okunmamış sayısıyla) */
export function NotificationBell({ className, withLabel }: { className?: string; withLabel?: boolean }) {
  const { unread, open, setOpen, available } = useN();
  if (!available) return null;
  return (
    <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Bildirimler${unread ? `, ${unread} okunmamış` : ""}`} data-testid="bell"
      className={clsx("relative flex items-center gap-2.5 rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink", className)}>
      <Bell size={17} />{withLabel && <span className="text-sm">Bildirimler</span>}
      {unread > 0 && <span className={clsx("flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold text-on-accent", withLabel ? "ml-auto" : "absolute -right-0.5 -top-0.5")} data-testid="bell-count">{unread > 99 ? "99+" : unread}</span>}
    </button>
  );
}

function NotificationPanel() {
  const { items, unread, open, setOpen, markRead } = useN();
  const router = useRouter();
  const pathname = usePathname();
  const [, setTick] = useState(0);
  useEffect(() => { if (!open) return; const t = setInterval(() => setTick((n) => n + 1), 60_000); return () => clearInterval(t); }, [open]);
  useEffect(() => { setOpen(false); }, [pathname, setOpen]);
  if (!open) return null;

  function go(n: Notification) {
    void markRead([n.id]);
    setOpen(false);
    if (!n.task_id) return;
    if (pathname === "/gorevler") window.dispatchEvent(new CustomEvent("argun:open-task", { detail: n.task_id }));
    router.push(`/gorevler?gorev=${n.task_id}`);
  }

  return (
    <div className="fixed inset-x-2 top-16 z-[75] max-h-[75vh] overflow-hidden rounded-xl border border-line-strong bg-surface shadow-2xl shadow-black/60 md:inset-x-auto md:bottom-4 md:left-60 md:top-auto md:w-96" role="dialog" aria-label="Bildirimler" data-testid="notif-panel">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="font-semibold text-ink">Bildirimler</span>
        <div className="flex items-center gap-1">
          {unread > 0 && <button type="button" onClick={() => void markRead()} className="inline-flex min-h-11 items-center gap-1 rounded px-2 text-xs text-accent hover:underline sm:min-h-8"><CheckCheck size={14} /> Tümünü okundu say</button>}
          <button type="button" onClick={() => setOpen(false)} aria-label="Kapat" className="flex h-11 w-11 items-center justify-center rounded text-ink-muted hover:bg-surface-2 sm:h-8 sm:w-8"><X size={16} /></button>
        </div>
      </div>
      <ul className="max-h-[calc(75vh-3rem)] divide-y divide-line overflow-y-auto">
        {items.map((n) => (
          <li key={n.id}>
            <button type="button" onClick={() => go(n)} data-notif={n.kind} data-task={n.task_id ?? ""}
              className={clsx("flex min-h-11 w-full gap-2 px-3 py-2.5 text-left text-sm hover:bg-surface-2", !n.read_at && "bg-glow")}>
              {!n.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" aria-label="okunmamış" />}
              <span className="min-w-0 flex-1">
                <NotifText n={n} />
                <span className="mt-0.5 block text-xs text-ink-muted">{formatDistanceToNow(new Date(n.created_at), { addSuffix: true, locale: tr })}</span>
              </span>
            </button>
          </li>
        ))}
        {!items.length && <li className="px-3 py-8 text-center text-sm text-ink-muted">Bildirim yok</li>}
      </ul>
    </div>
  );
}

function NotifText({ n }: { n: Notification }) {
  const { nameOf } = useN();
  const title = <span className="font-medium text-ink">{n.title}</span>;
  if (n.kind === "gorev_atandi")
    return <span className="text-ink">{n.actor_id ? nameOf(n.actor_id) : "Biri"} sana görev atadı: {title}{n.tag_name && <span className="text-ink-muted"> ({n.tag_name} etiketiyle)</span>}</span>;
  if (n.kind === "gorev_yaklasan") return <span className="text-ink">Bitiş tarihi yaklaşıyor: {title}</span>;
  return <span className="text-err">Görev gecikti: {title}</span>;
}
