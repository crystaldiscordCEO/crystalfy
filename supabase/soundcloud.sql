create table if not exists public.soundcloud_token (
  id text primary key default 'main' check (id = 'main'),
  access_token text not null,
  refresh_token text,
  expires_at timestamptz not null
);

alter table public.soundcloud_token enable row level security;

revoke all on table public.soundcloud_token from public, anon, authenticated;
grant select, insert, update on table public.soundcloud_token to service_role;
