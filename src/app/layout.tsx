import type { Metadata, Viewport } from "next";
import { Chakra_Petch, Geist_Mono, Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin", "latin-ext"] });
const chakra = Chakra_Petch({ variable: "--font-chakra", subsets: ["latin", "latin-ext"], weight: ["500", "600", "700"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin", "latin-ext"] });

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "ARGUN EH",
  description: "ARGUN EH — TEKNOFEST 2026 Elektronik Harp takımı iç çalışma alanı",
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
      { url: "/argun-eh-logo-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    title: "ARGUN EH",
    description: "TEKNOFEST 2026 Elektronik Harp takımı",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "ARGUN EH logosu" }],
    type: "website",
  },
};

export const viewport: Viewport = { themeColor: "#070707", colorScheme: "dark" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr" className={`${inter.variable} ${chakra.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full bg-canvas text-ink">{children}</body>
    </html>
  );
}
