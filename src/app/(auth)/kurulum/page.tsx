"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, ErrorText, Field, Input, Spinner } from "@/components/ui";

export default function SetupPage() {
  const [state, setState] = useState<"loading" | "open" | "closed" | "done" | "error">("loading");
  const [form, setForm] = useState({ full_name: "", email: "", password: "", password2: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/setup")
      .then((r) => r.json())
      .then((d) => {
        if (d.error) {
          setError(d.error);
          setState("error");
        } else setState(d.completed ? "closed" : "open");
      })
      .catch(() => setState("error"));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (form.password !== form.password2) return setError("Şifreler eşleşmiyor");
    setBusy(true);
    const r = await fetch("/api/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const d = await r.json();
    setBusy(false);
    if (!r.ok) return setError(d.error || "Hata");
    setState("done");
  }

  if (state === "loading") return <div className="flex justify-center py-6"><Spinner /></div>;
  if (state === "error") return <ErrorText>{error || "Sunucuya ulaşılamadı"}</ErrorText>;
  if (state === "closed" || state === "done")
    return (
      <div className="space-y-3 text-sm">
        <h1 className="text-lg font-semibold">{state === "done" ? "Kurulum tamamlandı" : "Kurulum kapalı"}</h1>
        <p className="text-ink-muted">
          {state === "done"
            ? "Admin hesabınız oluşturuldu. Bu sayfa artık kapalı."
            : "İlk admin zaten oluşturulmuş. Yeni üyeleri admin Üyeler sayfasından ekler."}
        </p>
        <Link href="/giris"><Button className="w-full">Girişe git</Button></Link>
      </div>
    );

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">İlk kurulum</h1>
        <p className="mt-1 text-sm text-ink-muted">Takım kaptanının admin hesabını oluşturun. Bu sayfa tek seferliktir; tamamlanınca kapanır.</p>
      </div>
      <Field label="Ad soyad">
        <Input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
      </Field>
      <Field label="E-posta">
        <Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
      </Field>
      <Field label="Şifre" hint="En az 10 karakter">
        <Input type="password" autoComplete="new-password" required minLength={10} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
      </Field>
      <Field label="Şifre (tekrar)">
        <Input type="password" autoComplete="new-password" required value={form.password2} onChange={(e) => setForm({ ...form, password2: e.target.value })} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={busy} className="w-full">{busy ? "Oluşturuluyor…" : "Admin hesabını oluştur"}</Button>
    </form>
  );
}
