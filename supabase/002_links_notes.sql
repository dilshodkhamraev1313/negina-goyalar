-- 002: bitta g'oyaga bir nechta havola va bir nechta matnli eslatma (ssenariy, qisqa g'oya).
-- Qayta ishga tushirsa ham xavfsiz (idempotent). Eski `link` ustuni moslik uchun qoladi.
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
