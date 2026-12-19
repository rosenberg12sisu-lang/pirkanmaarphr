const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const { ROLE_RANKS, EXP_CAP, getLevelForExp, CHECK_RULES_60 } = require('./config');

const SUPABASE_URL = process.env.SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const useSupabase = Boolean(SUPABASE_URL && SUPABASE_KEY);

const supabase = useSupabase
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } })
  : null;

const loginAttempts = new Map();

const mem = {
  settings: {
    bot_config: {
      discord_token: process.env.DISCORD_TOKEN || '',
      discord_guild_id: process.env.DISCORD_GUILD_ID || '1457191877072654386',
      live_channel_id: process.env.DISCORD_LIVE_CHANNEL_ID || '1578097357327831110',
      staff_access_role_id: process.env.DISCORD_STAFF_ACCESS_ROLE_ID || '1578094877210574858',
      custom_presence: '',
      last_welcome_idx: -1,
      live_message_id: null
    },
    welcome_disabled: [],
    raid_whitelist: { users: [], roles: [], channels: [] },
    locked_cards: {}
  },
  staff: [],
  sessions: new Map(),
  shifts: [],
  absences: [],
  calendar: [],
  tickets: [],
  ticketLogs: [],
  applications: [],
  tasks: [],
  notices: [],
  media: [],
  capsules: [],
  streams: [],
  checkReminders: [],
  remoteLogs: [],
  auditLogs: []
};

function hashPin(pin, salt) {
  return crypto.createHash('sha256').update(`${salt}:${String(pin).trim()}`).digest('hex');
}

function makePinRecord(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { pin_salt: salt, pin_hash: hashPin(pin, salt) };
}

function verifyPin(pin, acc) {
  if (!acc || !acc.pin_salt || !acc.pin_hash) return false;
  return hashPin(pin, acc.pin_salt) === acc.pin_hash;
}

function generatePin6() {
  return String(Math.floor(100000 + crypto.randomInt(900000)));
}

function checkLoginRateLimit(key) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const arr = (loginAttempts.get(key) || []).filter((t) => now - t < windowMs);
  loginAttempts.set(key, arr);
  return arr.length < 5;
}

function recordFailedLogin(key) {
  const arr = loginAttempts.get(key) || [];
  arr.push(Date.now());
  loginAttempts.set(key, arr);
}

function clearFailedLogin(key) {
  loginAttempts.delete(key);
}

function maskSecret(val) {
  if (!val) return '';
  const s = String(val);
  if (s.length <= 10) return '****';
  return `${s.slice(0, 6)}...${s.slice(-4)}`;
}

async function auditLog(actor, action, target = '', meta = {}) {
  const safeMeta = { ...meta };
  if ('pin' in safeMeta) safeMeta.pin = '***';
  const entry = {
    actor: String(actor || 'system'),
    action: String(action),
    target: String(target || ''),
    meta: safeMeta,
    created_at: new Date().toISOString()
  };
  mem.auditLogs.unshift(entry);
  if (mem.auditLogs.length > 500) mem.auditLogs.length = 500;
  if (supabase) {
    await supabase.from('audit_logs').insert(entry).catch(() => {});
  }
}

async function syncFromSupabase() {
  if (!supabase) return;
  const [
    settingsRes,
    staffRes,
    shiftsRes,
    absencesRes,
    calendarRes,
    ticketsRes,
    ticketLogsRes,
    appsRes,
    tasksRes,
    noticesRes,
    mediaRes,
    capsulesRes,
    remindersRes,
    remoteRes,
    auditRes
  ] = await Promise.all([
    supabase.from('app_settings').select('*'),
    supabase.from('staff_accounts').select('*').order('created_at', { ascending: true }),
    supabase.from('staff_shifts').select('*').order('started_at', { ascending: false }).limit(200),
    supabase.from('staff_absences').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('calendar_events').select('*').order('starts_at', { ascending: true }).limit(200),
    supabase.from('tickets').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('ticket_logs').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('applications').select('*').order('updated_at', { ascending: false }).limit(200),
    supabase.from('team_tasks').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('notices').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('media_cards').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('shift_capsules').select('*').order('created_at', { ascending: false }).limit(100),
    supabase.from('check_reminders').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('remote_command_logs').select('*').order('created_at', { ascending: false }).limit(300),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(300)
  ]);

  if (Array.isArray(settingsRes.data)) {
    for (const row of settingsRes.data) {
      if (row.key === 'bot_config' && row.value) mem.settings.bot_config = { ...mem.settings.bot_config, ...row.value };
      if (row.key === 'welcome_disabled' && Array.isArray(row.value)) mem.settings.welcome_disabled = row.value;
      if (row.key === 'raid_whitelist' && row.value) mem.settings.raid_whitelist = { ...mem.settings.raid_whitelist, ...row.value };
    }
  }
  if (Array.isArray(staffRes.data)) mem.staff = staffRes.data;
  if (Array.isArray(shiftsRes.data)) mem.shifts = shiftsRes.data;
  if (Array.isArray(absencesRes.data)) mem.absences = absencesRes.data;
  if (Array.isArray(calendarRes.data)) mem.calendar = calendarRes.data;
  if (Array.isArray(ticketsRes.data)) mem.tickets = ticketsRes.data;
  if (Array.isArray(ticketLogsRes.data)) mem.ticketLogs = ticketLogsRes.data;
  if (Array.isArray(appsRes.data)) mem.applications = appsRes.data;
  if (Array.isArray(tasksRes.data)) mem.tasks = tasksRes.data;
  if (Array.isArray(noticesRes.data)) mem.notices = noticesRes.data;
  if (Array.isArray(mediaRes.data)) mem.media = mediaRes.data;
  if (Array.isArray(capsulesRes.data)) mem.capsules = capsulesRes.data;
  if (Array.isArray(remindersRes.data)) mem.checkReminders = remindersRes.data;
  if (Array.isArray(remoteRes.data)) mem.remoteLogs = remoteRes.data;
  if (Array.isArray(auditRes.data)) mem.auditLogs = auditRes.data;
}

async function initDb() {
  const ownerName = process.env.OWNER_USERNAME || 'Sami';
  const ownerPin = process.env.OWNER_DEFAULT_PIN || '358079';
  const ownerDiscord = process.env.OWNER_DISCORD_ID || '1477014207063916594';

  if (supabase) {
    await syncFromSupabase().catch(() => {});

    const existingOwner = mem.staff.find((s) => s.username.toLowerCase() === ownerName.toLowerCase());
    if (!existingOwner) {
      const { pin_salt, pin_hash } = makePinRecord(ownerPin);
      const ownerRow = {
        username: ownerName,
        pin_salt,
        pin_hash,
        role: 'Hallinto',
        rank_level: ROLE_RANKS.Hallinto,
        discord_id: ownerDiscord,
        is_active: true,
        account_status: 'active',
        is_protected: true
      };
      const { data } = await supabase.from('staff_accounts').insert(ownerRow).select().single().catch(() => ({ data: null }));
      if (data) mem.staff.push(data);
    }

    const { data: sessionRows } = await supabase
      .from('staff_sessions')
      .select('token, user_id, expires_at')
      .gt('expires_at', new Date().toISOString());
    if (Array.isArray(sessionRows)) {
      for (const s of sessionRows) mem.sessions.set(s.token, s);
    }
  } else if (!mem.staff.find((s) => s.username === ownerName)) {
    const { pin_salt, pin_hash } = makePinRecord(ownerPin);
    mem.staff.push({
      id: crypto.randomUUID(),
      username: ownerName,
      pin_salt,
      pin_hash,
      role: 'Hallinto',
      rank_level: ROLE_RANKS.Hallinto,
      discord_id: ownerDiscord,
      is_active: true,
      account_status: 'active',
      is_protected: true,
      must_change_pin: false,
      bio_text: '',
      responsibility_area: '',
      allow_ticket_ping: true,
      schedule_json: { focusMode: false, blockedDays: [], quietStart: '', quietEnd: '' },
      total_shift_minutes: 0,
      night_shift_minutes: 0,
      community_xp: 0,
      staff_xp: 0,
      brake_until: null,
      created_at: new Date().toISOString()
    });
  }
}

async function saveSetting(key, value) {
  mem.settings[key] = value;
  if (supabase) {
    await supabase
      .from('app_settings')
      .upsert({ key, value, updated_at: new Date().toISOString() })
      .catch(() => {});
  }
  return value;
}

async function saveBotConfig(patch) {
  mem.settings.bot_config = { ...mem.settings.bot_config, ...patch };
  await saveSetting('bot_config', mem.settings.bot_config);
  return mem.settings.bot_config;
}

async function getAllStaff() {
  if (supabase) {
    const { data } = await supabase.from('staff_accounts').select('*').order('created_at', { ascending: true });
    if (Array.isArray(data)) {
      mem.staff = data;
      return data;
    }
  }
  return mem.staff;
}

async function findStaffByUsername(username) {
  const clean = String(username || '').trim();
  if (!clean) return null;
  const all = await getAllStaff();
  return all.find((s) => s.username.toLowerCase() === clean.toLowerCase()) || null;
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  const row = { token, user_id: userId, expires_at: expiresAt };
  mem.sessions.set(token, row);
  if (supabase) await supabase.from('staff_sessions').insert(row).catch(() => {});
  return row;
}

async function deleteSession(token) {
  mem.sessions.delete(token);
  if (supabase) await supabase.from('staff_sessions').delete().eq('token', token).catch(() => {});
}

async function getUserBySessionToken(token) {
  if (!token) return null;
  let sess = mem.sessions.get(token);
  if (!sess && supabase) {
    const { data } = await supabase.from('staff_sessions').select('*').eq('token', token).maybeSingle();
    if (data) {
      sess = data;
      mem.sessions.set(token, data);
    }
  }
  if (!sess || new Date(sess.expires_at).getTime() <= Date.now()) {
    if (sess) await deleteSession(token);
    return null;
  }
  const all = await getAllStaff();
  const user = all.find((u) => u.id === sess.user_id);
  if (!user || !user.is_active || user.account_status !== 'active') return null;
  return user;
}

async function createStaffAccount({ username, role, discordId }) {
  const cleanName = String(username || '').trim();
  const cleanRole = ROLE_RANKS[role] ? role : 'Tukihenkilo';
  const rankLevel = ROLE_RANKS[cleanRole];
  const pin = generatePin6();
  const { pin_salt, pin_hash } = makePinRecord(pin);
  const record = {
    id: crypto.randomUUID(),
    username: cleanName,
    pin_salt,
    pin_hash,
    role: cleanRole,
    rank_level: rankLevel,
    discord_id: String(discordId || '').trim() || null,
    is_active: true,
    account_status: 'active',
    is_protected: false,
    must_change_pin: true,
    bio_text: '',
    responsibility_area: '',
    allow_ticket_ping: true,
    schedule_json: { focusMode: false, blockedDays: [], quietStart: '', quietEnd: '' },
    total_shift_minutes: 0,
    night_shift_minutes: 0,
    community_xp: 0,
    staff_xp: 0,
    brake_until: null,
    created_at: new Date().toISOString()
  };
  if (supabase) {
    const { data, error } = await supabase.from('staff_accounts').insert(record).select().single();
    if (error) throw error;
    mem.staff.push(data);
    return { account: data, pin };
  }
  mem.staff.push(record);
  return { account: record, pin };
}

async function updateStaffAccount(username, patch) {
  const acc = await findStaffByUsername(username);
  if (!acc) return null;
  if (
    acc.is_protected &&
    (patch.account_status === 'revoked' ||
      patch.account_status === 'frozen' ||
      patch.is_active === false ||
      (patch.rank_level && patch.rank_level < 8))
  ) {
    throw new Error('Suojattua Hallinto-tiliä ei voi poistaa, jäädyttää tai alentaa.');
  }
  if (supabase) {
    const { data, error } = await supabase.from('staff_accounts').update(patch).eq('id', acc.id).select().single();
    if (error) throw error;
    Object.assign(acc, data);
    return data;
  }
  Object.assign(acc, patch);
  return acc;
}

async function insertShift(shift) {
  mem.shifts.unshift(shift);
  if (supabase) await supabase.from('staff_shifts').insert(shift).catch(() => {});
  return shift;
}

async function updateShift(shiftId, patch) {
  const s = mem.shifts.find((x) => x.id === shiftId);
  if (!s) return null;
  Object.assign(s, patch);
  if (supabase) await supabase.from('staff_shifts').update(patch).eq('id', shiftId).catch(() => {});
  return s;
}

async function insertAbsence(loa) {
  mem.absences.unshift(loa);
  if (supabase) await supabase.from('staff_absences').insert(loa).catch(() => {});
  return loa;
}

async function updateAbsence(loaId, patch) {
  const a = mem.absences.find((x) => x.id === loaId);
  if (!a) return null;
  Object.assign(a, patch);
  if (supabase) await supabase.from('staff_absences').update(patch).eq('id', loaId).catch(() => {});
  return a;
}

async function adjustExp({ username, discordId, pool, delta, reason, actorRole, actorRank, setZero = false, brakeHours = 0 }) {
  const all = await getAllStaff();
  const target = all.find(
    (s) =>
      (username && s.username.toLowerCase() === String(username).toLowerCase()) ||
      (discordId && s.discord_id === String(discordId))
  );
  if (!target) throw new Error('Henkilökuntatiliä ei löytynyt.');

  const isExempt = target.role === 'Omistaja' || target.role === 'Hallinto' || target.rank_level >= 7;
  if (delta < 0 && isExempt) {
    const reminder = recordCheckReminder(
      'CHK-6.3',
      target.username,
      `Muistutus (${actorRole}): Omistaja/Hallinto-tilille ei tehdä automaattista EXP-vähennystä. Syy: ${reason || 'ei eritelty'}`
    );
    return { account: target, exemptReminder: reminder };
  }

  const patch = {};
  if (brakeHours > 0) patch.brake_until = new Date(Date.now() + brakeHours * 3600 * 1000).toISOString();
  const nowBrake = patch.brake_until || target.brake_until;
  const brakeActive = nowBrake && new Date(nowBrake).getTime() > Date.now();

  const applyPool = (current) => {
    if (setZero) return 0;
    if (delta > 0 && brakeActive) return current;
    return Math.max(0, Math.min(EXP_CAP, (Number(current) || 0) + Number(delta || 0)));
  };

  if (pool === 'community' || pool === 'both') patch.community_xp = applyPool(target.community_xp);
  if (pool === 'staff' || pool === 'both') patch.staff_xp = applyPool(target.staff_xp);

  const prevCommLevel = getLevelForExp(target.community_xp);
  const prevStaffLevel = getLevelForExp(target.staff_xp);
  const updated = await updateStaffAccount(target.username, patch);

  return {
    account: updated,
    levelChange: {
      community: { from: prevCommLevel, to: getLevelForExp(updated.community_xp) },
      staff: { from: prevStaffLevel, to: getLevelForExp(updated.staff_xp) }
    },
    brakeActive: Boolean(brakeActive && delta > 0),
    actorRank
  };
}

function recordCheckReminder(checkCode, targetUsername, message) {
  const entry = {
    id: crypto.randomUUID(),
    check_code: checkCode,
    target_username: targetUsername,
    message,
    created_at: new Date().toISOString()
  };
  mem.checkReminders.unshift(entry);
  if (mem.checkReminders.length > 200) mem.checkReminders.length = 200;
  if (supabase) supabase.from('check_reminders').insert(entry).catch(() => {});
  return entry;
}

module.exports = {
  supabase,
  useSupabase,
  mem,
  initDb,
  syncFromSupabase,
  hashPin,
  makePinRecord,
  verifyPin,
  generatePin6,
  checkLoginRateLimit,
  recordFailedLogin,
  clearFailedLogin,
  maskSecret,
  auditLog,
  saveSetting,
  saveBotConfig,
  getAllStaff,
  findStaffByUsername,
  createSession,
  deleteSession,
  getUserBySessionToken,
  createStaffAccount,
  updateStaffAccount,
  insertShift,
  updateShift,
  insertAbsence,
  updateAbsence,
  adjustExp,
  recordCheckReminder,
  CHECK_RULES_60
};
