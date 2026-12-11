import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** data-path'li görsellerin src'sini taze imzalı URL ile değiştirir */
export async function hydrate(html: string) {
  const paths = Array.from(new Set(Array.from(html.matchAll(/data-path="([^"]+)"/g)).map((m) => m[1])));
  if (!paths.length) return html;
  const { data } = await supabaseAdmin().storage.from("images").createSignedUrls(paths, 600);
  const map = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return html.replace(/<img\b[^>]*>/g, (tag) => {
    const p = tag.match(/data-path="([^"]+)"/)?.[1];
    const url = p && map.get(p);
    if (!url) return tag;
    return tag.replace(/\ssrc="[^"]*"/, "").replace("<img", `<img src="${url.replace(/&/g, "&amp;")}"`);
  });
}

