-- Run after friends.sql. Only authenticated RPCs expose a live friend's
-- listening status; a room code never appears in the activity/list response.
begin;

create table if not exists public.friend_activity (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  track_title text check (char_length(track_title) <= 200),
  track_artist text check (char_length(track_artist) <= 200),
  room_code text check (room_code ~ '^[A-Z0-9]{8}$'),
  updated_at timestamptz not null default now()
);
create table if not exists public.room_join_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  room_code text check (room_code ~ '^[A-Z0-9]{8}$'),
  status text not null default 'pending' check (status in ('pending','accepted','rejected','expired','claimed')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (sender_id <> receiver_id)
);
create unique index if not exists room_join_pending_pair on public.room_join_requests(sender_id, receiver_id) where status = 'pending';
create index if not exists room_join_receiver on public.room_join_requests(receiver_id, created_at desc);

alter table public.friend_activity enable row level security;
alter table public.room_join_requests enable row level security;
-- No direct SELECT or writes (the rows hold private room codes).
revoke all on public.friend_activity, public.room_join_requests from public, anon, authenticated;

create or replace function public.friend_activity_update(share_activity boolean, title text default null, artist text default null, live_room text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare who uuid := (select auth.uid());
begin
  if who is null then raise exception 'signin'; end if;
  if share_activity is not true then
    delete from public.friend_activity where user_id = who;
    return true;
  end if;
  if live_room is not null and live_room !~ '^[A-Z0-9]{8}$' then raise exception 'room_invalid'; end if;
  insert into public.friend_activity(user_id,track_title,track_artist,room_code,updated_at)
  values(who,nullif(left(btrim(title),200),''),case when nullif(btrim(title),'') is not null then nullif(left(btrim(artist),200),'') end,live_room,now())
  on conflict(user_id) do update set track_title=excluded.track_title,track_artist=excluded.track_artist,room_code=excluded.room_code,updated_at=now();
  return true;
end; $$;

create or replace function public.friend_activity_list()
returns jsonb language sql stable security definer set search_path = '' as $$
  with friends as (
    select case when f.user_id = (select auth.uid()) then f.friend_id else f.user_id end as id
    from public.friendships f where (select auth.uid()) in (f.user_id, f.friend_id)
  ), requests as (
    select r.id,r.sender_id,r.receiver_id,r.status,r.created_at
    from public.room_join_requests r
    join friends f on f.id=case when r.sender_id=(select auth.uid()) then r.receiver_id else r.sender_id end
    join public.friend_activity a on a.user_id=r.receiver_id and a.room_code=r.room_code and a.updated_at>now()-interval '90 seconds'
    where (select auth.uid()) in (r.sender_id,r.receiver_id) and
      ((r.status='pending' and r.created_at>now()-interval '5 minutes') or
       (r.status in ('accepted','rejected') and r.responded_at>now()-interval '2 minutes'))
  )
  select jsonb_build_object(
    'activity',coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'title',a.track_title,'artist',a.track_artist,'in_room',a.room_code is not null))
      from public.friend_activity a join friends f on f.id=a.user_id where a.updated_at>now()-interval '90 seconds'),'[]'::jsonb),
    'incoming',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from requests r where r.receiver_id=(select auth.uid()) and r.status='pending'),'[]'::jsonb),
    'outgoing',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from requests r where r.sender_id=(select auth.uid())),'[]'::jsonb)
  );
$$;

create or replace function public.room_join_request(other_id uuid)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare who uuid := (select auth.uid()); code text; fresh uuid;
begin
  if who is null then raise exception 'signin'; end if;
  if other_id is null or other_id=who then raise exception 'friend_required'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(who,other_id)::text || greatest(who,other_id)::text,91));
  if not exists(select 1 from public.friendships f where f.user_id=least(who,other_id) and f.friend_id=greatest(who,other_id)) then raise exception 'friend_required'; end if;
  select a.room_code into code from public.friend_activity a where a.user_id=other_id and a.updated_at>now()-interval '90 seconds';
  if code is null then raise exception 'room_unavailable'; end if;
  update public.room_join_requests r set status='expired',room_code=null where r.sender_id=who and r.receiver_id=other_id and
    (r.created_at<=now()-interval '5 minutes' or r.room_code is distinct from code) and r.status='pending';
  if exists(select 1 from public.room_join_requests r where r.sender_id=who and r.receiver_id=other_id and
     (r.status='pending' or (r.status in ('accepted','rejected') and r.responded_at>now()-interval '2 minutes'))) then raise exception 'room_request_pending'; end if;
  delete from public.room_join_requests r where r.sender_id=who and r.created_at<now()-interval '1 day';
  insert into public.room_join_requests(sender_id,receiver_id,room_code) values(who,other_id,code) returning id into fresh;
  return fresh;
end; $$;

create or replace function public.room_join_respond(request_id uuid, accept_request boolean, live_room text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare who uuid := (select auth.uid()); req public.room_join_requests%rowtype;
begin
  if who is null then raise exception 'signin'; end if;
  select * into req from public.room_join_requests r where r.id=request_id and r.receiver_id=who and r.status='pending' and r.created_at>now()-interval '5 minutes';
  if not found or accept_request is null then raise exception 'room_request_missing'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(who,req.sender_id)::text || greatest(who,req.sender_id)::text,91));
  if not exists(select 1 from public.friendships f where f.user_id=least(who,req.sender_id) and f.friend_id=greatest(who,req.sender_id)) then raise exception 'friend_required'; end if;
  if accept_request and (live_room is null or live_room is distinct from req.room_code or not exists(
    select 1 from public.friend_activity a where a.user_id=who and a.room_code=live_room and a.updated_at>now()-interval '90 seconds')) then raise exception 'room_unavailable'; end if;
  update public.room_join_requests r set status=case when accept_request then 'accepted' else 'rejected' end,
    responded_at=now() where r.id=request_id and r.status='pending';
  if not found then raise exception 'room_request_missing'; end if;
  return true;
end; $$;

create or replace function public.room_join_claim(request_id uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare who uuid := (select auth.uid()); req public.room_join_requests%rowtype; code text;
begin
  if who is null then raise exception 'signin'; end if;
  select * into req from public.room_join_requests r where r.id=request_id and r.sender_id=who and r.status='accepted' and r.responded_at>now()-interval '2 minutes';
  if not found then raise exception 'room_request_missing'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(who,req.receiver_id)::text || greatest(who,req.receiver_id)::text,91));
  if not exists(select 1 from public.friendships f where f.user_id=least(who,req.receiver_id) and f.friend_id=greatest(who,req.receiver_id)) then raise exception 'friend_required'; end if;
  if not exists(select 1 from public.friend_activity a where a.user_id=req.receiver_id and a.room_code=req.room_code and a.updated_at>now()-interval '90 seconds') then raise exception 'room_unavailable'; end if;
  update public.room_join_requests r set status='claimed',room_code=null where r.id=request_id and r.status='accepted' returning req.room_code into code;
  if not found then raise exception 'room_request_missing'; end if;
  return code;
end; $$;

revoke execute on function public.friend_activity_update(boolean,text,text,text),public.friend_activity_list(),public.room_join_request(uuid),public.room_join_respond(uuid,boolean,text),public.room_join_claim(uuid) from public,anon,authenticated;
grant execute on function public.friend_activity_update(boolean,text,text,text),public.friend_activity_list(),public.room_join_request(uuid),public.room_join_respond(uuid,boolean,text),public.room_join_claim(uuid) to authenticated;
commit;
