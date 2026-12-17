-- LOCAL ONLY. Runs after supabase/tests/supabase-stubs.sql and before the migrations.
-- Recreates the Supabase defaults the migrations expect, plus the tables used by the local
-- login stand-in (local/gateway.mjs). Never run this on a real Supabase project.

-- A new Supabase project grants these before any migration runs; the migrations then revoke what they don't want.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- PostgREST logs in as "authenticator" and switches to anon / authenticated / service_role from the JWT.
do $$
begin
  if not exists (select from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
end $$;
grant anon, authenticated, service_role to authenticator;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Local login stand-in (replaces Supabase Auth on this computer only).
create unique index if not exists users_email_idx on auth.users (lower(email));
create table if not exists auth.local_accounts (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  password_hash   text,
  user_metadata   jsonb not null default '{}',
  created_at      timestamptz not null default now(),
  last_sign_in_at timestamptz
);
create table if not exists auth.local_tokens (
  token      text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('refresh', 'invite', 'recovery')),
  created_at timestamptz not null default now()
);
