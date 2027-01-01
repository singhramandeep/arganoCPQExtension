-- What the console may call. Every function first asks access.require_admin(): a super admin who used the authenticator.
-- Every change is written to the change log in the same transaction.

create function access.require_admin() returns void language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from access.super_admins where user_id = auth.uid()) then raise exception 'not_super_admin' using errcode = '42501'; end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then raise exception 'authenticator_needed' using errcode = '42501'; end if;
end $$;

create function access.log_change(action text, details jsonb) returns void language sql set search_path = '' as $$
  insert into access.change_log (admin_id, admin_email, action, details)
  select user_id, email, $1, $2 from access.super_admins where user_id = auth.uid()
$$;

-- {"who": "person" | "group" | "everyone", "id": uuid | null}
create function access.check_target(raw jsonb) returns void language plpgsql stable set search_path = '' as $$
begin
  if raw ->> 'who' = 'everyone' and raw ->> 'id' is null then return; end if;
  if raw ->> 'who' = 'person' and exists (select 1 from access.people where id = (raw ->> 'id')::uuid) then return; end if;
  if raw ->> 'who' = 'group' and exists (select 1 from access.groups where id = (raw ->> 'id')::uuid) then return; end if;
  raise exception 'not_found';
end $$;

create function access.target_id(raw jsonb, who text) returns uuid language sql immutable set search_path = '' as $$
  select case when raw ->> 'who' = $2 then (raw ->> 'id')::uuid end
$$;

-- {"who", "id", "host": text | null, "level": text | null, "permissions": {..}}. Without level and permissions the rule goes.
create function public.admin_set_rule(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare wanted jsonb := coalesce(payload -> 'permissions', '{}');
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['who', 'id', 'host', 'level', 'permissions']);
  perform access.only_keys(wanted, access.allowed('permissions'));
  if exists (select 1 from jsonb_each(wanted) p where jsonb_typeof(p.value) <> 'boolean') then raise exception 'invalid_request'; end if;
  perform access.check_target(payload);
  delete from access.rules r where r.who = payload ->> 'who' and r.person_id is not distinct from access.target_id(payload, 'person')
    and r.group_id is not distinct from access.target_id(payload, 'group') and r.host is not distinct from lower(payload ->> 'host');
  if payload ->> 'level' is not null or wanted <> '{}' then
    insert into access.rules (who, person_id, group_id, host, level, permissions)
    values (payload ->> 'who', access.target_id(payload, 'person'), access.target_id(payload, 'group'), lower(payload ->> 'host'), payload ->> 'level', wanted);
  end if;
  perform access.log_change('setRule', payload);
end $$;

-- {"who", "id", "day": int | null, "month": int | null}. Without both, the limit goes.
create function public.admin_set_limit(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['who', 'id', 'day', 'month']);
  perform access.check_target(payload);
  delete from access.limits l where l.who = payload ->> 'who' and l.person_id is not distinct from access.target_id(payload, 'person')
    and l.group_id is not distinct from access.target_id(payload, 'group');
  if payload ->> 'day' is not null or payload ->> 'month' is not null then
    insert into access.limits (who, person_id, group_id, day, month)
    values (payload ->> 'who', access.target_id(payload, 'person'), access.target_id(payload, 'group'), (payload ->> 'day')::integer, (payload ->> 'month')::integer);
  end if;
  perform access.log_change('setLimit', payload);
end $$;

-- {"id": uuid | null, "name"}. Returns the ID.
create function public.admin_save_group(payload jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare saved uuid;
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['id', 'name']);
  if payload ->> 'id' is null then
    insert into access.groups (name) values (trim(payload ->> 'name')) returning id into saved;
  else
    update access.groups set name = trim(payload ->> 'name') where id = (payload ->> 'id')::uuid returning id into saved;
    if saved is null then raise exception 'not_found'; end if;
  end if;
  perform access.log_change('saveGroup', payload || jsonb_build_object('id', saved));
  return saved;
end $$;

-- Deletes one thing by its ID: {"what": "group" | "switch" | "message", "id"}.
create function public.admin_delete(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare gone jsonb;
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['what', 'id']);
  case payload ->> 'what'
  when 'group' then delete from access.groups t where id = (payload ->> 'id')::uuid returning to_jsonb(t) into gone;
  when 'switch' then delete from access.switches t where id = (payload ->> 'id')::uuid returning to_jsonb(t) into gone;
  when 'message' then delete from access.messages t where id = (payload ->> 'id')::uuid returning to_jsonb(t) into gone;
  else raise exception 'invalid_request';
  end case;
  if gone is null then raise exception 'not_found'; end if;
  perform access.log_change('delete', payload || jsonb_build_object('was', gone));
end $$;

-- {"id", "groupId": uuid | null, "reviewed": bool}
create function public.admin_set_person(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['id', 'groupId', 'reviewed']);
  update access.people set group_id = (payload ->> 'groupId')::uuid, reviewed = (payload ->> 'reviewed')::boolean where id = (payload ->> 'id')::uuid;
  if not found then raise exception 'not_found'; end if;
  perform access.log_change('setPerson', payload);
end $$;

-- {"from", "into"}: all computers of "from" go to "into", whose rules, limits and group stay. Those of "from" go.
create function public.admin_merge_people(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare
  source uuid := (payload ->> 'from')::uuid;
  target uuid := (payload ->> 'into')::uuid;
  moved jsonb;
  lost jsonb;
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['from', 'into']);
  if source is null or target is null or source = target then raise exception 'invalid_request'; end if;
  -- Always in the same order, so that two merges at once cannot wait for each other.
  perform 1 from access.people where id in (source, target) order by id for update;
  if (select count(*) from access.people where id in (source, target)) <> 2 then raise exception 'not_found'; end if;
  select jsonb_agg(to_jsonb(r)) into lost from access.rules r where r.person_id = source;
  with m as (update access.computers set person_id = target where person_id = source returning id) select jsonb_agg(id) into moved from m;
  update access.people set reviewed = true where id = target;
  delete from access.people where id = source;
  perform access.log_change('mergePeople', payload || jsonb_build_object('computers', moved, 'rulesThatWent', lost));
end $$;

-- {"computerId"}: the computer gets a new person, with the rules and the group of the old one, so that a split never gives more access.
create function public.admin_split_computer(payload jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  old_person uuid;
  new_person uuid;
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['computerId']);
  select person_id into old_person from access.computers where id = (payload ->> 'computerId')::uuid for update;
  if old_person is null then raise exception 'not_found'; end if;
  if (select count(*) from access.computers where person_id = old_person) < 2 then raise exception 'only_computer'; end if;
  new_person := access.copy_person(old_person);
  update access.computers set person_id = new_person where id = (payload ->> 'computerId')::uuid;
  perform access.log_change('splitComputer', payload || jsonb_build_object('from', old_person, 'to', new_person));
  return new_person;
end $$;

create function access.copy_person(original uuid) returns uuid language plpgsql set search_path = '' as $$
declare copy uuid;
begin
  insert into access.people (group_id, reviewed) select group_id, reviewed from access.people where id = original returning id into copy;
  insert into access.rules (who, person_id, host, level, permissions) select who, copy, host, level, permissions from access.rules where person_id = original;
  insert into access.limits (who, person_id, day, month) select who, copy, day, month from access.limits where person_id = original;
  return copy;
end $$;

-- {"installationId", "isSame": bool}: answers the warning Different key. Not the same: it becomes a computer and a person of its own.
create function public.admin_answer_different_key(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare
  asked access.installations;
  old_computer access.computers;
  new_computer uuid;
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['installationId', 'isSame']);
  select * into asked from access.installations where id = (payload ->> 'installationId')::uuid and not confirmed for update;
  if not found or payload ->> 'isSame' is null then raise exception 'not_found'; end if;
  if not (payload ->> 'isSame')::boolean then
    select * into old_computer from access.computers where id = asked.computer_id;
    insert into access.computers (person_id, machine_name, windows_user) values (access.copy_person(old_computer.person_id), old_computer.machine_name,
      coalesce((select value from access.computer_history where installation_id = asked.id and field = 'windowsUser' order by last_seen_at desc limit 1), old_computer.windows_user))
    returning id into new_computer;
    update access.installations set computer_id = new_computer where id = asked.id;
  end if;
  update access.installations set confirmed = true where id = asked.id;
  perform access.log_change('answerDifferentKey', payload);
end $$;

-- {"accessForNew", "minimumVersion": text | null}
create function public.admin_set_settings(payload jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['accessForNew', 'minimumVersion']);
  update access.settings set access_for_new = payload ->> 'accessForNew', minimum_version = payload ->> 'minimumVersion' where only_row;
  perform access.log_change('setSettings', payload);
end $$;

-- {"id": uuid | null, "permission", "fromVersion", "toVersion", "reason"}
create function public.admin_save_switch(payload jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare saved uuid := coalesce((payload ->> 'id')::uuid, gen_random_uuid());
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['id', 'permission', 'fromVersion', 'toVersion', 'reason']);
  insert into access.switches (id, permission, from_version, to_version, reason)
  values (saved, access.one_of(payload ->> 'permission', 'permissions'), payload ->> 'fromVersion', payload ->> 'toVersion', payload ->> 'reason')
  on conflict (id) do update set permission = excluded.permission, from_version = excluded.from_version, to_version = excluded.to_version, reason = excluded.reason;
  perform access.log_change('saveSwitch', payload || jsonb_build_object('id', saved));
  return saved;
end $$;

-- {"who", "id", "kind", "title", "text", "link", "endsAt"}. A message that was sent is not changed; delete it and send another.
create function public.admin_send_message(payload jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare saved uuid;
begin
  perform access.require_admin();
  perform access.only_keys(payload, array['who', 'id', 'kind', 'title', 'text', 'link', 'endsAt']);
  perform access.check_target(payload);
  insert into access.messages (who, person_id, group_id, kind, title, body, link, ends_at)
  values (payload ->> 'who', access.target_id(payload, 'person'), access.target_id(payload, 'group'), payload ->> 'kind', trim(payload ->> 'title'), trim(payload ->> 'text'),
    payload ->> 'link', (payload ->> 'endsAt')::timestamptz) returning id into saved;
  perform access.log_change('sendMessage', payload || jsonb_build_object('messageId', saved));
  return saved;
end $$;

-- All people with their computers, installations, history and warnings.
create function public.admin_people() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform access.require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'groupId', p.group_id, 'reviewed', p.reviewed, 'createdAt', access.iso(p.created_at),
      'maybeKnown', coalesce((
        select jsonb_agg(distinct other.person_id) from access.computers own join access.computers other on other.person_id <> p.id
          and (lower(other.windows_user) = lower(own.windows_user) or (own.email <> '' and lower(other.email) = lower(own.email)))
        where own.person_id = p.id and not p.reviewed), '[]'),
      'computers', (
        select jsonb_agg(jsonb_build_object('id', c.id, 'machineName', c.machine_name, 'windowsUser', c.windows_user, 'name', c.typed_name, 'email', c.email,
          'firstSeenAt', access.iso(c.first_seen_at), 'lastSeenAt', access.iso(c.last_seen_at),
          'installations', (
            select jsonb_agg(jsonb_build_object('id', i.id, 'confirmed', i.confirmed, 'editor', i.editor, 'extensionVersion', i.extension_version, 'osVersion', i.os_version,
              'ip', host(i.ip), 'droppedEvents', i.dropped_events, 'firstSeenAt', access.iso(i.first_seen_at), 'lastSeenAt', access.iso(i.last_seen_at),
              'history', (
                select coalesce(jsonb_agg(jsonb_build_object('field', h.field, 'value', h.value, 'firstSeenAt', access.iso(h.first_seen_at),
                  'lastSeenAt', access.iso(h.last_seen_at)) order by h.last_seen_at desc), '[]') from access.computer_history h where h.installation_id = i.id)
            ) order by i.last_seen_at desc) from access.installations i where i.computer_id = c.id)
        ) order by c.last_seen_at desc) from access.computers c where c.person_id = p.id)
    ) order by p.created_at) from access.people p), '[]');
end $$;

-- {"before": id | null}: 100 changes, the newest first.
create function public.admin_change_log(payload jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform access.require_admin();
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'at', access.iso(l.at), 'email', l.admin_email, 'action', l.action, 'details', l.details) order by l.id desc)
    from (select * from access.change_log where payload ->> 'before' is null or id < (payload ->> 'before')::bigint order by id desc limit 100) l), '[]');
end $$;

revoke all on all functions in schema access from public, anon, authenticated;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as name from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.name);
    execute format('grant execute on function %s to authenticated', f.name);
  end loop;
end $$;
