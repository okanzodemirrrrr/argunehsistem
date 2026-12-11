import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Uygulama tamamen oturuma bağlı ve istemcide çizildiği için Cache Components kullanılmıyor.
  // Playwright sunucu paketine gömülmesin (PDF route'u çalışma anında yükler)
  serverExternalPackages: ["playwright", "playwright-core"],
  async redirects() {
    return [{ source: "/tyf", destination: "/raporlar/tyf", permanent: false }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
