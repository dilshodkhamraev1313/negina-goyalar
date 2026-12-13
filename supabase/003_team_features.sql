/* =====================================================================
   003: mas'ul + muddat, teglar, rasmlar, izohlar, faoliyat tarixi,
        Telegram bildirishnoma. Qayta ishga tushirsa ham xavfsiz.
   ===================================================================== */

/* ---------- yangi ustunlar ---------- */
alter table public.ideas add column if not exists assignee uuid references public.members(id) on delete set null;
alter table public.ideas add column if not exists due_date date;
alter table public.ideas add column if not exists tags text[] not null default '{}';
alter table public.ideas add column if not exists images text[] not null default '{}';

do $$ begin
  alter table public.ideas add constraint ideas_tags_lim check (cardinality(tags) <= 12);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.ideas add constraint ideas_images_lim check (cardinality(images) <= 12);
exception when duplicate_object then null; end $$;

create or replace function app.ideas_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid(); new.created_at := now(); new.updated_at := now();
  else
    new.created_by := old.created_by; new.created_at := old.created_at; new.updated_at := now();
  end if;
  new.body := btrim(new.body);
  new.links := coalesce((select array_agg(left(btrim(x), 500) order by o) from unnest(new.links) with ordinality t(x, o)
                          where btrim(coalesce(x, '')) <> ''), '{}');
  new.notes := coalesce((select array_agg(left(btrim(x), 10000) order by o) from unnest(new.notes) with ordinality t(x, o)
                          where btrim(coalesce(x, '')) <> ''), '{}');
  new.link := new.links[1];
  -- teglar: kichik harf, "#" va bo'shliqsiz, takrorsiz
  new.tags := coalesce((select array_agg(t order by m) from (
                select t, min(o) m from (
                  select left(lower(regexp_replace(btrim(x), '^#+|\s+', '', 'g')), 30) t, o
                    from unnest(new.tags) with ordinality u(x, o)) a
                 where t <> '' group by t) b), '{}');
  -- rasmlar: faqat shu bucket ichidagi yo'llar
  new.images := coalesce((select array_agg(x order by o) from unnest(new.images) with ordinality u(x, o)
                           where x ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,120}$'), '{}');
  return new;
end $$;

/* ---------- izohlar ---------- */
create table if not exists public.idea_comments (
  id uuid primary key default gen_random_uuid(),
  idea_id uuid not null references public.ideas(id) on delete cascade,
  author uuid default auth.uid(),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists idea_comments_idea on public.idea_comments(idea_id, created_at);

create or replace function app.comments_guard() returns trigger language plpgsql as $$
begin
  new.author := auth.uid(); new.created_at := now(); new.body := btrim(new.body);
  return new;
end $$;
drop trigger if exists comments_guard on public.idea_comments;
create trigger comments_guard before insert on public.idea_comments for each row execute function app.comments_guard();

/* ---------- faoliyat tarixi ---------- */
create table if not exists public.idea_activity (
  id bigserial primary key,
  idea_id uuid not null references public.ideas(id) on delete cascade,
  actor uuid,
  action text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists idea_activity_idea on public.idea_activity(idea_id, created_at);

create or replace function app.log_idea() returns trigger language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    insert into idea_activity(idea_id, actor, action) values (new.id, u, 'created');
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into idea_activity(idea_id, actor, action, detail) values (new.id, u, 'status', new.status);
  end if;
  if new.assignee is distinct from old.assignee then
    insert into idea_activity(idea_id, actor, action, detail)
    values (new.id, u, 'assignee', (select coalesce(display_name, email) from members where id = new.assignee));
  end if;
  if new.due_date is distinct from old.due_date then
    insert into idea_activity(idea_id, actor, action, detail) values (new.id, u, 'due', new.due_date::text);
  end if;
  if new.section_id is distinct from old.section_id then
    insert into idea_activity(idea_id, actor, action, detail)
    values (new.id, u, 'section', (select name from sections where id = new.section_id));
  end if;
  if new.body is distinct from old.body or new.notes is distinct from old.notes
     or new.links is distinct from old.links or new.tags is distinct from old.tags
     or new.images is distinct from old.images then
    -- bir xil odam 10 daqiqa ichida qayta tahrirlasa, tarixni to'ldirmaymiz
    if not exists (select 1 from idea_activity where idea_id = new.id and actor is not distinct from u
                    and action = 'edited' and created_at > now() - interval '10 minutes') then
      insert into idea_activity(idea_id, actor, action) values (new.id, u, 'edited');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists log_idea on public.ideas;
create trigger log_idea after insert or update on public.ideas for each row execute function app.log_idea();

create or replace function app.log_comment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into idea_activity(idea_id, actor, action, detail) values (new.idea_id, new.author, 'comment', left(new.body, 80));
  return new;
end $$;
drop trigger if exists log_comment on public.idea_comments;
create trigger log_comment after insert on public.idea_comments for each row execute function app.log_comment();

/* ---------- ruxsatlar ---------- */
alter table public.idea_comments enable row level security;
alter table public.idea_activity enable row level security;

drop policy if exists c_select on public.idea_comments;
drop policy if exists c_insert on public.idea_comments;
drop policy if exists c_delete on public.idea_comments;
create policy c_select on public.idea_comments for select to authenticated using (app.is_member());
create policy c_insert on public.idea_comments for insert to authenticated with check (app.is_member());
create policy c_delete on public.idea_comments for delete to authenticated using (app.is_member() and (author = auth.uid() or app.is_owner()));

drop policy if exists a_select on public.idea_activity;
create policy a_select on public.idea_activity for select to authenticated using (app.is_member());

revoke all on public.idea_comments, public.idea_activity from anon;
grant select, insert, delete on public.idea_comments to authenticated;
grant select on public.idea_activity to authenticated;

/* ---------- rasmlar uchun yopiq bucket (faqat Supabase'da) ---------- */
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('idea-images', 'idea-images', false, 5242880, array['image/png','image/jpeg','image/webp','image/gif'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                                   allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists gi_select on storage.objects';
    execute 'drop policy if exists gi_insert on storage.objects';
    execute 'drop policy if exists gi_delete on storage.objects';
    execute $p$create policy gi_select on storage.objects for select to authenticated
               using (bucket_id = 'idea-images' and app.is_member())$p$;
    execute $p$create policy gi_insert on storage.objects for insert to authenticated
               with check (bucket_id = 'idea-images' and app.is_member())$p$;
    execute $p$create policy gi_delete on storage.objects for delete to authenticated
               using (bucket_id = 'idea-images' and app.is_member() and (owner = auth.uid() or app.is_owner()))$p$;
  end if;
end $$;

/* ---------- Telegram: yangi g'oya qo'shilganda xabar ---------- */
do $$ begin
  create extension if not exists pg_net;
exception when others then null; end $$;

create table if not exists app.tg_config (
  id int primary key default 1 check (id = 1),
  bot_token text not null,
  chat_id text not null,
  site_url text default 'https://dilshodkhamraev1313.github.io/negina-goyalar/'
);
alter table app.tg_config enable row level security;  -- siyosat yo'q = foydalanuvchilar o'qiy olmaydi
revoke all on app.tg_config from public, anon, authenticated;

create or replace function app.notify_tg() returns trigger language plpgsql security definer set search_path = public, app as $$
declare c app.tg_config; who text; sec text; msg text;
begin
  select * into c from app.tg_config where id = 1;
  if not found then return new; end if;
  select coalesce(display_name, email) into who from members where user_id = new.created_by;
  select name into sec from sections where id = new.section_id;
  msg := '💡 Yangi g''oya' || coalesce(' · ' || sec, '') || E'\n\n' || left(new.body, 700)
      || case when cardinality(new.tags) > 0 then E'\n\n#' || array_to_string(new.tags, ' #') else '' end
      || E'\n\n— ' || coalesce(who, 'jamoa') || coalesce(E'\n' || c.site_url, '');
  begin
    perform net.http_post(
      url  := 'https://api.telegram.org/bot' || c.bot_token || '/sendMessage',
      body := jsonb_build_object('chat_id', c.chat_id, 'text', msg, 'disable_web_page_preview', true));
  exception when others then null;  -- xabar ketmasa ham g'oya saqlanadi
  end;
  return new;
end $$;
drop trigger if exists notify_tg on public.ideas;
create trigger notify_tg after insert on public.ideas for each row execute function app.notify_tg();
