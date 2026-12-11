import Image from "next/image";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <Image src="/argun-eh-logo-720.png" alt="ARGUN EH logosu" width={320} height={312} priority
            className="logo-glow h-auto w-[280px] sm:w-[320px]" data-testid="auth-logo" />
          <div className="mt-2 font-display text-sm tracking-[0.15em] text-ink-muted">TEKNOFEST 2026 · Elektronik Harp</div>
        </div>
        <div className="tech-corner rounded-xl border border-line bg-surface p-6 shadow-2xl shadow-black/60">{children}</div>
      </div>
    </div>
  );
}
