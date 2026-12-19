create table if not exists app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists staff_accounts (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  pin_salt text not null,
  pin_hash text not null,
  role text not null default 'Tukihenkilo',
  rank_level int not null default 1,
  discord_id text,
  is_active boolean not null default true,
  account_status text not null default 'active',
  is_protected boolean not null default false,
  must_change_pin boolean not null default false,
  bio_text text default '',
  responsibility_area text default '',
  allow_ticket_ping boolean not null default true,
  schedule_json jsonb not null default '{"focusMode":false,"blockedDays":[],"quietStart":"","quietEnd":""}'::jsonb,
  total_shift_minutes int not null default 0,
  night_shift_minutes int not null default 0,
  community_xp bigint not null default 0,
  staff_xp bigint not null default 0,
  brake_until timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists staff_sessions (
  token text primary key,
  user_id uuid not null references staff_accounts(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists staff_shifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references staff_accounts(id) on delete cascade,
  username text not null,
  role text not null,
  discord_id text,
  status text not null default 'active',
  responsibility text default '',
  contact_method text default 'Tiketti',
  break_until timestamptz,
  substitute_user text,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create table if not exists staff_absences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references staff_accounts(id) on delete cascade,
  username text not null,
  discord_id text,
  loa_type text not null,
  ends_at text not null,
  substitute_user text,
  reason text default '',
  approved_by text,
  status text not null default 'active',
  created_at timestamptz not null default now()
);

create table if not exists calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  event_type text not null,
  room text default '',
  starts_at timestamptz not null,
  assigned_user text,
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number text unique not null,
  topic_key text not null,
  category text not null,
  channel_id text,
  opener_discord_id text,
  claimed_by text,
  routed_to text,
  status text not null default 'open',
  resolution text,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create table if not exists ticket_logs (
  id uuid primary key default gen_random_uuid(),
  ticket_number text not null,
  action text not null,
  actor text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists applications (
  id uuid primary key default gen_random_uuid(),
  applicant_discord_id text not null,
  app_type text not null,
  stage text not null default 'Haastattelu',
  mentor text,
  note text,
  status text not null default 'pending',
  updated_at timestamptz not null default now()
);

create table if not exists team_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  assignee text,
  due_at timestamptz,
  source text default 'office',
  status text not null default 'open',
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists notices (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  severity text not null default 'info',
  acked_users jsonb not null default '[]'::jsonb,
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists media_cards (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  stage text not null default 'Idea',
  scheduled_at timestamptz,
  notes text default '',
  approved_by text,
  created_by text not null,
  created_at timestamptz not null default now()
);

create table if not exists shift_capsules (
  id uuid primary key default gen_random_uuid(),
  summary text not null,
  office_notes text default '',
  created_by text not null,
  acked_by text,
  acked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists check_reminders (
  id uuid primary key default gen_random_uuid(),
  check_code text not null,
  target_username text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create table if not exists remote_command_logs (
  id uuid primary key default gen_random_uuid(),
  command text not null,
  actor text not null,
  rank_level int not null,
  params jsonb not null default '{}'::jsonb,
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor text not null,
  action text not null,
  target text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
