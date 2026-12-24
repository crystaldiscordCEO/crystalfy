-- Aggregate Crystalfy presence. Run once after setup.sql; safe to repeat.
-- Nothing from music, messages, profiles, or old tables is modified.
begin;
create table if not exists public.community_presence (
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null,
  listening boolean not null default false,
  seen_at timestamptz not null default now(),
  primary key(user_id, session_id)
);
create index if not exists community_presence_seen on public.community_presence(seen_at);
alter table public.community_presence enable row level security;
revoke all on public.community_presence from public, anon, authenticated;

-- One heartbeat per open client. The user can exclude this device's activity.
-- The authenticated account comes from the JWT, never from a client argument.
create or replace function public.community_heartbeat(p_session uuid, p_listening boolean, p_active boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null or p_session is null or p_active is null or p_listening is null then
    raise exception 'INVALID_PRESENCE';
  end if;
  if not p_active then
    delete from public.community_presence where user_id=uid and session_id=p_session;
    return;
  end if;
  if not exists(select 1 from public.profiles where id=uid) then
    return;
  end if;
  -- Bound the number of short-lived sessions for an account, including races.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text, 641205));
  delete from public.community_presence
    where user_id=uid and seen_at <= pg_catalog.now()-interval '3 minutes';
  if not exists(select 1 from public.community_presence where user_id=uid and session_id=p_session)
    and (select count(*) from public.community_presence where user_id=uid)>=8 then
    delete from public.community_presence
    where (user_id,session_id) in (
      select user_id,session_id from public.community_presence
      where user_id=uid order by seen_at limit 1
    );
  end if;
  insert into public.community_presence(user_id,session_id,listening,seen_at)
    values(uid,p_session,p_listening,pg_catalog.now())
    on conflict(user_id,session_id) do update
      set listening=excluded.listening, seen_at=excluded.seen_at
      where community_presence.listening<>excluded.listening
         or community_presence.seen_at < pg_catalog.now()-interval '12 seconds';
  -- Opportunistically remove expired signals (bounded; no historical analytics).
  if pg_catalog.random()<0.05 then
    delete from public.community_presence
      where (user_id,session_id) in (
        select user_id,session_id from public.community_presence
        where seen_at <= pg_catalog.now()-interval '10 minutes' order by seen_at limit 100
      ) and seen_at <= pg_catalog.now()-interval '10 minutes';
  end if;
end $$;

-- Public output contains ONLY counts and a rounded latest registration time.
-- Each account is counted once, even if several devices are online.
create or replace function public.community_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  with active as (
    select user_id, pg_catalog.bool_or(listening) as listening
    from public.community_presence
    where seen_at > pg_catalog.now()-interval '3 minutes'
    group by user_id
  ), counts as (
    select count(*) as total,
      count(a.user_id) as online,
      count(a.user_id) filter (where a.listening) as listening,
      pg_catalog.date_trunc('minute', pg_catalog.max(u.created_at)) as last_registration
    from public.profiles p
    join auth.users u on u.id=p.id
    left join active a on a.user_id=p.id
  )
  select pg_catalog.jsonb_build_object(
    'total',total,
    'online',online,
    'listening',listening,
    'offline',greatest(0,total-online),
    'last_registration',last_registration,
    'updated_at',pg_catalog.now()
  ) from counts
$$;
revoke all on function public.community_heartbeat(uuid,boolean,boolean) from public, anon, authenticated;
grant execute on function public.community_heartbeat(uuid,boolean,boolean) to authenticated;
revoke all on function public.community_stats() from public, anon, authenticated;
grant execute on function public.community_stats() to anon, authenticated;
commit;
