create table if not exists public.showcases (
  id uuid primary key references auth.users on delete cascade,
  songs jsonb not null default '[]' check (jsonb_typeof(songs) = 'array' and octet_length(songs::text) <= 9100),
  updated_at timestamptz not null default now()
);

alter table public.showcases enable row level security;
revoke all on table public.showcases from public, anon, authenticated;

create or replace function public.showcase_save(list jsonb)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not public.has_plus() then
    raise exception 'plus';
  end if;
  if jsonb_typeof(list) is distinct from 'array' then
    raise exception 'songs';
  end if;
  if jsonb_array_length(list) > 6 or exists (
    select 1 from jsonb_array_elements(list) s
    where jsonb_typeof(s.value) <> 'object' or coalesce(s.value ->> 'title', '') = '' or octet_length(s.value::text) > 1500
  ) then
    raise exception 'songs';
  end if;
  insert into public.showcases (id, songs) values ((select auth.uid()), list)
  on conflict (id) do update set songs = excluded.songs, updated_at = now();
end;
$$;

create or replace function public.showcase_of(who uuid)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select s.songs from public.showcases s
  where s.id = who and (s.id = (select auth.uid()) or public.plus_holds(s.id));
$$;

revoke execute on function public.showcase_save(jsonb), public.showcase_of(uuid) from public, anon, authenticated;
grant execute on function public.showcase_save(jsonb), public.showcase_of(uuid) to authenticated;
