-- Workspace-scoped manager profile. This stores defaults, never purchase approval.
create table if not exists public.app_preferences (
  workspace_id text primary key,
  profile jsonb not null check (jsonb_typeof(profile) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.app_preferences enable row level security;
revoke all on public.app_preferences from public, anon, authenticated;
grant select, insert, update, delete on public.app_preferences to service_role;
