create table if not exists public.shared_lists (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles on delete cascade,
  local text not null check (local ~ '^[A-Za-z0-9_-]{1,60}$'),
  name text not null check (char_length(name) between 1 and 80 and name ~ '[^[:space:]]'),
  songs jsonb not null check (jsonb_typeof(songs) = 'array' and octet_length(songs::text) <= 320000),
  plays integer not null default 0,
  hidden boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (owner, local)
);
create index if not exists shared_lists_top on public.shared_lists (plays desc, updated_at desc) where not hidden;

create table if not exists public.shared_plays (
  list uuid not null references public.shared_lists on delete cascade,
  listener uuid not null references public.profiles on delete cascade,
  day date not null default current_date,
  primary key (list, listener, day)
);
create index if not exists shared_plays_listener on public.shared_plays (listener);

alter table public.shared_lists enable row level security;
alter table public.shared_plays enable row level security;
revoke all on table public.shared_lists, public.shared_plays from public, anon, authenticated;

create or replace function public.shared_save(place text, title text, list jsonb)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  made uuid;
begin
  if me is null then
    raise exception 'account';
  end if;
  if jsonb_typeof(list) is distinct from 'array' then
    raise exception 'songs';
  end if;
  if jsonb_array_length(list) not between 3 and 200 or exists (
    select 1 from jsonb_array_elements(list) s
    where jsonb_typeof(s.value) <> 'object' or coalesce(s.value ->> 'title', '') = '' or octet_length(s.value::text) > 1600
  ) then
    raise exception 'songs';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 730114));
  if not exists (select 1 from public.shared_lists l where l.owner = me and l.local = place)
    and (select count(*) from public.shared_lists l where l.owner = me) >= 20 then
    raise exception 'many';
  end if;
  insert into public.shared_lists as l (owner, local, name, songs) values (me, place, title, list)
  on conflict (owner, local) do update set name = excluded.name, songs = excluded.songs, updated_at = now()
  returning l.id into made;
  return made;
end;
$$;

create or replace function public.shared_drop(place text)
returns void
language sql volatile security definer
set search_path = ''
as $$
  delete from public.shared_lists where owner = (select auth.uid()) and local = place;
$$;

create or replace function public.shared_mine()
returns table (local text, plays integer)
language sql stable security definer
set search_path = ''
as $$
  select l.local, l.plays from public.shared_lists l where l.owner = (select auth.uid());
$$;

create or replace function public.shared_top(most integer default 20)
returns table (id uuid, name text, author text, size integer, plays integer, arts jsonb)
language sql stable security definer
set search_path = ''
as $$
  select l.id, l.name, p.nickname, jsonb_array_length(l.songs), l.plays,
    (select coalesce(jsonb_agg(a.art), '[]') from (
      select s.value ->> 'art' as art from jsonb_array_elements(l.songs) with ordinality s
      where s.value ->> 'art' like 'https://%'
      group by 1 order by min(s.ordinality) limit 4
    ) a)
  from public.shared_lists l
  join public.profiles p on p.id = l.owner
  where not l.hidden
  order by l.plays desc, l.updated_at desc
  limit least(greatest(coalesce(most, 20), 1), 50);
$$;

create or replace function public.shared_open(which uuid)
returns table (name text, author text, plays integer, songs jsonb)
language sql stable security definer
set search_path = ''
as $$
  select l.name, p.nickname, l.plays, l.songs
  from public.shared_lists l
  join public.profiles p on p.id = l.owner
  where l.id = which and (not l.hidden or l.owner = (select auth.uid()));
$$;

create or replace function public.shared_played(which uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or not exists (select 1 from public.shared_lists l where l.id = which and l.owner <> me and not l.hidden) then
    return;
  end if;
  insert into public.shared_plays (list, listener) values (which, me) on conflict do nothing;
  if found then
    update public.shared_lists set plays = plays + 1 where id = which;
  end if;
end;
$$;

revoke execute on function public.shared_save(text, text, jsonb), public.shared_drop(text), public.shared_mine(), public.shared_top(integer), public.shared_open(uuid), public.shared_played(uuid) from public, anon, authenticated;
grant execute on function public.shared_save(text, text, jsonb), public.shared_drop(text), public.shared_mine(), public.shared_top(integer), public.shared_open(uuid), public.shared_played(uuid) to authenticated;
