-- ============================================================================
-- PIRKANMAA RP — YHTEISON JA TIIMIN TOIMINTAKESKUS V4.5 (VAIN HENKILOKUNNALLE)
-- Taydellinen PostgreSQL-tietokantaskeema Supabase SQL Editoriin
-- Ei sisalla RP-/siviiliportaalia tai feikkitileja.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Yleiset asetukset (bot_config, lastWelcomeIdx, liveMessageId, raidLock)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT
);

-- 2. Henkilokuntatilit (8-portainen roolihierarkia)
CREATE TABLE IF NOT EXISTS staff_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT UNIQUE NOT NULL,
  display_name TEXT,
  role TEXT NOT NULL CHECK (role IN (
    'Tukihenkilo', 'Media', 'Moderaattori', 'Yllapitaja',
    'Johtoryhma', 'Kehittaja', 'Omistaja', 'Hallinto'
  )),
  rank_level INTEGER NOT NULL CHECK (rank_level BETWEEN 1 AND 8),
  discord_id TEXT UNIQUE,
  pin_salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  must_change_pin BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_protected BOOLEAN NOT NULL DEFAULT FALSE,
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'frozen', 'revoked')),
  bio_text TEXT DEFAULT '',
  responsibility_area TEXT DEFAULT '',
  contact_method TEXT DEFAULT 'Tiketti',
  allow_ticket_ping BOOLEAN NOT NULL DEFAULT TRUE,
  focus_mode BOOLEAN NOT NULL DEFAULT FALSE,
  schedule_json JSONB NOT NULL DEFAULT '{"quietStart":"23:00","quietEnd":"07:00","blockedDays":[]}'::jsonb,
  total_shift_minutes INTEGER NOT NULL DEFAULT 0,
  night_shift_minutes INTEGER NOT NULL DEFAULT 0,
  weekly_goal_minutes INTEGER NOT NULL DEFAULT 180,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Pysyvat web-istunnot (Bearer token)
CREATE TABLE IF NOT EXISTS staff_sessions (
  token TEXT PRIMARY KEY,
  staff_id UUID NOT NULL REFERENCES staff_accounts(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  role TEXT NOT NULL,
  rank_level INTEGER NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

-- 4. Tyovuorot (active, break, special, ended)
CREATE TABLE IF NOT EXISTS staff_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID REFERENCES staff_accounts(id) ON DELETE SET NULL,
  username TEXT NOT NULL,
  discord_id TEXT,
  role TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'break', 'special', 'ended')),
  responsibility TEXT DEFAULT 'Yleinen paivystys',
  special_reason TEXT DEFAULT '',
  contact_method TEXT DEFAULT 'Tiketti',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  break_started_at TIMESTAMPTZ,
  estimated_return_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  total_break_minutes INTEGER NOT NULL DEFAULT 0,
  duration_minutes INTEGER NOT NULL DEFAULT 0,
  night_minutes INTEGER NOT NULL DEFAULT 0,
  substitute_username TEXT,
  end_note TEXT DEFAULT '',
  is_assigned BOOLEAN NOT NULL DEFAULT FALSE,
  assigned_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Vuoronvaihto-aikakapseli ("Kadesta kateen")
CREATE TABLE IF NOT EXISTS shift_capsules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by TEXT NOT NULL,
  summary TEXT NOT NULL,
  open_tickets_count INTEGER NOT NULL DEFAULT 0,
  active_crises_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  upcoming_shifts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  office_notes TEXT DEFAULT '',
  acknowledged_by TEXT,
  acknowledged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Poissaolot (LOA)
CREATE TABLE IF NOT EXISTS staff_absences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id UUID REFERENCES staff_accounts(id) ON DELETE SET NULL,
  username TEXT NOT NULL,
  discord_id TEXT,
  loa_type TEXT NOT NULL CHECK (loa_type IN ('Loma', 'Sairaus', 'Opiskelu', 'Lyhyt')),
  reason TEXT DEFAULT '',
  substitute_username TEXT,
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended', 'cancelled')),
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  returned_early_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Tiimin live-kalenteri
CREATE TABLE IF NOT EXISTS team_calendar (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('vuoro', 'haastattelu', 'koulutus', 'julkaisu', 'kokous', 'muu')),
  room TEXT DEFAULT 'Kokousalusta A',
  assigned_user TEXT,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  notes TEXT DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Tukilipukkeet (Tiketit)
CREATE TABLE IF NOT EXISTS tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number TEXT UNIQUE NOT NULL,
  channel_id TEXT,
  opener_discord_id TEXT NOT NULL,
  opener_tag TEXT,
  topic_key TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'claimed', 'waiting_info', 'moved', 'closed')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'critical')),
  claimed_by TEXT,
  assigned_target TEXT,
  subject TEXT DEFAULT '',
  resolution TEXT DEFAULT '',
  sla_due_at TIMESTAMPTZ,
  closed_by TEXT,
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Tikettilokit & alykkaat pingauslokit
CREATE TABLE IF NOT EXISTS ticket_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID REFERENCES tickets(id) ON DELETE CASCADE,
  ticket_number TEXT NOT NULL,
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Hakemukset & Perehdytyspolku
CREATE TABLE IF NOT EXISTS applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  app_type TEXT NOT NULL CHECK (app_type IN ('Unban', 'Beta', 'YP', 'Poliisi', 'Media', 'Muu')),
  applicant_discord_id TEXT NOT NULL,
  applicant_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  onboarding_stage TEXT NOT NULL DEFAULT 'Odottaa' CHECK (onboarding_stage IN ('Odottaa', 'Hyvaksytty', 'Haastattelu', 'Koejakso', 'Valmis', 'Hylatty')),
  mentor TEXT,
  ai_note TEXT DEFAULT '',
  decision_reason TEXT DEFAULT '',
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. 5-portainen moderointi & rikehistoria
CREATE TABLE IF NOT EXISTS infractions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_discord_id TEXT NOT NULL,
  target_name TEXT,
  rule_code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('Matala', 'Keskitaso', 'Korkea', 'Kriittinen')),
  step_level INTEGER NOT NULL CHECK (step_level BETWEEN 1 AND 6),
  action_label TEXT NOT NULL,
  exp_delta INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  evidence_url TEXT DEFAULT '',
  official_msg_id INTEGER,
  issued_by TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  cleared_by TEXT,
  cleared_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Kaksi rinnakkaista 30-tasoista EXP-polkua (0 - 1 000 000)
CREATE TABLE IF NOT EXISTS member_exp (
  discord_id TEXT PRIMARY KEY,
  display_name TEXT DEFAULT '',
  community_xp INTEGER NOT NULL DEFAULT 0 CHECK (community_xp BETWEEN 0 AND 1000000),
  community_level INTEGER NOT NULL DEFAULT 1 CHECK (community_level BETWEEN 1 AND 30),
  staff_xp INTEGER NOT NULL DEFAULT 0 CHECK (staff_xp BETWEEN 0 AND 1000000),
  staff_level INTEGER NOT NULL DEFAULT 1 CHECK (staff_level BETWEEN 1 AND 30),
  brake_until TIMESTAMPTZ,
  brake_reason TEXT DEFAULT '',
  warn_level INTEGER NOT NULL DEFAULT 0 CHECK (warn_level BETWEEN 0 AND 5),
  locked_by TEXT,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. EXP-muutoshistoria
CREATE TABLE IF NOT EXISTS exp_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  discord_id TEXT NOT NULL,
  pool TEXT NOT NULL CHECK (pool IN ('community', 'staff', 'both')),
  delta INTEGER NOT NULL,
  old_value INTEGER NOT NULL,
  new_value INTEGER NOT NULL,
  old_level INTEGER NOT NULL,
  new_level INTEGER NOT NULL,
  reason TEXT NOT NULL,
  actor TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Alt-klusterianalyysi
CREATE TABLE IF NOT EXISTS alt_clusters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cluster_label TEXT NOT NULL,
  discord_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  same_household_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  exempt_reason TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Raid-torjunta & valkoiset listat
CREATE TABLE IF NOT EXISTS raid_whitelist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('user', 'role', 'channel')),
  note TEXT DEFAULT '',
  added_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(target_id, target_type)
);

-- 16. Omat toimistot, Toimistot 1-5, Kokousalustat A/B & Tiimitehtavat
CREATE TABLE IF NOT EXISTS team_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope TEXT NOT NULL,
  author TEXT NOT NULL,
  title TEXT DEFAULT '',
  body TEXT NOT NULL,
  promoted_to TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS team_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  assignee TEXT,
  source_room TEXT DEFAULT 'Oma toimisto',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done')),
  due_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Sisaiset tiedotteet & lukukuittaukset
CREATE TABLE IF NOT EXISTS notices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warn', 'crisis')),
  require_ack BOOLEAN NOT NULL DEFAULT FALSE,
  acked_users JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Media-tuotantokortit & Live Stream
CREATE TABLE IF NOT EXISTS media_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'Idea' CHECK (stage IN ('Idea', 'Kuvauksessa', 'Tarkistuksessa', 'Hyvaksytty', 'Korjattava', 'Julkaistu')),
  scheduled_at TIMESTAMPTZ,
  notes TEXT DEFAULT '',
  approved_by TEXT,
  published_channel_id TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS live_streams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_username TEXT NOT NULL,
  room TEXT NOT NULL,
  allowed_roles JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  timestamps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

-- 19. Etakomentojen suoritusloki (90 etakomentoa)
CREATE TABLE IF NOT EXISTS remote_command_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  command TEXT NOT NULL,
  actor TEXT NOT NULL,
  actor_rank INTEGER NOT NULL,
  params_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ok BOOLEAN NOT NULL,
  result_message TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. Muokkaamaton Audit-loki & tarkastusmuistutukset
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action TEXT NOT NULL,
  actor TEXT NOT NULL,
  target TEXT DEFAULT '',
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_check_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_code TEXT NOT NULL,
  target_username TEXT NOT NULL,
  message TEXT NOT NULL,
  is_owner_reminder BOOLEAN NOT NULL DEFAULT FALSE,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indeksit suorituskyvylle
CREATE INDEX IF NOT EXISTS idx_staff_shifts_status ON staff_shifts(status);
CREATE INDEX IF NOT EXISTS idx_staff_absences_status ON staff_absences(status);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_infractions_target ON infractions(target_discord_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_remote_cmd_logs_created ON remote_command_logs(created_at DESC);
