-- Run this in Supabase SQL editor.

create table if not exists public.user_app_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_app_state enable row level security;

drop policy if exists "select own state" on public.user_app_state;
create policy "select own state"
on public.user_app_state
for select
using (auth.uid() = user_id);

drop policy if exists "insert own state" on public.user_app_state;
create policy "insert own state"
on public.user_app_state
for insert
with check (auth.uid() = user_id);

drop policy if exists "update own state" on public.user_app_state;
create policy "update own state"
on public.user_app_state
for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

