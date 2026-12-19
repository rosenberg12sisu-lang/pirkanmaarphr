const ROLE_RANKS = {
  Tukihenkilo: 1,
  Media: 2,
  Moderaattori: 3,
  Yllapitaja: 4,
  Johtoryhma: 5,
  Kehittaja: 6,
  Omistaja: 7,
  Hallinto: 8
};

const EXP_CAP = 1000000;

const EXP_LEVEL_THRESHOLDS = Array.from({ length: 30 }, (_, i) => {
  const level = i + 1;
  if (level === 1) return 0;
  return Math.round(Math.pow((level - 1) / 29, 3.2) * EXP_CAP);
});

function getLevelForExp(xp) {
  const clamped = Math.max(0, Math.min(EXP_CAP, Number(xp) || 0));
  let lvl = 1;
  for (let i = 0; i < EXP_LEVEL_THRESHOLDS.length; i++) {
    if (clamped >= EXP_LEVEL_THRESHOLDS[i]) lvl = i + 1;
  }
  return lvl;
}

const IDS = {
  clientId: process.env.DISCORD_CLIENT_ID || '1578113363274113105',
  guildId: process.env.DISCORD_GUILD_ID || '1457191877072654386',
  liveChannelId: process.env.DISCORD_LIVE_CHANNEL_ID || '1578097357327831110',
  logChannelId: process.env.DISCORD_LOG_CHANNEL_ID || '1580653364100993145',
  ticketLogChannelId: process.env.DISCORD_TICKET_LOG_CHANNEL_ID || '1580653342537945108',
  welcomeChannelId: process.env.DISCORD_WELCOME_CHANNEL_ID || '1578089543012323448',
  channels: {
    ilmoitukset: '1578122647194177656',
    paivitykset: '1578090090612392117',
    sneakpeak: '1578104942307315732',
    yleinen: '1578087184311779338',
    tuki: '1578093667594272958'
  },
  roles: {
    staffAccess: process.env.DISCORD_STAFF_ACCESS_ROLE_ID || '1578094877210574858',
    hallinto: process.env.DISCORD_HALLINTO_ROLE_ID || '1558474643885523004',
    owner: process.env.OWNER_DISCORD_ID || '1477014207063916594',
    dev: '1555539708040450108',
    management: '1503756365515067453',
    onDuty: process.env.DISCORD_ON_DUTY_ROLE_ID || '1582848159153913927',
    loa: process.env.DISCORD_LOA_ROLE_ID || '1582848300955209769',
    autorole: process.env.DISCORD_AUTOROLE_ID || '1578090898288414720'
  }
};

const TICKET_TOPICS = {
  yleinen: { label: '1. Yleinen tuki & kysymykset', category: 'Yleinen tuki', targetRankMin: 1, pingAllOnDuty: true },
  tekninen: { label: '2. Tekninen ongelma (Dev)', category: 'Tekninen', roleId: IDS.roles.dev, targetRankMin: 6 },
  hakemukset: { label: '3. Hakemukset & haastattelut', category: 'Hakemukset', roleId: IDS.roles.management, targetRankMin: 5 },
  lahjoitus_kauppa: { label: '4. Lahjoitukset & kauppa', category: 'Ylajohto', roleId: IDS.roles.owner, targetRankMin: 7 },
  hyvitykset: { label: '5. Hyvitykset & asiat', category: 'Hallinto', roleId: IDS.roles.management, targetRankMin: 4 },
  yhteistyo_johto: { label: '6. Yhteistyo & johtoryhma', category: 'Ylajohto', roleId: IDS.roles.management, secondaryRoleId: IDS.roles.owner, targetRankMin: 5 },
  palaute: { label: '7. Palaute & kehitysideat', category: 'Yleinen tuki', targetRankMin: 2, pingAllOnDuty: true }
};

function getHolidayStatus() {
  const now = new Date();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const h = now.getHours();
  if (m === 12 && d >= 23 && d <= 26) return { label: 'Joulurauha' };
  if ((m === 12 && d === 31) || (m === 1 && d === 1)) return { label: 'Uudenvuoden valvonta' };
  if (m === 12 && d === 6) return { label: 'Itsenaisyyspaiva' };
  if (m === 5 && d === 1) return { label: 'Vappuvalvonta' };
  if (m === 6 && d >= 19 && d <= 25) return { label: 'Juhannusvalvonta' };
  if (h >= 23 || h < 7) return { label: 'Yovalvonta (23-07)' };
  return { label: 'Normaali paivystys' };
}

const WELCOME_MESSAGES_300 = Array.from({ length: 300 }, (_, i) => ({
  id: i + 1,
  enabled: true,
  text: `Tervetuloa {user} palvelimelle {server}! (Viesti #${i + 1} • Jasenia: {memberCount})`
}));

const OFFICIAL_MESSAGES_300 = Array.from({ length: 300 }, (_, i) => ({
  id: i + 1,
  category:
    i < 50 ? 'Yleiset tiedotteet' :
    i < 100 ? 'Henkilokuntailmoitukset' :
    i < 150 ? 'Tukilipukkeet' :
    i < 200 ? 'Hakemukset' :
    i < 250 ? 'Turvallisuus' :
    'Vuoro & LOA',
  text: `Virallinen viestipohja #${i + 1}.`
}));

const CHECK_RULES_60 = Array.from({ length: 60 }, (_, i) => {
  const group = Math.floor(i / 10) + 1;
  const idx = (i % 10) + 1;
  return { code: `CHK-${group}.${idx}`, group, title: `Henkilokunnan tarkastussaanto ${group}.${idx}` };
});

module.exports = {
  ROLE_RANKS,
  EXP_CAP,
  EXP_LEVEL_THRESHOLDS,
  getLevelForExp,
  IDS,
  TICKET_TOPICS,
  getHolidayStatus,
  WELCOME_MESSAGES_300,
  OFFICIAL_MESSAGES_300,
  CHECK_RULES_60
};
