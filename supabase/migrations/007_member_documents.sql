-- =====================================================================
-- 007: Belgelerim (üye belgeleri ve kaynak linkleri)
-- Tekrar çalıştırılabilir. Var olan veriye dokunmaz.
--
-- Yetki özeti
--   * Okuma: her üye tüm belgeleri görür (RLS select is_member()).
--   * Dosya kaydı: sadece sunucu (service role) ekler: /api/documents/finalize dosyanın
--     gerçek içeriğini, boyutunu ve kotayı doğruladıktan sonra. İstemci doğrudan sadece
--     'link' türü ekleyebilir (kendi adına).
--   * Düzenleme / silme: sahibi veya admin. Yetkisiz istek tetikleyicide 42501 ile
--     reddedilir (PostgREST -> HTTP 403). Sahip değişikliği sadece admin.
--   * Dosya alanları (yol, boyut, tür, hash) istemciden değiştirilemez.
--   * Storage 'documents' bucket'ı özel: üyeler okur, sadece kendi klasörüne
--     ({uid}/...) izinli uzantıyla yazar, admin her yere yazar ve siler.
-- =====================================================================

-- ---------------------------------------------------------------- ayarlar
-- Var olan tek satırlık app_settings (id = 1) tablosuna üye başına kota eklenir.
-- RLS zaten var: üyeler okur, sadece admin günceller.
alter table public.app_settings add column if not exists doc_quota_bytes bigint not null default 1073741824
  check (doc_quota_bytes >= 0);

-- ---------------------------------------------------------------- tablo
create table if not exists public.member_documents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles(id) on delete set null default auth.uid(),
  title text not null default 'Adsız belge' check (char_length(title) between 1 and 300),
  description text not null default '' check (char_length(description) <= 4000),
  category text not null default 'Diğer' check (category in
    ('Şartname','Makale/Kaynak','Veri sayfası (datasheet)','Rapor','Not','Görsel','Tablo','Diğer')),
  tags text[] not null default '{}',
  kind text not null default 'dosya' check (kind in ('dosya','link')),
  file_path text unique,
  original_filename text,
  mime_type text,
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  sha256 text,
  external_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint member_documents_kind_fields check (
    (kind = 'dosya' and file_path is not null and original_filename is not null)
    or (kind = 'link' and external_url ~* '^https?://[^\s]+$' and file_path is null)
  )
);
create index if not exists member_documents_owner_idx on public.member_documents(owner_id);
create index if not exists member_documents_sha_idx on public.member_documents(owner_id, sha256);
create index if not exists member_documents_created_idx on public.member_documents(created_at desc);

-- ---------------------------------------------------------------- yetki tetikleyicisi
create or replace function public.member_documents_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_admin boolean;
begin
  if v_uid is null then  -- service role / SQL Editor: sunucu tarafı, kısıtsız
    if tg_op = 'UPDATE' then new.updated_at := now(); end if;
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  v_admin := public.is_admin();

  if tg_op = 'INSERT' then
    if new.kind <> 'link' then
      raise exception 'Dosyalar sadece yükleme servisiyle eklenir' using errcode = '42501';
    end if;
    if new.owner_id is distinct from v_uid and not v_admin then
      raise exception 'Belge sadece kendi adınıza eklenebilir' using errcode = '42501';
    end if;
    new.created_at := now(); new.updated_at := now(); new.size_bytes := 0; new.sha256 := null;
    return new;
  end if;

  if old.owner_id is distinct from v_uid and not v_admin then
    raise exception 'Bu belgeyi sadece sahibi veya admin değiştirebilir' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then return old; end if;

  if new.owner_id is distinct from old.owner_id and not v_admin then
    raise exception 'Sahip değişikliği sadece admin içindir' using errcode = '42501';
  end if;
  if new.kind is distinct from old.kind or new.file_path is distinct from old.file_path
     or new.original_filename is distinct from old.original_filename or new.mime_type is distinct from old.mime_type
     or new.size_bytes is distinct from old.size_bytes or new.sha256 is distinct from old.sha256 then
    raise exception 'Dosya alanları sadece yükleme servisiyle değişir' using errcode = '42501';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists member_documents_guard on public.member_documents;
create trigger member_documents_guard before insert or update or delete on public.member_documents
  for each row execute function public.member_documents_guard();

-- ---------------------------------------------------------------- aktivite
-- "X bir belge yükledi: [başlık]"; aynı kişi 2 dk içinde birden çok yüklerse tek satır ("X 3 belge yükledi").
-- Dosyalar service role ile eklendiği için sunucu bu fonksiyonu yükleyenin id'siyle çağırır;
-- linkler için tetikleyici çağırır. Seed/sistem (auth.uid() boş, çağrı yok) aktivite yazmaz.
create or replace function public.log_document_activity(p_actor uuid, p_doc uuid, p_title text)
returns void language plpgsql security definer set search_path = public as $$
declare v_last record; v_n int;
begin
  if p_actor is null then return; end if;
  select * into v_last from public.activity_log
    where entity_type = 'member_document' and actor_id = p_actor and created_at > now() - interval '2 minutes'
    order by created_at desc limit 1;
  if v_last.id is not null then
    v_n := coalesce((v_last.details->>'count')::int, 1) + 1;
    update public.activity_log set created_at = now(), entity_title = p_title, action = v_n || ' belge yükledi',
      details = v_last.details || jsonb_build_object('count', v_n,
        'doc_ids', coalesce(v_last.details->'doc_ids', '[]'::jsonb) || to_jsonb(p_doc::text))
      where id = v_last.id;
  else
    insert into public.activity_log (actor_id, action, entity_type, entity_id, entity_title, details)
    values (p_actor, 'bir belge yükledi', 'member_document', p_doc, p_title,
            jsonb_build_object('count', 1, 'doc_ids', jsonb_build_array(p_doc::text)));
  end if;
end $$;
revoke all on function public.log_document_activity(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.log_document_activity(uuid, uuid, text) to service_role;

create or replace function public.member_documents_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.kind = 'link' then
    perform public.log_document_activity(auth.uid(), new.id, new.title);
  end if;
  return null;
end $$;
drop trigger if exists member_documents_activity on public.member_documents;
create trigger member_documents_activity after insert on public.member_documents
  for each row execute function public.member_documents_activity();

-- ---------------------------------------------------------------- RLS
alter table public.member_documents enable row level security;
drop policy if exists member_documents_select on public.member_documents;
create policy member_documents_select on public.member_documents for select to authenticated using (public.is_member());
drop policy if exists member_documents_insert on public.member_documents;
create policy member_documents_insert on public.member_documents for insert to authenticated
  with check (public.is_member() and kind = 'link' and (owner_id = auth.uid() or public.is_admin()));
-- USING sadece üyeliği kontrol eder; sahip/admin kuralı tetikleyicide 42501 (403) ile uygulanır.
drop policy if exists member_documents_update on public.member_documents;
create policy member_documents_update on public.member_documents for update to authenticated
  using (public.is_member()) with check (public.is_admin() or owner_id = auth.uid());
drop policy if exists member_documents_delete on public.member_documents;
create policy member_documents_delete on public.member_documents for delete to authenticated using (public.is_member());

-- Üye başına kullanılan alan (admin paneli ve kendi kota göstergesi)
create or replace view public.member_document_usage with (security_invoker = true) as
  select owner_id, count(*)::int as doc_count, coalesce(sum(size_bytes), 0)::bigint as total_bytes
  from public.member_documents where kind = 'dosya' group by owner_id;

revoke all on public.member_documents, public.member_document_usage from anon;
grant select, insert, update, delete on public.member_documents to authenticated;
grant select on public.member_document_usage to authenticated;

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 52428800)  -- 50 MB (DOC_MAX_MB'yi büyütürseniz bunu da büyütün)
on conflict (id) do update set public = false;

drop policy if exists argun_docs_select on storage.objects;
create policy argun_docs_select on storage.objects for select to authenticated
  using (bucket_id = 'documents' and public.is_member());
drop policy if exists argun_docs_insert on storage.objects;
create policy argun_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.is_member()
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
    and lower(storage.extension(name)) in
      ('pdf','docx','doc','xlsx','xls','pptx','ppt','txt','md','csv','png','jpg','jpeg','webp','svg','zip','glb','gltf','stl'));
drop policy if exists argun_docs_update on storage.objects;
create policy argun_docs_update on storage.objects for update to authenticated
  using (bucket_id = 'documents' and public.is_member()
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists argun_docs_delete on storage.objects;
create policy argun_docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and public.is_member()
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
