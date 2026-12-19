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
    }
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

async function initDb() {
  const ownerName = process.env.OWNER_USERNAME || 'Sami';
  const ownerPin = process.env.OWNER_DEFAULT_PIN || '358079';
  const ownerDiscord = process.env.OWNER_DISCORD_ID || '1477014207063916594';

  if (supabase) {
    const { data: settingsRows } = await supabase.from('app_settings').select('*');
    if (Array.isArray(settingsRows)) {
      for (const row of settingsRows) {
        if (row.key === 'bot_config' && row.value) {
          mem.settings.bot_config = { ...mem.settings.bot_config, ...row.value };
        }
      }
    }

    const { data: existingOwner } = await supabase
      .from('staff_accounts')
      .select('id')
      .eq('username', ownerName)
      .maybeSingle();

    if (!existingOwner) {
      const { pin_salt, pin_hash } = makePinRecord(ownerPin);
      await supabase.from('staff_accounts').insert({
        username: ownerName,
        pin_salt,
        pin_hash,
        role: 'Hallinto',
        rank_level: ROLE_RANKS.Hallinto,
        discord_id: ownerDiscord,
        is_active: true,
        account_status: 'active',
        is_protected: true
      });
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

async function saveBotConfig(patch) {
  mem.settings.bot_config = { ...mem.settings.bot_config, ...patch };
  if (supabase) {
    await supabase
      .from('app_settings')
      .upsert({ key: 'bot_config', value: mem.settings.bot_config, updated_at: new Date().toISOString() })
      .catch(() => {});
  }
  return mem.settings.bot_config;
}

async function getAllStaff() {
  if (supabase) {
    const { data } = await supabase.from('staff_accounts').select('*').order('created_at', { ascending: true });
    return Array.isArray(data) ? data : [];
  }
  return mem.staff;
}

async function findStaffByUsername(username) {
  const clean = String(username || '').trim();
  if (!clean) return null;
  if (supabase) {
    const { data } = await supabase.from('staff_accounts').select('*').ilike('username', clean).maybeSingle();
    return data || null;
  }
  return mem.staff.find((s) => s.username.toLowerCase() === clean.toLowerCase()) || null;
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  const row = { token, user_id: userId, expires_at: expiresAt };
  mem.sessions.set(token, row);
  if (supabase) {
    await supabase.from('staff_sessions').insert(row).catch(() => {});
  }
  return row;
}

async function deleteSession(token) {
  mem.sessions.delete(token);
  if (supabase) {
    await supabase.from('staff_sessions').delete().eq('token', token).catch(() => {});
  }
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
    return { account: data, pin };
  }
  mem.staff.push(record);
  return { account: record, pin };
}

async function updateStaffAccount(username, patch) {
  const acc = await findStaffByUsername(username);
  if (!acc) return null;
  if (acc.is_protected && (patch.account_status === 'revoked' || patch.account_status === 'frozen' || patch.is_active === false || (patch.rank_level && patch.rank_level < 8))) {
    throw new Error('Suojattua Hallinto-tiliä ei voi poistaa, jäädyttää tai alentaa.');
  }
  const next = { ...acc, ...patch };
  if (supabase) {
    const { data, error } = await supabase.from('staff_accounts').update(patch).eq('id', acc.id).select().single();
    if (error) throw error;
    return data;
  }
  Object.assign(acc, next);
  return acc;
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
    const reminder = {
      id: crypto.randomUUID(),
      check_code: 'CHK-6.3',
      target_username: target.username,
      message: `Muistutus (${actorRole}): Omistaja/Hallinto-tilille ei tehdä automaattista EXP-vähennystä. Syy: ${reason || 'ei eritelty'}`
    };
    mem.checkReminders.unshift(reminder);
    if (supabase) await supabase.from('check_reminders').insert(reminder).catch(() => {});
    return { account: target, exemptReminder: reminder };
  }

  const patch = {};
  if (brakeHours > 0) {
    patch.brake_until = new Date(Date.now() + brakeHours * 3600 * 1000).toISOString();
  }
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
  const nextCommLevel = getLevelForExp(updated.community_xp);
  const nextStaffLevel = getLevelForExp(updated.staff_xp);

  return {
    account: updated,
    levelChange: {
      community: { from: prevCommLevel, to: nextCommLevel },
      staff: { from: prevStaffLevel, to: nextStaffLevel }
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
  hashPin,
  makePinRecord,
  verifyPin,
  generatePin6,
  checkLoginRateLimit,
  recordFailedLogin,
  clearFailedLogin,
  maskSecret,
  auditLog,
  saveBotConfig,
  getAllStaff,
  findStaffByUsername,
  createSession,
  deleteSession,
  getUserBySessionToken,
  createStaffAccount,
  updateStaffAccount,
  adjustExp,
  recordCheckReminder,
  CHECK_RULES_60
};
