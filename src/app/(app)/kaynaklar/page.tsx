"use client";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ExternalLink, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useApp } from "@/components/AppShell";
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Modal, PageHeader, Select, Spinner, Textarea } from "@/components/ui";

const RESOURCE_CATEGORIES = ["Şartname", "Makale", "Veri sayfası", "Video", "Ders/Eğitim", "Yazılım/Araç", "Web sitesi", "Diğer"] as const;
type Category = (typeof RESOURCE_CATEGORIES)[number];
type Resource = {
  id: string; title: string; url: string; category: Category; description: string;
  created_by: string | null; created_at: string; updated_at: string; updated_by: string | null;
};
type Draft = { title: string; url: string; category: Category; description: string };
const EMPTY: Draft = { title: "", url: "", category: "Diğer", description: "" };

/** Yalnızca http/https; "www." ile başlıyorsa https eklenir. Geçersizse null. */
function normalizeUrl(raw: string): string | null {
  let v = raw.trim();
  if (!v) return null;
  if (/^www\./i.test(v)) v = "https://" + v;
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (/\s/.test(v)) return null;
    return u.toString();
  } catch { return null; }
}
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
const isMissing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "PGRST205" || e.code === "42P01" || /project_resources/.test(e.message ?? ""));

export default function ResourcesPage() {
  const sb = supabaseBrowser();
  const { me, nameOf } = useApp();
  const isAdmin = me.role === "admin";
  const [items, setItems] = useState<Resource[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [editing, setEditing] = useState<Resource | "new" | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await sb.from("project_resources").select("*").order("created_at", { ascending: false });
    setMissing(isMissing(error));
    setItems((data as Resource[]) ?? []);
  }, [sb]);

  useEffect(() => {
    void load();
    const ch = sb.channel("kaynaklar-" + Math.random().toString(36).slice(2))
      .on("postgres_changes", { event: "*", schema: "public", table: "project_resources" }, () => void load())
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, load]);

  const visible = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase("tr");
    return (items ?? []).filter((r) => (!cat || r.category === cat) &&
      (!needle || [r.title, r.description, r.url, r.category].some((s) => s.toLocaleLowerCase("tr").includes(needle))));
  }, [items, q, cat]);

  const canEdit = (r: Resource) => isAdmin || r.created_by === me.id;

  return (
    <div className="min-w-0">
      <PageHeader title="Kaynaklar" subtitle="Projeyle ilgili linkler ve her kaynakta hangi bilgileri bulabileceğimiz."
        actions={!missing && <Button onClick={() => setEditing("new")} className="min-h-11 sm:min-h-9" data-testid="resource-new"><Plus size={15} /> Kaynak ekle</Button>} />

      {missing ? (
        <div className="rounded-md bg-warn/10 px-3 py-2 text-sm text-warn ring-1 ring-warn/35" data-testid="resources-missing">
          Kaynaklar tablosu bulunamadı. Supabase SQL Editor&apos;de <code>supabase/migrations/011_project_resources.sql</code> dosyasını çalıştırın.
        </div>
      ) : !items ? <div className="flex justify-center p-10"><Spinner /></div> : (
        <>
          {items.length > 0 && (
            <Card className="mb-4 grid grid-cols-1 gap-2 p-3 sm:grid-cols-[1fr_14rem]">
              <label className="flex items-center gap-2 rounded-md border border-line-strong bg-field px-3">
                <Search size={14} className="text-ink-muted" aria-hidden />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Başlık, açıklama veya linkte ara" aria-label="Kaynak ara"
                  className="h-11 w-full bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none sm:h-9" data-testid="resource-search" />
              </label>
              <Select aria-label="Kategoriye göre" value={cat} onChange={(e) => setCat(e.target.value)} className="h-11 sm:h-9" data-testid="resource-filter">
                <option value="">Tüm kategoriler</option>
                {RESOURCE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </Select>
            </Card>
          )}
          {!items.length ? (
            <Card className="p-8 text-center" data-testid="resources-empty">
              <p className="mb-3 text-sm text-ink-muted">Henüz kaynak eklenmedi. Projede işine yarayan bir linki ve içinde ne olduğunu ekle.</p>
              <Button onClick={() => setEditing("new")} className="min-h-11 sm:min-h-9"><Plus size={15} /> İlk kaynağı ekle</Button>
            </Card>
          ) : !visible.length ? <Empty>Bu aramaya uyan kaynak yok.</Empty> : (
            <ul className="grid gap-3 lg:grid-cols-2" data-testid="resource-list">
              {visible.map((r) => <ResourceCard key={r.id} r={r} addedBy={nameOf(r.created_by)} canEdit={canEdit(r)} onEdit={() => setEditing(r)} onDeleted={() => void load()} />)}
            </ul>
          )}
        </>
      )}

      {editing && <ResourceForm resource={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
    </div>
  );
}

function ResourceCard({ r, addedBy, canEdit, onEdit, onDeleted }: { r: Resource; addedBy: string; canEdit: boolean; onEdit: () => void; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setBusy(true); setError("");
    const { data, error } = await supabaseBrowser().from("project_resources").delete().eq("id", r.id).select("id");
    setBusy(false);
    if (error) return setError(error.message);
    if (!data?.length) return setError("Kaynak silinemedi: silme yetkin yok ya da kaynak zaten silinmiş.");
    onDeleted();
  }

  return (
    <li data-resource={r.id}>
      <Card className="flex h-full flex-col p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <a href={r.url} target="_blank" rel="noopener noreferrer" className="group inline-flex items-start gap-1.5 font-semibold text-ink hover:text-accent" data-testid="resource-link">
              <span className="break-words">{r.title}</span>
              <ExternalLink size={14} className="mt-1 shrink-0 text-ink-muted group-hover:text-accent" aria-hidden />
              <span className="sr-only">(yeni sekmede açılır)</span>
            </a>
            <div className="mt-0.5 truncate text-xs text-ink-muted">{hostOf(r.url)}</div>
          </div>
          <Badge>{r.category}</Badge>
        </div>
        <div className="mt-3 flex-1">
          <div className="mb-1 text-xs font-medium text-ink-muted">Bu kaynakta neler var</div>
          {r.description
            ? <p className="whitespace-pre-wrap break-words text-sm text-ink" data-testid="resource-desc">{r.description}</p>
            : <p className="text-sm italic text-ink-muted">Açıklama eklenmemiş.</p>}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs text-ink-muted">
          <span>Ekleyen: {addedBy} · {new Date(r.created_at).toLocaleDateString("tr-TR")}</span>
          {canEdit && !confirm && (
            <span className="flex gap-1">
              <Button variant="ghost" size="sm" onClick={onEdit} className="min-h-11 sm:min-h-0" data-testid="resource-edit"><Pencil size={13} /> Düzenle</Button>
              <Button variant="ghost" size="sm" onClick={() => setConfirm(true)} className="min-h-11 text-err hover:bg-err/10 sm:min-h-0" data-testid="resource-delete"><Trash2 size={13} /> Sil</Button>
            </span>
          )}
        </div>
        {confirm && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-err/40 bg-err/5 p-3" role="alertdialog" aria-label="Kaynak silme onayı" data-testid="resource-delete-confirm">
            <p className="w-full text-sm text-ink sm:w-auto sm:flex-1">Bu kaynak listeden kalıcı olarak silinecek. Emin misin?</p>
            <Button variant="ghost" onClick={() => setConfirm(false)} disabled={busy} className="min-h-11 sm:min-h-0">Vazgeç</Button>
            <Button variant="danger" onClick={() => void remove()} disabled={busy} className="min-h-11 sm:min-h-0" data-testid="resource-delete-yes"><Trash2 size={14} /> {busy ? "Siliniyor…" : "Evet, sil"}</Button>
          </div>
        )}
        <div className="mt-2"><ErrorText>{error}</ErrorText></div>
      </Card>
    </li>
  );
}

function ResourceForm({ resource, onClose, onSaved }: { resource: Resource | null; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Draft>(resource ? { title: resource.title, url: resource.url, category: resource.category, description: resource.description } : EMPTY);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const url = normalizeUrl(d.url);
    const title = d.title.trim();
    if (!title) return setError("Başlık gerekli.");
    if (!url) return setError("Geçerli bir link girin (http:// veya https:// ile başlamalı).");
    setBusy(true); setError("");
    const row = { title, url, category: d.category, description: d.description.trim() };
    const sb = supabaseBrowser();
    const { data, error } = resource
      ? await sb.from("project_resources").update(row).eq("id", resource.id).select("id")
      : await sb.from("project_resources").insert(row).select("id");
    setBusy(false);
    if (error) return setError(error.message);
    if (!data?.length) return setError("Kaydedilemedi: bu kaynağı düzenleme yetkin yok.");
    onSaved();
  }

  return (
    <Modal open onClose={onClose} title={resource ? "Kaynağı düzenle" : "Kaynak ekle"}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3" data-testid="resource-form">
        <Field label="Başlık">
          <Input value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} maxLength={200} required autoFocus className="h-11 sm:h-9" placeholder="Örn. TEKNOFEST Elektronik Harp şartnamesi" data-testid="resource-title" />
        </Field>
        <Field label="Link">
          <Input type="text" inputMode="url" autoComplete="url" spellCheck={false} value={d.url} onChange={(e) => setD({ ...d, url: e.target.value })} maxLength={2000} required className="h-11 sm:h-9" placeholder="https://…" data-testid="resource-url" />
        </Field>
        <Field label="Kategori">
          <Select value={d.category} onChange={(e) => setD({ ...d, category: e.target.value as Category })} className="h-11 sm:h-9" data-testid="resource-category">
            {RESOURCE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Bu kaynakta neler var?" hint="Hangi bilgiyi burada bulabiliriz? Örn. puanlama tablosu s. 12, frekans bantları, örnek devre şeması.">
          <Textarea value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} maxLength={4000} rows={5} data-testid="resource-description" />
        </Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} className="min-h-11 sm:min-h-0">Vazgeç</Button>
          <Button type="submit" disabled={busy} className="min-h-11 sm:min-h-0" data-testid="resource-save">{busy ? "Kaydediliyor…" : "Kaydet"}</Button>
        </div>
      </form>
    </Modal>
  );
}
