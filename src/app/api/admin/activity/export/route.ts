import { getMember, unauthorized, forbidden } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { applyEventFilters } from "@/lib/activity-filters";
import { EVENT_LABELS, describeTarget, formatDateTime, type MemberEvent } from "@/lib/activity";

const csv = (v: unknown) => {
  const s = String(v ?? "");
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Tüm hareketler CSV (sadece admin). Sayfadaki filtrelerin aynısı uygulanır; en fazla 20.000 satır. */
export async function GET(req: Request) {
  const me = await getMember();
  if (!me) return unauthorized();
  if (me.role !== "admin") return forbidden();
  const sp = new URL(req.url).searchParams;
  const f = { user: sp.get("user") ?? undefined, type: sp.get("type") ?? undefined, from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined, q: sp.get("q") ?? undefined };
  const admin = supabaseAdmin();
  const { data: profiles } = await admin.from("profiles").select("id,full_name,email");
  const nameOf = (id: string | null | undefined) => {
    if (!id) return "—";
    const p = profiles?.find((x) => x.id === id);
    return p ? p.full_name || p.email : "Silinmiş üye";
  };
  const rows: MemberEvent[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await applyEventFilters(admin.from("member_events").select("*"), f).order("created_at", { ascending: false }).range(from, from + 999);
    if (error) return new Response(error.message, { status: 400 });
    rows.push(...((data ?? []) as MemberEvent[]));
    if (!data || data.length < 1000) break;
  }
  const head = ["Zaman (İstanbul)", "Üye", "Olay", "Olay kodu", "Hedef", "Tekrar", "Son zaman"];
  const lines = rows.map((e) => [formatDateTime(e.created_at), e.user_id ? nameOf(e.user_id) : "(eşleşmeyen e-posta)", EVENT_LABELS[e.event_type] ?? e.event_type, e.event_type,
    describeTarget(e, nameOf), e.repeat_count, e.repeat_count > 1 ? formatDateTime(e.last_at) : ""].map(csv).join(";"));
  const body = "\uFEFF" + [head.join(";"), ...lines].join("\r\n");
  return new Response(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="uye-hareketleri-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
  });
}
