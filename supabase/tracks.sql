create table if not exists public.tracks (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  kind text not null check (kind in ('mp3', 'm4a')),
  seconds integer not null check (seconds between 10 and 1200),
  art boolean not null default false,
  state text not null default 'waiting' check (state in ('waiting', 'live', 'hidden', 'removed')),
  checked boolean not null default false,
  plays integer not null default 0,
  made_at timestamptz not null default now()
);

create table if not exists public.track_plays (
  track uuid not null references public.tracks on delete cascade,
  listener uuid not null references auth.users on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  primary key (track, listener, day)
);

create table if not exists public.track_reports (
  track uuid not null references public.tracks on delete cascade,
  sender uuid not null references auth.users on delete cascade,
  why text not null check (why in ('rights', 'bad', 'spam')),
  made_at timestamptz not null default now(),
  primary key (track, sender)
);

create index if not exists tracks_owner_idx on public.tracks (owner);
create index if not exists tracks_live_idx on public.tracks (made_at desc) where state = 'live';
create index if not exists track_plays_listener_idx on public.track_plays (listener);
create index if not exists track_reports_sender_idx on public.track_reports (sender);

alter table public.tracks enable row level security;
alter table public.track_plays enable row level security;
alter table public.track_reports enable row level security;
revoke all on table public.tracks, public.track_plays, public.track_reports from public, anon, authenticated;

create or replace function public.track_keeper()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.honors h where h.id = (select auth.uid()) and h.honor in ('owner', 'team'));
$$;

create or replace function public.track_weight(who uuid default null)
returns bigint
language sql stable security definer
set search_path = ''
as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint from storage.objects o
  where o.bucket_id = 'tracks' and (who is null or o.name like who::text || '/%');
$$;

create or replace function public.track_card(t public.tracks)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object('id', t.id, 'owner', t.owner, 'title', t.title, 'kind', t.kind, 'seconds', t.seconds, 'art', t.art,
    'state', t.state, 'plays', t.plays, 'made', t.made_at,
    'artist', coalesce((select p.nickname from public.profiles p where p.id = t.owner), 'Crystalfy'));
$$;

create or replace function public.track_start(name text, file_kind text, long integer)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  who uuid := (select auth.uid());
  called text := btrim(regexp_replace(coalesce(name, ''), '\s+', ' ', 'g'));
  made uuid;
begin
  if who is null then
    raise exception 'signin';
  end if;
  if not public.plus_holds(who) then
    raise exception 'plus';
  end if;
  if char_length(called) not between 1 and 120 or file_kind is null or file_kind not in ('mp3', 'm4a') or long is null or long not between 10 and 1200 then
    raise exception 'track';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text, 11));
  if (select count(*) from public.tracks t where t.owner = who and t.state = 'removed') >= 3 then
    raise exception 'banned';
  end if;
  if (select count(*) from public.tracks t where t.owner = who and t.state <> 'removed') >= 20 then
    raise exception 'many';
  end if;
  if public.track_weight(who) >= 104857600 then
    raise exception 'full';
  end if;
  if public.track_weight() >= 734003200 then
    raise exception 'space';
  end if;
  insert into public.tracks (owner, title, kind, seconds) values (who, called, file_kind, long) returning id into made;
  return made;
end;
$$;

create or replace function public.track_slot(path text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.tracks t
    where t.owner = (select auth.uid()) and t.state = 'waiting'
      and path in (t.owner || '/' || t.id || '.' || t.kind, t.owner || '/' || t.id || '.jpg')
  );
$$;

create or replace function public.track_done(which uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  one public.tracks;
begin
  select * into one from public.tracks t where t.id = which and t.owner = (select auth.uid()) and t.state = 'waiting' for update;
  if one.id is null then
    raise exception 'unknown';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'tracks' and o.name = one.owner || '/' || one.id || '.' || one.kind) then
    raise exception 'file';
  end if;
  if public.track_weight(one.owner) > 104857600 then
    raise exception 'full';
  end if;
  update public.tracks t
    set state = 'live', made_at = now(),
        art = exists (select 1 from storage.objects o where o.bucket_id = 'tracks' and o.name = one.owner || '/' || one.id || '.jpg')
    where t.id = one.id returning * into one;
  return public.track_card(one);
end;
$$;

create or replace function public.track_drop(which uuid)
returns void
language sql volatile security definer
set search_path = ''
as $$
  delete from public.tracks t where t.id = which and t.owner = (select auth.uid()) and t.state <> 'removed';
$$;

create or replace function public.track_mine()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'keeper', public.track_keeper(),
    'bytes', public.track_weight((select auth.uid())),
    'tracks', coalesce((select jsonb_agg(public.track_card(t) order by t.made_at desc) from public.tracks t where t.owner = (select auth.uid())), '[]'::jsonb)
  )
  where (select auth.uid()) is not null;
$$;

create or replace function public.track_find(words text)
returns setof jsonb
language sql stable security definer
set search_path = ''
as $$
  select public.track_card(t)
  from public.tracks t left join public.profiles p on p.id = t.owner
  where t.state = 'live' and btrim(coalesce(words, '')) <> '' and not exists (
    select 1 from unnest(regexp_split_to_array(lower(btrim(left(words, 100))), '\s+')) w
    where strpos(lower(t.title || ' ' || coalesce(p.nickname, '')), w) = 0
  )
  order by t.plays desc, t.made_at desc
  limit 40;
$$;

create or replace function public.track_shelf(sort text default 'new')
returns setof jsonb
language sql stable security definer
set search_path = ''
as $$
  select public.track_card(t) from public.tracks t
  where t.state = 'live'
  order by case when sort = 'top' then t.plays end desc nulls last, t.made_at desc
  limit 60;
$$;

create or replace function public.track_heard(which uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  who uuid := (select auth.uid());
begin
  if who is null or not exists (select 1 from public.tracks t where t.id = which and t.state = 'live' and t.owner <> who) then
    return;
  end if;
  insert into public.track_plays (track, listener) values (which, who) on conflict do nothing;
  if found then
    update public.tracks t set plays = t.plays + 1 where t.id = which;
  end if;
end;
$$;

create or replace function public.track_report(which uuid, reason text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  who uuid := (select auth.uid());
begin
  if who is null then
    raise exception 'signin';
  end if;
  if not exists (select 1 from public.tracks t where t.id = which and t.owner <> who and t.state in ('live', 'hidden')) then
    raise exception 'unknown';
  end if;
  insert into public.track_reports (track, sender, why) values (which, who, reason) on conflict do nothing;
  update public.tracks t set state = 'hidden'
    where t.id = which and t.state = 'live' and not t.checked
      and (select count(*) from public.track_reports r where r.track = which) >= 3;
end;
$$;

create or replace function public.track_reported()
returns setof jsonb
language sql stable security definer
set search_path = ''
as $$
  select public.track_card(t) || jsonb_build_object('reports', r.many, 'why', r.why)
  from public.tracks t
    join lateral (select count(*) as many, jsonb_agg(distinct x.why) as why from public.track_reports x where x.track = t.id) r on r.many > 0
  where (select public.track_keeper()) and (t.state = 'hidden' or t.state = 'live' and not t.checked)
  order by r.many desc, t.made_at;
$$;

create or replace function public.track_judge(which uuid, keep boolean)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not public.track_keeper() then
    raise exception 'keeper';
  end if;
  update public.tracks t set state = case when keep then 'live' else 'removed' end, checked = true
    where t.id = which and t.state in ('live', 'hidden');
end;
$$;

revoke execute on function
  public.track_keeper(),
  public.track_weight(uuid),
  public.track_card(public.tracks),
  public.track_start(text, text, integer),
  public.track_slot(text),
  public.track_done(uuid),
  public.track_drop(uuid),
  public.track_mine(),
  public.track_find(text),
  public.track_shelf(text),
  public.track_heard(uuid),
  public.track_report(uuid, text),
  public.track_reported(),
  public.track_judge(uuid, boolean)
from public, anon, authenticated;

grant execute on function
  public.track_keeper(),
  public.track_start(text, text, integer),
  public.track_slot(text),
  public.track_done(uuid),
  public.track_drop(uuid),
  public.track_mine(),
  public.track_heard(uuid),
  public.track_report(uuid, text),
  public.track_reported(),
  public.track_judge(uuid, boolean)
to authenticated;

grant execute on function public.track_find(text), public.track_shelf(text) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tracks', 'tracks', true, 20971520, array['audio/mpeg', 'audio/mp4', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "track file read own" on storage.objects;
create policy "track file read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'tracks' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.track_keeper())));

drop policy if exists "track file insert own" on storage.objects;
create policy "track file insert own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'tracks' and (storage.foldername(name))[1] = (select auth.uid())::text and public.track_slot(name));

drop policy if exists "track file delete own" on storage.objects;
create policy "track file delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'tracks' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.track_keeper())));
