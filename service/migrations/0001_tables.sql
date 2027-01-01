-- Tables of the access service. They are in a schema that the Data API does not expose, with row level
-- security and no policy, so only the functions of the next files can reach them.
-- Everything a computer sends belongs to an installation; installation -> computer -> person.
-- So a merge or a split only moves a link and never changes activity.

create schema access;
revoke all on schema access from public;

create table access.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100)
);
create unique index groups_name on access.groups (lower(name));

create table access.people (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references access.groups (id) on delete set null,
  -- false means New: the stricter of "access for new computers" and the rules counts.
  reviewed boolean not null default false,
  created_at timestamptz not null default now()
);
create index people_group on access.people (group_id);

create table access.computers (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references access.people (id),
  -- The newest values of a confirmed installation. Earlier ones are in computer_history.
  machine_name text not null check (length(machine_name) between 1 and 100),
  windows_user text not null check (length(windows_user) between 1 and 100),
  typed_name text not null default '' check (length(typed_name) <= 200),
  email text not null default '' check (length(email) <= 254),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index computers_person on access.computers (person_id);
create index computers_machine on access.computers (lower(machine_name));

create table access.installations (
  id uuid primary key default gen_random_uuid(),
  computer_id uuid not null references access.computers (id),
  key_hash bytea not null unique,
  -- false means Different key: the machine name was known, but came with another key.
  confirmed boolean not null,
  editor text not null,
  extension_version text not null check (length(extension_version) between 1 and 100),
  os_version text not null check (length(os_version) between 1 and 100),
  ip inet,
  dropped_events bigint not null default 0,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index installations_computer on access.installations (computer_id);
create index installations_ip on access.installations (ip, first_seen_at);

create table access.computer_history (
  installation_id uuid not null references access.installations (id) on delete cascade,
  field text not null check (field in ('machineName', 'windowsUser', 'name', 'email', 'ip')),
  value text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (installation_id, field, value)
);

-- who/person_id/group_id: exactly the one that fits.
create table access.rules (
  id uuid primary key default gen_random_uuid(),
  who text not null check (who in ('person', 'group', 'everyone')),
  person_id uuid references access.people (id) on delete cascade,
  group_id uuid references access.groups (id) on delete cascade,
  host text check (host = lower(host) and length(host) between 1 and 253),
  level text check (level in ('noAccess', 'readOnly', 'readWrite')),
  permissions jsonb not null default '{}',
  check ((who = 'person') = (person_id is not null) and (who = 'group') = (group_id is not null)),
  check (level is not null or permissions <> '{}'),
  unique nulls not distinct (who, person_id, group_id, host)
);

create table access.limits (
  who text not null check (who in ('person', 'group', 'everyone')),
  person_id uuid references access.people (id) on delete cascade,
  group_id uuid references access.groups (id) on delete cascade,
  day integer check (day >= 0),
  month integer check (month >= 0),
  check ((who = 'person') = (person_id is not null) and (who = 'group') = (group_id is not null)),
  unique nulls not distinct (who, person_id, group_id)
);

create table access.settings (
  only_row boolean primary key default true check (only_row),
  access_for_new text not null default 'readWrite' check (access_for_new in ('noAccess', 'readOnly', 'readWrite')),
  minimum_version text check (minimum_version ~ '^\d+\.\d+\.\d+$')
);
insert into access.settings default values;

create table access.switches (
  id uuid primary key default gen_random_uuid(),
  permission text not null,
  from_version text check (from_version ~ '^\d+\.\d+\.\d+$'),
  to_version text check (to_version ~ '^\d+\.\d+\.\d+$'),
  reason text not null check (length(trim(reason)) between 1 and 200)
);

create table access.messages (
  id uuid primary key default gen_random_uuid(),
  who text not null check (who in ('person', 'group', 'everyone')),
  person_id uuid references access.people (id) on delete cascade,
  group_id uuid references access.groups (id) on delete cascade,
  kind text not null check (kind in ('info', 'important')),
  title text not null check (length(trim(title)) between 1 and 200),
  body text not null check (length(trim(body)) between 1 and 2000),
  link text check (link ~ '^https://' and length(link) <= 2000),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  check ((who = 'person') = (person_id is not null) and (who = 'group') = (group_id is not null))
);

create table access.message_seen (
  message_id uuid not null references access.messages (id) on delete cascade,
  installation_id uuid not null references access.installations (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (message_id, installation_id)
);

-- Actions and AI answers, one row each.
create table access.events (
  installation_id uuid not null references access.installations (id) on delete cascade,
  id uuid not null,
  type text not null check (type in ('action', 'ai')),
  at timestamptz not null,
  action text,
  host text,
  customer text check (length(customer) <= 200),
  environment text check (length(environment) <= 200),
  script_name text check (length(script_name) <= 200),
  script_type text check (length(script_type) <= 100),
  duration_ms integer check (duration_ms between 0 and 86400000),
  result text check (result in ('done', 'failed', 'cancelled', 'refused')),
  reason text,
  tool text,
  model text,
  generations integer check (generations between 0 and 1000000),
  lines integer check (lines between 0 and 1000000),
  version text not null check (length(version) between 1 and 100),
  editor text not null,
  primary key (installation_id, id)
);
create index events_at on access.events (at);

-- Changed lines, added up for each script and hour.
create table access.line_hours (
  id uuid not null default gen_random_uuid(),
  installation_id uuid not null references access.installations (id) on delete cascade,
  hour timestamptz not null,
  host text,
  script_name text not null check (length(script_name) between 1 and 200),
  script_type text check (length(script_type) <= 100),
  customer text check (length(customer) <= 200),
  environment text check (length(environment) <= 200),
  typed_added integer not null default 0,
  typed_deleted integer not null default 0,
  ai_added integer not null default 0,
  ai_deleted integer not null default 0,
  large_added integer not null default 0,
  large_deleted integer not null default 0,
  downloaded_added integer not null default 0,
  downloaded_deleted integer not null default 0,
  created boolean not null default false,
  edited boolean not null default false,
  deleted boolean not null default false,
  version text not null check (length(version) between 1 and 100),
  editor text not null,
  unique nulls not distinct (installation_id, hour, host, script_name, script_type)
);
create index line_hours_hour on access.line_hours (hour);

-- The IDs of lines events that are already added up, so that one sent twice counts once.
create table access.counted_ids (
  installation_id uuid not null references access.installations (id) on delete cascade,
  id uuid not null,
  received_at timestamptz not null default now(),
  primary key (installation_id, id)
);

-- One bit for each minute of an hour. A row for each minute would fill the free plan.
create table access.active_hours (
  installation_id uuid not null references access.installations (id) on delete cascade,
  hour timestamptz not null,
  minutes bit(60) not null,
  primary key (installation_id, hour)
);

create table access.event_counts (
  installation_id uuid not null references access.installations (id) on delete cascade,
  hour timestamptz not null,
  received integer not null,
  primary key (installation_id, hour)
);

-- Days older than 90 days, without details.
create table access.day_totals (
  installation_id uuid not null references access.installations (id) on delete cascade,
  day date not null,
  active_minutes integer not null default 0,
  actions integer not null default 0,
  failed integer not null default 0,
  refused integer not null default 0,
  typed_lines bigint not null default 0,
  ai_lines bigint not null default 0,
  large_lines bigint not null default 0,
  deleted_lines bigint not null default 0,
  created integer not null default 0,
  edited integer not null default 0,
  deleted integer not null default 0,
  generations integer not null default 0,
  primary key (installation_id, day)
);

create table access.generation_uses (
  installation_id uuid not null references access.installations (id) on delete cascade,
  id uuid not null,
  at timestamptz not null default now(),
  primary key (installation_id, id)
);

create table access.super_admins (
  user_id uuid primary key,
  email text not null,
  added_at timestamptz not null default now()
);

create table access.change_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin_id uuid not null,
  admin_email text not null,
  action text not null,
  details jsonb not null
);

create function access.refuse_change() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'The change log cannot be changed';
end $$;
create trigger change_log_stays before update or delete or truncate on access.change_log
  for each statement execute function access.refuse_change();

do $$
declare t record;
begin
  for t in select tablename from pg_catalog.pg_tables where schemaname = 'access' loop
    execute format('alter table access.%I enable row level security', t.tablename);
    execute format('revoke all on access.%I from public, anon, authenticated', t.tablename);
  end loop;
end $$;
