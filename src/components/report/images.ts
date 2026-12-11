"use client";
import { supabaseBrowser } from "@/lib/supabase/client";

const WEEK = 60 * 60 * 24 * 7;

/**
 * İçerikteki <img data-path="..."> görsellerinin imzalı URL'lerini tazeler.
 * Görseller özel "images" bucket'ındadır; HTML'de kalıcı olarak sadece data-path güvenilirdir.
 */
export async function hydrateImages(html: string): Promise<string> {
  if (!html || !html.includes("data-path")) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const imgs = Array.from(doc.querySelectorAll<HTMLImageElement>("img[data-path]"));
  const paths = Array.from(new Set(imgs.map((i) => i.getAttribute("data-path")!).filter(Boolean)));
  if (!paths.length) return html;
  const { data } = await supabaseBrowser().storage.from("images").createSignedUrls(paths, WEEK);
  const map = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  imgs.forEach((i) => {
    const u = map.get(i.getAttribute("data-path")!);
    if (u) i.setAttribute("src", u);
  });
  return doc.body.innerHTML;
}

export async function signedImageUrl(path: string) {
  const { data } = await supabaseBrowser().storage.from("images").createSignedUrl(path, WEEK);
  return data?.signedUrl ?? "";
}
