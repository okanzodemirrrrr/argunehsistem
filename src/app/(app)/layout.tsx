import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";

function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="h-5 w-5 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
    </div>
  );
}

// Tüm uygulama sayfaları istemcide, oturuma göre çizilir; kabuk Suspense içinde akar.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
