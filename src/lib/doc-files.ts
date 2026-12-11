/**
 * Belgelerim: izinli dosya türleri ve içerik (magic byte) doğrulaması.
 * Saf fonksiyonlar; hem tarayıcıda (hızlı geri bildirim) hem sunucuda (/api/documents/finalize, asıl karar) kullanılır.
 */

export const DOC_CATEGORIES = ["Şartname", "Makale/Kaynak", "Veri sayfası (datasheet)", "Rapor", "Not", "Görsel", "Tablo", "Diğer"] as const;
export type DocCategory = (typeof DOC_CATEGORIES)[number];

export type MemberDocument = {
  id: string;
  owner_id: string | null;
  title: string;
  description: string;
  category: DocCategory;
  tags: string[];
  kind: "dosya" | "link";
  file_path: string | null;
  original_filename: string | null;
  mime_type: string | null;
  size_bytes: number;
  sha256: string | null;
  external_url: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
};

/** Dosya başına üst sınır (MB). NEXT_PUBLIC_DOC_MAX_MB ile değişir; bucket sınırı (007 SQL) da buna uymalı. */
export const DOC_MAX_BYTES = (Number(process.env.NEXT_PUBLIC_DOC_MAX_MB) || 50) * 1024 * 1024;
export const DEFAULT_QUOTA_BYTES = 1024 * 1024 * 1024;

export type FileKind = "pdf" | "word" | "excel" | "powerpoint" | "text" | "image" | "svg" | "zip" | "model";

type TypeRule = { kind: FileKind; mime: string; check: (b: Uint8Array, size: number) => boolean; category: DocCategory };

const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, Math.min(to, b.length)));
const ZIP = (b: Uint8Array) => starts(b, [0x50, 0x4b, 0x03, 0x04]) || starts(b, [0x50, 0x4b, 0x05, 0x06]);
const OLE = (b: Uint8Array) => starts(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
/** Metin: ilk baytlarda NUL yok ve UTF-8 olarak çözülebiliyor */
function isText(b: Uint8Array) {
  if (b.includes(0)) return false;
  try { new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(0, Math.max(0, b.length - 4))); return true; } catch { return false; }
}
const textHead = (b: Uint8Array) => new TextDecoder().decode(b).replace(/^﻿/, "").trimStart();

export const TYPE_RULES: Record<string, TypeRule> = {
  pdf: { kind: "pdf", mime: "application/pdf", category: "Makale/Kaynak", check: (b) => ascii(b, 0, 1024).includes("%PDF-") },
  docx: { kind: "word", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", category: "Diğer", check: ZIP },
  doc: { kind: "word", mime: "application/msword", category: "Diğer", check: OLE },
  xlsx: { kind: "excel", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", category: "Tablo", check: ZIP },
  xls: { kind: "excel", mime: "application/vnd.ms-excel", category: "Tablo", check: OLE },
  pptx: { kind: "powerpoint", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", category: "Diğer", check: ZIP },
  ppt: { kind: "powerpoint", mime: "application/vnd.ms-powerpoint", category: "Diğer", check: OLE },
  txt: { kind: "text", mime: "text/plain", category: "Not", check: isText },
  md: { kind: "text", mime: "text/markdown", category: "Not", check: isText },
  csv: { kind: "text", mime: "text/csv", category: "Tablo", check: isText },
  png: { kind: "image", mime: "image/png", category: "Görsel", check: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  jpg: { kind: "image", mime: "image/jpeg", category: "Görsel", check: (b) => starts(b, [0xff, 0xd8, 0xff]) },
  jpeg: { kind: "image", mime: "image/jpeg", category: "Görsel", check: (b) => starts(b, [0xff, 0xd8, 0xff]) },
  webp: { kind: "image", mime: "image/webp", category: "Görsel", check: (b) => ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP" },
  // SVG depoya text/plain olarak yazılır: ham bağlantı açılsa bile tarayıcı çalıştırmaz; önizleme <img> ile (betik çalışmaz)
  svg: { kind: "svg", mime: "text/plain", category: "Görsel", check: (b) => isText(b) && /<svg[\s>]/i.test(textHead(b)) },
  zip: { kind: "zip", mime: "application/zip", category: "Diğer", check: ZIP },
  glb: { kind: "model", mime: "model/gltf-binary", category: "Diğer", check: (b) => ascii(b, 0, 4) === "glTF" },
  gltf: { kind: "model", mime: "model/gltf+json", category: "Diğer", check: (b) => isText(b) && textHead(b).startsWith("{") },
  stl: {
    kind: "model", mime: "model/stl", category: "Diğer",
    // ASCII STL "solid" ile başlar; ikili STL: 80 bayt başlık + üçgen sayısı * 50 + 84 = dosya boyu
    check: (b, size) => (isText(b) && /^solid\b/i.test(textHead(b))) || (b.length >= 84 && 84 + new DataView(b.buffer, b.byteOffset).getUint32(80, true) * 50 === size),
  },
};

export const ACCEPT = Object.keys(TYPE_RULES).map((e) => `.${e}`).join(",");
const BLOCKED = /^(exe|msi|bat|cmd|com|scr|pif|sh|bash|zsh|ps1|psm1|vbs|vbe|js|mjs|cjs|jse|wsf|wsh|hta|jar|apk|app|dll|so|dylib|bin|run|deb|rpm|dmg|pkg|iso|lnk|reg|py|pl|rb|php|html?|xhtml|svgz)$/;

export const extOf = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "");

/** Uzantı kontrolü (içerikten önce, tarayıcıda anında) */
export function checkName(name: string): string | null {
  const ext = extOf(name);
  if (!ext) return "Dosya uzantısı yok. İzinli türler: PDF, Office, TXT/MD/CSV, PNG/JPG/WEBP/SVG, ZIP, GLB/GLTF/STL.";
  if (BLOCKED.test(ext)) return `.${ext} dosyaları güvenlik nedeniyle yüklenemez (yürütülebilir veya betik dosyası).`;
  if (!TYPE_RULES[ext]) return `.${ext} türü desteklenmiyor. İzinli türler: PDF, Office, TXT/MD/CSV, PNG/JPG/WEBP/SVG, ZIP, GLB/GLTF/STL.`;
  return null;
}

/** İçerik kontrolü: ilk baytlar uzantıyla uyuşmalı ve yürütülebilir imzası taşımamalı */
export function checkContent(name: string, head: Uint8Array, size: number): string | null {
  const nameErr = checkName(name);
  if (nameErr) return nameErr;
  if (size <= 0) return "Dosya boş.";
  if (starts(head, [0x4d, 0x5a]) || starts(head, [0x7f, 0x45, 0x4c, 0x46]) || starts(head, [0xcf, 0xfa, 0xed, 0xfe]) || starts(head, [0x23, 0x21])) {
    return "Dosya içeriği yürütülebilir program veya betik; yüklenemez.";
  }
  const ext = extOf(name);
  if (!TYPE_RULES[ext].check(head, size)) return `Dosyanın içeriği .${ext} uzantısıyla uyuşmuyor (uzantısı değiştirilmiş olabilir).`;
  return null;
}

/** Depo yolu için güvenli ad: Türkçe harfler sadeleşir, yol ayırıcıları ve özel karakterler atılır */
export function sanitizeFileName(name: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };
  const base = name.split(/[\\/]/).pop() ?? "dosya";
  const ext = extOf(base);
  const stem = base.slice(0, ext ? -(ext.length + 1) : undefined)
    .replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c]).normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/-+/g, "-").replace(/^[-_.]+|[-_.]+$/g, "").slice(0, 80) || "dosya";
  return ext ? `${stem}.${ext}` : stem;
}

export const titleFromName = (name: string) => name.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 300) || "Adsız belge";
export const kindOf = (d: Pick<MemberDocument, "kind" | "original_filename">): FileKind | "link" =>
  d.kind === "link" ? "link" : TYPE_RULES[extOf(d.original_filename ?? "")]?.kind ?? "zip";

export const isHttpUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "http:" || x.protocol === "https:"; } catch { return false; } };

export function formatSize(n: number) {
  if (!n) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export const canEditDoc = (d: Pick<MemberDocument, "owner_id">, me: { id: string; role: string }) => me.role === "admin" || d.owner_id === me.id;
