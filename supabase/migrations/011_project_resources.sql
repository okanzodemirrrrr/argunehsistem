-- =====================================================================
-- Kaynaklar (011). Tekrar çalıştırılabilir; mevcut verilere dokunmaz.
-- Projeyle ilgili dış kaynakların linkleri ve "bu kaynakta neler var" açıklaması.
-- Kural: tüm üyeler okur ve ekler; sadece ekleyen kişi ve admin düzenler/siler.
-- =====================================================================

create table if not exists public.project_resources (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 200),
  url text not null check (url ~* '^https?://[^\s]+$' and length(url) <= 2000),
  category text not null default 'Diğer'
    check (category in ('Şartname','Makale','Veri sayfası','Video','Ders/Eğitim','Yazılım/Araç','Web sitesi','Diğer')),
  description text not null default '' check (length(description) <= 4000),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create index if not exists project_resources_created_idx on public.project_resources(created_at desc);

-- Ekleyen değiştirilemez; güncelleme zamanı ve güncelleyen otomatik
create or replace function public.project_resources_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists project_resources_touch on public.project_resources;
create trigger project_resources_touch before update on public.project_resources
  for each row execute function public.project_resources_touch();

alter table public.project_resources enable row level security;

drop policy if exists project_resources_select on public.project_resources;
create policy project_resources_select on public.project_resources for select to authenticated
  using (public.is_member());
drop policy if exists project_resources_insert on public.project_resources;
create policy project_resources_insert on public.project_resources for insert to authenticated
  with check (public.is_member() and created_by = auth.uid());
drop policy if exists project_resources_update on public.project_resources;
create policy project_resources_update on public.project_resources for update to authenticated
  using (public.is_admin() or created_by = auth.uid())
  with check (public.is_admin() or created_by = auth.uid());
drop policy if exists project_resources_delete on public.project_resources;
create policy project_resources_delete on public.project_resources for delete to authenticated
  using (public.is_admin() or created_by = auth.uid());

revoke all on public.project_resources from anon;
grant select, insert, update, delete on public.project_resources to authenticated;

-- Canlı güncelleme (başka üye eklediğinde liste yenilensin)
do $$ begin
  alter publication supabase_realtime add table public.project_resources;
exception when duplicate_object or undefined_object then null;
end $$;
