create table if not exists public.plus (
  id uuid primary key references auth.users on delete cascade,
  until timestamptz not null,
  source text not null check (source in ('trial', 'code', 'stars')),
  renews boolean not null default false,
  tried_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.plus_codes (
  code text primary key check (code ~ '^[A-HJ-NP-Z2-9]{12}$'),
  days integer not null check (days between 1 and 3660),
  uses integer not null default 1 check (uses between 1 and 100000),
  used integer not null default 0,
  note text not null default '',
  ends_at timestamptz,
  made_at timestamptz not null default now()
);

create table if not exists public.plus_code_uses (
  code text not null references public.plus_codes on delete cascade,
  id uuid not null references auth.users on delete cascade,
  used_at timestamptz not null default now(),
  primary key (code, id)
);

create table if not exists public.plus_payments (
  charge text primary key,
  id uuid references auth.users on delete set null,
  payer text not null,
  plan text not null check (plan in ('month', 'year')),
  stars integer not null check (stars > 0),
  days integer not null,
  paid_at timestamptz not null default now(),
  refunded_at timestamptz
);

create table if not exists public.looks (
  id uuid primary key references auth.users on delete cascade,
  look jsonb not null check (jsonb_typeof(look) = 'object' and octet_length(look::text) <= 600),
  updated_at timestamptz not null default now()
);

create table if not exists public.clouds (
  id uuid not null references auth.users on delete cascade,
  n bigint generated always as identity,
  made_at timestamptz not null default now(),
  device text not null default '',
  data text not null check (octet_length(data) <= 3000000),
  primary key (id, n)
);

alter table public.clouds add column if not exists paid boolean not null default true;
alter table public.plus_payments add column if not exists giver uuid references auth.users on delete set null;
alter table public.plus_payments add column if not exists gift boolean not null default false;
alter table public.plus_payments add column if not exists seen_at timestamptz;

create table if not exists public.plus_owner (
  one boolean primary key default true check (one),
  person text,
  door text
);

alter table public.plus enable row level security;
alter table public.plus_codes enable row level security;
alter table public.plus_code_uses enable row level security;
alter table public.plus_payments enable row level security;
alter table public.looks enable row level security;
alter table public.clouds enable row level security;
alter table public.plus_owner enable row level security;

revoke all on table public.plus, public.plus_codes, public.plus_code_uses, public.plus_payments, public.looks, public.clouds, public.plus_owner from public, anon, authenticated;
grant select on table public.plus to authenticated;
grant select, insert, update on table public.looks to authenticated;
grant select, delete on table public.clouds to authenticated;
grant select (person) on table public.plus_owner to service_role;
grant select (charge, payer, refunded_at) on table public.plus_payments to service_role;
grant select (id) on table public.profiles to service_role;

create or replace function public.plus_holds(who uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.plus p
    where p.id = who and p.until + case when p.renews then interval '1 day' else interval '0' end > now()
  );
$$;

create or replace function public.has_plus()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.plus_holds((select auth.uid()));
$$;

create or replace function public.plus_state()
returns json
language sql stable security definer
set search_path = ''
as $$
  select json_build_object(
    'active', public.plus_holds(me.id),
    'until', p.until,
    'source', p.source,
    'renews', coalesce(p.renews, false),
    'tried', p.tried_at is not null
  )
  from (select auth.uid() as id) me left join public.plus p on p.id = me.id;
$$;

create or replace function public.plus_add(who uuid, span interval, origin text, again boolean)
returns timestamptz
language sql volatile security definer
set search_path = ''
as $$
  insert into public.plus as p (id, until, source, renews)
  values (who, now() + span, origin, coalesce(again, false))
  on conflict (id) do update
    set until = greatest(p.until, now()) + span,
        source = excluded.source,
        renews = coalesce(again, p.renews),
        updated_at = now()
  returning until;
$$;

create or replace function public.plus_try()
returns timestamptz
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  who uuid := (select auth.uid());
  ends timestamptz;
begin
  if who is null then
    raise exception 'signin';
  end if;
  if exists (select 1 from public.plus p where p.id = who and p.tried_at is not null) then
    raise exception 'tried';
  end if;
  if public.plus_holds(who) then
    raise exception 'active';
  end if;
  insert into public.plus as p (id, until, source, tried_at)
  values (who, now() + interval '14 days', 'trial', now())
  on conflict (id) do update
    set until = excluded.until, source = 'trial', renews = false, tried_at = now(), updated_at = now()
    where p.tried_at is null
  returning until into ends;
  if ends is null then
    raise exception 'tried';
  end if;
  return ends;
end;
$$;

create or replace function public.plus_redeem(given text)
returns timestamptz
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  who uuid := (select auth.uid());
  card public.plus_codes;
begin
  if who is null then
    raise exception 'signin';
  end if;
  select * into card from public.plus_codes c
    where c.code = upper(regexp_replace(coalesce(given, ''), '[^a-zA-Z0-9]', '', 'g'))
    for update;
  if card.code is null then
    raise exception 'unknown';
  end if;
  if exists (select 1 from public.plus_code_uses u where u.code = card.code and u.id = who) then
    raise exception 'again';
  end if;
  if card.used >= card.uses or card.ends_at < now() then
    raise exception 'spent';
  end if;
  insert into public.plus_code_uses (code, id) values (card.code, who);
  update public.plus_codes c set used = c.used + 1 where c.code = card.code;
  return public.plus_add(who, make_interval(days => card.days), 'code', null);
end;
$$;

create or replace function public.plus_make_codes(amount integer, span integer, people integer default 1, about text default '', deadline timestamptz default null)
returns setof text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  spots constant integer[] := array[0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15];
  dice bytea;
  made text;
begin
  for i in 1..least(amount, 500) loop
    dice := uuid_send(gen_random_uuid());
    select string_agg(substr(letters, get_byte(dice, spot) % 32 + 1, 1), '') into made from unnest(spots) spot;
    insert into public.plus_codes (code, days, uses, note, ends_at) values (made, span, people, about, deadline);
    return next made;
  end loop;
end;
$$;

create or replace function public.plus_paid(receipt text, who uuid, payer_id text, kind text, price integer)
returns timestamptz
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  span integer := case kind when 'month' then 30 when 'year' then 365 end;
  owner uuid := (select u.id from auth.users u where u.id = who);
begin
  insert into public.plus_payments (charge, id, payer, plan, stars, days)
  values (receipt, owner, payer_id, kind, price, span)
  on conflict (charge) do nothing;
  if not found or owner is null then
    return (select p.until from public.plus p where p.id = owner);
  end if;
  return public.plus_add(owner, make_interval(days => span), 'stars', case when kind = 'month' then true end);
end;
$$;

create or replace function public.plus_refunded(receipt text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  back public.plus_payments;
begin
  update public.plus_payments y set refunded_at = now()
    where y.charge = receipt and y.refunded_at is null
    returning * into back;
  update public.plus p
    set until = p.until - make_interval(days => back.days), renews = p.renews and back.gift, updated_at = now()
    where p.id = back.id;
end;
$$;

create or replace function public.plus_report()
returns json
language sql stable security definer
set search_path = ''
as $$
  select json_build_object(
    'active', (select count(*) from public.plus p where public.plus_holds(p.id)),
    'trials', (select count(*) from public.plus p where p.source = 'trial' and public.plus_holds(p.id)),
    'paying', (select count(distinct y.id) from public.plus_payments y where y.refunded_at is null and not y.gift and public.plus_holds(y.id)),
    'gifts', (select count(*) from public.plus_payments y where y.refunded_at is null and y.gift),
    'stars_month', (select coalesce(sum(y.stars), 0) from public.plus_payments y where y.refunded_at is null and y.paid_at > now() - interval '30 days'),
    'stars_all', (select coalesce(sum(y.stars), 0) from public.plus_payments y where y.refunded_at is null)
  );
$$;

create or replace function public.plus_door()
returns text
language sql volatile security definer
set search_path = ''
as $$
  insert into public.plus_owner (door) values (replace(gen_random_uuid()::text, '-', ''))
  on conflict (one) do update set door = excluded.door
  returning door;
$$;

create or replace function public.plus_enter(given text, who text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  update public.plus_owner o set person = who, door = null where o.door = given;
  return found;
end;
$$;

create or replace function public.looks_of(ids uuid[])
returns table (id uuid, look jsonb)
language sql stable security definer
set search_path = ''
as $$
  select p.id, coalesce(l.look, '{}'::jsonb)
  from public.plus p left join public.looks l on l.id = p.id
  where p.id = any (ids[1:100]) and public.plus_holds(p.id);
$$;

create or replace function public.cloud_save(base bigint, made_on text, content text)
returns bigint
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  who uuid := (select auth.uid());
  has_paid boolean := public.plus_holds(who);
  newest bigint;
  fresh bigint;
begin
  if who is null then
    raise exception 'signin';
  end if;
  if not has_paid and octet_length(content) > 1000000 then
    raise exception 'big';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(who::text, 7));
  select max(c.n) into newest from public.clouds c where c.id = who;
  if newest is distinct from base then
    raise exception 'moved';
  end if;
  insert into public.clouds (id, device, data, paid) values (who, left(coalesce(made_on, ''), 60), content, has_paid) returning n into fresh;
  delete from public.clouds c where c.id = who and c.n < fresh and (not c.paid or exists (
    select 1 from public.clouds d
    where d.id = who and d.paid and d.n > c.n and (d.made_at at time zone 'utc')::date = (c.made_at at time zone 'utc')::date
  ));
  delete from public.clouds c where c.id = who and c.n not in (
    select d.n from public.clouds d where d.id = who order by d.n desc limit 10
  );
  return fresh;
end;
$$;

revoke execute on function
  public.plus_holds(uuid),
  public.has_plus(),
  public.plus_state(),
  public.plus_add(uuid, interval, text, boolean),
  public.plus_try(),
  public.plus_redeem(text),
  public.plus_make_codes(integer, integer, integer, text, timestamptz),
  public.plus_paid(text, uuid, text, text, integer),
  public.plus_refunded(text),
  public.plus_report(),
  public.plus_enter(text, text),
  public.looks_of(uuid[]),
  public.cloud_save(bigint, text, text)
from public, anon, authenticated;

revoke execute on function public.plus_door() from public, anon, authenticated, service_role;

grant execute on function
  public.has_plus(),
  public.plus_state(),
  public.plus_try(),
  public.plus_redeem(text),
  public.looks_of(uuid[]),
  public.cloud_save(bigint, text, text)
to authenticated;

grant execute on function
  public.plus_make_codes(integer, integer, integer, text, timestamptz),
  public.plus_paid(text, uuid, text, text, integer),
  public.plus_refunded(text),
  public.plus_report(),
  public.plus_enter(text, text)
to service_role;

drop policy if exists "plus read own" on public.plus;
create policy "plus read own" on public.plus
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "looks read own" on public.looks;
create policy "looks read own" on public.looks
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "looks insert own" on public.looks;
create policy "looks insert own" on public.looks
  for insert to authenticated with check ((select auth.uid()) = id and (select public.has_plus()));

drop policy if exists "looks update own" on public.looks;
create policy "looks update own" on public.looks
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id and (select public.has_plus()));

drop policy if exists "clouds read own" on public.clouds;
create policy "clouds read own" on public.clouds
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "clouds delete own" on public.clouds;
create policy "clouds delete own" on public.clouds
  for delete to authenticated using ((select auth.uid()) = id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars-plus', 'avatars-plus', true, 2097152, array['image/gif', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "plus avatar read own" on storage.objects;
create policy "plus avatar read own" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars-plus' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "plus avatar insert own" on storage.objects;
create policy "plus avatar insert own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars-plus' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.has_plus()));

drop policy if exists "plus avatar update own" on storage.objects;
create policy "plus avatar update own" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars-plus' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars-plus' and (storage.foldername(name))[1] = (select auth.uid())::text and (select public.has_plus()));

drop policy if exists "plus avatar delete own" on storage.objects;
create policy "plus avatar delete own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars-plus' and (storage.foldername(name))[1] = (select auth.uid())::text);
