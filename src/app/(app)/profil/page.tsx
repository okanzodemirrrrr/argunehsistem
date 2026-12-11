"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Button, Card, ErrorText, Field, Input, PageHeader } from "@/components/ui";

export default function ProfilePage() {
  const sb = supabaseBrowser();
  const { me, reloadProfiles } = useApp();
  const [name, setName] = useState(me.full_name);
  const [pw, setPw] = useState({ a: "", b: "" });
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setMsg(""); setError("");
    const { error } = await sb.from("profiles").update({ full_name: name.trim() }).eq("id", me.id);
    if (error) return setError(error.message);
    await reloadProfiles();
    setMsg("Ad güncellendi");
  }

  async function savePw(e: React.FormEvent) {
    e.preventDefault();
    setMsg(""); setError("");
    if (pw.a.length < 8) return setError("Şifre en az 8 karakter olmalı");
    if (pw.a !== pw.b) return setError("Şifreler eşleşmiyor");
    const { error } = await sb.auth.updateUser({ password: pw.a });
    if (error) return setError(error.message);
    setPw({ a: "", b: "" });
    setMsg("Şifre değiştirildi");
  }

  return (
    <div className="max-w-lg">
      <PageHeader title="Profilim" subtitle={`${me.email} · ${me.role === "admin" ? "Admin" : "Üye"}`} />
      {msg && <p className="mb-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{msg}</p>}
      <ErrorText>{error}</ErrorText>
      <Card className="mt-3 p-4">
        <form onSubmit={saveName} className="flex items-end gap-2">
          <Field label="Ad soyad" className="flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Button type="submit" variant="secondary">Kaydet</Button>
        </form>
      </Card>
      <Card className="mt-4 p-4">
        <form onSubmit={savePw} className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700">Şifre değiştir</h2>
          <Field label="Yeni şifre"><Input type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} /></Field>
          <Field label="Yeni şifre (tekrar)"><Input type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></Field>
          <Button type="submit">Şifreyi değiştir</Button>
        </form>
      </Card>
    </div>
  );
}
