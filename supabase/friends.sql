-- Run after setup.sql. All writes go through the authenticated RPCs below.
begin;

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (sender_id <> receiver_id)
);
create unique index if not exists friend_requests_pending_pair on public.friend_requests
  (least(sender_id, receiver_id), greatest(sender_id, receiver_id)) where status = 'pending';
create index if not exists friend_requests_received on public.friend_requests(receiver_id, status, created_at desc);
create index if not exists friend_requests_sent on public.friend_requests(sender_id, status, created_at desc);

-- A friendship has exactly one canonical, undirected row.
create table if not exists public.friendships (
  user_id uuid not null references public.profiles(id) on delete cascade,
  friend_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id < friend_id)
);
create index if not exists friendships_reverse on public.friendships(friend_id, user_id);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> receiver_id)
);
create index if not exists messages_conversation on public.messages
  (least(sender_id, receiver_id), greatest(sender_id, receiver_id), created_at desc, id desc);
create index if not exists messages_unread on public.messages(receiver_id, sender_id) where read_at is null;

alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.messages enable row level security;
revoke all on table public.friend_requests, public.friendships, public.messages from public, anon, authenticated;
grant select on table public.friend_requests, public.friendships, public.messages to authenticated;

drop policy if exists "requests participants" on public.friend_requests;
create policy "requests participants" on public.friend_requests for select to authenticated
  using ((select auth.uid()) in (sender_id, receiver_id));
drop policy if exists "friendship participants" on public.friendships;
create policy "friendship participants" on public.friendships for select to authenticated
  using ((select auth.uid()) in (user_id, friend_id));
drop policy if exists "message participants" on public.messages;
create policy "message participants" on public.messages for select to authenticated
  using ((select auth.uid()) in (sender_id, receiver_id));

create or replace function public.friend_request(wanted_nickname text default null, target_id uuid default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  who uuid := (select auth.uid());
  other uuid;
  fresh uuid;
begin
  if who is null then raise exception 'signin'; end if;
  select p.id into other from public.profiles p where
    (target_id is not null and p.id = target_id) or
    (target_id is null and lower(p.nickname) = lower(btrim(wanted_nickname)));
  if other is null then raise exception 'friend_not_found'; end if;
  if other = who then raise exception 'friend_self'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(who, other)::text || greatest(who, other)::text, 91));
  if exists (select 1 from public.friendships f where f.user_id = least(who, other) and f.friend_id = greatest(who, other)) then
    raise exception 'friend_already';
  end if;
  if exists (select 1 from public.friend_requests r where r.status = 'pending'
    and least(r.sender_id, r.receiver_id) = least(who, other) and greatest(r.sender_id, r.receiver_id) = greatest(who, other)) then
    raise exception 'friend_pending';
  end if;
  insert into public.friend_requests (sender_id, receiver_id) values (who, other) returning id into fresh;
  return fresh;
end; $$;

create or replace function public.friend_respond(request_id uuid, accept_request boolean)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  who uuid := (select auth.uid());
  other uuid;
begin
  if who is null then raise exception 'signin'; end if;
  if accept_request is null then raise exception 'friend_bad_response'; end if;
  select r.sender_id into other from public.friend_requests r where r.id = request_id and r.receiver_id = who and r.status = 'pending';
  if other is null then raise exception 'friend_request_missing'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(who, other)::text || greatest(who, other)::text, 91));
  update public.friend_requests r set status = case when accept_request then 'accepted' else 'rejected' end,
    responded_at = now() where r.id = request_id and r.receiver_id = who and r.status = 'pending';
  if not found then raise exception 'friend_request_missing'; end if;
  if accept_request then
    insert into public.friendships (user_id, friend_id) values (least(who, other), greatest(who, other)) on conflict do nothing;
  end if;
  return true;
end; $$;

create or replace function public.friend_remove(other_id uuid)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare who uuid := (select auth.uid());
begin
  if who is null then raise exception 'signin'; end if;
  if other_id is null or other_id = who then raise exception 'friend_not_found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(least(who, other_id)::text || greatest(who, other_id)::text, 91));
  delete from public.friendships f where f.user_id = least(who, other_id) and f.friend_id = greatest(who, other_id);
  return found;
end; $$;

-- Security invoker: the same participant policies apply even to this read RPC.
create or replace function public.friends_list()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'friends', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname,
      'avatar_url', p.avatar_url, 'unread', (select count(*) from public.messages m where m.receiver_id = (select auth.uid()) and m.sender_id = p.id and m.read_at is null)) order by lower(p.nickname))
      from public.friendships f join public.profiles p on p.id = case when f.user_id = (select auth.uid()) then f.friend_id else f.user_id end
      where (select auth.uid()) in (f.user_id, f.friend_id)), '[]'::jsonb),
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'avatar_url', p.avatar_url,
      'request_id', r.id, 'created_at', r.created_at) order by r.created_at desc) from public.friend_requests r
      join public.profiles p on p.id = r.sender_id where r.receiver_id = (select auth.uid()) and r.status = 'pending'), '[]'::jsonb),
    'outgoing', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nickname', p.nickname, 'avatar_url', p.avatar_url,
      'request_id', r.id, 'created_at', r.created_at) order by r.created_at desc) from public.friend_requests r
      join public.profiles p on p.id = r.receiver_id where r.sender_id = (select auth.uid()) and r.status = 'pending'), '[]'::jsonb)
  );
$$;

create or replace function public.message_send(other_id uuid, message_body text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  who uuid := (select auth.uid());
  fresh uuid;
begin
  if who is null then raise exception 'signin'; end if;
  if other_id is null or other_id = who then raise exception 'friend_not_found'; end if;
  if message_body is null or char_length(message_body) not between 1 and 2000 or message_body !~ '[^[:space:]]' then
    raise exception 'message_invalid';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(least(who, other_id)::text || greatest(who, other_id)::text, 91));
  if not exists (select 1 from public.friendships f where f.user_id = least(who, other_id) and f.friend_id = greatest(who, other_id)) then
    raise exception 'friend_required';
  end if;
  insert into public.messages (sender_id, receiver_id, body) values (who, other_id, message_body) returning id into fresh;
  return fresh;
end; $$;

-- Stable keyset pagination: duplicate timestamps cannot skip messages.
create or replace function public.message_history(other_id uuid, before_id uuid default null, page_size integer default 50)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(row) order by row.created_at, row.id), '[]'::jsonb) from (
    select m.* from public.messages m
    where least(m.sender_id, m.receiver_id) = least((select auth.uid()), other_id)
      and greatest(m.sender_id, m.receiver_id) = greatest((select auth.uid()), other_id)
      and (select auth.uid()) in (m.sender_id, m.receiver_id) and other_id <> (select auth.uid())
      and (before_id is null or (m.created_at, m.id) < (select b.created_at, b.id from public.messages b
        where b.id = before_id and least(b.sender_id, b.receiver_id) = least((select auth.uid()), other_id)
          and greatest(b.sender_id, b.receiver_id) = greatest((select auth.uid()), other_id)))
    order by m.created_at desc, m.id desc limit least(100, greatest(1, coalesce(page_size, 50)))
  ) row;
$$;

create or replace function public.message_read(other_id uuid, message_ids uuid[])
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  who uuid := (select auth.uid());
  changed integer;
begin
  if who is null then raise exception 'signin'; end if;
  if coalesce(cardinality(message_ids), 0) > 100 then raise exception 'message_limit'; end if;
  update public.messages m set read_at = now() where m.receiver_id = who and m.sender_id = other_id
    and m.id = any(message_ids) and m.read_at is null;
  get diagnostics changed = row_count;
  return changed;
end; $$;

revoke execute on function public.friend_request(text, uuid), public.friend_respond(uuid, boolean),
  public.friend_remove(uuid), public.friends_list(), public.message_send(uuid, text),
  public.message_history(uuid, uuid, integer), public.message_read(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.friend_request(text, uuid), public.friend_respond(uuid, boolean),
  public.friend_remove(uuid), public.friends_list(), public.message_send(uuid, text),
  public.message_history(uuid, uuid, integer), public.message_read(uuid, uuid[]) to authenticated;

commit;
