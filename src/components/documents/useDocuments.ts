"use client";
import { useCallback, useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import type { MemberDocument } from "@/lib/doc-files";

/** Belgeleri yükler; tablo yoksa (007 çalıştırılmamış) `missing` döner */
export function useDocuments(ownerId?: string) {
  const sb = supabaseBrowser();
  const [docs, setDocs] = useState<MemberDocument[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let q = sb.from("member_documents").select("*").order("created_at", { ascending: false });
    if (ownerId) q = q.eq("owner_id", ownerId);
    q.then(({ data, error }) => {
      if (error && (error.code === "PGRST205" || error.code === "42P01")) setMissing(true);
      setDocs((data as MemberDocument[]) ?? []);
    });
  }, [sb, ownerId, tick]);
  return { docs, missing, reload, tick };
}
