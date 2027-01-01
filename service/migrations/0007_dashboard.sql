-- The dashboard of the console: days in India time, sites, totals for each site, the assumptions for hours saved, and the figures.
-- Times stay stored as moments; only the borders of days and months are in India time (+5:30, no daylight saving).
-- Lines and active minutes are stored for each UTC hour, which starts at half past in India. Such an hour counts for the day in which it starts.

create function access.local_day(t timestamptz) returns date language sql immutable set search_path = '' as $$ select (t at time zone 'Asia/Kolkata')::date $$;
create function access.day_start(d date) returns timestamptz language sql immutable set search_path = '' as $$ select d::timestamp at time zone 'Asia/Kolkata' $$;
create function access.month_start() returns timestamptz language sql stable set search_path = '' as $$
  select access.day_start(date_trunc('month', access.local_day(now())::timestamp)::date)
$$;

-- Sites: what the super admin says about a site, once. used_name keeps the customer name that people used most, for when the details are gone.
create table access.sites (
  host text primary key check (host = 'localhost' or host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  customer text check (length(customer) between 1 and 200),
  type text check (type in ('DEV', 'TEST', 'PROD', 'other')),
  used_name text
);

-- Days older than 90 days for each site, action and script type, without people. action is null for changed lines.
create table access.site_totals (
  day date not null,
  host text,
  action text,
  script_type text,
  done integer not null default 0,
  failed integer not null default 0,
  cancelled integer not null default 0,
  refused integer not null default 0,
  typed_lines bigint not null default 0,
  ai_lines bigint not null default 0,
  ai_deleted_lines bigint not null default 0,
  large_lines bigint not null default 0,
  unique nulls not distinct (day, host, action, script_type)
);

-- The assumptions behind the hours saved. `line` null: measured.
alter table access.settings add column assumptions jsonb not null
  default '{"validate": 1, "send": 2, "search": 10, "review": 10, "document": 45, "line": null, "share": 50}';

do $$
declare t text;
begin
  foreach t in array array['sites', 'site_totals'] loop
    execute format('alter table access.%I enable row level security', t);
    execute format('revoke all on access.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- Each site that is known, with its customer: the one the super admin set, else the name used most, else the address.
create function access.known_sites() returns table (host text, customer text, type text, is_set boolean) language sql stable set search_path = '' as $$
  with used as (
    select u.host, mode() within group (order by u.customer) as name from (
      select e.host, e.customer from access.events e where e.host is not null
      union all select l.host, l.customer from access.line_hours l where l.host is not null) u
    group by u.host),
  hosts as (
    select u.host from used u union select s.host from access.sites s union select r.host from access.rules r where r.host is not null
    union select d.host from access.site_totals d where d.host is not null)
  select h.host, coalesce(s.customer, nullif(u.name, ''), s.used_name, h.host), s.type, s.customer is not null
  from hosts h left join used u on u.host = h.host left join access.sites s on s.host = h.host
$$;

create function access.site_days(before_day date) returns setof access.site_totals language sql stable set search_path = '' as $$
  select access.local_day(e.at), e.host, e.action, e.script_type, (count(*) filter (where e.result = 'done'))::integer, (count(*) filter (where e.result = 'failed'))::integer,
    (count(*) filter (where e.result = 'cancelled'))::integer, (count(*) filter (where e.result = 'refused'))::integer, 0::bigint, 0::bigint, 0::bigint, 0::bigint
  from access.events e where e.type = 'action' and e.at < access.day_start(before_day) group by 1, 2, 3, 4
  union all
  select access.local_day(l.hour), l.host, null, l.script_type, 0, 0, 0, 0, sum(l.typed_added)::bigint, sum(l.ai_added)::bigint, sum(l.ai_deleted)::bigint, sum(l.large_added)::bigint
  from access.line_hours l where l.hour < access.day_start(before_day) group by 1, 2, 4
$$;

-- The functions of 0002, 0005 and 0006 that had days and months in UTC. Only the borders changed, and what the new tables need.
create or replace function access.totals(installations uuid[], first_day date, last_day date)
returns table (installation_id uuid, day date, active_minutes bigint, actions bigint, failed bigint, refused bigint, typed_lines bigint, ai_lines bigint,
  large_lines bigint, deleted_lines bigint, created bigint, edited bigint, deleted bigint, generations bigint)
language sql stable set search_path = '' as $$
  with parts as (
    select a.installation_id, access.local_day(a.hour) as day, bit_count(a.minutes) as active_minutes, 0::bigint as actions, 0::bigint as failed,
      0::bigint as refused, 0::bigint as typed_lines, 0::bigint as ai_lines, 0::bigint as large_lines, 0::bigint as deleted_lines, 0::bigint as created,
      0::bigint as edited, 0::bigint as deleted, 0::bigint as generations
    from access.active_hours a where a.installation_id = any ($1)
    union all
    select e.installation_id, access.local_day(e.at), 0, (e.type = 'action')::integer, coalesce(e.result = 'failed', false)::integer,
      coalesce(e.result = 'refused', false)::integer, 0, 0, 0, 0, 0, 0, 0, coalesce(e.generations, 0)
    from access.events e where e.installation_id = any ($1)
    union all
    -- A script that was edited in three hours of a day is one script.
    select s.installation_id, s.day, 0, 0, 0, 0, s.typed, s.ai, s.large, s.gone, s.created::integer, s.edited::integer, s.deleted::integer, 0
    from (
      select l.installation_id, access.local_day(l.hour) as day, sum(l.typed_added) as typed, sum(l.ai_added) as ai, sum(l.large_added) as large,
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

create or replace function public.ext_my_activity(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
        from access.totals(installs, access.local_day(first_at), access.local_day(last_at)) t group by t.day) d), '[]'),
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

create or replace function access.clean_up() returns void language plpgsql set search_path = '' as $$
declare
  -- Whole days only, so that a day is never half a total and half details.
  first_kept date := access.local_day(now()) - 90;
  first_kept_at timestamptz := access.day_start(first_kept);
begin
  insert into access.day_totals (installation_id, day, active_minutes, actions, failed, refused, typed_lines, ai_lines, large_lines, deleted_lines, created, edited, deleted, generations)
  select t.* from access.totals((select array_agg(id) from access.installations), '2000-01-01', first_kept - 1) t
  on conflict (installation_id, day) do update set active_minutes = excluded.active_minutes, actions = excluded.actions, failed = excluded.failed,
    refused = excluded.refused, typed_lines = excluded.typed_lines, ai_lines = excluded.ai_lines, large_lines = excluded.large_lines,
    deleted_lines = excluded.deleted_lines, created = excluded.created, edited = excluded.edited, deleted = excluded.deleted, generations = excluded.generations;
  insert into access.site_totals as t select * from access.site_days(first_kept)
  on conflict (day, host, action, script_type) do update set done = t.done + excluded.done, failed = t.failed + excluded.failed, cancelled = t.cancelled + excluded.cancelled,
    refused = t.refused + excluded.refused, typed_lines = t.typed_lines + excluded.typed_lines, ai_lines = t.ai_lines + excluded.ai_lines,
    ai_deleted_lines = t.ai_deleted_lines + excluded.ai_deleted_lines, large_lines = t.large_lines + excluded.large_lines;
  insert into access.sites as s (host, used_name)
  select k.host, k.customer from access.known_sites() k where not k.is_set and k.customer <> k.host
  on conflict (host) do update set used_name = excluded.used_name;
  delete from access.events where at < first_kept_at;
  delete from access.line_hours where hour < first_kept_at;
  delete from access.active_hours where hour < first_kept_at;
  delete from access.day_totals where day < access.local_day(now()) - interval '2 years';
  delete from access.site_totals where day < access.local_day(now()) - interval '2 years';
  delete from access.computer_history where field = 'ip' and last_seen_at < now() - interval '90 days';
  update access.installations set ip = null where last_seen_at < now() - interval '90 days';
  delete from access.counted_ids where received_at < now() - interval '10 days';
  delete from access.event_counts where hour < now() - interval '2 days';
  delete from access.generation_uses where at < access.month_start();
end $$;

create or replace function access.limits_for(installation uuid) returns jsonb language sql stable set search_path = '' as $$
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
    select count(*) filter (where u.at >= access.day_start(access.local_day(now()))) as day, count(*) as month
    from access.generation_uses u
    join access.installations i on i.id = u.installation_id
    join access.computers c on c.id = i.computer_id
    where c.person_id = (select id from me) and (i.confirmed or i.id = installation) and u.at >= access.month_start()
  )
  select jsonb_build_object('day', (select day from chosen), 'month', (select month from chosen), 'usedDay', used.day, 'usedMonth', used.month)
  from used
$$;

create or replace function public.admin_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today timestamptz := access.day_start(access.local_day(now()));
  this_month timestamptz := access.month_start();
begin
  perform access.require_admin();
  return jsonb_build_object(
    'settings', (select jsonb_build_object('accessForNew', s.access_for_new, 'minimumVersion', s.minimum_version, 'assumptions', s.assumptions) from access.settings s),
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
    'sites', coalesce((select jsonb_agg(jsonb_build_object('host', k.host, 'customer', k.customer, 'type', k.type, 'isSet', k.is_set) order by lower(k.customer), k.host)
      from access.known_sites() k), '[]'),
    -- The sites that were used, with the names that people gave them.
    'hosts', coalesce((
      select jsonb_agg(jsonb_build_object('host', h.host, 'names', h.names) order by h.host) from (
        select u.host, jsonb_agg(distinct u.name) filter (where u.name <> '') as names from (
          select host, concat_ws(' / ', customer, environment) as name from access.events where host is not null
          union select host, concat_ws(' / ', customer, environment) from access.line_hours where host is not null
          union select host, '' from access.rules where host is not null
          union select host, '' from access.sites) u
        group by u.host) h), '[]'));
end $$;

-- {"host", "customer": text | null, "type": "DEV" | "TEST" | "PROD" | "other" | null}
create function public.admin_save_site(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['host', 'customer', 'type']);
  insert into access.sites (host, customer, type) values (lower(payload ->> 'host'), nullif(btrim(payload ->> 'customer'), ''), payload ->> 'type')
  on conflict (host) do update set customer = excluded.customer, type = excluded.type;
  perform access.log_change('saveSite', payload);
end $$;

-- Minutes for each action, minutes for each line (null: measured) and the share in percent.
create function public.admin_set_assumptions(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['validate', 'send', 'search', 'review', 'document', 'line', 'share']);
  foreach k in array array['validate', 'send', 'search', 'review', 'document', 'share'] loop
    if jsonb_typeof(payload -> k) is distinct from 'number' or (payload ->> k)::numeric not between 0 and (case k when 'share' then 100 else 480 end) then
      raise exception 'invalid_request';
    end if;
  end loop;
  if not payload ? 'line' or (payload ->> 'line' is not null and (jsonb_typeof(payload -> 'line') <> 'number' or (payload ->> 'line')::numeric not between 0 and 60)) then
    raise exception 'invalid_request';
  end if;
  update access.settings set assumptions = payload where only_row;
  perform access.log_change('setAssumptions', payload);
end $$;

-- {"from": date, "to": date, "customer": text | null, "step": "day" | "week"}: the figures of one period, days in India time.
-- What needs single entries (path, firstTime, editToDeploy, customers, actions) is null when the period starts before the details that are kept.
-- `people` is null for a customer in such a period, because the totals of a person have no site.
create function public.admin_dashboard(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  first_day date := (payload ->> 'from')::date;
  last_day date := (payload ->> 'to')::date;
  wanted text := lower(payload ->> 'customer');
  step text := payload ->> 'step';
  first_at timestamptz := access.day_start(first_day);
  end_at timestamptz := access.day_start(last_day + 1);
  has_details boolean := first_day >= access.local_day(now()) - 90;
  hosts text[];
  production text[];
  answer jsonb;
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['from', 'to', 'customer', 'step']);
  if first_day is null or last_day is null or first_day > last_day or last_day - first_day > 795 or step is null or step not in ('day', 'week') then
    raise exception 'invalid_request';
  end if;
  if wanted is not null then select coalesce(array_agg(k.host), '{}') into hosts from access.known_sites() k where lower(k.customer) = wanted; end if;

  select coalesce(array_agg(s.host), '{}') into production from access.sites s where s.type = 'PROD';

  with who as (
    select i.id as installation_id, c.id as computer_id, c.person_id from access.installations i join access.computers c on c.id = i.computer_id),
  did as (
    select w.person_id, access.local_day(e.at) as day from access.events e join who w using (installation_id)
      where e.at >= first_at and e.at < end_at and e.type = 'action' and (wanted is null or e.host = any (hosts))
    union
    select w.person_id, access.local_day(l.hour) from access.line_hours l join who w using (installation_id)
      where l.hour >= first_at and l.hour < end_at and (l.created or l.edited or l.deleted) and (wanted is null or l.host = any (hosts))
    union
    select w.person_id, d.day from access.day_totals d join who w using (installation_id)
      where wanted is null and d.day between first_day and last_day and d.actions + d.created + d.edited + d.deleted > 0),
  days as (
    select s.* from access.site_days(last_day + 1) s where s.day >= first_day and (wanted is null or s.host = any (hosts))
    union all
    select s.* from access.site_totals s where s.day between first_day and last_day and (wanted is null or s.host = any (hosts))),
  slots as (
    select case step when 'week' then date_trunc('week', x.day::timestamp)::date else x.day end as start, x.* from (
      select d.day, d.person_id, 0::bigint as typed, 0::bigint as ai, 0::bigint as large, 0 as deployed, 0 as failed from did d
      union all select d.day, null, d.typed_lines, d.ai_lines, d.large_lines, 0, 0 from days d where d.action is null
      union all select d.day, null, 0, 0, 0, d.done, d.failed from days d where d.action = 'deployToServer') x)
  select jsonb_build_object(
    'hasDetails', has_details,
    'known', (select count(distinct w.person_id) from access.installations i join who w on w.installation_id = i.id
      where i.first_seen_at < end_at and i.last_seen_at >= end_at - interval '90 days'),
    'people', case when wanted is null or has_details then (select count(distinct d.person_id) from did d) end,
    'typed', coalesce(sum(d.typed_lines), 0), 'ai', coalesce(sum(d.ai_lines), 0), 'aiDeleted', coalesce(sum(d.ai_deleted_lines), 0), 'large', coalesce(sum(d.large_lines), 0),
    'saved', coalesce(sum(d.done) filter (where d.action = 'saveToServer'), 0),
    'deployed', coalesce(sum(d.done) filter (where d.action = 'deployToServer'), 0),
    'deployedProd', coalesce(sum(d.done) filter (where d.action = 'deployToServer' and d.host = any (production)), 0),
    'deployFailed', coalesce(sum(d.failed) filter (where d.action = 'deployToServer'), 0),
    'slots', coalesce((select jsonb_agg(s.slot order by s.start) from (
      select start, jsonb_build_object('start', start, 'people', count(distinct person_id), 'typed', sum(typed), 'ai', sum(ai), 'large', sum(large),
        'deployed', sum(deployed), 'deployFailed', sum(failed)) as slot
      from slots group by start) s), '[]'))
  into answer from days d;

  -- Minutes to write a line by hand: the last 90 days, hours of a computer without AI or large inserts. For everyone, so that it does not jump.
  answer := answer || (
    with hours as (
      select c.id, l.hour, sum(l.typed_added) as typed from access.line_hours l join access.installations i on i.id = l.installation_id join access.computers c on c.id = i.computer_id
      where l.hour >= end_at - interval '90 days' and l.hour < end_at group by c.id, l.hour having sum(l.typed_added) > 0 and sum(l.ai_added + l.ai_deleted + l.large_added) = 0),
    minutes as (
      select h.id, h.hour, h.typed, bit_count(bit_or(a.minutes)) as active from hours h join access.installations i on i.computer_id = h.id
      join access.active_hours a on a.installation_id = i.id and a.hour = h.hour group by h.id, h.hour, h.typed)
    select jsonb_build_object('pace', jsonb_build_object('lines', coalesce(sum(m.typed), 0), 'minutes', coalesce(sum(m.active), 0))) from minutes m);
  if not has_details then
    return answer || '{"actions": null, "customers": null, "path": null, "stopped": null, "firstTime": null, "firstTimeSlots": null, "firstTimeCustomers": null, "editToDeploy": null}';
  end if;

  -- counted: the same action of a person on the same script within 10 minutes is one.
  answer := answer || (
    with mine as (
      select c.person_id, e.* from access.events e join access.installations i on i.id = e.installation_id join access.computers c on c.id = i.computer_id
      where e.type = 'action' and e.at >= first_at and e.at < end_at and (wanted is null or e.host = any (hosts))),
    marked as (
      select m.id, m.installation_id, lag(m.at) over (partition by m.person_id, m.action, m.host, m.script_name, m.script_type order by m.at) as earlier
      from mine m where m.result = 'done')
    select jsonb_build_object('actions', coalesce(jsonb_agg(a.action), '[]')) from (
      select jsonb_build_object('action', m.action, 'done', count(*) filter (where m.result = 'done'), 'failed', count(*) filter (where m.result = 'failed'),
        'refused', count(*) filter (where m.result = 'refused'), 'people', count(distinct m.person_id),
        'counted', count(*) filter (where k.id is not null and (k.earlier is null or m.at - k.earlier > interval '10 minutes'))) as action
      from mine m left join marked k on k.id = m.id and k.installation_id = m.installation_id group by m.action) a);

  answer := answer || (
    with names as (select k.host, lower(k.customer) as key, k.customer from access.known_sites() k),
    work as (
      select n.key, n.customer, c.person_id, x.* from (
        select e.installation_id, e.host, null::text as script, 0 as typed, 0 as ai, 0 as large, (e.action = 'saveToServer' and e.result = 'done')::integer as saved,
          (e.action = 'deployToServer' and e.result = 'done')::integer as deployed, (e.action = 'deployToServer' and e.result = 'failed')::integer as failed
        from access.events e where e.type = 'action' and e.at >= first_at and e.at < end_at
        union all
        select l.installation_id, l.host, concat_ws('|', l.host, l.script_type, l.script_name), l.typed_added, l.ai_added, l.large_added, 0, 0, 0
        from access.line_hours l where l.hour >= first_at and l.hour < end_at and (l.created or l.edited or l.deleted)) x
      join names n on n.host = x.host join access.installations i on i.id = x.installation_id join access.computers c on c.id = i.computer_id)
    select jsonb_build_object('customers', coalesce(jsonb_agg(w.row order by w.size desc, w.name), '[]')) from (
      select min(customer) as name, sum(typed + ai + large) as size, jsonb_build_object('customer', min(customer), 'people', count(distinct person_id), 'scripts', count(distinct script),
        'typed', sum(typed), 'ai', sum(ai), 'large', sum(large), 'saved', sum(saved), 'deployed', sum(deployed),
        'deployedProd', coalesce(sum(deployed) filter (where host = any (production)), 0), 'deployFailed', sum(failed)) as row
      from work group by key) w);

  -- A change is known by its hour only, so an entry counts as after a change from the start of that hour.
  return answer || (
    with changes as (
      select distinct l.host, l.script_name, l.script_type, l.hour from access.line_hours l
      where l.hour < end_at and (l.created or l.edited) and l.host is not null and (wanted is null or l.host = any (hosts))),
    tries as (
      select e.host, e.script_name, e.script_type, e.at, e.result, e.reason,
        case e.action when 'saveToServer' then 'save' when 'deployToServer' then 'deploy' else 'validate' end as what
      from access.events e where e.type = 'action' and e.at < end_at and e.script_name is not null and e.result in ('done', 'failed', 'refused')
        and e.action in ('validateOnServer', 'autoValidate', 'saveToServer', 'deployToServer') and (wanted is null or e.host = any (hosts))),
    first_checks as (
      select distinct on (c.host, c.script_name, c.script_type, c.hour) c.host, c.script_name, c.script_type, v.at, v.result
      from changes c join tries v on v.host = c.host and v.script_name = c.script_name and v.script_type is not distinct from c.script_type and v.at >= c.hour
      where v.what = 'validate' and (v.result = 'done' or v.reason = 'validationFailed')
      order by c.host, c.script_name, c.script_type, c.hour, v.at),
    checks as (select distinct f.host, f.script_name, f.script_type, f.at, f.result from first_checks f where f.at >= first_at),
    libraries as (
      select c.host, c.script_name, c.script_type, min(c.hour) as hour from changes c
      where c.hour >= first_at and c.script_type in ('Util Library', 'Commerce Library') group by 1, 2, 3),
    steps as (
      select b.host, b.script_name, b.script_type, coalesce(max(case when v.result is distinct from 'done' then 0 when v.what = 'deploy' then 3 when v.what = 'save' then 2 else 1 end), 0) as step,
        -- The last thing that went wrong, and whether something did.
        (array_agg(coalesce(v.reason, 'other') order by v.at desc) filter (where v.result <> 'done'))[1] as reason
      from libraries b left join tries v on v.host = b.host and v.script_name = b.script_name and v.script_type = b.script_type and v.at >= b.hour
      group by b.host, b.script_name, b.script_type),
    deploys as (
      select v.*, lag(v.at) over (partition by v.host, v.script_name, v.script_type order by v.at) as earlier from tries v
      where v.what = 'deploy' and v.result = 'done' and v.script_type in ('Util Library', 'Commerce Library')),
    waits as (
      select extract(epoch from d.at - min(c.hour)) / 60 as minutes from deploys d join changes c on c.host = d.host and c.script_name = d.script_name
        and c.script_type = d.script_type and c.hour <= d.at and (d.earlier is null or c.hour > d.earlier)
      where d.at >= first_at group by d.host, d.script_name, d.script_type, d.at)
    select jsonb_build_object(
      'path', (select jsonb_build_object('changed', count(*), 'validated', count(*) filter (where s.step >= 1), 'saved', count(*) filter (where s.step >= 2),
        'deployed', count(*) filter (where s.step = 3)) from steps s),
      'stopped', coalesce((select jsonb_agg(jsonb_build_object('step', r.step, 'reason', r.reason, 'count', r.count) order by r.step, r.count desc, r.reason) from (
        select s.step, s.reason, count(*) as count from steps s where s.step < 3 group by s.step, s.reason) r), '[]'),
      'firstTime', (select jsonb_build_object('passed', count(*) filter (where c.result = 'done'), 'all', count(*)) from checks c),
      'firstTimeSlots', coalesce((select jsonb_agg(x.slot order by x.start) from (
        select c.start, jsonb_build_object('start', c.start, 'passed', count(*) filter (where c.result = 'done'), 'all', count(*)) as slot
        from (select case step when 'week' then date_trunc('week', access.local_day(k.at)::timestamp)::date else access.local_day(k.at) end as start, k.result from checks k) c
        group by c.start) x), '[]'),
      'firstTimeCustomers', coalesce((select jsonb_agg(x.row) from (
        select jsonb_build_object('customer', min(k.customer), 'passed', count(*) filter (where c.result = 'done'), 'all', count(*)) as row
        from checks c join access.known_sites() k on k.host = c.host group by lower(k.customer)) x), '[]'),
      'editToDeploy', (select jsonb_build_object('count', count(*), 'minutes', round(percentile_cont(0.5) within group (order by w.minutes))) from waits w)));
end $$;

-- What the Inbox needs and the other answers do not have, of the last 7 days: scripts whose last deploy to production failed, and days on which
-- someone was refused 5 times or more.
create function public.admin_inbox() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform access.require_admin();
  return jsonb_build_object('failedDeploys', coalesce((
    select jsonb_agg(jsonb_build_object('personId', x.person_id, 'host', x.host, 'customer', x.customer, 'scriptName', x.script_name, 'at', access.iso(x.at), 'reason', x.reason) order by x.at desc)
    from (
      select distinct on (e.host, e.script_name, e.script_type) c.person_id, e.host, k.customer, e.script_name, e.at, e.reason, e.result
      from access.events e join access.known_sites() k on k.host = e.host and k.type = 'PROD'
        join access.installations i on i.id = e.installation_id join access.computers c on c.id = i.computer_id
      where e.type = 'action' and e.action = 'deployToServer' and e.result in ('done', 'failed') and e.at >= now() - interval '7 days'
      order by e.host, e.script_name, e.script_type, e.at desc) x
    where x.result = 'failed'), '[]'),
    'refused', coalesce((
      select jsonb_agg(jsonb_build_object('personId', x.person_id, 'day', x.day, 'count', x.count) order by x.day desc, x.count desc) from (
        select c.person_id, access.local_day(e.at) as day, count(*) as count
        from access.events e join access.installations i on i.id = e.installation_id join access.computers c on c.id = i.computer_id
        where e.type = 'action' and e.result = 'refused' and e.at >= now() - interval '7 days' group by 1, 2 having count(*) >= 5) x), '[]'));
end $$;

revoke all on all functions in schema access from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['public.admin_save_site(jsonb)', 'public.admin_set_assumptions(jsonb)', 'public.admin_dashboard(jsonb)', 'public.admin_inbox()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
