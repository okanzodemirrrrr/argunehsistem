"use client";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { Check, Search, Tag as TagIcon, UserPlus, X } from "lucide-react";
import type { Profile } from "@/lib/types";
import { tagCls, type Pick, type TeamTag } from "@/lib/tasks";
import { TagBadge } from "./parts";

type Props = {
  profiles: Profile[];
  value: Pick[];
  onChange: (v: Pick[]) => void;
  tags: TeamTag[];                       // aktif etiketler
  holders: (tagId: string) => string[];
  tagsOf: (userId: string) => TeamTag[];
  tagById: (id: string | null | undefined) => TeamTag | undefined;
  canOthers: boolean;                    // başkasına atayabilir mi
  meId: string;
};

const nm = (p: Profile) => p.full_name || p.email;

/** "Atananlar": aranabilir çoklu seçici + "Etikete göre ekle" (tek tık, birleşim, tekrar tık kaldırmaz) */
export function AssigneePicker({ profiles, value, onChange, tags, holders, tagsOf, tagById, canOthers, meId }: Props) {
  const [q, setQ] = useState("");
  const [panel, setPanel] = useState(false); // mobil tam ekran seçim paneli
  const [summary, setSummary] = useState("");
  const selected = useMemo(() => new Set(value.map((v) => v.user_id)), [value]);
  const byId = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const pool = canOthers ? profiles : profiles.filter((p) => p.id === meId);
  const filtered = pool.filter((p) => {
    const s = q.trim().toLocaleLowerCase("tr");
    if (!s) return true;
    return nm(p).toLocaleLowerCase("tr").includes(s) || tagsOf(p.id).some((t) => t.name.toLocaleLowerCase("tr").includes(s));
  });

  const toggle = (id: string) => {
    setSummary("");
    onChange(selected.has(id) ? value.filter((v) => v.user_id !== id) : [...value, { user_id: id, tag_id: null }]);
  };
  const remove = (id: string) => { setSummary(""); onChange(value.filter((v) => v.user_id !== id)); };
  const addTag = (t: TeamTag) => {
    const ids = holders(t.id).filter((id) => byId.has(id));
    const fresh = ids.filter((id) => !selected.has(id));
    onChange([...value, ...fresh.map((user_id) => ({ user_id, tag_id: t.id }))]);
    setSummary(fresh.length
      ? `${t.name} etiketiyle ${fresh.length} kişi eklendi: ${fresh.map((id) => nm(byId.get(id)!)).join(", ")}`
      : `${t.name} etiketindeki herkes zaten ekli`);
  };
  const fromTags = value.filter((v) => v.tag_id).length;

  const list = (
    <div role="listbox" aria-multiselectable="true" aria-label="Üyeler" className="divide-y divide-line">
      {filtered.map((p) => {
        const on = selected.has(p.id);
        return (
          <button key={p.id} type="button" role="option" aria-selected={on} onClick={() => toggle(p.id)} data-option={p.id}
            className={clsx("flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-surface-2", on && "bg-glow")}>
            <span className={clsx("flex h-5 w-5 shrink-0 items-center justify-center rounded border", on ? "border-accent bg-accent text-on-accent" : "border-line-strong")}>{on && <Check size={13} />}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-ink">{nm(p)}{p.id === meId && <span className="text-ink-muted"> (sen)</span>}</span>
              {tagsOf(p.id).length > 0 && <span className="mt-0.5 flex flex-wrap gap-1">{tagsOf(p.id).map((t) => <TagBadge key={t.id} small name={t.name} token={t.color_token} />)}</span>}
            </span>
          </button>
        );
      })}
      {!filtered.length && <p className="px-3 py-4 text-center text-sm text-ink-muted">Eşleşen üye yok</p>}
    </div>
  );

  const tagRow = canOthers && (
    <div>
      <div className="mb-1 text-xs font-medium text-ink-muted">Etikete göre ekle</div>
      <div className="flex flex-wrap gap-1.5" data-testid="tag-add-row">
        {tags.map((t) => {
          const n = holders(t.id).filter((id) => byId.has(id)).length;
          return (
            <button key={t.id} type="button" disabled={!n} onClick={() => addTag(t)} data-tag-add={t.name}
              title={n ? `${t.name} etiketli ${n} kişinin hepsini ekle` : "Bu etikete sahip üye yok"}
              className={clsx("inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-xs font-medium ring-1 ring-inset transition-[filter] hover:brightness-125 disabled:cursor-not-allowed disabled:hover:brightness-100 sm:min-h-9", n ? tagCls(t.color_token) : "bg-transparent text-ink-muted ring-line")}>
              <TagIcon size={12} aria-hidden /> {t.name} <span className="font-normal">· {n ? n : "üye yok"}</span>
            </button>
          );
        })}
        {!tags.length && <span className="text-xs text-ink-muted">Etiket yok</span>}
      </div>
      {summary && <p className="mt-1.5 text-xs text-ok" role="status" data-testid="tag-summary">{summary}</p>}
      <p className="mt-1 text-xs text-ink-muted">Etiket o anki üyelere uygulanır; etiketi sonradan alan üye bu görevi otomatik almaz.</p>
    </div>
  );

  return (
    <div className="space-y-2" data-testid="assignee-picker">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-muted">Atananlar {value.length > 0 && <span className="text-ink">· {value.length} kişi</span>}</span>
        {fromTags > 0 && (
          <button type="button" onClick={() => { setSummary(""); onChange(value.filter((v) => !v.tag_id)); }} className="min-h-9 text-xs text-accent hover:underline" data-testid="clear-tag-picks">
            Etiketten eklenenleri temizle
          </button>
        )}
      </div>

      {/* Seçilenler: çip + x */}
      <div className="flex flex-wrap gap-1.5" data-testid="assignee-chips">
        {value.map((v) => {
          const p = byId.get(v.user_id);
          const t = tagById(v.tag_id);
          return (
            <span key={v.user_id} data-chip={v.user_id} className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-surface-2 py-0.5 pl-2.5 pr-0.5 text-sm text-ink">
              {p ? nm(p) : "Silinmiş üye"}
              {t && <TagBadge small name={t.name} token={t.color_token} />}
              <button type="button" onClick={() => remove(v.user_id)} aria-label={`Kaldır: ${p ? nm(p) : ""}`} className="flex h-11 w-11 items-center justify-center rounded-full text-ink-muted hover:bg-err/10 hover:text-err sm:h-7 sm:w-7"><X size={14} /></button>
            </span>
          );
        })}
        {!value.length && <span className="text-sm text-ink-muted">Henüz kimse seçilmedi (görev &ldquo;Atanmadı&rdquo; görünür).</span>}
      </div>

      {tagRow}

      {/* Masaüstü: arama + liste */}
      <div className="hidden rounded-md border border-line sm:block">
        <label className="flex items-center gap-2 border-b border-line px-3">
          <Search size={14} className="text-ink-muted" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Üye veya etiket ara" aria-label="Üye ara" className="h-9 w-full bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none" data-testid="assignee-search" />
        </label>
        <div className="max-h-52 overflow-y-auto">{list}</div>
      </div>

      {/* Mobil: tam ekran seçim paneli */}
      <button type="button" onClick={() => setPanel(true)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-line-strong text-sm text-ink sm:hidden" data-testid="open-picker">
        <UserPlus size={16} /> Kişi seç
      </button>
      {panel && (
        <div className="fixed inset-0 z-[70] flex flex-col bg-surface sm:hidden" role="dialog" aria-modal="true" aria-label="Kişi seç" data-testid="picker-panel">
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <span className="font-semibold text-ink">Kişi seç · {value.length}</span>
            <button type="button" onClick={() => setPanel(false)} className="flex h-11 items-center rounded-md bg-accent px-4 text-sm font-medium text-on-accent">Tamam</button>
          </div>
          <label className="flex items-center gap-2 border-b border-line px-3">
            <Search size={14} className="text-ink-muted" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Üye veya etiket ara" aria-label="Üye ara" className="h-11 w-full bg-transparent text-sm text-ink placeholder:text-ink-muted focus:outline-none" />
          </label>
          <div className="space-y-2 border-b border-line p-3">{tagRow}</div>
          <div className="flex-1 overflow-y-auto">{list}</div>
        </div>
      )}
      {!canOthers && <p className="text-xs text-ink-muted">Sadece kendinize görev atayabilirsiniz; başkasına atama admin&apos;dedir.</p>}
    </div>
  );
}
