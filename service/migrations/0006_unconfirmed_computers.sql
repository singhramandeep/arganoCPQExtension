-- A computer that only says the name of a known one (Different key, not confirmed) changes nothing for the real person:
-- its generations do not use up the limit, and a message that it saw stays new for them. For itself both count.

create function access.limits_for(installation uuid) returns jsonb language sql stable set search_path = '' as $$
  with me as (
    select p.id, p.group_id from access.installations i join access.computers c on c.id = i.computer_id join access.people p on p.id = c.person_id
    where i.id = installation),
  -- The first that exists wins: person, group, everyone.
  chosen as (
    select l.day, l.month from access.limits l, me
    where l.person_id = me.id or l.group_id = me.group_id or l.who = 'everyone'
    order by array_position(array['person', 'group', 'everyone'], l.who) limit 1
  ),
  used as (
    select count(*) filter (where u.at >= date_trunc('day', now(), 'UTC')) as day, count(*) as month
    from access.generation_uses u
    join access.installations i on i.id = u.installation_id
    join access.computers c on c.id = i.computer_id
    where c.person_id = (select id from me) and (i.confirmed or i.id = installation) and u.at >= date_trunc('month', now(), 'UTC')
  )
  select jsonb_build_object('day', (select day from chosen), 'month', (select month from chosen), 'usedDay', used.day, 'usedMonth', used.month)
  from used
$$;

create or replace function access.snapshot(installation uuid) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  me record;
  content jsonb;
begin
  select p.id, p.group_id, p.reviewed, i.confirmed into strict me
  from access.installations i join access.computers c on c.id = i.computer_id join access.people p on p.id = c.person_id
  where i.id = installation;
  content := jsonb_build_object(
    'reviewed', me.reviewed,
    'differentKey', not me.confirmed,
    'accessForNew', (select access_for_new from access.settings),
    'minimumVersion', (select minimum_version from access.settings),
    'rules', coalesce((
      select jsonb_agg(
        jsonb_build_object('who', r.who, 'host', r.host)
          || case when r.level is null then '{}'::jsonb else jsonb_build_object('level', r.level) end
          || case when r.permissions = '{}' then '{}'::jsonb else jsonb_build_object('permissions', r.permissions) end
        order by r.who, r.host nulls last)
      from access.rules r where r.who = 'everyone' or r.person_id = me.id or r.group_id = me.group_id), '[]'),
    'switches', coalesce((
      select jsonb_agg(jsonb_build_object('permission', s.permission, 'fromVersion', s.from_version, 'toVersion', s.to_version, 'reason', s.reason) order by s.id)
      from access.switches s), '[]'),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'title', m.title, 'text', m.body, 'link', m.link, 'endsAt', access.iso(m.ends_at),
        'seen', exists (
          select 1 from access.message_seen s join access.installations i on i.id = s.installation_id join access.computers c on c.id = i.computer_id
          where s.message_id = m.id and c.person_id = me.id and (i.confirmed or i.id = installation))) order by m.created_at desc, m.id)
      from (
        select * from access.messages m2
        where (m2.ends_at is null or m2.ends_at > now()) and (m2.who = 'everyone' or m2.person_id = me.id or m2.group_id = me.group_id)
        order by m2.created_at desc, m2.id limit 50) m), '[]'),
    'limits', access.limits_for(installation));
  return content || jsonb_build_object('revision', md5(content::text), 'lastContactAt', access.iso(now()));
end $$;

create or replace function public.ext_take_generation(payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  mine access.installations;
  limits jsonb;
  taken boolean;
begin
  perform access.check_contract(payload);
  perform access.only_keys(payload, array['contract', 'computerKey', 'generationId', 'alreadyDone']);
  mine := access.installation_of(payload);
  -- All computers of one person wait here, so that two windows cannot take the last one twice.
  perform p.id from access.people p join access.computers c on c.person_id = p.id where c.id = mine.computer_id for update of p;
  limits := access.limits_for(mine.id);
  taken := exists (select 1 from access.generation_uses where installation_id = mine.id and id = (payload ->> 'generationId')::uuid);
  -- As many as a computer keeps while it cannot reach the service.
  if not taken and (payload ->> 'alreadyDone')::boolean
    and (select count(*) from access.generation_uses where installation_id = mine.id and at > now() - interval '1 day') >= 1000 then
    raise exception 'too_many_requests';
  end if;
  if not taken and ((payload ->> 'alreadyDone')::boolean or (
    coalesce((limits ->> 'usedDay')::integer < (limits ->> 'day')::integer, true) and coalesce((limits ->> 'usedMonth')::integer < (limits ->> 'month')::integer, true))) then
    insert into access.generation_uses (installation_id, id) values (mine.id, (payload ->> 'generationId')::uuid);
    taken := true;
    limits := access.limits_for(mine.id);
  end if;
  return jsonb_build_object('contract', 1, 'taken', taken, 'limits', limits);
end $$;

create or replace function public.ext_return_generation(payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  mine access.installations;
  returned boolean;
begin
  perform access.check_contract(payload);
  perform access.only_keys(payload, array['contract', 'computerKey', 'generationId']);
  mine := access.installation_of(payload);
  delete from access.generation_uses where installation_id = mine.id and id = (payload ->> 'generationId')::uuid and at > now() - interval '1 hour';
  returned := found;
  return jsonb_build_object('contract', 1, 'returned', returned,
    'limits', access.limits_for(mine.id));
end $$;

drop function access.limits_of(uuid);

revoke all on all functions in schema access from public, anon, authenticated;
