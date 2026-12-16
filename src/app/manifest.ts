import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ARGUN EH",
    short_name: "ARGUN EH",
    description: "ARGUN EH — TEKNOFEST 2026 Elektronik Harp takımı iç çalışma alanı",
    start_url: "/panel",
    display: "standalone",
    background_color: "#070707",
    theme_color: "#070707",
    icons: [
      { src: "/argun-eh-logo-192.png", sizes: "192x192", type: "image/png" },
      { src: "/argun-eh-logo-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
