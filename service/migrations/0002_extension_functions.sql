-- What the extension may call. Each function takes one JSON object as in src/shared/service-contract.ts,
-- finds the person from the computer key, and never takes an ID of a person.
-- Helpers are in the schema "access", which is not exposed.

create function access.iso(t timestamptz) returns text language sql immutable set search_path = '' as $$
  select to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- Keep these lists the same as the contract; service/test/lists.test.ts compares them.
create function access.allowed(list text) returns text[] language sql immutable set search_path = '' as $$
  select case list
    when 'permissions' then array['save', 'deploy', 'changeProduction', 'commerceOperations', 'cancelDeleteTasks', 'manageCpqUsers',
      'aiExtension', 'aiTools', 'aiWritesBml', 'downloadCode', 'bmlSearch', 'documentsZip']
    when 'editors' then array['vscode', 'cursor', 'antigravity', 'other']
    when 'reasons' then array['environmentReadOnly', 'minimumVersion', 'switchedOff', 'noAccess', 'readOnly', 'permission', 'generationLimit',
      'offlineProduction', 'notAllowedByExtension', 'conflict', 'validationFailed', 'signInFailed', 'cpqRefused', 'timeout', 'noConnection',
      'notFound', 'other']
  end
$$;

create function access.only_keys(raw jsonb, keys text[]) returns void language plpgsql immutable set search_path = '' as $$
begin
  if raw is null or jsonb_typeof(raw) <> 'object' then raise exception 'invalid_request'; end if;
  if exists (select 1 from jsonb_object_keys(raw) k where k <> all (keys)) then raise exception 'invalid_request'; end if;
end $$;

create function access.one_of(value text, list text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if value is null or value <> all (access.allowed(list)) then raise exception 'invalid_request'; end if;
  return value;
end $$;

-- Without spaces, so that a prompt or an error text never fits.
create function access.identifier(value text) returns text language plpgsql immutable set search_path = '' as $$
begin
  if value is null or length(value) > 100 or value !~ '^[A-Za-z0-9][A-Za-z0-9._:/@-]*$' then raise exception 'invalid_request'; end if;
  return value;
end $$;

create function access.key_hash(raw jsonb) returns bytea language plpgsql immutable set search_path = '' as $$
begin
  if coalesce(raw ->> 'computerKey', '') !~ '^[0-9a-fA-F]{64}$' then raise exception 'invalid_request'; end if;
  return sha256(convert_to(lower(raw ->> 'computerKey'), 'UTF8'));
end $$;

-- Only this header: a caller can write the first value of x-forwarded-for, but not this one (trial, ticket 01).
create function access.caller_ip() returns inet language plpgsql stable set search_path = '' as $$
begin
  return (nullif(current_setting('request.headers', true), '')::jsonb ->> 'cf-connecting-ip')::inet;
exception when others then
  return null;
end $$;

create function access.check_contract(raw jsonb) returns void language plpgsql immutable set search_path = '' as $$
begin
  if raw -> 'contract' is distinct from '1'::jsonb then raise exception 'unsupported_contract'; end if;
  if length(raw::text) > 1000000 then raise exception 'invalid_request'; end if;
end $$;

create function access.installation_of(raw jsonb) returns access.installations language plpgsql stable set search_path = '' as $$
declare found_one access.installations;
begin
  select * into found_one from access.installations where key_hash = access.key_hash(raw);
  if not found then raise exception 'unknown_computer'; end if;
  return found_one;
end $$;

create function access.remember(installation uuid, field text, value text) returns void language sql set search_path = '' as $$
  insert into access.computer_history (installation_id, field, value)
  select $1, $2, $3 where coalesce($3, '') <> ''
  on conflict (installation_id, field, value) do update set last_seen_at = now()
$$;

-- Writes what the computer says about itself. An installation that is not confirmed never changes the computer,
-- because anyone can send a false machine name; it is only in the history.
create function access.update_details(installation uuid, raw jsonb) returns void language plpgsql set search_path = '' as $$
declare address inet := access.caller_ip();
begin
  if length(raw ->> 'machineName') not between 1 and 100 or length(raw ->> 'windowsUser') not between 1 and 100
    or length(raw ->> 'name') > 200 or length(raw ->> 'email') > 254 then raise exception 'invalid_request'; end if;
  update access.installations i set editor = access.one_of(raw ->> 'editor', 'editors'), extension_version = raw ->> 'extensionVersion',
    os_version = raw ->> 'osVersion', ip = coalesce(address, i.ip), last_seen_at = now()
  where i.id = installation;
  update access.computers c set machine_name = raw ->> 'machineName', windows_user = raw ->> 'windowsUser', typed_name = raw ->> 'name',
    email = raw ->> 'email', last_seen_at = now()
  from access.installations i where i.id = installation and i.confirmed and c.id = i.computer_id;
  perform access.remember(installation, 'machineName', raw ->> 'machineName');
  perform access.remember(installation, 'windowsUser', raw ->> 'windowsUser');
  perform access.remember(installation, 'name', raw ->> 'name');
  perform access.remember(installation, 'email', raw ->> 'email');
  perform access.remember(installation, 'ip', host(address));
end $$;

create function access.limits_of(person uuid) returns jsonb language sql stable set search_path = '' as $$
  with me as (select id, group_id from access.people where id = person),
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
    where c.person_id = person and u.at >= date_trunc('month', now(), 'UTC')
  )
  select jsonb_build_object('day', (select day from chosen), 'month', (select month from chosen), 'usedDay', used.day, 'usedMonth', used.month)
  from used
$$;

create function access.snapshot(installation uuid) returns jsonb language plpgsql stable set search_path = '' as $$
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
          where s.message_id = m.id and c.person_id = me.id)) order by m.created_at desc, m.id)
      from (
        select * from access.messages m2
        where (m2.ends_at is null or m2.ends_at > now()) and (m2.who = 'everyone' or m2.person_id = me.id or m2.group_id = me.group_id)
        order by m2.created_at desc, m2.id limit 50) m), '[]'),
    'limits', access.limits_of(me.id));
  return content || jsonb_build_object('revision', md5(content::text), 'lastContactAt', access.iso(now()));
end $$;

-- Stores one event. Returns null when it is stored or was stored before, otherwise the problem.
create function access.store_event(installation uuid, e jsonb) returns text language plpgsql set search_path = '' as $$
declare
  event_id uuid;
  event_at timestamptz;
  started timestamptz;
  name text := e ->> 'scriptName';
  is_new boolean;
begin
  event_id := (e ->> 'id')::uuid;
  event_at := (e ->> 'at')::timestamptz;
  if event_id is null or event_at is null or event_at > now() + interval '1 day' then return 'invalid'; end if;
  -- One day more than the 7 days that a computer keeps, for a slow connection.
  if event_at < now() - interval '8 days' then return 'tooOld'; end if;
  perform access.one_of(e ->> 'editor', 'editors');
  if name ~* '^\s*([a-z]:|[\\/])' or name ~* '\.bml\s*$' then return 'invalid'; end if;
  if e ->> 'host' <> lower(e ->> 'host') or e ->> 'host' ~ '[/:?#\s\\]' or length(e ->> 'host') > 253 then return 'invalid'; end if;

  case e ->> 'type'
  when 'action' then
    perform access.only_keys(e, array['id', 'type', 'at', 'action', 'host', 'customer', 'environment', 'scriptName', 'scriptType', 'durationMs',
      'result', 'reason', 'version', 'editor']);
    if e ->> 'result' is null then return 'invalid'; end if;
    if e ->> 'reason' is not null then perform access.one_of(e ->> 'reason', 'reasons'); end if;
    insert into access.events (installation_id, id, type, at, action, host, customer, environment, script_name, script_type, duration_ms, result, reason, version, editor)
    values (installation, event_id, 'action', event_at, access.identifier(e ->> 'action'), e ->> 'host', e ->> 'customer', e ->> 'environment', name,
      e ->> 'scriptType', (e ->> 'durationMs')::integer, e ->> 'result', e ->> 'reason', e ->> 'version', e ->> 'editor')
    on conflict do nothing;

  when 'ai' then
    perform access.only_keys(e, array['id', 'type', 'at', 'tool', 'model', 'generations', 'lines', 'version', 'editor']);
    if e ->> 'model' is not null then perform access.identifier(e ->> 'model'); end if;
    if e ->> 'generations' is null or e ->> 'lines' is null then return 'invalid'; end if;
    insert into access.events (installation_id, id, type, at, tool, model, generations, lines, version, editor)
    values (installation, event_id, 'ai', event_at, access.identifier(e ->> 'tool'), e ->> 'model', (e ->> 'generations')::integer, (e ->> 'lines')::integer,
      e ->> 'version', e ->> 'editor')
    on conflict do nothing;

  when 'active' then
    perform access.only_keys(e, array['id', 'type', 'at', 'minute', 'version', 'editor']);
    started := date_trunc('hour', (e ->> 'minute')::timestamptz, 'UTC');
    if started is null or started < now() - interval '9 days' or started > now() + interval '1 day' then return 'invalid'; end if;
    insert into access.active_hours (installation_id, hour, minutes)
    values (installation, started, set_bit(0::bit(60), extract(minute from (e ->> 'minute')::timestamptz at time zone 'UTC')::integer, 1))
    on conflict (installation_id, hour) do update set minutes = access.active_hours.minutes | excluded.minutes;

  when 'lines' then
    perform access.only_keys(e, array['id', 'type', 'at', 'hour', 'scriptName', 'scriptType', 'host', 'customer', 'environment', 'typedAdded', 'typedDeleted',
      'aiAdded', 'aiDeleted', 'largeInsertAdded', 'largeInsertDeleted', 'downloadedAdded', 'downloadedDeleted', 'created', 'edited', 'deleted', 'version', 'editor']);
    started := date_trunc('hour', (e ->> 'hour')::timestamptz, 'UTC');
    if started is null or started < now() - interval '9 days' or started > now() + interval '1 day' then return 'invalid'; end if;
    if exists (
      select 1 from unnest(array['typedAdded', 'typedDeleted', 'aiAdded', 'aiDeleted', 'largeInsertAdded', 'largeInsertDeleted', 'downloadedAdded', 'downloadedDeleted']) f
      where e ->> f is null or (e ->> f)::bigint not between 0 and 1000000) then return 'invalid'; end if;
    insert into access.counted_ids (installation_id, id) values (installation, event_id) on conflict do nothing returning true into is_new;
    if is_new is null then return null; end if;
    insert into access.line_hours as l (installation_id, hour, host, script_name, script_type, customer, environment, typed_added, typed_deleted, ai_added, ai_deleted,
      large_added, large_deleted, downloaded_added, downloaded_deleted, created, edited, deleted, version, editor)
    values (installation, started, e ->> 'host', name, e ->> 'scriptType', e ->> 'customer', e ->> 'environment', (e ->> 'typedAdded')::integer, (e ->> 'typedDeleted')::integer,
      (e ->> 'aiAdded')::integer, (e ->> 'aiDeleted')::integer, (e ->> 'largeInsertAdded')::integer, (e ->> 'largeInsertDeleted')::integer,
      (e ->> 'downloadedAdded')::integer, (e ->> 'downloadedDeleted')::integer, (e ->> 'created')::boolean, (e ->> 'edited')::boolean, (e ->> 'deleted')::boolean,
      e ->> 'version', e ->> 'editor')
    on conflict (installation_id, hour, host, script_name, script_type) do update set
      typed_added = l.typed_added + excluded.typed_added, typed_deleted = l.typed_deleted + excluded.typed_deleted,
      ai_added = l.ai_added + excluded.ai_added, ai_deleted = l.ai_deleted + excluded.ai_deleted,
      large_added = l.large_added + excluded.large_added, large_deleted = l.large_deleted + excluded.large_deleted,
      downloaded_added = l.downloaded_added + excluded.downloaded_added, downloaded_deleted = l.downloaded_deleted + excluded.downloaded_deleted,
      created = l.created or excluded.created, edited = l.edited or excluded.edited, deleted = l.deleted or excluded.deleted,
      customer = excluded.customer, environment = excluded.environment, version = excluded.version, editor = excluded.editor;
  else
    return 'invalid';
  end case;
  return null;
exception when data_exception or integrity_constraint_violation or raise_exception then
  -- Everything this event did is undone; the others stay.
  return 'invalid';
end $$;

-- Totals of each day, from the details and from the days whose details are gone.
create function access.totals(installations uuid[], first_day date, last_day date)
returns table (installation_id uuid, day date, active_minutes bigint, actions bigint, failed bigint, refused bigint, typed_lines bigint, ai_lines bigint,
  large_lines bigint, deleted_lines bigint, created bigint, edited bigint, deleted bigint, generations bigint)
language sql stable set search_path = '' as $$
  with parts as (
    select a.installation_id, (a.hour at time zone 'UTC')::date as day, bit_count(a.minutes) as active_minutes, 0::bigint as actions, 0::bigint as failed,
      0::bigint as refused, 0::bigint as typed_lines, 0::bigint as ai_lines, 0::bigint as large_lines, 0::bigint as deleted_lines, 0::bigint as created,
      0::bigint as edited, 0::bigint as deleted, 0::bigint as generations
    from access.active_hours a where a.installation_id = any ($1)
    union all
    select e.installation_id, (e.at at time zone 'UTC')::date, 0, (e.type = 'action')::integer, coalesce(e.result = 'failed', false)::integer,
      coalesce(e.result = 'refused', false)::integer, 0, 0, 0, 0, 0, 0, 0, coalesce(e.generations, 0)
    from access.events e where e.installation_id = any ($1)
    union all
    -- A script that was edited in three hours of a day is one script.
    select s.installation_id, s.day, 0, 0, 0, 0, s.typed, s.ai, s.large, s.gone, s.created::integer, s.edited::integer, s.deleted::integer, 0
    from (
      select l.installation_id, (l.hour at time zone 'UTC')::date as day, sum(l.typed_added) as typed, sum(l.ai_added) as ai, sum(l.large_added) as large,
        sum(l.typed_deleted + l.ai_deleted + l.large_deleted) as gone, bool_or(l.created) as created, bool_or(l.edited) as edited, bool_or(l.deleted) as deleted
      from access.line_hours l where l.installation_id = any ($1)
      group by l.installation_id, 2, l.host, l.script_name, l.script_type) s
    union all
    select d.installation_id, d.day, d.active_minutes, d.actions, d.failed, d.refused, d.typed_lines, d.ai_lines, d.large_lines, d.deleted_lines, d.created, d.edited,
      d.deleted, d.generations
    from access.day_totals d where d.installation_id = any ($1)
  )
  select p.installation_id, p.day, sum(p.active_minutes)::bigint, sum(p.actions)::bigint, sum(p.failed)::bigint, sum(p.refused)::bigint, sum(p.typed_lines)::bigint,
    sum(p.ai_lines)::bigint, sum(p.large_lines)::bigint, sum(p.deleted_lines)::bigint, sum(p.created)::bigint, sum(p.edited)::bigint, sum(p.deleted)::bigint,
    sum(p.generations)::bigint
  from parts p where p.day between $2 and $3 group by p.installation_id, p.day
$$;

create function public.ext_register(payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  hash bytea;
  mine uuid;
  computer uuid;
  person uuid;
  is_known boolean;
  address inet := access.caller_ip();
begin
  perform access.check_contract(payload);
  perform access.only_keys(payload, array['contract', 'machineName', 'windowsUser', 'name', 'email', 'computerKey', 'editor', 'extensionVersion', 'osVersion']);
  hash := access.key_hash(payload);
  -- Two windows that start together, or two computers with one name, wait for each other.
  perform pg_advisory_xact_lock(hashtextextended(lower(payload ->> 'machineName'), 0));
  select id into mine from access.installations where key_hash = hash;
  if mine is null then
    -- Room for a whole office behind one address.
    if (select count(*) from access.installations i where i.ip is not distinct from address and i.first_seen_at > now() - interval '1 hour') >= 200 then
      raise exception 'too_many_requests';
    end if;
    select id into computer from access.computers where lower(machine_name) = lower(payload ->> 'machineName') order by last_seen_at desc limit 1;
    is_known := computer is not null;
    if not is_known then
      insert into access.people default values returning id into person;
      insert into access.computers (person_id, machine_name, windows_user) values (person, payload ->> 'machineName', payload ->> 'windowsUser') returning id into computer;
    end if;
    insert into access.installations (computer_id, key_hash, confirmed, editor, extension_version, os_version, ip)
    values (computer, hash, not is_known, access.one_of(payload ->> 'editor', 'editors'), payload ->> 'extensionVersion', payload ->> 'osVersion', address) returning id into mine;
  end if;
  perform access.update_details(mine, payload);
  return jsonb_build_object('contract', 1, 'access', access.snapshot(mine));
end $$;

create function public.ext_sync(payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  mine access.installations;
  e jsonb;
  problem text;
  refused jsonb := '[]';
  room integer;
  current_access jsonb;
  changed boolean;
begin
  perform access.check_contract(payload);
  perform access.only_keys(payload, array['contract', 'computerKey', 'machineName', 'windowsUser', 'name', 'email', 'editor', 'extensionVersion', 'osVersion',
    'droppedEvents', 'knownRevision', 'seenMessages', 'events']);
  mine := access.installation_of(payload);
  if jsonb_typeof(payload -> 'events') is distinct from 'array' or jsonb_array_length(payload -> 'events') > 500
    or jsonb_typeof(payload -> 'seenMessages') is distinct from 'array' or jsonb_array_length(payload -> 'seenMessages') > 50
    or coalesce((payload ->> 'droppedEvents')::bigint, -1) not between 0 and 1000000000 then raise exception 'invalid_request'; end if;
  perform access.update_details(mine.id, payload);
  update access.installations set dropped_events = dropped_events + (payload ->> 'droppedEvents')::bigint where id = mine.id and payload ->> 'droppedEvents' <> '0';

  if jsonb_array_length(payload -> 'events') > 0 then
    insert into access.event_counts as c (installation_id, hour, received) values (mine.id, date_trunc('hour', now(), 'UTC'), jsonb_array_length(payload -> 'events'))
    on conflict (installation_id, hour) do update set received = c.received + excluded.received
    -- 7 days of waiting events come in one hour after a long time without contact.
    returning 20000 - (received - jsonb_array_length(payload -> 'events')) into room;
    for e in select value from jsonb_array_elements(payload -> 'events') loop
      room := room - 1;
      problem := case when room < 0 then 'tooMany' else access.store_event(mine.id, e) end;
      if problem is not null and coalesce(e ->> 'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
        refused := refused || jsonb_build_object('id', e ->> 'id', 'problem', problem);
      end if;
    end loop;
  end if;

  insert into access.message_seen (message_id, installation_id)
  select m.id, mine.id from jsonb_array_elements_text(payload -> 'seenMessages') s join access.messages m on m.id::text = lower(s)
  on conflict do nothing;

  current_access := access.snapshot(mine.id);
  changed := (current_access ->> 'revision') is distinct from (payload ->> 'knownRevision');
  return jsonb_build_object('contract', 1, 'changed', changed, 'access', case when changed then current_access end, 'refusedEvents', refused);
end $$;

create function public.ext_check_write(payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform access.check_contract(payload);
  perform access.only_keys(payload, array['contract', 'computerKey']);
  return jsonb_build_object('contract', 1, 'access', access.snapshot((access.installation_of(payload)).id));
end $$;

create function public.ext_take_generation(payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  mine access.installations;
  person uuid;
  limits jsonb;
  taken boolean;
begin
  perform access.check_contract(payload);
  perform access.only_keys(payload, array['contract', 'computerKey', 'generationId', 'alreadyDone']);
  mine := access.installation_of(payload);
  -- All computers of one person wait here, so that two windows cannot take the last one twice.
  select p.id into person from access.people p join access.computers c on c.person_id = p.id where c.id = mine.computer_id for update of p;
  limits := access.limits_of(person);
  taken := exists (select 1 from access.generation_uses where installation_id = mine.id and id = (payload ->> 'generationId')::uuid);
  if not taken and ((payload ->> 'alreadyDone')::boolean or (
    coalesce((limits ->> 'usedDay')::integer < (limits ->> 'day')::integer, true) and coalesce((limits ->> 'usedMonth')::integer < (limits ->> 'month')::integer, true))) then
    insert into access.generation_uses (installation_id, id) values (mine.id, (payload ->> 'generationId')::uuid);
    taken := true;
    limits := access.limits_of(person);
  end if;
  return jsonb_build_object('contract', 1, 'taken', taken, 'limits', limits);
end $$;

create function public.ext_return_generation(payload jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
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
    'limits', access.limits_of((select person_id from access.computers where id = mine.computer_id)));
end $$;

create function public.ext_my_activity(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  mine access.installations;
  first_at timestamptz;
  last_at timestamptz;
  person uuid;
  installs uuid[];
begin
  perform access.check_contract(payload);
  perform access.only_keys(payload, array['contract', 'computerKey', 'from', 'to']);
  mine := access.installation_of(payload);
  if not mine.confirmed then
    return jsonb_build_object('contract', 1, 'blocked', true, 'computers', '[]'::jsonb, 'days', '[]'::jsonb, 'events', '[]'::jsonb);
  end if;
  first_at := (payload ->> 'from')::timestamptz;
  last_at := (payload ->> 'to')::timestamptz;
  if first_at is null or last_at is null or first_at > last_at or last_at - first_at > interval '795 days' then raise exception 'invalid_request'; end if;
  select person_id into person from access.computers where id = mine.computer_id;
  -- Not what another, unconfirmed installation sent in the name of this computer.
  select array_agg(i.id) into installs from access.installations i join access.computers c on c.id = i.computer_id where c.person_id = person and i.confirmed;
  return jsonb_build_object('contract', 1, 'blocked', false,
    'computers', coalesce((
      select jsonb_agg(jsonb_build_object('machineName', x.machine_name, 'editor', x.editor, 'extensionVersion', x.extension_version,
        'firstSeenAt', access.iso(x.first_seen_at), 'lastSeenAt', access.iso(x.last_seen_at)) order by x.last_seen_at desc)
      from (select c.machine_name, i.* from access.installations i join access.computers c on c.id = i.computer_id where i.id = any (installs)
        order by i.last_seen_at desc limit 50) x), '[]'),
    'days', coalesce((
      select jsonb_agg(d.total order by d.day desc) from (
        select t.day, jsonb_build_object('day', t.day, 'activeMinutes', sum(t.active_minutes), 'actions', sum(t.actions), 'failed', sum(t.failed), 'refused', sum(t.refused),
          'typedLines', sum(t.typed_lines), 'aiLines', sum(t.ai_lines), 'largeInsertLines', sum(t.large_lines), 'deletedLines', sum(t.deleted_lines),
          'created', sum(t.created), 'edited', sum(t.edited), 'deleted', sum(t.deleted), 'generations', sum(t.generations)) as total
        from access.totals(installs, (first_at at time zone 'UTC')::date, (last_at at time zone 'UTC')::date) t group by t.day) d), '[]'),
    'events', coalesce((
      select jsonb_agg(x.event order by x.at desc) from (
        select * from (
          select e.at, case e.type
            when 'action' then jsonb_build_object('id', e.id, 'type', 'action', 'at', access.iso(e.at), 'action', e.action, 'host', e.host, 'customer', e.customer,
              'environment', e.environment, 'scriptName', e.script_name, 'scriptType', e.script_type, 'durationMs', e.duration_ms, 'result', e.result,
              'reason', e.reason, 'version', e.version, 'editor', e.editor)
            else jsonb_build_object('id', e.id, 'type', 'ai', 'at', access.iso(e.at), 'tool', e.tool, 'model', e.model, 'generations', e.generations, 'lines', e.lines,
              'version', e.version, 'editor', e.editor) end as event
          from access.events e where e.installation_id = any (installs) and e.at between first_at and last_at
          union all
          select l.hour, jsonb_build_object('id', l.id, 'type', 'lines', 'at', access.iso(l.hour), 'hour', access.iso(l.hour), 'scriptName', l.script_name,
            'scriptType', l.script_type, 'host', l.host, 'customer', l.customer, 'environment', l.environment, 'typedAdded', least(l.typed_added, 1000000),
            'typedDeleted', least(l.typed_deleted, 1000000), 'aiAdded', least(l.ai_added, 1000000), 'aiDeleted', least(l.ai_deleted, 1000000),
            'largeInsertAdded', least(l.large_added, 1000000), 'largeInsertDeleted', least(l.large_deleted, 1000000),
            'downloadedAdded', least(l.downloaded_added, 1000000), 'downloadedDeleted', least(l.downloaded_deleted, 1000000), 'created', l.created, 'edited', l.edited,
            'deleted', l.deleted, 'version', l.version, 'editor', l.editor)
          from access.line_hours l where l.installation_id = any (installs) and l.hour between first_at and last_at) u
        order by u.at desc limit 500) x), '[]'));
end $$;

-- Run once a day. Details become totals after 90 days; totals stay 2 years.
create function access.clean_up() returns void language plpgsql set search_path = '' as $$
declare
  -- Whole days only, so that a day is never half a total and half details.
  first_kept date := (now() at time zone 'UTC')::date - 90;
  first_kept_at timestamptz := first_kept::timestamp at time zone 'UTC';
begin
  insert into access.day_totals (installation_id, day, active_minutes, actions, failed, refused, typed_lines, ai_lines, large_lines, deleted_lines, created, edited, deleted, generations)
  select t.* from access.totals((select array_agg(id) from access.installations), '2000-01-01', first_kept - 1) t
  on conflict (installation_id, day) do update set active_minutes = excluded.active_minutes, actions = excluded.actions, failed = excluded.failed,
    refused = excluded.refused, typed_lines = excluded.typed_lines, ai_lines = excluded.ai_lines, large_lines = excluded.large_lines,
    deleted_lines = excluded.deleted_lines, created = excluded.created, edited = excluded.edited, deleted = excluded.deleted, generations = excluded.generations;
  delete from access.events where at < first_kept_at;
  delete from access.line_hours where hour < first_kept_at;
  delete from access.active_hours where hour < first_kept_at;
  delete from access.day_totals where day < (now() at time zone 'UTC')::date - interval '2 years';
  delete from access.computer_history where field = 'ip' and last_seen_at < now() - interval '90 days';
  update access.installations set ip = null where last_seen_at < now() - interval '90 days';
  delete from access.counted_ids where received_at < now() - interval '10 days';
  delete from access.event_counts where hour < now() - interval '2 days';
  delete from access.generation_uses where at < date_trunc('month', now(), 'UTC');
end $$;

-- Supabase lets everyone run a new function, so take that away from all of them first.
revoke all on all functions in schema access from public, anon, authenticated;
revoke all on function public.ext_register(jsonb), public.ext_sync(jsonb), public.ext_check_write(jsonb), public.ext_take_generation(jsonb),
  public.ext_return_generation(jsonb), public.ext_my_activity(jsonb) from public, anon, authenticated;
grant execute on function public.ext_register(jsonb), public.ext_sync(jsonb), public.ext_check_write(jsonb), public.ext_take_generation(jsonb),
  public.ext_return_generation(jsonb), public.ext_my_activity(jsonb) to anon;
