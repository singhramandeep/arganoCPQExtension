-- What the pages of the console need: limits for what a super admin may save, and the functions that read.
-- Like in 0003, every function first asks access.require_admin().

-- The extension refuses a whole answer when one text in it does not fit service-contract.ts, and would then get no changes at all.
-- So nothing is saved that it would refuse. JavaScript counts an emoji as two characters.
create function access.js_length(t text) returns integer language sql immutable set search_path = '' as $$
  select length(t) + length(regexp_replace(t, '[^\U00010000-\U0010FFFF]', '', 'g'))
$$;
alter table access.messages add constraint messages_fit check (access.js_length(title) <= 100 and access.js_length(body) <= 2000 and access.js_length(link) <= 2000);
alter table access.switches add constraint switches_fit check (access.js_length(reason) <= 200);
alter table access.rules add constraint rules_host check (host = 'localhost' or host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$');

-- One person gets the rules of everyone, a group and the person: at most 300, as in the contract.
create function access.refuse_too_many() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'switches' then
    if (select count(*) from access.switches) > 50 then raise exception 'too_many'; end if;
  elsif exists (select 1 from access.rules group by who, person_id, group_id having count(*) > 100) then
    raise exception 'too_many';
  end if;
  return null;
end $$;
create trigger rules_not_too_many after insert on access.rules for each statement execute function access.refuse_too_many();
create trigger switches_not_too_many after insert on access.switches for each statement execute function access.refuse_too_many();

-- Everything that decides access, and who used how many generations.
create function public.admin_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  this_month timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
begin
  perform access.require_admin();
  return jsonb_build_object(
    'settings', (select jsonb_build_object('accessForNew', s.access_for_new, 'minimumVersion', s.minimum_version) from access.settings s),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) order by lower(g.name)) from access.groups g), '[]'),
    'rules', coalesce((select jsonb_agg(jsonb_build_object('who', r.who, 'id', coalesce(r.person_id, r.group_id), 'host', r.host, 'level', r.level,
      'permissions', r.permissions)) from access.rules r), '[]'),
    'limits', coalesce((select jsonb_agg(jsonb_build_object('who', l.who, 'id', coalesce(l.person_id, l.group_id), 'day', l.day, 'month', l.month)) from access.limits l), '[]'),
    'used', coalesce((
      select jsonb_agg(jsonb_build_object('personId', u.person_id, 'day', u.day, 'month', u.month)) from (
        select c.person_id, count(*) filter (where g.at >= today) as day, count(*) as month
        from access.generation_uses g join access.installations i on i.id = g.installation_id join access.computers c on c.id = i.computer_id
        where g.at >= this_month and i.confirmed group by c.person_id) u), '[]'),
    'switches', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'permission', s.permission, 'fromVersion', s.from_version, 'toVersion', s.to_version,
      'reason', s.reason) order by s.permission, s.id) from access.switches s), '[]'),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'who', m.who, 'targetId', coalesce(m.person_id, m.group_id), 'kind', m.kind, 'title', m.title, 'text', m.body, 'link', m.link,
        'endsAt', access.iso(m.ends_at), 'createdAt', access.iso(m.created_at), 'seenBy', coalesce((
          select jsonb_agg(distinct c.person_id) from access.message_seen s join access.installations i on i.id = s.installation_id join access.computers c on c.id = i.computer_id
          where s.message_id = m.id), '[]')) order by m.created_at desc, m.id) from access.messages m), '[]'),
    -- The sites that were used, with the names that people gave them.
    'hosts', coalesce((
      select jsonb_agg(jsonb_build_object('host', h.host, 'names', h.names) order by h.host) from (
        select u.host, jsonb_agg(distinct u.name) filter (where u.name <> '') as names from (
          select host, concat_ws(' / ', customer, environment) as name from access.events where host is not null
          union select host, concat_ws(' / ', customer, environment) from access.line_hours where host is not null
          union select host, '' from access.rules where host is not null) u
        group by u.host) h), '[]'));
end $$;

-- {"from": date, "to": date}: what each person did on each day (UTC).
create function public.admin_days(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  first_day date := (payload ->> 'from')::date;
  last_day date := (payload ->> 'to')::date;
  installs uuid[];
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['from', 'to']);
  if first_day is null or last_day is null or first_day > last_day or last_day - first_day > 795 then raise exception 'invalid_request'; end if;
  select array_agg(id) into installs from access.installations;
  return coalesce((
    select jsonb_agg(d.total order by d.day desc, d.person_id) from (
      select t.day, c.person_id, jsonb_build_object('personId', c.person_id, 'day', t.day, 'activeMinutes', sum(t.active_minutes), 'actions', sum(t.actions), 'failed', sum(t.failed),
        'refused', sum(t.refused), 'typedLines', sum(t.typed_lines), 'aiLines', sum(t.ai_lines), 'largeInsertLines', sum(t.large_lines), 'deletedLines', sum(t.deleted_lines),
        'created', sum(t.created), 'edited', sum(t.edited), 'deleted', sum(t.deleted), 'generations', sum(t.generations)) as total
      from access.totals(installs, first_day, last_day) t join access.installations i on i.id = t.installation_id join access.computers c on c.id = i.computer_id
      group by t.day, c.person_id) d), '[]');
end $$;

-- {"from", "to", "personId", "host", "result", "type": "action" | "ai" | "lines" | null, "before": {"at", "id"} | null}: 500 entries, the newest first.
-- The entries look as in ext_my_activity. `confirmed` is false for an installation with the warning Different key.
create function public.admin_events(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  first_at timestamptz := (payload ->> 'from')::timestamptz;
  last_at timestamptz := (payload ->> 'to')::timestamptz;
  person uuid := (payload ->> 'personId')::uuid;
  wanted_host text := lower(payload ->> 'host');
  wanted_result text := payload ->> 'result';
  wanted_type text := payload ->> 'type';
  before_at timestamptz := (payload -> 'before' ->> 'at')::timestamptz;
  before_id uuid := (payload -> 'before' ->> 'id')::uuid;
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['from', 'to', 'personId', 'host', 'result', 'type', 'before']);
  if first_at is null or last_at is null or first_at > last_at then raise exception 'invalid_request'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('personId', x.person_id, 'machineName', x.machine_name, 'confirmed', x.confirmed, 'event', x.event) order by x.at desc, x.id desc) from (
      select c.person_id, c.machine_name, i.confirmed, u.* from (
        select e.installation_id, e.at, e.id, case e.type
          when 'action' then jsonb_build_object('id', e.id, 'type', 'action', 'at', access.iso(e.at), 'action', e.action, 'host', e.host, 'customer', e.customer,
            'environment', e.environment, 'scriptName', e.script_name, 'scriptType', e.script_type, 'durationMs', e.duration_ms, 'result', e.result,
            'reason', e.reason, 'version', e.version, 'editor', e.editor)
          else jsonb_build_object('id', e.id, 'type', 'ai', 'at', access.iso(e.at), 'tool', e.tool, 'model', e.model, 'generations', e.generations, 'lines', e.lines,
            'version', e.version, 'editor', e.editor) end as event
        from access.events e where e.at between first_at and last_at and (wanted_type is null or e.type = wanted_type)
          and (wanted_host is null or e.host = wanted_host) and (wanted_result is null or e.result = wanted_result)
        union all
        select l.installation_id, l.hour, l.id, jsonb_build_object('id', l.id, 'type', 'lines', 'at', access.iso(l.hour), 'hour', access.iso(l.hour), 'scriptName', l.script_name,
          'scriptType', l.script_type, 'host', l.host, 'customer', l.customer, 'environment', l.environment, 'typedAdded', l.typed_added, 'typedDeleted', l.typed_deleted,
          'aiAdded', l.ai_added, 'aiDeleted', l.ai_deleted, 'largeInsertAdded', l.large_added, 'largeInsertDeleted', l.large_deleted,
          'downloadedAdded', l.downloaded_added, 'downloadedDeleted', l.downloaded_deleted, 'created', l.created, 'edited', l.edited, 'deleted', l.deleted,
          'version', l.version, 'editor', l.editor)
        from access.line_hours l where l.hour between first_at and last_at and (wanted_type is null or wanted_type = 'lines')
          and (wanted_host is null or l.host = wanted_host) and wanted_result is null) u
      join access.installations i on i.id = u.installation_id join access.computers c on c.id = i.computer_id
      where (person is null or c.person_id = person) and (before_at is null or (u.at, u.id) < (before_at, before_id))
      order by u.at desc, u.id desc limit 500) x), '[]');
end $$;

revoke all on all functions in schema access from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['public.admin_state()', 'public.admin_days(jsonb)', 'public.admin_events(jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
