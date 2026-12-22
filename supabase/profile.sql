alter table public.profiles add column if not exists banner_url text
  check (banner_url is null or (banner_url like 'https://%' and char_length(banner_url) <= 500));
alter table public.profiles add column if not exists about text not null default ''
  check (char_length(about) <= 190);
alter table public.profiles add column if not exists badges text[] not null default '{}'
  check (cardinality(badges) <= 8 and badges::text ~ '^\{[a-z0-9,-]{0,200}\}$');
alter table public.profiles add column if not exists song jsonb
  check (song is null or (jsonb_typeof(song) = 'object' and octet_length(song::text) <= 1500));

grant update (banner_url, about, badges, song) on table public.profiles to authenticated;

create table if not exists public.honors (
  id uuid not null references auth.users on delete cascade,
  honor text not null check (honor in ('owner', 'team', 'tester', 'bugs', 'friend', 'artist')),
  given_at timestamptz not null default now(),
  primary key (id, honor)
);

alter table public.honors enable row level security;
revoke all on table public.honors from public, anon, authenticated;

create index if not exists plus_payments_id_idx on public.plus_payments (id);
create index if not exists plus_code_uses_id_idx on public.plus_code_uses (id);

create or replace function public.plus_level(who uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case when d.days >= 360 then 'plus-12' when d.days >= 180 then 'plus-6' when d.days >= 90 then 'plus-3' when d.days >= 30 then 'plus-1' else 'plus' end
  from (
    select coalesce((select sum(y.days) from public.plus_payments y where y.id = who and y.refunded_at is null), 0)
         + coalesce((select sum(c.days) from public.plus_code_uses u join public.plus_codes c on c.code = u.code where u.id = who), 0) as days
  ) d;
$$;

create or replace function public.people_of(ids uuid[])
returns table (id uuid, nickname text, avatar_url text, banner_url text, about text, badges text[], song jsonb, since timestamptz, honors text[], look jsonb)
language sql stable security definer
set search_path = ''
as $$
  select f.id, f.nickname, f.avatar_url, f.banner_url, f.about, f.badges, f.song, u.created_at,
    array(select h.honor from public.honors h where h.id = f.id order by h.given_at, h.honor)
      || case when u.created_at <= coalesce((select e.created_at from auth.users e order by e.created_at offset 999 limit 1), 'infinity') then array['first'] else array[]::text[] end
      || case when plus.held then array[public.plus_level(f.id)] else array[]::text[] end,
    case when plus.held then coalesce(l.look, '{}'::jsonb) end
  from public.profiles f
    join auth.users u on u.id = f.id
    left join public.looks l on l.id = f.id
    cross join lateral (select public.plus_holds(f.id) as held) plus
  where f.id = any (ids[1:100]);
$$;

create or replace function public.honor_give(nick text, what text, give boolean default true)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  person public.profiles;
begin
  select * into person from public.profiles p where lower(p.nickname) = lower(trim(nick));
  if person.id is null then
    return null;
  end if;
  if give then
    insert into public.honors (id, honor) values (person.id, what) on conflict do nothing;
  else
    delete from public.honors h where h.id = person.id and h.honor = what;
  end if;
  return person.nickname;
end;
$$;

revoke execute on function public.plus_level(uuid), public.people_of(uuid[]), public.honor_give(text, text, boolean) from public, anon, authenticated;
grant execute on function public.people_of(uuid[]) to authenticated;
grant execute on function public.honor_give(text, text, boolean) to service_role;
