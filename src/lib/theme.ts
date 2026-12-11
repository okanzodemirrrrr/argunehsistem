"use client";
/**
 * CSS dışında renk gereken yerler (3D sahne vb.) için tema değişkenini okur.
 * Tek kaynak src/app/globals.css @theme bloğudur; buradaki yedekler sadece SSR/ilk boyama içindir.
 */
export function themeColor(name: "canvas" | "surface" | "line" | "line-strong" | "ink" | "ink-muted" | "accent" | "ember", fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();
  return v || fallback;
}
