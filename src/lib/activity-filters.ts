/** Tüm hareketler: filtreler hem sayfada (PostgREST) hem CSV dışa aktarmada aynı şekilde uygulanır */
export type EventFilters = { user?: string; type?: string; from?: string; to?: string; q?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeFilters(f: EventFilters): EventFilters {
  return {
    user: f.user && UUID.test(f.user) ? f.user : undefined,
    type: f.type && /^[a-z_]{2,40}$/.test(f.type) ? f.type : undefined,
    from: f.from && YMD.test(f.from) ? f.from : undefined,
    to: f.to && YMD.test(f.to) ? f.to : undefined,
    // PostgREST "or" sözdizimini bozabilecek karakterler atılır
    q: f.q ? f.q.replace(/[,()*%\\]/g, " ").trim().slice(0, 80) || undefined : undefined,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Q = any;

/** Tarihler İstanbul günü olarak yorumlanır (UTC+3, yaz saati yok) */
export function applyEventFilters<T>(query: T, raw: EventFilters): T {
  let q: Q = query;
  const f = normalizeFilters(raw);
  if (f.user) q = q.eq("user_id", f.user);
  if (f.type) q = q.eq("event_type", f.type);
  if (f.from) q = q.gte("created_at", `${f.from}T00:00:00+03:00`);
  if (f.to) {
    const d = new Date(`${f.to}T00:00:00+03:00`);
    d.setUTCDate(d.getUTCDate() + 1);
    q = q.lt("created_at", d.toISOString());
  }
  if (f.q) q = q.or(`target_title.ilike.*${f.q}*,route.ilike.*${f.q}*,event_type.ilike.*${f.q}*`);
  return q as T;
}

export const filtersToSearch = (f: EventFilters) => new URLSearchParams(Object.entries(normalizeFilters(f)).filter(([, v]) => v) as [string, string][]).toString();
