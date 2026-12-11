"use client";
import { useState } from "react";
import { UserPlus, Trash2, Shield } from "lucide-react";
import { useApp } from "@/components/AppShell";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, PageHeader, Select } from "@/components/ui";

function randomPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const arr = new Uint32Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join("");
}

export default function Members() {
  const { me, profiles, reloadProfiles } = useApp();
  const isAdmin = me.role === "admin";
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ full_name: "", email: "", password: "", role: "member" });
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function call(method: string, body?: unknown, query = "") {
    const r = await fetch(`/api/members${query}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Hata");
    return d;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await call("POST", form);
      setCreated({ email: form.email, password: form.password });
      setForm({ full_name: "", email: "", password: "", role: "member" });
      await reloadProfiles();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  async function toggleContent(id: string, can_edit_content: boolean) {
    try { await call("PATCH", { id, can_edit_content }); await reloadProfiles(); } catch (e) { alert((e as Error).message); }
  }
  async function changeRole(id: string, role: string) {
    try { await call("PATCH", { id, role }); await reloadProfiles(); } catch (e) { alert((e as Error).message); }
  }

  async function remove(id: string, name: string) {
    if (!confirm(`${name} takımdan silinsin mi? Hesabı tamamen kaldırılır.`)) return;
    try { await call("DELETE", undefined, `?id=${encodeURIComponent(id)}`); await reloadProfiles(); } catch (e) { alert((e as Error).message); }
  }

  return (
    <div>
      <PageHeader
        title="Üyeler"
        subtitle={`${profiles.length} kişi`}
        actions={isAdmin && <Button onClick={() => { setOpen(true); setCreated(null); setForm((f) => ({ ...f, password: randomPassword() })); }}><UserPlus size={16} /> Üye ekle</Button>}
      />
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr><th className="px-4 py-2 font-medium">Ad</th><th className="px-4 py-2 font-medium">E-posta</th><th className="px-4 py-2 font-medium">Rol</th><th className="px-4 py-2 font-medium" title="Sistem Özeti sayfasını düzenleyebilir">İçerik yetkisi</th><th className="px-4 py-2 font-medium">Katılım</th>{isAdmin && <th />}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {profiles.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-2.5 font-medium">{p.full_name || "—"} {p.id === me.id && <span className="text-xs font-normal text-slate-400">(sen)</span>}</td>
                <td className="px-4 py-2.5 text-slate-600">{p.email}</td>
                <td className="px-4 py-2.5">
                  {isAdmin && p.id !== me.id ? (
                    <Select className="h-8 w-32" value={p.role} onChange={(e) => changeRole(p.id, e.target.value)}>
                      <option value="member">Üye</option><option value="admin">Admin</option>
                    </Select>
                  ) : p.role === "admin" ? <Badge className="bg-teal-50 text-teal-800 ring-teal-200"><Shield size={11} /> Admin</Badge> : <Badge>Üye</Badge>}
                </td>
                <td className="px-4 py-2.5">
                  {p.role === "admin" ? <span className="text-xs text-slate-400">her zaman</span> : isAdmin ? (
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={!!p.can_edit_content} onChange={(e) => toggleContent(p.id, e.target.checked)} />
                      Sistem Özeti
                    </label>
                  ) : p.can_edit_content ? <Badge>Sistem Özeti</Badge> : <span className="text-xs text-slate-400">—</span>}
                </td>
                <td className="px-4 py-2.5 text-slate-500">{new Date(p.created_at).toLocaleDateString("tr-TR")}</td>
                {isAdmin && (
                  <td className="px-4 py-2.5 text-right">
                    {p.id !== me.id && <button onClick={() => remove(p.id, p.full_name || p.email)} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label="Sil"><Trash2 size={15} /></button>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {!isAdmin && <p className="mt-3 text-sm text-slate-500">Üye ekleme ve silme sadece takım kaptanındadır.</p>}

      <Modal open={open} onClose={() => setOpen(false)} title="Yeni üye">
        {created ? (
          <div className="space-y-3 text-sm">
            <p>Hesap oluşturuldu. Bu bilgileri üyeye özelden iletin; ilk girişte <b>Profilim</b> sayfasından şifresini değiştirsin.</p>
            <div className="rounded-md bg-slate-100 p-3 font-mono text-xs">E-posta: {created.email}<br />Geçici şifre: {created.password}</div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => navigator.clipboard.writeText(`ARGUN EH girişi\nE-posta: ${created.email}\nGeçici şifre: ${created.password}\n${window.location.origin}/giris`)}>Kopyala</Button>
              <Button onClick={() => { setCreated(null); setForm((f) => ({ ...f, password: randomPassword() })); }}>Bir üye daha</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={add} className="space-y-3">
            <Field label="Ad soyad"><Input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></Field>
            <Field label="E-posta"><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Geçici şifre" className="col-span-2"><Input required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
              <Field label="Rol"><Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="member">Üye</option><option value="admin">Admin</option></Select></Field>
            </div>
            <ErrorText>{error}</ErrorText>
            <Button type="submit" disabled={busy}>{busy ? "Ekleniyor…" : "Üyeyi ekle"}</Button>
          </form>
        )}
      </Modal>
    </div>
  );
}
