"use client";
import { supabaseBrowser } from "./supabase/client";

export type Bucket = "models" | "images" | "attachments";

const cache = new Map<string, { url: string; exp: number }>();

/** Özel bucket'tan imzalı URL üretir (1 saat), kısa süre önbellekler. */
export async function signedUrl(bucket: Bucket, path: string, seconds = 3600): Promise<string | null> {
  const key = `${bucket}/${path}`;
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now() + 60_000) return hit.url;
  const { data, error } = await supabaseBrowser().storage.from(bucket).createSignedUrl(path, seconds);
  if (error || !data) return null;
  cache.set(key, { url: data.signedUrl, exp: Date.now() + seconds * 1000 });
  return data.signedUrl;
}

export function safeFileName(name: string) {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
  return name.replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c]).replace(/[^a-zA-Z0-9._-]/g, "_");
}

export async function uploadFile(bucket: Bucket, folder: string, file: File) {
  const path = `${folder}/${Date.now()}_${safeFileName(file.name)}`;
  const { error } = await supabaseBrowser().storage.from(bucket).upload(path, file, {
    contentType: file.type || undefined,
    upsert: false,
  });
  if (error) throw error;
  return path;
}

export function formatBytes(n: number | null) {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
