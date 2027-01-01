-- Corrections of 0007. The functions are otherwise the same.
-- clean_up: a host that access.sites does not accept is left out, so that it can never stop the whole clean-up.
-- admin_dashboard:
-- a search counts once within 10 minutes also when the person changes the site in between,
-- and a library does not stop for a reason that was solved later.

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
    and (k.host = 'localhost' or k.host ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$')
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

create or replace function public.admin_dashboard(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      select m.id, m.installation_id, lag(m.at) over (partition by m.person_id, m.action, case when m.script_name is not null then m.host end, m.script_name, m.script_type order by m.at) as earlier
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
    outcomes as (
      select t.*, coalesce(max(t.at) filter (where t.result = 'done') over (partition by t.host, t.script_name, t.script_type, t.what) > t.at, false) as solved from tries t),
    steps as (
      select b.host, b.script_name, b.script_type, coalesce(max(case when v.result is distinct from 'done' then 0 when v.what = 'deploy' then 3 when v.what = 'save' then 2 else 1 end), 0) as step,
        -- The last thing that went wrong and did not succeed later.
        (array_agg(coalesce(v.reason, 'other') order by v.at desc) filter (where v.result <> 'done' and not v.solved))[1] as reason
      from libraries b left join outcomes v on v.host = b.host and v.script_name = b.script_name and v.script_type = b.script_type and v.at >= b.hour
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
