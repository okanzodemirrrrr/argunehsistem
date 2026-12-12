"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { UserPlus, Trash2, Shield, Tags, Zap, Archive, ArchiveRestore, Plus } from "lucide-react";
import { useApp } from "@/components/AppShell";
import { Badge, Button, Card, ErrorText, Field, Input, Modal, PageHeader, Select } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/client";
import { TAG_TOKENS, tagCls, useTags, type TeamTag } from "@/lib/tasks";
import { TagBadge, UntaggedBadge } from "@/components/tasks/parts";
import type { Profile } from "@/lib/types";

function randomPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const arr = new Uint32Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr, (n) => chars[n % chars.length]).join("");
}

export default function Members() {
  const sb = supabaseBrowser();
  const router = useRouter();
  const { me, profiles, reloadProfiles } = useApp();
  const isAdmin = me.role === "admin";
  const tagApi = useTags();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ full_name: "", email: "", password: "", role: "member" });
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<string>(""); // "" | tagId | "none"
  const [manage, setManage] = useState(false);
  const [canAssign, setCanAssign] = useState(isAdmin);

  useEffect(() => {
    if (isAdmin) return;
    sb.from("app_settings").select("members_can_assign").eq("id", 1).maybeSingle()
      .then(({ data }) => setCanAssign(!!(data as { members_can_assign?: boolean } | null)?.members_can_assign));
  }, [sb, isAdmin]);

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
  async function toggleTag(userId: string, tag: TeamTag, on: boolean) {
    const { error } = await sb.rpc("member_tag_set", { p_user: userId, p_tag: tag.id, p_on: on });
    if (error) return alert(error.message);
    void tagApi.reload();
  }

  const ids = new Set(profiles.map((p) => p.id));
  const countOf = (tagId: string) => tagApi.holders(tagId).filter((id) => ids.has(id)).length;
  const untagged = profiles.filter((p) => !tagApi.tagsOf(p.id).some((t) => !t.archived_at));
  const shown = filter === "none" ? untagged : filter ? profiles.filter((p) => tagApi.holders(filter).includes(p.id)) : profiles;
  const filterTag = filter && filter !== "none" ? tagApi.tagById(filter) : undefined;
  const fchip = (on: boolean) => clsx("inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm ring-1 ring-inset sm:min-h-9", on ? "bg-accent/15 text-accent ring-accent/60" : "text-ink-muted ring-line-strong hover:text-ink");

  const tagCell = (p: Profile) => {
    const mine = tagApi.tagsOf(p.id);
    if (!isAdmin) return mine.length ? <div className="flex flex-wrap gap-1">{mine.map((t) => <TagBadge key={t.id} name={t.name} token={t.color_token} archived={!!t.archived_at} />)}</div> : <UntaggedBadge />;
    return (
      <div className="flex flex-wrap gap-1" role="group" aria-label={`${p.full_name || p.email} etiketleri`}>
        {tagApi.active.map((t) => {
          const on = mine.some((m) => m.id === t.id);
          return (
            <button key={t.id} type="button" aria-pressed={on} onClick={() => void toggleTag(p.id, t, !on)} data-member-tag={t.name}
              className={clsx("inline-flex min-h-11 items-center rounded-full px-2.5 text-xs ring-1 ring-inset transition-colors sm:min-h-8", on ? clsx(tagCls(t.color_token), "font-medium") : "text-ink-muted ring-line hover:text-ink")}>
              {on ? "✓ " : ""}{t.name}
            </button>
          );
        })}
        {mine.filter((t) => t.archived_at).map((t) => <TagBadge key={t.id} name={t.name} token={t.color_token} archived />)}
        {!mine.some((t) => !t.archived_at) && <UntaggedBadge />}
      </div>
    );
  };

  return (
    <div>
      <PageHeader
        title="Üyeler"
        subtitle={`${profiles.length} kişi`}
        actions={isAdmin && (
          <>
            {!tagApi.missing && <Button variant="secondary" className="min-h-11 sm:min-h-0" onClick={() => setManage(true)} data-testid="manage-tags"><Tags size={16} /> Etiketleri yönet</Button>}
            <Button className="min-h-11 sm:min-h-0" onClick={() => { setOpen(true); setCreated(null); setForm((f) => ({ ...f, password: randomPassword() })); }}><UserPlus size={16} /> Üye ekle</Button>
          </>
        )}
      />

      {tagApi.missing ? (
        isAdmin && <p className="mb-3 text-sm text-ink-muted">Etiketler için Supabase&apos;de <code>009_task_assignment.sql</code> çalıştırılmalı.</p>
      ) : (
        <div className="mb-3 space-y-2" data-testid="member-filters">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={!filter} className={fchip(!filter)} onClick={() => setFilter("")}>Tümü · {profiles.length}</button>
            {tagApi.active.map((t) => (
              <button key={t.id} type="button" aria-pressed={filter === t.id} className={fchip(filter === t.id)} onClick={() => setFilter(t.id)} data-filter-tag={t.name}>
                {t.name} · <span data-testid={`count-${t.name}`}>{countOf(t.id)}</span>
              </button>
            ))}
            <button type="button" aria-pressed={filter === "none"} className={fchip(filter === "none")} onClick={() => setFilter("none")} data-filter-tag="Etiketsiz">Etiketsiz · {untagged.length}</button>
          </div>
          {filterTag && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
              <span>{filterTag.name} etiketi olanlar: {shown.length}</span>
              {canAssign && shown.length > 0 && (
                <Button size="sm" className="min-h-11 sm:min-h-0" onClick={() => router.push(`/gorevler?hizli=${filterTag.id}`)} data-testid="tag-quick-task"><Zap size={14} /> Bu etiketteki herkese görev ver</Button>
              )}
              {!shown.length && <span>Bu etikete sahip üye yok</span>}
            </div>
          )}
        </div>
      )}

      {/* Masaüstü tablo */}
      <Card className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-left text-xs text-ink-muted">
            <tr><th className="px-4 py-2 font-medium">Ad</th><th className="px-4 py-2 font-medium">E-posta</th><th className="px-4 py-2 font-medium">Rol</th>{!tagApi.missing && <th className="px-4 py-2 font-medium">Etiketler</th>}<th className="px-4 py-2 font-medium" title="Sistem Özeti sayfasını düzenleyebilir">İçerik yetkisi</th><th className="px-4 py-2 font-medium">Katılım</th>{isAdmin && <th />}</tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((p) => (
              <tr key={p.id} data-member-row={p.id}>
                <td className="px-4 py-2.5 font-medium">{p.full_name || "—"} {p.id === me.id && <span className="text-xs font-normal text-ink-muted">(sen)</span>}</td>
                <td className="px-4 py-2.5 text-ink-muted">{p.email}</td>
                <td className="px-4 py-2.5">
                  {isAdmin && p.id !== me.id ? (
                    <Select className="h-8 w-32" value={p.role} onChange={(e) => changeRole(p.id, e.target.value)}>
                      <option value="member">Üye</option><option value="admin">Admin</option>
                    </Select>
                  ) : p.role === "admin" ? <Badge className="bg-accent/10 text-accent ring-accent/35"><Shield size={11} /> Admin</Badge> : <Badge>Üye</Badge>}
                </td>
                {!tagApi.missing && <td className="px-4 py-2.5" data-testid={`tags-${p.id}`}>{tagCell(p)}</td>}
                <td className="px-4 py-2.5">
                  {p.role === "admin" ? <span className="text-xs text-ink-muted">her zaman</span> : isAdmin ? (
                    <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                      <input type="checkbox" className="h-4 w-4 accent-accent" checked={!!p.can_edit_content} onChange={(e) => toggleContent(p.id, e.target.checked)} />
                      Sistem Özeti
                    </label>
                  ) : p.can_edit_content ? <Badge>Sistem Özeti</Badge> : <span className="text-xs text-ink-muted">—</span>}
                </td>
                <td className="px-4 py-2.5 text-ink-muted">{new Date(p.created_at).toLocaleDateString("tr-TR")}</td>
                {isAdmin && (
                  <td className="px-4 py-2.5 text-right">
                    {p.id !== me.id && <button onClick={() => remove(p.id, p.full_name || p.email)} className="rounded p-1.5 text-ink-muted hover:bg-err/10 hover:text-err" aria-label="Sil"><Trash2 size={15} /></button>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p className="p-6 text-center text-sm text-ink-muted">Bu etikete sahip üye yok</p>}
      </Card>

      {/* Mobil kartlar */}
      <div className="space-y-2 md:hidden">
        {shown.map((p) => (
          <Card key={p.id} className="p-3" data-member-card={p.id}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium text-ink">{p.full_name || "—"} {p.id === me.id && <span className="text-xs font-normal text-ink-muted">(sen)</span>}</div>
                <div className="truncate text-xs text-ink-muted">{p.email}</div>
              </div>
              {p.role === "admin" ? <Badge className="bg-accent/10 text-accent ring-accent/35"><Shield size={11} /> Admin</Badge> : <Badge>Üye</Badge>}
            </div>
            {!tagApi.missing && <div className="mt-2">{tagCell(p)}</div>}
            {isAdmin && p.id !== me.id && (
              <div className="mt-2 flex items-center gap-2">
                <Select className="h-11 flex-1" value={p.role} onChange={(e) => changeRole(p.id, e.target.value)} aria-label="Rol"><option value="member">Üye</option><option value="admin">Admin</option></Select>
                <button onClick={() => remove(p.id, p.full_name || p.email)} className="flex h-11 w-11 items-center justify-center rounded text-ink-muted hover:bg-err/10 hover:text-err" aria-label="Sil"><Trash2 size={16} /></button>
              </div>
            )}
          </Card>
        ))}
        {!shown.length && <p className="p-6 text-center text-sm text-ink-muted">Bu etikete sahip üye yok</p>}
      </div>
      {!isAdmin && <p className="mt-3 text-sm text-ink-muted">Üye ekleme, silme ve etiketler sadece takım kaptanındadır.</p>}

      {manage && <TagManager tags={tagApi.tags} countOf={countOf} onClose={() => setManage(false)} onChanged={() => void tagApi.reload()} />}

      <Modal open={open} onClose={() => setOpen(false)} title="Yeni üye">
        {created ? (
          <div className="space-y-3 text-sm">
            <p>Hesap oluşturuldu. Bu bilgileri üyeye özelden iletin; ilk girişte <b>Profilim</b> sayfasından şifresini değiştirsin.</p>
            <div className="rounded-md bg-surface-2 p-3 font-mono text-xs">E-posta: {created.email}<br />Geçici şifre: {created.password}</div>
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

/** Admin: etiket ekle, yeniden adlandır, renk belirteci seç, arşivle */
function TagManager({ tags, countOf, onClose, onChanged }: { tags: TeamTag[]; countOf: (id: string) => number; onClose: () => void; onChanged: () => void }) {
  const sb = supabaseBrowser();
  const [edits, setEdits] = useState<Record<string, { name: string; color: string }>>({});
  const [fresh, setFresh] = useState({ name: "", color: "neutral" });
  const [error, setError] = useState("");
  const val = (t: TeamTag) => edits[t.id] ?? { name: t.name, color: t.color_token };

  async function rpc(fn: string, args: Record<string, unknown>) {
    setError("");
    const { error } = await sb.rpc(fn, args);
    if (error) { setError(error.message); return false; }
    onChanged();
    return true;
  }
  const colorSelect = (value: string, onChange: (v: string) => void, label: string) => (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-11 w-36 sm:h-9">
      {Object.entries(TAG_TOKENS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
    </Select>
  );

  return (
    <Modal open onClose={onClose} title="Etiketleri yönet" wide>
      <div className="space-y-3" data-testid="tag-manager">
        <ul className="divide-y divide-line">
          {tags.map((t) => {
            const v = val(t);
            const dirty = v.name !== t.name || v.color !== t.color_token;
            return (
              <li key={t.id} className="flex flex-wrap items-center gap-2 py-2" data-manage-tag={t.name}>
                <Input aria-label="Etiket adı" value={v.name} maxLength={40} onChange={(e) => setEdits({ ...edits, [t.id]: { ...v, name: e.target.value } })} className="h-11 w-40 sm:h-9" disabled={!!t.archived_at} />
                {colorSelect(v.color, (c) => setEdits({ ...edits, [t.id]: { ...v, color: c } }), `${t.name} rengi`)}
                <TagBadge name={v.name || "—"} token={v.color} archived={!!t.archived_at} />
                <span className="text-xs text-ink-muted">{countOf(t.id)} üye</span>
                <span className="ml-auto flex gap-1">
                  {dirty && <Button size="sm" className="min-h-11 sm:min-h-0" onClick={async () => { if (await rpc("tag_save", { p_id: t.id, p_name: v.name, p_color: v.color })) setEdits((e) => { const n = { ...e }; delete n[t.id]; return n; }); }}>Kaydet</Button>}
                  <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-0" onClick={() => void rpc("tag_set_archived", { p_id: t.id, p_archived: !t.archived_at })} data-testid={`archive-${t.name}`}>
                    {t.archived_at ? <><ArchiveRestore size={14} /> Geri al</> : <><Archive size={14} /> Arşivle</>}
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
        <form className="flex flex-wrap items-end gap-2 border-t border-line pt-3" onSubmit={async (e) => { e.preventDefault(); if (fresh.name.trim() && await rpc("tag_save", { p_id: null, p_name: fresh.name, p_color: fresh.color })) setFresh({ name: "", color: "neutral" }); }}>
          <Field label="Yeni etiket"><Input value={fresh.name} maxLength={40} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} className="h-11 w-48 sm:h-9" data-testid="new-tag-name" /></Field>
          {colorSelect(fresh.color, (c) => setFresh({ ...fresh, color: c }), "Yeni etiket rengi")}
          <Button type="submit" className="min-h-11 sm:min-h-0" data-testid="new-tag-add"><Plus size={15} /> Ekle</Button>
        </form>
        <p className="text-xs text-ink-muted">Arşivlenen etiket yeni atamalarda görünmez; geçmiş görev atamaları ve etiket adı kayıtta kalır.</p>
        <ErrorText>{error}</ErrorText>
      </div>
    </Modal>
  );
}
