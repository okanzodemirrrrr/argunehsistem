import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Service role istemcisi. RLS'i atlar. SADECE sunucuda (route handler) kullanılır.
 * "server-only" importu, bu dosya yanlışlıkla bir client bileşenine girerse derlemeyi kırar.
 */
export function supabaseAdmin() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY tanımlı değil");
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
