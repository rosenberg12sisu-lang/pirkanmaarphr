const crypto = require('crypto');
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');
const { mem, auditLog, saveBotConfig, getAllStaff, updateStaffAccount, insertShift, updateShift, insertAbsence, updateAbsence } = require('./db');
const {
  IDS,
  TICKET_TOPICS,
  getHolidayStatus,
  WELCOME_MESSAGES_300,
  getLevelForExp
} = require('./config');

const botState = {
  status: 'offline',
  tag: '',
  ping: 0,
  totalMembers: 0,
  onlineMembers: 0,
  lastError: '',
  liveMessageId: null,
  raidLock: false,
  raidReason: '',
  logs: []
};

const lastBankIndex = {
  moderation: -1,
  level_up: -1,
  ticket: -1,
  role_pin: -1,
  application: -1
};

const pingCooldowns = new Map();
const recentJoinTimestamps = [];
const recentMessagesByUser = new Map();

let client = null;
let presenceTimer = null;

function pushBotLog(msg) {
  const ts = new Date().toLocaleTimeString('fi-FI');
  botState.logs.unshift(`[${ts}] ${String(msg)}`);
  if (botState.logs.length > 100) botState.logs.length = 100;
}

async function getTargetGuild() {
  if (!client || !client.isReady()) return null;
  const gid = mem.settings.bot_config?.discord_guild_id || IDS.guildId;
  if (gid) {
    return client.guilds.cache.get(gid) || (await client.guilds.fetch(gid).catch(() => null));
  }
  return client.guilds.cache.first() || null;
}

async function hasExclusiveStaffRole(interaction) {
  const allowedRoleId = mem.settings.bot_config?.staff_access_role_id || IDS.roles.staffAccess;
  if (!interaction.guild) return false;
  let member = interaction.member;
  if (!member || !member.roles || !member.roles.cache) {
    member = await interaction.guild.members.fetch(interaction.user.id).catch(() => null);
  }
  if (!member) return false;
  return member.roles.cache.has(String(allowedRoleId));
}

function buildSlashCommands() {
  return [
    new SlashCommandBuilder()
      .setName('vuoro')
      .setDescription('Henkilokunnan vuorot ja aikakapseli')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addSubcommand((s) =>
        s.setName('aloita').setDescription('Aloita vuoro').addStringOption((o) => o.setName('vastuualue').setDescription('Vastuualue'))
      )
      .addSubcommand((s) =>
        s.setName('tauko').setDescription('Tauko tai paluu').addIntegerOption((o) => o.setName('arvio_min').setDescription('Arvioitu paluu (min)'))
      )
      .addSubcommand((s) =>
        s.setName('erikoistehtava').setDescription('Erikoistehtava').addStringOption((o) => o.setName('syy').setDescription('Syy').setRequired(true))
      )
      .addSubcommand((s) =>
        s.setName('lopeta').setDescription('Lopeta vuoro').addStringOption((o) => o.setName('muistiinpano').setDescription('Muistiinpano'))
      )
      .addSubcommand((s) => s.setName('kuittaa').setDescription('Kuittaa aikakapseli')),

    new SlashCommandBuilder()
      .setName('loa')
      .setDescription('Henkilokunnan LOA-hallinta')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addSubcommand((s) =>
        s
          .setName('ilmoita')
          .setDescription('Ilmoita poissaolo')
          .addStringOption((o) =>
            o
              .setName('tyyppi')
              .setDescription('Tyyppi')
              .setRequired(true)
              .addChoices(
                { name: 'Loma', value: 'Loma' },
                { name: 'Sairaus', value: 'Sairaus' },
                { name: 'Opiskelu', value: 'Opiskelu' },
                { name: 'Lyhyt', value: 'Lyhyt' }
              )
          )
          .addStringOption((o) => o.setName('paattyy').setDescription('Paattyy').setRequired(true))
          .addUserOption((o) => o.setName('tuuraaja').setDescription('Tuuraaja'))
          .addStringOption((o) => o.setName('syy').setDescription('Syy'))
      )
      .addSubcommand((s) => s.setName('paluu').setDescription('Palaa vahvuuteen')),

    new SlashCommandBuilder()
      .setName('tiketti')
      .setDescription('Lipukepaneeli ja kasittely')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addSubcommand((s) => s.setName('paneeli').setDescription('Julkaise 7-aiheinen paneeli'))
      .addSubcommand((s) => s.setName('ota').setDescription('Ota lipuke kasittelyyn'))
      .addSubcommand((s) =>
        s
          .setName('siirra')
          .setDescription('Siirra lipuke')
          .addStringOption((o) =>
            o
              .setName('kohde')
              .setDescription('Kohde')
              .setRequired(true)
              .addChoices(
                { name: 'Toimisto 1', value: 'Toimisto 1' },
                { name: 'Toimisto 2', value: 'Toimisto 2' },
                { name: 'Toimisto 3', value: 'Toimisto 3' },
                { name: 'Toimisto 4', value: 'Toimisto 4' },
                { name: 'Toimisto 5', value: 'Toimisto 5' },
                { name: 'Kokousalusta A', value: 'Kokousalusta A' },
                { name: 'Kokousalusta B', value: 'Kokousalusta B' },
                { name: 'Johtoryhma', value: 'Johtoryhma' },
                { name: 'Kehittajat', value: 'Kehittajat' },
                { name: 'Omistaja', value: 'Omistaja' }
              )
          )
      )
      .addSubcommand((s) =>
        s.setName('sulje').setDescription('Sulje lipuke').addStringOption((o) => o.setName('lopputulos').setDescription('Yhteenveto').setRequired(true))
      ),

    new SlashCommandBuilder()
      .setName('info')
      .setDescription('Julkaise tai paivita vuoroseuranta-embed')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

    new SlashCommandBuilder()
      .setName('hallinta')
      .setDescription('Pikahallinta, suojattu ping ja jasentarkistus')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addSubcommand((s) => s.setName('oma_status').setDescription('Oma tila ja EXP'))
      .addSubcommand((s) =>
        s
          .setName('suojattu_ping')
          .setDescription('Suojattu ping')
          .addStringOption((o) => o.setName('kohde').setDescription('Kohde').setRequired(true))
          .addStringOption((o) => o.setName('kiireellisyys').setDescription('Kiireellisyys').setRequired(true))
          .addStringOption((o) => o.setName('viesti').setDescription('Viesti').setRequired(true))
      )
      .addSubcommand((s) =>
        s
          .setName('tarkista_jasen')
          .setDescription('Tarkista jasen')
          .addUserOption((o) => o.setName('kayttaja').setDescription('Kayttaja').setRequired(true))
      )
  ].map((c) => c.toJSON());
}

async function registerGuildCommands(guildId) {
  const token = mem.settings.bot_config?.discord_token || process.env.DISCORD_TOKEN;
  if (!token || !client?.user?.id || !guildId) return;
  const rest = new REST({ version: '10' }).setToken(token);
  await rest.put(Routes.applicationGuildCommands(client.user.id, guildId), { body: buildSlashCommands() });
  pushBotLog('Rekisteroitiin 5 slash-komentoa.');
}

function buildLiveShiftEmbed() {
  const activeShifts = mem.shifts.filter((s) => !s.ended_at);
  const onDuty = activeShifts.filter((s) => s.status === 'active');
  const onBreak = activeShifts.filter((s) => s.status === 'break');
  const special = activeShifts.filter((s) => s.status === 'special');
  const loas = mem.absences.filter((a) => a.status === 'active');
  const openTickets = mem.tickets.filter((t) => t.status === 'open');
  const upcoming = mem.calendar.slice(0, 5);
  const holiday = getHolidayStatus();

  const desc = [
    `Vuorossa: **${onDuty.length}** | Tauolla: **${onBreak.length}** | Erikois: **${special.length}**`,
    `LOA: **${loas.length}** | Avoimet lipukkeet: **${openTickets.length}** | Tulevat: **${upcoming.length}**`,
    `Tila: **${holiday.label}**${botState.raidLock ? ' | RAID LOCK' : ''}`
  ].join('\n');

  const fmtShift = (s) => {
    const start = new Date(s.started_at).toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
    return `${s.discord_id ? `<@${s.discord_id}>` : s.username} (${s.role}, ${start}) - ${s.responsibility || 'Paivystys'}`;
  };

  return new EmbedBuilder()
    .setTitle('Pirkanmaa RP - Vuoroseuranta & Henkilokuntainfo')
    .setColor(botState.raidLock ? 0xef4444 : 0x2563eb)
    .setDescription(desc)
    .addFields(
      { name: 'VUOROSSA NYT', value: onDuty.length ? onDuty.map(fmtShift).join('\n').slice(0, 1024) : 'Ei aktiivisia', inline: true },
      { name: 'SEURAAVAT TAPAHTUMAT', value: upcoming.length ? upcoming.map((e) => `${e.title} (${e.room || '-'})`).join('\n').slice(0, 1024) : 'Ei merkintoja', inline: true },
      { name: '\u200B', value: '\u200B', inline: false },
      { name: 'TAUOLLA', value: onBreak.length ? onBreak.map(fmtShift).join('\n').slice(0, 1024) : 'Ei tauolla', inline: true },
      { name: 'ERIKOISTEHTAVA', value: special.length ? special.map(fmtShift).join('\n').slice(0, 1024) : 'Ei erikoistehtavia', inline: true },
      { name: 'LOMALLA (LOA)', value: loas.length ? loas.map((a) => `${a.username} (${a.loa_type}, ${a.ends_at})`).join('\n').slice(0, 1024) : 'Ei poissaoloja', inline: false }
    )
    .setTimestamp();
}

function buildLiveComponents() {
  const select = new StringSelectMenuBuilder()
    .setCustomId('prp_quick_status')
    .setPlaceholder('Pikatoiminto')
    .addOptions(
      { label: 'Paivystys (Aktiivinen)', value: 'active' },
      { label: 'Erikoistehtava', value: 'special' },
      { label: 'Tauko', value: 'break' }
    );

  const row1 = new ActionRowBuilder().addComponents(select);
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('prp_shift_start').setLabel('Aloita vuoro').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('prp_shift_break').setLabel('Tauko / Palaa').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('prp_shift_end').setLabel('Paata vuoro').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('prp_shift_refresh').setLabel('Paivita').setStyle(ButtonStyle.Primary)
  );
  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('prp_modal_loa').setLabel('Ilmoita LOA').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('prp_modal_bio').setLabel('Bioteksti').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('prp_modal_area').setLabel('Vastuualue').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('prp_afk_confirm').setLabel('Vahvista lasnaolo').setStyle(ButtonStyle.Primary)
  );
  return [row1, row2, row3];
}

async function syncLiveShiftEmbed(forceNewMessage = false) {
  const guild = await getTargetGuild();
  if (!guild) return null;
  const channelId = mem.settings.bot_config?.live_channel_id || IDS.liveChannelId;
  const ch = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!ch || !ch.isTextBased()) return null;

  const embed = buildLiveShiftEmbed();
  const components = buildLiveComponents();
  const savedId = !forceNewMessage ? (botState.liveMessageId || mem.settings.bot_config?.live_message_id) : null;

  if (savedId) {
    const existing = await ch.messages.fetch(savedId).catch(() => null);
    if (existing) {
      await existing.edit({ embeds: [embed], components }).catch(() => null);
      return existing.id;
    }
  }
  const msg = await ch.send({ embeds: [embed], components }).catch(() => null);
  if (msg) {
    botState.liveMessageId = msg.id;
    await saveBotConfig({ live_message_id: msg.id });
    return msg.id;
  }
  return null;
}

async function applyBotPresence() {
  if (!client || !client.isReady()) return;
  const activeCount = mem.shifts.filter((s) => !s.ended_at && s.status === 'active').length;
  const custom = (mem.settings.bot_config?.custom_presence || '').trim();
  const label = custom || `Pirkanmaa RP | ${activeCount} paivystajaa • ${getHolidayStatus().label}`;
  client.user.setPresence({
    status: 'online',
    activities: [{ name: label.slice(0, 128), type: 3 }]
  });
}

async function setRole(discordId, roleId, mode) {
  const guild = await getTargetGuild();
  if (!guild || !discordId || !roleId) return false;
  const member = await guild.members.fetch(String(discordId)).catch(() => null);
  if (!member) return false;
  if (mode === 'add') await member.roles.add(String(roleId)).catch(() => {});
  if (mode === 'remove') await member.roles.remove(String(roleId)).catch(() => {});
  return true;
}

async function timeoutMember(discordId, ms, reason) {
  const guild = await getTargetGuild();
  if (!guild || !discordId) return false;
  const member = await guild.members.fetch(String(discordId)).catch(() => null);
  if (!member) return false;
  await member.timeout(Number(ms) || 3600000, String(reason || 'Tarkastus')).catch(() => {});
  return true;
}

async function kickMember(discordId, reason) {
  const guild = await getTargetGuild();
  if (!guild || !discordId) return false;
  const member = await guild.members.fetch(String(discordId)).catch(() => null);
  if (!member) return false;
  await member.kick(String(reason || 'Poistettu')).catch(() => {});
  return true;
}

async function banMember(discordId, reason) {
  const guild = await getTargetGuild();
  if (!guild || !discordId) return false;
  await guild.members.ban(String(discordId), { reason: String(reason || 'Esto') }).catch(() => {});
  return true;
}

async function syncExpRoles(account) {
  const guild = await getTargetGuild();
  if (!guild || !account?.discord_id) return;
  const member = await guild.members.fetch(String(account.discord_id)).catch(() => null);
  if (!member) return;
  const commLvl = getLevelForExp(account.community_xp);
  const staffLvl = getLevelForExp(account.staff_xp);
  const targetCommRole = guild.roles.cache.find((r) => r.name === `Taso ${commLvl}`);
  const targetStaffRole = guild.roles.cache.find((r) => r.name === `Tiimi Taso ${staffLvl}`);

  for (const r of guild.roles.cache.values()) {
    if (/^Taso \d+$/.test(r.name) && (!targetCommRole || r.id !== targetCommRole.id)) {
      if (member.roles.cache.has(r.id)) await member.roles.remove(r.id).catch(() => {});
    }
    if (/^Tiimi Taso \d+$/.test(r.name) && (!targetStaffRole || r.id !== targetStaffRole.id)) {
      if (member.roles.cache.has(r.id)) await member.roles.remove(r.id).catch(() => {});
    }
  }
  if (targetCommRole && !member.roles.cache.has(targetCommRole.id)) await member.roles.add(targetCommRole.id).catch(() => {});
  if (targetStaffRole && !member.roles.cache.has(targetStaffRole.id)) await member.roles.add(targetStaffRole.id).catch(() => {});
}

async function sendManagedDM(discordId, bankType, vars = {}) {
  const guild = await getTargetGuild();
  if (!guild || !discordId) return 'no_member';
  const user = await client.users.fetch(String(discordId)).catch(() => null);
  if (!user) return 'no_user';

  const templates = {
    role_pin: 'Uusi kirjautumistunnus: {login_user} ({login_username}) • PIN: {pin}',
    ticket: 'Lipuke {ticket_number} paivitetty: {status}',
    level_up: 'Taso paivitetty: {level}',
    moderation: 'Tarkastusmerkinta: {reason}',
    application: 'Hakemuksen tila: {stage}'
  };
  lastBankIndex[bankType] = (lastBankIndex[bankType] + 1) % 10;
  let text = templates[bankType] || '{message}';
  if (bankType === 'role_pin') {
    const uname = vars.username || '';
    text = text.replace(/\{login_user\}|\{login_username\}/g, uname);
  }
  for (const [k, v] of Object.entries(vars)) {
    text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  }

  try {
    await user.send(text);
    return 'sent';
  } catch {
    pushBotLog(`YV estetty (${bankType}) kayttajalle ${discordId}.`);
    if (bankType !== 'role_pin') {
      const logCh = guild.channels.cache.get(IDS.logChannelId) || (await guild.channels.fetch(IDS.logChannelId).catch(() => null));
      if (logCh?.isTextBased()) await logCh.send(`YV estetty (${bankType}): <@${discordId}>`).catch(() => {});
    }
    return 'dm_blocked';
  }
}

async function publishTicketPanel(channelId) {
  const guild = await getTargetGuild();
  if (!guild) return null;
  const ch = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!ch?.isTextBased()) return null;

  const menu = new StringSelectMenuBuilder()
    .setCustomId('prp_ticket_topic')
    .setPlaceholder('Valitse lipukkeen aihe (1-7)')
    .addOptions(Object.entries(TICKET_TOPICS).map(([k, v]) => ({ label: v.label.slice(0, 100), value: k })));

  const embed = new EmbedBuilder().setTitle('Henkilokunnan Lipukepaneeli').setColor(0x2563eb).setDescription('Valitse aihe avataksesi lipukkeen.');
  const msg = await ch.send({ embeds: [embed], components: [new ActionRowBuilder().addComponents(menu)] });
  return msg.id;
}

async function getTicketPingMentions(topicKey) {
  const cfg = TICKET_TOPICS[topicKey] || TICKET_TOPICS.yleinen;
  const guild = await getTargetGuild();
  const staff = await getAllStaff();
  const now = new Date();
  const day = String(now.getDay());
  const hhmm = now.toTimeString().slice(0, 5);
  const mentions = [];
  const skipped = [];

  for (const s of staff) {
    if (!s.discord_id || !s.is_active || s.account_status !== 'active') continue;
    const onLoa = mem.absences.some((a) => a.status === 'active' && a.username === s.username);
    if (onLoa) { skipped.push({ username: s.username, reason: 'LOA' }); continue; }
    const sched = s.schedule_json || {};
    const inQuiet = sched.focusMode || (Array.isArray(sched.blockedDays) && sched.blockedDays.includes(day)) || (sched.quietStart && sched.quietEnd && hhmm >= sched.quietStart && hhmm <= sched.quietEnd);
    if (inQuiet) { skipped.push({ username: s.username, reason: 'Aikataulu' }); continue; }
    if (s.allow_ticket_ping === false) { skipped.push({ username: s.username, reason: 'Ping pois' }); continue; }

    const member = guild ? guild.members.cache.get(s.discord_id) || (await guild.members.fetch(s.discord_id).catch(() => null)) : null;
    const online = member?.presence && ['online', 'idle', 'dnd'].includes(member.presence.status);
    const onDuty = mem.shifts.some((sh) => !sh.ended_at && sh.username === s.username && sh.status === 'active');
    if (!online && !onDuty) { skipped.push({ username: s.username, reason: 'Ei paikalla' }); continue; }

    const hasSpecialRole = member && ((cfg.roleId && member.roles.cache.has(cfg.roleId)) || (cfg.secondaryRoleId && member.roles.cache.has(cfg.secondaryRoleId)));
    if (hasSpecialRole || (cfg.pingAllOnDuty && s.rank_level >= (cfg.targetRankMin || 1))) {
      mentions.push(`<@${s.discord_id}>`);
    }
  }
  mem.ticketLogs.unshift({ ticket_number: topicKey, action: 'ping_eval', actor: 'system', details: { mentions, skipped }, created_at: new Date().toISOString() });
  return mentions;
}

async function closeTicketChannel(ticket) {
  const guild = await getTargetGuild();
  if (!guild) return;
  const logCh = guild.channels.cache.get(IDS.ticketLogChannelId) || (await guild.channels.fetch(IDS.ticketLogChannelId).catch(() => null));
  if (logCh?.isTextBased()) {
    await logCh.send(`Lipuke **${ticket.ticket_number}** suljettu. Tulos: ${ticket.resolution || '-'}`).catch(() => {});
  }
  if (ticket.channel_id) {
    const ch = guild.channels.cache.get(ticket.channel_id) || (await guild.channels.fetch(ticket.channel_id).catch(() => null));
    if (ch) setTimeout(() => ch.delete('Lipuke suljettu').catch(() => {}), 5000);
  }
}

async function setRaidLock(enabled, reason) {
  botState.raidLock = Boolean(enabled);
  botState.raidReason = enabled ? String(reason || 'Raid Lock') : '';
  pushBotLog(`Raid Lock: ${botState.raidLock ? 'PAALLE' : 'POIS'} (${botState.raidReason})`);
  return { raidLock: botState.raidLock, reason: botState.raidReason };
}

async function lockChannel(channelId, locked) {
  const guild = await getTargetGuild();
  if (!guild || !channelId) return false;
  const ch = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!ch?.permissionOverwrites) return false;
  await ch.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: !locked }).catch(() => {});
  return true;
}

async function bulkPurge(channelId, count) {
  const guild = await getTargetGuild();
  if (!guild || !channelId) return 0;
  const ch = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!ch?.bulkDelete) return 0;
  const msgs = await ch.bulkDelete(Math.min(100, Math.max(1, Number(count) || 10)), true).catch(() => null);
  return msgs ? msgs.size : 0;
}

async function sendChannelNotice(channelId, title, body) {
  const guild = await getTargetGuild();
  if (!guild || !channelId) return false;
  const ch = guild.channels.cache.get(channelId) || (await guild.channels.fetch(channelId).catch(() => null));
  if (!ch?.isTextBased()) return false;
  const embed = new EmbedBuilder().setTitle(String(title || 'Tiedote')).setDescription(String(body || '').slice(0, 4000)).setColor(0x2563eb).setTimestamp();
  await ch.send({ embeds: [embed] }).catch(() => {});
  return true;
}

async function startBot() {
  const token = (mem.settings.bot_config?.discord_token || process.env.DISCORD_TOKEN || '').trim();
  if (!token) {
    botState.status = 'error';
    botState.lastError = 'DISCORD_TOKEN puuttuu.';
    pushBotLog(botState.lastError);
    return { ...botState };
  }

  if (client) await stopBot();

  botState.status = 'connecting';
  botState.lastError = '';
  pushBotLog('Yhdistetaan Discordiin...');

  client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildPresences
    ]
  });

  client.once('clientReady', async () => {
    botState.status = 'online';
    botState.tag = client.user?.tag || '';
    botState.ping = Math.round(client.ws.ping || 0);
    const guild = await getTargetGuild();
    if (guild) {
      botState.totalMembers = guild.memberCount || 0;
      botState.onlineMembers = guild.members.cache.filter((m) => m.presence && ['online', 'idle', 'dnd'].includes(m.presence.status)).size;
      await registerGuildCommands(guild.id).catch(() => {});
    }
    await applyBotPresence();
    pushBotLog(`Botti kirjautui: ${botState.tag}`);
    if (presenceTimer) clearInterval(presenceTimer);
    presenceTimer = setInterval(async () => {
      if (!client?.isReady()) return;
      botState.ping = Math.round(client.ws.ping || 0);
      const g = await getTargetGuild();
      if (g) {
        botState.totalMembers = g.memberCount || 0;
        botState.onlineMembers = g.members.cache.filter((m) => m.presence && ['online', 'idle', 'dnd'].includes(m.presence.status)).size;
      }
      await applyBotPresence();
    }, 60000);
  });

  client.on('guildMemberAdd', async (member) => {
    try {
      const autoRoleId = IDS.roles.autorole;
      if (autoRoleId) await member.roles.add(autoRoleId).catch(() => {});

      const wlUsers = new Set(mem.settings.raid_whitelist?.users || []);
      if (!wlUsers.has(member.id)) {
        const now = Date.now();
        recentJoinTimestamps.push(now);
        while (recentJoinTimestamps.length && now - recentJoinTimestamps[0] > 15000) recentJoinTimestamps.shift();
        if (recentJoinTimestamps.length >= 8 && !botState.raidLock) {
          await setRaidLock(true, 'Massaliittyminen havaittu');
        }
      }

      const disabled = new Set(mem.settings.welcome_disabled || []);
      const enabledPool = WELCOME_MESSAGES_300.filter((m) => m.enabled && !disabled.has(m.id));
      if (!enabledPool.length) return;

      const lastIdx = Number(mem.settings.bot_config?.last_welcome_idx ?? -1);
      let pick = enabledPool[Math.floor(Math.random() * enabledPool.length)];
      if (enabledPool.length > 1 && pick.id === lastIdx) {
        pick = enabledPool[(enabledPool.indexOf(pick) + 1) % enabledPool.length];
      }
      await saveBotConfig({ last_welcome_idx: pick.id });

      const text = pick.text
        .replace(/\{user\}/g, `<@${member.id}>`)
        .replace(/\{server\}/g, member.guild.name)
        .replace(/\{memberCount\}/g, String(member.guild.memberCount));

      const ch = member.guild.channels.cache.get(IDS.welcomeChannelId) || (await member.guild.channels.fetch(IDS.welcomeChannelId).catch(() => null));
      if (ch?.isTextBased()) await ch.send(text).catch(() => {});
    } catch (e) {
      pushBotLog(`guildMemberAdd virhe: ${e.message}`);
    }
  });

  client.on('messageCreate', async (msg) => {
    if (!msg.guild || msg.author.bot) return;
    const allowedRoleId = mem.settings.bot_config?.staff_access_role_id || IDS.roles.staffAccess;
    const isStaff = msg.member?.roles?.cache?.has(allowedRoleId);
    const wl = mem.settings.raid_whitelist || {};
    const isWhitelisted = (wl.users || []).includes(msg.author.id) || (wl.channels || []).includes(msg.channel.id);

    const now = Date.now();
    const arr = (recentMessagesByUser.get(msg.author.id) || []).filter((t) => now - t < 10000);
    arr.push(now);
    recentMessagesByUser.set(msg.author.id, arr);
    if (arr.length >= 6 && !isStaff && !isWhitelisted) {
      await msg.delete().catch(() => {});
      pushBotLog(`Spammi estetty kayttajalta ${msg.author.id}`);
      return;
    }

    if (!msg.content.startsWith('!')) return;
    if (!isStaff) return;

    const cmd = msg.content.split(/\s+/)[0].toLowerCase();
    if (cmd === '!info' || cmd === '!vuoro') await syncLiveShiftEmbed(false);
  });

  client.on('interactionCreate', async (interaction) => {
    if (!(await hasExclusiveStaffRole(interaction))) {
      await auditLog(interaction.user.id, 'discord_role_denied', interaction.customId || interaction.commandName || 'interaction');
      if (interaction.isRepliable()) {
        await interaction.reply({
          content: 'Paasy estetty: vain henkilokunnalle (rooli 1578094877210574858).',
          ephemeral: true
        }).catch(() => {});
      }
      return;
    }

    if (interaction.isChatInputCommand()) {
      const name = interaction.commandName;
      if (name === 'info') {
        const msgId = await syncLiveShiftEmbed(false);
        await interaction.reply({ content: `Live-embed paivitetty (${msgId || 'ei viestia'}).`, ephemeral: true });
      } else if (name === 'vuoro') {
        const sub = interaction.options.getSubcommand();
        if (sub === 'aloita') {
          const area = interaction.options.getString('vastuualue') || 'Paivystys';
          await insertShift({
            id: crypto.randomUUID(),
            user_id: interaction.user.id,
            username: interaction.user.username,
            role: 'Henkilokunta',
            discord_id: interaction.user.id,
            status: 'active',
            responsibility: area,
            contact_method: 'Tiketti',
            started_at: new Date().toISOString(),
            ended_at: null
          });
          await setRole(interaction.user.id, IDS.roles.onDuty, 'add');
          await syncLiveShiftEmbed(false);
          await interaction.reply({ content: 'Vuoro aloitettu.', ephemeral: true });
        } else if (sub === 'tauko') {
          const mins = interaction.options.getInteger('arvio_min') || 15;
          const sh = mem.shifts.find((s) => s.discord_id === interaction.user.id && !s.ended_at);
          if (sh) {
            const nextStatus = sh.status === 'break' ? 'active' : 'break';
            await updateShift(sh.id, { status: nextStatus, break_until: nextStatus === 'break' ? new Date(Date.now() + mins * 60000).toISOString() : null });
          }
          await syncLiveShiftEmbed(false);
          await interaction.reply({ content: `Vuoron tila: ${sh?.status || 'active'}.`, ephemeral: true });
        } else if (sub === 'erikoistehtava') {
          const reason = interaction.options.getString('syy');
          const sh = mem.shifts.find((s) => s.discord_id === interaction.user.id && !s.ended_at);
          if (sh) await updateShift(sh.id, { status: 'special', responsibility: reason });
          await syncLiveShiftEmbed(false);
          await interaction.reply({ content: 'Siirretty erikoistehtavaan.', ephemeral: true });
        } else if (sub === 'lopeta') {
          const sh = mem.shifts.find((s) => s.discord_id === interaction.user.id && !s.ended_at);
          if (sh) await updateShift(sh.id, { ended_at: new Date().toISOString(), status: 'ended' });
          await setRole(interaction.user.id, IDS.roles.onDuty, 'remove');
          mem.capsules.unshift({ id: crypto.randomUUID(), summary: `Vuoronvaihto: ${interaction.user.username}`, created_by: interaction.user.username, created_at: new Date().toISOString() });
          await syncLiveShiftEmbed(false);
          await interaction.reply({ content: 'Vuoro paatetty ja aikakapseli luotu.', ephemeral: true });
        } else if (sub === 'kuittaa') {
          const cap = mem.capsules[0];
          if (cap) { cap.acked_by = interaction.user.username; cap.acked_at = new Date().toISOString(); }
          await interaction.reply({ content: 'Aikakapseli kuitattu.', ephemeral: true });
        }
      } else if (name === 'loa') {
        const sub = interaction.options.getSubcommand();
        if (sub === 'ilmoita') {
          await insertAbsence({
            id: crypto.randomUUID(),
            user_id: interaction.user.id,
            username: interaction.user.username,
            discord_id: interaction.user.id,
            loa_type: interaction.options.getString('tyyppi'),
            ends_at: interaction.options.getString('paattyy'),
            substitute_user: interaction.options.getUser('tuuraaja')?.username || '',
            reason: interaction.options.getString('syy') || '',
            status: 'active',
            created_at: new Date().toISOString()
          });
          await setRole(interaction.user.id, IDS.roles.loa, 'add');
          await setRole(interaction.user.id, IDS.roles.onDuty, 'remove');
          await syncLiveShiftEmbed(false);
          await interaction.reply({ content: 'LOA kirjattu.', ephemeral: true });
        } else {
          const loa = mem.absences.find((a) => a.discord_id === interaction.user.id && a.status === 'active');
          if (loa) await updateAbsence(loa.id, { status: 'returned' });
          await setRole(interaction.user.id, IDS.roles.loa, 'remove');
          await syncLiveShiftEmbed(false);
          await interaction.reply({ content: 'Palattu vahvuuteen.', ephemeral: true });
        }
      } else if (name === 'tiketti') {
        const sub = interaction.options.getSubcommand();
        if (sub === 'paneeli') {
          await publishTicketPanel(interaction.channelId);
          await interaction.reply({ content: 'Paneeli julkaistu.', ephemeral: true });
        } else if (sub === 'ota') {
          const tk = mem.tickets.find((t) => t.channel_id === interaction.channelId);
          if (tk) tk.claimed_by = interaction.user.username;
          await interaction.reply({ content: 'Lipuke otettu kasittelyyn.', ephemeral: true });
        } else if (sub === 'siirra') {
          const tk = mem.tickets.find((t) => t.channel_id === interaction.channelId);
          if (tk) tk.routed_to = interaction.options.getString('kohde');
          await interaction.reply({ content: `Siirretty: ${interaction.options.getString('kohde')}.`, ephemeral: true });
        } else if (sub === 'sulje') {
          const tk = mem.tickets.find((t) => t.channel_id === interaction.channelId) || { ticket_number: interaction.channel.name, channel_id: interaction.channelId };
          tk.status = 'closed';
          tk.resolution = interaction.options.getString('lopputulos');
          await closeTicketChannel(tk);
          await interaction.reply({ content: 'Lipuke suljetaan 5 sekunnin kuluttua.', ephemeral: true });
        }
      } else if (name === 'hallinta') {
        const sub = interaction.options.getSubcommand();
        const staff = await getAllStaff();
        const self = staff.find((s) => s.discord_id === interaction.user.id);
        if (sub === 'oma_status') {
          await interaction.reply({
            content: `Rooli: ${self?.role || '-'} | Minuutit: ${self?.total_shift_minutes || 0} | EXP: ${self?.community_xp || 0}/${self?.staff_xp || 0}`,
            ephemeral: true
          });
        } else if (sub === 'suojattu_ping') {
          const target = interaction.options.getString('kohde');
          const key = `${target}:${interaction.channelId}`;
          const last = pingCooldowns.get(key) || 0;
          if (Date.now() - last < 30000) {
            await interaction.reply({ content: 'Cooldown aktiivinen (30s).', ephemeral: true });
            return;
          }
          pingCooldowns.set(key, Date.now());
          const mentions = await getTicketPingMentions('yleinen');
          await interaction.channel?.send(`[${interaction.options.getString('kiireellisyys')}] ${mentions.join(' ') || target}: ${interaction.options.getString('viesti')}`).catch(() => {});
          await interaction.reply({ content: 'Suojattu ping lahetetty.', ephemeral: true });
        } else if (sub === 'tarkista_jasen') {
          const targetUser = interaction.options.getUser('kayttaja');
          const acc = staff.find((s) => s.discord_id === targetUser.id);
          await interaction.reply({
            content: acc ? `${acc.username} | Yhteiso-EXP: ${acc.community_xp} | Tiimi-EXP: ${acc.staff_xp}` : 'Ei henkilokuntatilia.',
            ephemeral: true
          });
        }
      }
    } else if (interaction.isStringSelectMenu()) {
      if (interaction.customId === 'prp_ticket_topic') {
        const key = interaction.values[0];
        const cfg = TICKET_TOPICS[key] || TICKET_TOPICS.yleinen;
        const num = `TIK-${Math.floor(1000 + Math.random() * 9000)}`;
        const ch = await interaction.guild.channels.create({
          name: `tiketti-${num.toLowerCase()}`,
          permissionOverwrites: [
            { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
            { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] },
            { id: IDS.roles.staffAccess, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] }
          ]
        }).catch(() => null);
        const tk = { id: crypto.randomUUID(), ticket_number: num, topic_key: key, category: cfg.category, channel_id: ch?.id || null, opener_discord_id: interaction.user.id, status: 'open', created_at: new Date().toISOString() };
        mem.tickets.unshift(tk);
        const mentions = await getTicketPingMentions(key);
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`tk_claim_${num}`).setLabel('Ota kasittelyyn').setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`tk_move_${num}`).setLabel('Siirra').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId(`tk_info_${num}`).setLabel('Lisatiedot').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId(`tk_close_${num}`).setLabel('Sulje').setStyle(ButtonStyle.Danger)
        );
        if (ch) await ch.send({ content: `${mentions.join(' ')} <@${interaction.user.id}> - **${cfg.label}**`, components: [row] }).catch(() => {});
        await interaction.reply({ content: `Lipuke ${num} avattu.`, ephemeral: true });
      } else if (interaction.customId === 'prp_quick_status') {
        const sh = mem.shifts.find((s) => s.discord_id === interaction.user.id && !s.ended_at);
        if (sh) await updateShift(sh.id, { status: interaction.values[0] });
        await syncLiveShiftEmbed(false);
        await interaction.reply({ content: `Tila: ${interaction.values[0]}`, ephemeral: true });
      }
    } else if (interaction.isButton()) {
      const id = interaction.customId;
      if (id === 'prp_shift_refresh') {
        await syncLiveShiftEmbed(false);
        await interaction.reply({ content: 'Paivitetty.', ephemeral: true });
      } else if (id === 'prp_modal_loa') {
        const modal = new ModalBuilder().setCustomId('modal_loa_submit').setTitle('Ilmoita LOA');
        modal.addComponents(
          new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('loa_type').setLabel('Tyyppi').setStyle(TextInputStyle.Short).setRequired(true)),
          new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('loa_ends').setLabel('Paattyy').setStyle(TextInputStyle.Short).setRequired(true))
        );
        await interaction.showModal(modal);
      } else if (id === 'prp_modal_bio') {
        const modal = new ModalBuilder().setCustomId('modal_bio_submit').setTitle('Bioteksti');
        modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('bio').setLabel('Teksti').setStyle(TextInputStyle.Short).setRequired(true)));
        await interaction.showModal(modal);
      } else if (id === 'prp_modal_area') {
        const modal = new ModalBuilder().setCustomId('modal_area_submit').setTitle('Vastuualue');
        modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('area').setLabel('Vastuualue').setStyle(TextInputStyle.Short).setRequired(true)));
        await interaction.showModal(modal);
      } else if (id.startsWith('tk_claim_')) {
        const num = id.replace('tk_claim_', '');
        const tk = mem.tickets.find((t) => t.ticket_number === num);
        if (tk) tk.claimed_by = interaction.user.username;
        await interaction.reply({ content: `Lipuke ${num} otettu kasittelyyn.`, ephemeral: true });
      } else if (id.startsWith('tk_close_')) {
        const num = id.replace('tk_close_', '');
        const tk = mem.tickets.find((t) => t.ticket_number === num) || { ticket_number: num, channel_id: interaction.channelId, resolution: 'Suljettu' };
        tk.status = 'closed';
        await closeTicketChannel(tk);
        await interaction.reply({ content: `Lipuke ${num} suljetaan.`, ephemeral: true });
      } else {
        await interaction.reply({ content: 'Toiminto kuitattu.', ephemeral: true });
      }
    } else if (interaction.isModalSubmit()) {
      const staff = await getAllStaff();
      const self = staff.find((s) => s.discord_id === interaction.user.id);
      if (interaction.customId === 'modal_loa_submit') {
        await insertAbsence({ id: crypto.randomUUID(), username: interaction.user.username, discord_id: interaction.user.id, loa_type: interaction.fields.getTextInputValue('loa_type'), ends_at: interaction.fields.getTextInputValue('loa_ends'), status: 'active', created_at: new Date().toISOString() });
        await setRole(interaction.user.id, IDS.roles.loa, 'add');
        await syncLiveShiftEmbed(false);
      } else if (interaction.customId === 'modal_bio_submit' && self) {
        await updateStaffAccount(self.username, { bio_text: interaction.fields.getTextInputValue('bio') });
      } else if (interaction.customId === 'modal_area_submit' && self) {
        await updateStaffAccount(self.username, { responsibility_area: interaction.fields.getTextInputValue('area') });
      }
      await interaction.reply({ content: 'Tallennettu.', ephemeral: true });
    }
  });

  try {
    await client.login(token);
  } catch (err) {
    botState.status = 'error';
    botState.lastError = err.message || 'Kirjautuminen epaonnistui.';
    pushBotLog(botState.lastError);
  }
  return { ...botState };
}

async function stopBot() {
  if (presenceTimer) { clearInterval(presenceTimer); presenceTimer = null; }
  if (client) {
    await client.destroy().catch(() => {});
    client = null;
  }
  botState.status = 'offline';
  pushBotLog('Botti pysaytetty.');
  return { ...botState };
}

async function restartBot() {
  await stopBot();
  return startBot();
}

const botBridge = {
  startBot,
  stopBot,
  restartBot,
  syncLiveShiftEmbed,
  applyBotPresence,
  setRole,
  timeoutMember,
  kickMember,
  banMember,
  syncExpRoles,
  publishTicketPanel,
  getTicketPingMentions,
  closeTicketChannel,
  setRaidLock,
  lockChannel,
  bulkPurge,
  sendChannelNotice,
  sendRolePinDM: (discordId, username, pin) => sendManagedDM(discordId, 'role_pin', { username, pin })
};

module.exports = { botState, botBridge, startBot, stopBot, restartBot, syncLiveShiftEmbed, pushBotLog };
