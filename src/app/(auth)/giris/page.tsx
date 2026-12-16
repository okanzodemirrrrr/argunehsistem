"use client";
import { useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button, ErrorText, Field, Input } from "@/components/ui";
import { reportLoginFailed, startActivitySession } from "@/lib/activity-client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      if (error.message === "Invalid login credentials") reportLoginFailed(email);
      setError(error.message === "Invalid login credentials" ? "E-posta veya şifre hatalı" : error.message);
      setBusy(false);
      return;
    }
    await startActivitySession();
    window.location.href = "/panel";
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <h1 className="text-lg font-semibold">Giriş yap</h1>
      <Field label="E-posta">
        <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Field label="Şifre">
        <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "Giriş yapılıyor…" : "Giriş yap"}
      </Button>
      <p className="text-center text-xs text-ink-muted">
        Hesabı takım kaptanı açar. Kayıt yoktur.
        <br />
        <Link href="/kurulum" className="text-ink-muted hover:underline">İlk kurulum</Link>
      </p>
    </form>
  );
}
