import type { MetadataRoute } from "next";

// Sadece tanıtım sayfası dizine açık; iç sayfalar zaten giriş korumalı ve noindex.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/panel", "/admin"] } };
}
