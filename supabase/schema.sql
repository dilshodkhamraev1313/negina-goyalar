-- G'oyalar banki — mustaqil Supabase loyihasi uchun to'liq sxema.
-- SQL Editor'da bir marta ishga tushiring (qayta ishga tushirsa ham buzilmaydi).

create extension if not exists pgcrypto;
create schema if not exists app;

/* ---------- jadvallar ---------- */
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and length(email) between 3 and 200),
  user_id uuid unique references auth.users(id) on delete set null,
  role text not null default 'member' check (role in ('owner', 'member')),
  display_name text check (char_length(display_name) <= 60),
  created_at timestamptz not null default now()
);

create table if not exists public.sections (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  hint text check (char_length(hint) <= 120),
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.ideas (
  id uuid primary key default gen_random_uuid(),
  section_id uuid references public.sections(id) on delete set null,
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  link text check (char_length(link) <= 500),
  status text not null default 'new' check (status in ('new', 'doing', 'done', 'archived')),
  starred boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ideas_created_idx on public.ideas (created_at desc);

/* ---------- yordamchi funksiyalar ---------- */
create or replace function app.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid())
$$;

create or replace function app.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid() and role = 'owner')
$$;

-- Kirgan foydalanuvchini emaili orqali taklifga bog'laydi va o'z ma'lumotini qaytaradi (taklif yo'q bo'lsa null).
create or replace function public.whoami() returns json
language plpgsql security definer set search_path = public as $$
declare r members;
begin
  if auth.uid() is null then return null; end if;
  perform set_config('app.claiming', '1', true);
  update members set user_id = auth.uid()
   where user_id is null and email = lower(auth.email())
     and not exists (select 1 from members m2 where m2.user_id = auth.uid());
  perform set_config('app.claiming', '0', true);
  select * into r from members where user_id = auth.uid();
  if not found then return null; end if;
  return json_build_object('id', r.id, 'email', r.email, 'role', r.role, 'display_name', r.display_name);
end $$;

/* ---------- himoya triggerlari ---------- */
create or replace function app.ideas_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now(); new.updated_at := now();
  else
    new.created_by := old.created_by; new.created_at := old.created_at; new.updated_at := now();
  end if;
  new.body := btrim(new.body);
  return new;
end $$;
drop trigger if exists ideas_guard on public.ideas;
create trigger ideas_guard before insert or update on public.ideas for each row execute function app.ideas_guard();

/* ---------- 002: bir nechta havola va eslatma ---------- */
alter table public.ideas add column if not exists links text[] not null default '{}';
alter table public.ideas add column if not exists notes text[] not null default '{}';

-- Eski yagona havolani yangi ro'yxatga ko'chirish
update public.ideas set links = array[link]
 where link is not null and btrim(link) <> '' and cardinality(links) = 0;

do $$ begin
  alter table public.ideas add constraint ideas_links_lim check (cardinality(links) <= 20);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.ideas add constraint ideas_notes_lim check (cardinality(notes) <= 30);
exception when duplicate_object then null; end $$;

create or replace function app.ideas_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now(); new.updated_at := now();
  else
    new.created_by := old.created_by; new.created_at := old.created_at; new.updated_at := now();
  end if;
  new.body := btrim(new.body);
  -- bo'sh qatorlarni tashlab, uzunlikni cheklash
  new.links := coalesce((select array_agg(left(btrim(x), 500) order by o) from unnest(new.links) with ordinality t(x, o)
                          where btrim(coalesce(x, '')) <> ''), '{}');
  new.notes := coalesce((select array_agg(left(btrim(x), 10000) order by o) from unnest(new.notes) with ordinality t(x, o)
                          where btrim(coalesce(x, '')) <> ''), '{}');
  new.link := new.links[1];
  return new;
end $$;

create or replace function app.members_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.email := lower(btrim(new.email));
    if auth.uid() is not null then new.user_id := null; end if;  -- bog'lash faqat whoami() orqali
    return new;
  end if;
  if tg_op = 'UPDATE' then
    new.email := old.email;
    if auth.uid() is not null and coalesce(current_setting('app.claiming', true), '0') <> '1' then new.user_id := old.user_id; end if;
  end if;
  -- kamida bitta ega qolishi shart
  if (tg_op = 'DELETE' and old.role = 'owner') or (tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner') then
    if not exists (select 1 from members where role = 'owner' and id <> old.id) then
      raise exception 'Kamida bitta ega qolishi kerak';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists members_guard on public.members;
create trigger members_guard before insert or update or delete on public.members for each row execute function app.members_guard();

/* ---------- ruxsatlar (RLS) ---------- */
alter table public.members enable row level security;
alter table public.sections enable row level security;
alter table public.ideas enable row level security;

drop policy if exists m_select on public.members;
drop policy if exists m_write on public.members;
create policy m_select on public.members for select to authenticated using (app.is_member());
create policy m_write on public.members for all to authenticated using (app.is_owner()) with check (app.is_owner());

drop policy if exists s_select on public.sections;
drop policy if exists s_write on public.sections;
create policy s_select on public.sections for select to authenticated using (app.is_member());
create policy s_write on public.sections for all to authenticated using (app.is_owner()) with check (app.is_owner());

drop policy if exists i_select on public.ideas;
drop policy if exists i_insert on public.ideas;
drop policy if exists i_update on public.ideas;
drop policy if exists i_delete on public.ideas;
create policy i_select on public.ideas for select to authenticated using (app.is_member());
create policy i_insert on public.ideas for insert to authenticated with check (app.is_member());
create policy i_update on public.ideas for update to authenticated using (app.is_member()) with check (app.is_member());
create policy i_delete on public.ideas for delete to authenticated using (app.is_member() and (created_by = auth.uid() or app.is_owner()));

revoke all on public.members, public.sections, public.ideas from anon;
grant select, insert, update, delete on public.members, public.sections, public.ideas to authenticated;
grant usage on schema app to authenticated;
grant execute on function app.is_member(), app.is_owner() to authenticated;
revoke execute on function public.whoami() from public, anon;
grant execute on function public.whoami() to authenticated;

/* ---------- boshlang'ich bo'limlar ---------- */
insert into public.sections (name, hint, sort)
select * from (values
  ('Barter', 'Kimlar bilan barter: blogerlar, sahifalar, brendlar', 1),
  ('G''oyalar', 'Umumiy fikrlar va kuzatuvlar', 2),
  ('Target', 'Reklama uchun g''oya, kreativ, auditoriya', 3),
  ('Ssenariy', 'Reels va video ssenariylar, hooklar', 4),
  ('Karusel', 'Karusel mavzulari', 5),
  ('Sotuv', 'Sotuvni oshirish, aksiya, taklif', 6),
  ('Shaxsiy brend', 'Shaxsiyat, hayot, qadriyatlar, infopovod', 7)
) v(name, hint, sort)
where not exists (select 1 from public.sections);

-- ENG OXIRIDA: egasining emailini yozing (keyin u shu email bilan "Parol o'rnatish" qiladi).
-- insert into public.members (email, role, display_name) values ('ega@email.uz', 'owner', 'Negina') on conflict (email) do nothing;
