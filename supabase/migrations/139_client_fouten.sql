-- Errors from the member app that we otherwise never see (no Sentry).
-- Members can only insert their own rows; only platform admins can read them.
create table if not exists public.client_fouten (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  profile_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  plek text not null check (char_length(plek) <= 100),
  melding text check (char_length(melding) <= 2000),
  details jsonb,
  user_agent text check (char_length(user_agent) <= 500)
);

create index if not exists client_fouten_created_at_idx on public.client_fouten (created_at desc);

alter table public.client_fouten enable row level security;

create policy client_fouten_insert_own on public.client_fouten
  for insert to authenticated
  with check (profile_id = (select auth.uid()));

create policy client_fouten_select_admin on public.client_fouten
  for select to authenticated
  using ((select is_platform_admin()));
