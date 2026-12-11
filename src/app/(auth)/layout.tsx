export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-900 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="text-2xl font-bold tracking-wider text-white">ARGUN EH</div>
          <div className="mt-1 text-sm text-slate-400">TEKNOFEST 2026 · Elektronik Harp</div>
        </div>
        <div className="rounded-lg bg-white p-6 shadow-xl">{children}</div>
      </div>
    </div>
  );
}
