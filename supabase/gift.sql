create or replace function public.plus_gift_to(giver uuid, who uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select p.nickname from public.profiles p
  where p.id = who and exists (
    select 1 from public.friendships f where f.user_id = least(giver, who) and f.friend_id = greatest(giver, who)
  );
$$;

create or replace function public.plus_gifted(receipt text, giver uuid, who uuid, payer_id text, kind text, price integer)
returns json
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  span integer := case kind when 'month' then 30 when 'year' then 365 end;
  friend uuid := (select u.id from auth.users u where u.id = who);
  sender uuid := (select u.id from auth.users u where u.id = giver);
begin
  insert into public.plus_payments (charge, id, giver, gift, payer, plan, stars, days)
  values (receipt, friend, sender, true, payer_id, kind, price, span)
  on conflict (charge) do nothing;
  if friend is null then
    return null;
  end if;
  if found then
    perform public.plus_add(friend, make_interval(days => span), 'stars', null);
  end if;
  return json_build_object(
    'until', (select p.until from public.plus p where p.id = friend),
    'name', (select f.nickname from public.profiles f where f.id = friend)
  );
end;
$$;

create or replace function public.plus_gifts()
returns json
language sql stable security definer
set search_path = ''
as $$
  select json_build_object(
    'got', coalesce((
      select json_agg(json_build_object('id', md5(y.charge), 'days', y.days, 'at', y.paid_at, 'from', p.id, 'name', p.nickname) order by y.paid_at)
      from public.plus_payments y left join public.profiles p on p.id = y.giver
      where y.id = me.id and y.gift and y.seen_at is null and y.refunded_at is null
    ), '[]'::json),
    'given', coalesce((
      select json_agg(json_build_object('id', md5(y.charge), 'days', y.days, 'at', y.paid_at, 'to', p.id, 'name', p.nickname) order by y.paid_at)
      from public.plus_payments y left join public.profiles p on p.id = y.id
      where y.giver = me.id and y.gift and y.refunded_at is null and y.paid_at > now() - interval '1 day'
    ), '[]'::json)
  )
  from (select auth.uid() as id) me;
$$;

create or replace function public.plus_gift_seen(ids text[])
returns void
language sql volatile security definer
set search_path = ''
as $$
  update public.plus_payments y set seen_at = now()
  where y.id = (select auth.uid()) and y.gift and y.seen_at is null and md5(y.charge) = any(ids);
$$;

revoke execute on function
  public.plus_gift_to(uuid, uuid),
  public.plus_gifted(text, uuid, uuid, text, text, integer),
  public.plus_gifts(),
  public.plus_gift_seen(text[])
from public, anon, authenticated;

grant execute on function public.plus_gifts(), public.plus_gift_seen(text[]) to authenticated;
grant execute on function public.plus_gift_to(uuid, uuid), public.plus_gifted(text, uuid, uuid, text, text, integer) to service_role;
