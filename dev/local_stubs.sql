-- Faqat lokal sinov uchun: Supabase'ning auth/net qismlarini taqlid qiladi. Productionda ISHLATILMAYDI.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to public;
create schema net;
create table net.calls (id bigserial primary key, url text, body jsonb, at timestamptz default now());
create function net.http_post(url text, body jsonb, headers jsonb default null) returns bigint
language sql as $$ insert into net.calls(url, body) values (url, body) returning id $$;
grant usage on schema net to public; grant all on net.calls to public; grant usage on all sequences in schema net to public;

-- G'oyalar banki uchun: Supabase'dagi auth.email() o'rnini bosuvchi
create or replace function auth.email() returns text language sql stable as $$
  select email from auth.users where id = auth.uid()
$$;
