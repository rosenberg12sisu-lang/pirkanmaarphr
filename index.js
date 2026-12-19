require('dotenv').config();
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const {
  useSupabase,
  mem,
  initDb,
  verifyPin,
  checkLoginRateLimit,
  recordFailedLogin,
  clearFailedLogin,
  maskSecret,
  auditLog,
  saveBotConfig,
  getAllStaff,
  createSession,
  deleteSession,
  getUserBySessionToken,
  createStaffAccount,
  updateStaffAccount,
  insertShift,
  updateShift,
  CHECK_RULES_60
} = require('./src/db');
const { IDS, ROLE_RANKS, OFFICIAL_MESSAGES_300, WELCOME_MESSAGES_300 } = require('./src/config');
const { REMOTE_COMMANDS, executeRemoteCommand } = require('./src/remoteCommands');
const { botState, botBridge, startBot, stopBot, restartBot, syncLiveShiftEmbed } = require('./src/bot');

const app = express();
const PORT = Number(process.env.PORT || 26162);

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const user = await getUserBySessionToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Kirjautuminen vaaditaan.' });
  }
  req.sessionToken = token;
  req.user = user;
  next();
}

function requireMinRank(minRank) {
  return (req, res, next) => {
    if (!req.user || req.user.rank_level < minRank) {
      auditLog(req.user?.username || 'unknown', 'forbidden_route', req.path, { minRank });
      return res.status(403).json({ error: 'Ei riittavia oikeuksia.' });
    }
    next();
  };
}

app.get('/health', (req, res) => {
  res.status(200).json({
    ok: true,
    bot: botState.status,
    uptime: process.uptime(),
    db: useSupabase
  });
});

app.post('/api/login', async (req, res) => {
  const username = String(req.body?.username || '').trim();
  const pin = String(req.body?.pin || '').trim();
  const rateKey = `${req.ip || 'local'}:${username.toLowerCase()}`;

  if (!username || !pin) {
    return res.status(400).json({ error: 'Kayttajatunnus ja PIN vaaditaan.' });
  }
  if (!checkLoginRateLimit(rateKey)) {
    await auditLog(username, 'login_rate_limited', req.ip || '');
    return res.status(429).json({ error: 'Liian monta epaonnistunutta yritysta. Yrita 15 min kuluttua.' });
  }

  const all = await getAllStaff();
  const acc = all.find((s) => s.username.toLowerCase() === username.toLowerCase());
  if (!acc || !acc.is_active || acc.account_status !== 'active' || !verifyPin(pin, acc)) {
    recordFailedLogin(rateKey);
    await auditLog(username, 'login_failed', req.ip || '');
    return res.status(401).json({ error: 'Virheellinen kayttajatunnus tai PIN.' });
  }

  clearFailedLogin(rateKey);
  const sess = await createSession(acc.id);
  await auditLog(acc.username, 'login_success', req.ip || '');

  res.json({
    token: sess.token,
    user: {
      username: acc.username,
      role: acc.role,
      rank_level: acc.rank_level,
      discord_id: acc.discord_id,
      is_protected: acc.is_protected
    }
  });
});

app.post('/api/logout', requireAuth, async (req, res) => {
  await deleteSession(req.sessionToken);
  await auditLog(req.user.username, 'logout');
  res.json({ ok: true });
});

app.get('/api/bootstrap', requireAuth, async (req, res) => {
  const staff = (await getAllStaff()).map((s) => ({
    username: s.username,
    role: s.role,
    rank_level: s.rank_level,
    discord_id: s.discord_id,
    account_status: s.account_status,
    is_protected: s.is_protected,
    total_shift_minutes: s.total_shift_minutes,
    night_shift_minutes: s.night_shift_minutes,
    community_xp: s.community_xp,
    staff_xp: s.staff_xp,
    bio_text: s.bio_text,
    responsibility_area: s.responsibility_area,
    allow_ticket_ping: s.allow_ticket_ping,
    schedule_json: s.schedule_json
  }));

  const cfg = mem.settings.bot_config || {};
  res.json({
    user: {
      username: req.user.username,
      role: req.user.role,
      rank_level: req.user.rank_level,
      is_protected: req.user.is_protected
    },
    bot: {
      ...botState,
      config: {
        has_token: Boolean(cfg.discord_token),
        token_masked: maskSecret(cfg.discord_token),
        discord_guild_id: cfg.discord_guild_id || '',
        live_channel_id: cfg.live_channel_id || '',
        staff_access_role_id: cfg.staff_access_role_id || '',
        custom_presence: cfg.custom_presence || ''
      }
    },
    shifts: mem.shifts.filter((s) => !s.ended_at),
    absences: mem.absences.filter((a) => a.status === 'active'),
    calendar: mem.calendar,
    tickets: mem.tickets,
    ticketLogs: mem.ticketLogs.slice(0, 100),
    tasks: mem.tasks,
    notices: mem.notices,
    media: mem.media,
    capsules: mem.capsules,
    checkRules: CHECK_RULES_60,
    checkReminders: mem.checkReminders.slice(0, 100),
    officialMessagesCount: OFFICIAL_MESSAGES_300.length,
    welcomeMessagesCount: WELCOME_MESSAGES_300.length,
    disabledWelcomeIds: mem.settings.welcome_disabled || [],
    remoteCommands: REMOTE_COMMANDS.filter((c) => req.user.rank_level >= c.minRank),
    remoteLogs: mem.remoteLogs.slice(0, 100),
    auditLogs: mem.auditLogs.slice(0, 150),
    staff
  });
});

app.post('/api/shifts/action', requireAuth, async (req, res) => {
  const action = req.body?.action;
  const user = req.user;
  const active = mem.shifts.find((s) => s.username === user.username && !s.ended_at);

  if (action === 'start') {
    if (!active) {
      await insertShift({
        id: crypto.randomUUID(),
        user_id: user.id,
        username: user.username,
        role: user.role,
        discord_id: user.discord_id,
        status: 'active',
        responsibility: user.responsibility_area || 'Paivystys',
        contact_method: 'Tiketti',
        break_until: null,
        substitute_user: null,
        started_at: new Date().toISOString(),
        ended_at: null
      });
    }
    if (user.discord_id) await botBridge.setRole(user.discord_id, IDS.roles.onDuty, 'add');
  } else if (action === 'break') {
    if (active) {
      const nextStatus = active.status === 'break' ? 'active' : 'break';
      await updateShift(active.id, {
        status: nextStatus,
        break_until: nextStatus === 'break' ? new Date(Date.now() + 15 * 60000).toISOString() : null
      });
    }
  } else if (action === 'end') {
    if (active) {
      const mins = Math.max(1, Math.round((Date.now() - new Date(active.started_at).getTime()) / 60000));
      const isNight = new Date().getHours() >= 23 || new Date().getHours() < 7;
      await updateShift(active.id, { ended_at: new Date().toISOString(), status: 'ended' });
      await updateStaffAccount(user.username, {
        total_shift_minutes: (user.total_shift_minutes || 0) + mins,
        night_shift_minutes: (user.night_shift_minutes || 0) + (isNight ? mins : 0)
      });
    }
    if (user.discord_id) await botBridge.setRole(user.discord_id, IDS.roles.onDuty, 'remove');
  }

  await auditLog(user.username, 'shift_action', action);
  await syncLiveShiftEmbed(false).catch(() => {});
  res.json({ ok: true });
});

app.post('/api/staff/create', requireAuth, requireMinRank(ROLE_RANKS.Johtoryhma), async (req, res) => {
  try {
    const { username, role, discordId } = req.body || {};
    if (!username) return res.status(400).json({ error: 'Kayttajatunnus vaaditaan.' });
    const created = await createStaffAccount({ username, role, discordId });
    await auditLog(req.user.username, 'staff_create', created.account.username, { role: created.account.role });
    res.json({ ok: true, username: created.account.username, role: created.account.role, pin: created.pin });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/bot/control', requireAuth, requireMinRank(ROLE_RANKS.Johtoryhma), async (req, res) => {
  const cmd = req.body?.cmd;
  let state = botState;
  if (cmd === 'start') state = await startBot();
  else if (cmd === 'restart') state = await restartBot();
  else if (cmd === 'stop') state = await stopBot();
  else if (cmd === 'sync_embed') await syncLiveShiftEmbed(false);
  await auditLog(req.user.username, 'bot_control', cmd);
  res.json({ ok: true, bot: state });
});

app.post('/api/bot/config', requireAuth, requireMinRank(ROLE_RANKS.Omistaja), async (req, res) => {
  const patch = {};
  if (req.body?.token && String(req.body.token).trim()) patch.discord_token = String(req.body.token).trim();
  if (req.body?.guildId !== undefined) patch.discord_guild_id = String(req.body.guildId).trim();
  if (req.body?.channelId !== undefined) patch.live_channel_id = String(req.body.channelId).trim();
  if (req.body?.accessRoleId !== undefined) patch.staff_access_role_id = String(req.body.accessRoleId).trim();
  await saveBotConfig(patch);
  await auditLog(req.user.username, 'bot_config_save', patch.discord_guild_id || '');
  res.json({ ok: true });
});

app.get('/api/remote-commands/catalog', requireAuth, (req, res) => {
  res.json({ commands: REMOTE_COMMANDS.filter((c) => req.user.rank_level >= c.minRank) });
});

app.post('/api/remote-commands/execute', requireAuth, async (req, res) => {
  const { command, params, confirmed } = req.body || {};
  const mergedParams = { ...(params || {}), confirmed: Boolean(confirmed) };
  const out = await executeRemoteCommand(command, mergedParams, req.user, botBridge);
  res.status(out.status).json(out.body);
});

app.post('/api/notices/:id/ack', requireAuth, (req, res) => {
  const notice = mem.notices.find((n) => n.id === req.params.id);
  if (!notice) return res.status(404).json({ error: 'Tiedotetta ei loytynyt.' });
  if (!notice.acked_users.includes(req.user.username)) notice.acked_users.push(req.user.username);
  res.json({ ok: true, notice });
});

const server = app.listen(PORT, '0.0.0.0', async () => {
  await initDb();
  console.log(`Pirkanmaa RP Toimintakeskus kuuntelee 0.0.0.0:${PORT}`);
  if (process.env.AUTO_START_BOT !== 'false') {
    await startBot().catch(() => {});
  }
});

async function shutdown(signal) {
  console.log(`Sammutetaan (${signal})...`);
  await stopBot().catch(() => {});
  server.close(() => process.exit(0));
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
