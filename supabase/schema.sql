-- Lumen — optional playlist sync schema (Supabase / Postgres).
-- Run this once in the Supabase SQL editor of a project you own, then build the
-- app with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Never put the service
-- role key in the app. Row Level Security keeps every playlist private.

create table if not exists public.playlists (
  id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.playlists enable row level security;

drop policy if exists "playlists_select_own" on public.playlists;
create policy "playlists_select_own"
  on public.playlists for select
  using (auth.uid() = user_id);

drop policy if exists "playlists_insert_own" on public.playlists;
create policy "playlists_insert_own"
  on public.playlists for insert
  with check (auth.uid() = user_id);

drop policy if exists "playlists_update_own" on public.playlists;
create policy "playlists_update_own"
  on public.playlists for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "playlists_delete_own" on public.playlists;
create policy "playlists_delete_own"
  on public.playlists for delete
  using (auth.uid() = user_id);

create index if not exists playlists_user_updated_idx on public.playlists (user_id, updated_at desc);
