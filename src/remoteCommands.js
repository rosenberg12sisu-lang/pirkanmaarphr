const crypto = require('crypto');
const {
  mem,
  supabase,
  auditLog,
  getAllStaff,
  findStaffByUsername,
  updateStaffAccount,
  adjustExp,
  generatePin6,
  makePinRecord,
  saveBotConfig,
  recordCheckReminder
} = require('./db');
const { IDS, TICKET_TOPICS, OFFICIAL_MESSAGES_300, CHECK_RULES_60 } = require('./config');

const REMOTE_COMMANDS = [
  // Ryhmä 1: Vuorot, Päivystys & Aikakapseli (1–10)
  { name: '/etavuoro-aloita', group: 'Vuorot', minRank: 1, requiresConfirm: false, desc: 'Aloittaa vuoron ja synkronoi vuororoolin.' },
  { name: '/etavuoro-tauko', group: 'Vuorot', minRank: 1, requiresConfirm: false, desc: 'Asettaa vuoron tauolle nollaamatta kestoa.' },
  { name: '/etavuoro-paluu', group: 'Vuorot', minRank: 1, requiresConfirm: false, desc: 'Palauttaa vuoron tauolta aktiiviseksi.' },
  { name: '/etavuoro-erikois', group: 'Vuorot', minRank: 1, requiresConfirm: false, desc: 'Siirtää vuoron erikoistehtävään.' },
  { name: '/etavuoro-lopeta', group: 'Vuorot', minRank: 1, requiresConfirm: false, desc: 'Päättää vuoron ja laskee minuutit.' },
  { name: '/etavuoro-maaraa', group: 'Vuorot', minRank: 5, requiresConfirm: false, desc: 'Määrää vuoron LOA-tarkistuksella.' },
  { name: '/etavuoro-tuuraaja', group: 'Vuorot', minRank: 1, requiresConfirm: false, desc: 'Asettaa tuuraajan vuorolle.' },
  { name: '/etavuoro-embed-paivita', group: 'Vuorot', minRank: 1, requiresConfirm: false, desc: 'Pakottaa Live-Embedin päivityksen.' },
  { name: '/aikakapseli-luo', group: 'Vuorot', minRank: 1, requiresConfirm: false, desc: 'Kokoaa vuoronvaihto-aikakapselin.' },
  { name: '/aikakapseli-kuittaa', group: 'Vuorot', minRank: 1, requiresConfirm: false, desc: 'Kuittaa aikakapselin vastaanotetuksi.' },

  // Ryhmä 2: LOA, Kalenteri & Aikataulut (11–20)
  { name: '/loa-ilmoita', group: 'LOA & Kalenteri', minRank: 1, requiresConfirm: false, desc: 'Luo LOA-jakson ja kytkee LOA-roolin.' },
  { name: '/loa-paluu', group: 'LOA & Kalenteri', minRank: 1, requiresConfirm: false, desc: 'Päättää LOA-jakson etuajassa.' },
  { name: '/loa-jatka', group: 'LOA & Kalenteri', minRank: 1, requiresConfirm: false, desc: 'Pidentää aktiivista LOA-jaksoa.' },
  { name: '/loa-hyvaksy', group: 'LOA & Kalenteri', minRank: 5, requiresConfirm: false, desc: 'Hyväksyy LOA-ilmoituksen.' },
  { name: '/loa-rooli-sync', group: 'LOA & Kalenteri', minRank: 4, requiresConfirm: false, desc: 'Synkronoi LOA-roolit Discordissa.' },
  { name: '/kalenteri-lisaa', group: 'LOA & Kalenteri', minRank: 2, requiresConfirm: false, desc: 'Lisää kalenterimerkinnän LOA-tarkistuksella.' },
  { name: '/kalenteri-poista', group: 'LOA & Kalenteri', minRank: 4, requiresConfirm: false, desc: 'Poistaa kalenterimerkinnän.' },
  { name: '/kalenteri-peittoanalyysi', group: 'LOA & Kalenteri', minRank: 3, requiresConfirm: false, desc: 'Laskee vuoropeiton seuraavalle 24 h:lle.' },
  { name: '/aikataulu-aseta', group: 'LOA & Kalenteri', minRank: 1, requiresConfirm: false, desc: 'Tallentaa omat tavoitettavuusajat.' },
  { name: '/aikataulu-hiljainen-tila', group: 'LOA & Kalenteri', minRank: 1, requiresConfirm: false, desc: 'Kytkee häiriöttömän tilan päälle/pois.' },

  // Ryhmä 3: Lipukkeet, Hakemukset & Perehdytys (21–30)
  { name: '/tiketti-paneeli-julkaise', group: 'Lipukkeet', minRank: 5, requiresConfirm: false, desc: 'Julkaisee 7-aiheisen tikettipaneelin.' },
  { name: '/tiketti-ota', group: 'Lipukkeet', minRank: 1, requiresConfirm: false, desc: 'Varaa lipukkeen käsittelijälle.' },
  { name: '/tiketti-siirra', group: 'Lipukkeet', minRank: 1, requiresConfirm: false, desc: 'Siirtää lipukkeen toimistoon tai tiimille.' },
  { name: '/tiketti-lisatiedot', group: 'Lipukkeet', minRank: 1, requiresConfirm: false, desc: 'Pyytää lisätietoja lipukkeeseen.' },
  { name: '/tiketti-sulje', group: 'Lipukkeet', minRank: 1, requiresConfirm: true, desc: 'Sulkee ja arkistoi lipukkeen.' },
  { name: '/tiketti-pingaa-vuorossa', group: 'Lipukkeet', minRank: 1, requiresConfirm: false, desc: 'Pingaa vain aikataulu-/LOA-kelpoiset.' },
  { name: '/tiketti-sla-tarkista', group: 'Lipukkeet', minRank: 3, requiresConfirm: false, desc: 'Tarkistaa avoimet lipukkeet SLA:n mukaan.' },
  { name: '/hakemus-hyvaksy', group: 'Lipukkeet', minRank: 5, requiresConfirm: false, desc: 'Hyväksyy hakemuksen ja avaa perehdytyksen.' },
  { name: '/hakemus-hylkaa', group: 'Lipukkeet', minRank: 5, requiresConfirm: false, desc: 'Hylkää hakemuksen ja lähettää YV-palautteen.' },
  { name: '/perehdytys-etene', group: 'Lipukkeet', minRank: 5, requiresConfirm: false, desc: 'Siirtää tulokkaan seuraavaan vaiheeseen.' },

  // Ryhmä 4: Henkilökunnan tarkastukset & kurinpito (31–40)
  { name: '/tarkastus-kirjaa-1', group: 'Tarkastukset', minRank: 3, requiresConfirm: false, desc: 'Kirjaa tarkastushuomion (taso 1).' },
  { name: '/tarkastus-kirjaa-2', group: 'Tarkastukset', minRank: 3, requiresConfirm: false, desc: 'Kirjaa tarkastushuomion (taso 2).' },
  { name: '/tarkastus-tauko-1h', group: 'Tarkastukset', minRank: 3, requiresConfirm: false, desc: 'Asettaa 1 h Discord-aikalisän.' },
  { name: '/tarkastus-poisto-palvelimelta', group: 'Tarkastukset', minRank: 4, requiresConfirm: true, desc: 'Poistaa jäsenen Discordista varmistuksella.' },
  { name: '/tarkastus-esto-2pv', group: 'Tarkastukset', minRank: 4, requiresConfirm: true, desc: 'Asettaa 2 pv eston varmistuksella.' },
  { name: '/tarkastus-kriittinen-nollaus', group: 'Tarkastukset', minRank: 7, requiresConfirm: true, desc: 'Nollaa EXP:n ja asettaa pysyvän eston.' },
  { name: '/tarkastus-nollaa-merkinnat', group: 'Tarkastukset', minRank: 5, requiresConfirm: true, desc: 'Nollaa merkinnät audit-lokilla.' },
  { name: '/tarkastussaanto-laheta', group: 'Tarkastukset', minRank: 2, requiresConfirm: false, desc: 'Lähettää yhden 60 tarkastussäännöstä.' },
  { name: '/tarkastus-60-ajastettu', group: 'Tarkastukset', minRank: 4, requiresConfirm: false, desc: 'Ajaa 60 tarkastussäännön läpikäynnin.' },
  { name: '/jasenkortti-lukitse', group: 'Tarkastukset', minRank: 3, requiresConfirm: false, desc: 'Lukitsee jäsenkortin rinnakkaismuokkaukselta.' },

  // Ryhmä 5: EXP & Roolisynkronointi (41–50)
  { name: '/exp-yhteiso-lisaa', group: 'EXP & Roolit', minRank: 7, requiresConfirm: false, desc: 'Lisää yhteisö-EXP:tä (max 1 000 000).' },
  { name: '/exp-yhteiso-vahenna', group: 'EXP & Roolit', minRank: 7, requiresConfirm: false, desc: 'Vähentää yhteisö-EXP:tä (min 0).' },
  { name: '/exp-tiimi-lisaa', group: 'EXP & Roolit', minRank: 7, requiresConfirm: false, desc: 'Lisää tiimi-EXP:tä (tasot 1–30).' },
  { name: '/exp-tiimi-vahenna', group: 'EXP & Roolit', minRank: 7, requiresConfirm: false, desc: 'Vähentää tiimi-EXP:tä (min 0).' },
  { name: '/exp-nollaa', group: 'EXP & Roolit', minRank: 7, requiresConfirm: true, desc: 'Nollaa valitun EXP-polun.' },
  { name: '/exp-jarrujakso', group: 'EXP & Roolit', minRank: 5, requiresConfirm: false, desc: 'Asettaa määräaikaisen EXP-jarrun.' },
  { name: '/exp-tasoroolit-sync', group: 'EXP & Roolit', minRank: 5, requiresConfirm: false, desc: 'Synkronoi EXP-tasoroolit Discordissa.' },
  { name: '/rooli-myonna', group: 'EXP & Roolit', minRank: 5, requiresConfirm: false, desc: 'Lisää roolin jäsenelle etänä.' },
  { name: '/rooli-poista', group: 'EXP & Roolit', minRank: 5, requiresConfirm: false, desc: 'Poistaa roolin jäseneltä etänä.' },
  { name: '/hallintorooli-hallitse', group: 'EXP & Roolit', minRank: 7, requiresConfirm: true, desc: 'Myöntää/poistaa Hallinto-roolin (vain Omistaja).' },

  // Ryhmä 6: Turvallisuus, Raid & Suojattu Ping (51–60)
  { name: '/raid-lukitus-paalle', group: 'Turvallisuus', minRank: 4, requiresConfirm: true, desc: 'Aktivoi Panic & Raid Lock -tilan.' },
  { name: '/raid-lukitus-pois', group: 'Turvallisuus', minRank: 4, requiresConfirm: true, desc: 'Purkaa raid-lukituksen.' },
  { name: '/raid-kanava-lukitse', group: 'Turvallisuus', minRank: 4, requiresConfirm: false, desc: 'Lukitsee valitun kanavan.' },
  { name: '/raid-kanava-avaa', group: 'Turvallisuus', minRank: 4, requiresConfirm: false, desc: 'Avaa lukitun kanavan.' },
  { name: '/raid-viestisiivous', group: 'Turvallisuus', minRank: 4, requiresConfirm: true, desc: 'Poistaa 1–100 viestiä varmistuksella.' },
  { name: '/raid-valkoinen-lista', group: 'Turvallisuus', minRank: 5, requiresConfirm: false, desc: 'Päivittää raid-poikkeuslistan.' },
  { name: '/ping-suojattu', group: 'Turvallisuus', minRank: 1, requiresConfirm: false, desc: 'Lähettää LOA-/cooldown-suojatun pingin.' },
  { name: '/ping-kriisi', group: 'Turvallisuus', minRank: 4, requiresConfirm: false, desc: 'Hälyttää War Room -vastuuhenkilöt.' },
  { name: '/turva-merkinta-lisaa', group: 'Turvallisuus', minRank: 3, requiresConfirm: false, desc: 'Lisää turvallisuusmerkinnän audit-lokiin.' },
  { name: '/turva-poikkeus-paivita', group: 'Turvallisuus', minRank: 4, requiresConfirm: false, desc: 'Päivittää poikkeusmerkinnän audit-lokiin.' },

  // Ryhmä 7: Toimistot, Kokoukset, Media & Live Stream (61–70)
  { name: '/toimisto-muistiinpano', group: 'Toimistot & Media', minRank: 1, requiresConfirm: false, desc: 'Tallentaa muistiinpanon tai siirtää tehtäväksi.' },
  { name: '/kokous-avaa', group: 'Toimistot & Media', minRank: 3, requiresConfirm: false, desc: 'Avaa kokousalustan A tai B.' },
  { name: '/kokous-paatos-tehtavaksi', group: 'Toimistot & Media', minRank: 3, requiresConfirm: false, desc: 'Muuntaa päätöksen tiimitehtäväksi.' },
  { name: '/kriisitila-ilmoitus', group: 'Toimistot & Media', minRank: 4, requiresConfirm: false, desc: 'Julkaisee War Room -linjauksen.' },
  { name: '/tiedote-kuittauspyynto', group: 'Toimistot & Media', minRank: 4, requiresConfirm: false, desc: 'Lähettää kuittauspyynnön tiedotteelle.' },
  { name: '/media-kortti-luo', group: 'Toimistot & Media', minRank: 2, requiresConfirm: false, desc: 'Luo Media-tuotantokortin.' },
  { name: '/media-hyvaksy', group: 'Toimistot & Media', minRank: 4, requiresConfirm: false, desc: 'Hyväksyy tai palauttaa Media-kortin.' },
  { name: '/media-julkaise', group: 'Toimistot & Media', minRank: 2, requiresConfirm: false, desc: 'Julkaisee Media-tiedotteen Discordiin.' },
  { name: '/stream-aloita', group: 'Toimistot & Media', minRank: 2, requiresConfirm: false, desc: 'Käynnistää tai lopettaa Live Streamin.' },
  { name: '/stream-aikaleima', group: 'Toimistot & Media', minRank: 1, requiresConfirm: false, desc: 'Lisää aikaleimatun merkinnän.' },

  // Ryhmä 8: Tiimin tilanne & automaatiot (71–80)
  { name: '/tilanne-ilmoitus', group: 'Tilanne & Automaatio', minRank: 1, requiresConfirm: false, desc: 'Kirjaa tilannepäivityksen.' },
  { name: '/tilanne-sulje', group: 'Tilanne & Automaatio', minRank: 1, requiresConfirm: false, desc: 'Sulkee tilannepäivityksen.' },
  { name: '/tiimi-tila', group: 'Tilanne & Automaatio', minRank: 1, requiresConfirm: false, desc: 'Päivittää henkilökunnan tilan.' },
  { name: '/jasen-tarkista', group: 'Tilanne & Automaatio', minRank: 1, requiresConfirm: false, desc: 'Hakee jäsenen EXP- ja tilatiedot.' },
  { name: '/resurssi-merkinta', group: 'Tilanne & Automaatio', minRank: 1, requiresConfirm: false, desc: 'Päivittää resurssimerkinnän.' },
  { name: '/kanava-arkisto-avaa', group: 'Tilanne & Automaatio', minRank: 2, requiresConfirm: false, desc: 'Avaa arkistomerkinnän.' },
  { name: '/raportti-koonti', group: 'Tilanne & Automaatio', minRank: 1, requiresConfirm: false, desc: 'Koostaa tiimiraportin.' },
  { name: '/automaatio-merkinta', group: 'Tilanne & Automaatio', minRank: 4, requiresConfirm: false, desc: 'Kirjaa automaatiomerkinnän.' },
  { name: '/yhteys-testaa', group: 'Tilanne & Automaatio', minRank: 6, requiresConfirm: false, desc: 'Testaa botin ja tietokannan yhteyden.' },
  { name: '/yhteys-synkronoi', group: 'Tilanne & Automaatio', minRank: 6, requiresConfirm: false, desc: 'Synkronoi jäsen- ja tilatiedot.' },

  // Ryhmä 9: Botti, Viestipankit, Tilit & Audit (81–90)
  { name: '/botti-kaynnista', group: 'Botti & Audit', minRank: 5, requiresConfirm: false, desc: 'Käynnistää Discord-botin.' },
  { name: '/botti-uudelleenkaynnista', group: 'Botti & Audit', minRank: 5, requiresConfirm: false, desc: 'Käynnistää Discord-botin uudelleen.' },
  { name: '/botti-pysayta', group: 'Botti & Audit', minRank: 5, requiresConfirm: true, desc: 'Sammuttaa Discord-botin.' },
  { name: '/botti-status-teksti', group: 'Botti & Audit', minRank: 5, requiresConfirm: false, desc: 'Päivittää botin presencen.' },
  { name: '/kanava-laheta-tiedote', group: 'Botti & Audit', minRank: 4, requiresConfirm: false, desc: 'Lähettää tiedotteen valittuun kanavaan.' },
  { name: '/virallinen-viesti-300', group: 'Botti & Audit', minRank: 2, requiresConfirm: false, desc: 'Lähettää viestin 300 pankista.' },
  { name: '/tervetuloviesti-kytkin', group: 'Botti & Audit', minRank: 5, requiresConfirm: false, desc: 'Kytkee tervetuloviestin (1–300).' },
  { name: '/yv-laheta-pin', group: 'Botti & Audit', minRank: 5, requiresConfirm: false, desc: 'Arpoo 6-num. PIN-koodin ja lähettää YV:llä.' },
  { name: '/tili-jaa-tai-poista', group: 'Botti & Audit', minRank: 5, requiresConfirm: true, desc: 'Jäädyttää/aktivoi/poistaa tilin (ei Sami).' },
  { name: '/audit-vienti-json', group: 'Botti & Audit', minRank: 6, requiresConfirm: false, desc: 'Vie audit- ja tiimidatan JSON-muotoon.' }
];

async function executeRemoteCommand(commandName, params = {}, actor, botBridge) {
  const cmd = REMOTE_COMMANDS.find((c) => c.name === commandName);
  if (!cmd) {
    return { status: 404, body: { error: 'Tuntematon etäkomento.' } };
  }
  if (actor.rank_level < cmd.minRank) {
    await auditLog(actor.username, 'remote_command_denied', commandName, { rank: actor.rank_level, minRank: cmd.minRank });
    return { status: 403, body: { error: `Ei riittävää roolitasoa (vaaditaan taso ${cmd.minRank}).` } };
  }
  if (cmd.requiresConfirm && !params.confirmed) {
    return {
      status: 200,
      body: {
        needsConfirmation: true,
        command: cmd.name,
        warning: `Vahvista komento ${cmd.name}: ${cmd.desc}`
      }
    };
  }

  let result = { ok: true, command: cmd.name };

  if (commandName === '/etavuoro-aloita') {
    const targetName = params.username || actor.username;
    const shift = {
      id: crypto.randomUUID(),
      user_id: actor.id,
      username: targetName,
      role: actor.role,
      discord_id: params.discordId || actor.discord_id,
      status: 'active',
      responsibility: params.responsibility || actor.responsibility_area || 'Päivystys',
      contact_method: params.contactMethod || 'Tiketti',
      started_at: new Date().toISOString()
    };
    mem.shifts.unshift(shift);
    if (supabase) await supabase.from('staff_shifts').insert(shift).catch(() => {});
    if (shift.discord_id && botBridge?.setRole) await botBridge.setRole(shift.discord_id, IDS.roles.onDuty, 'add');
    result.shift = shift;
  } else if (commandName === '/etavuoro-tauko') {
    const targetName = params.username || actor.username;
    const shift = mem.shifts.find((s) => s.username === targetName && !s.ended_at);
    if (shift) {
      shift.status = 'break';
      shift.break_until = new Date(Date.now() + (Number(params.estimatedMinutes) || 15) * 60000).toISOString();
    }
    result.shift = shift || null;
  } else if (commandName === '/etavuoro-paluu') {
    const targetName = params.username || actor.username;
    const shift = mem.shifts.find((s) => s.username === targetName && !s.ended_at);
    if (shift) {
      shift.status = 'active';
      shift.break_until = null;
    }
    result.shift = shift || null;
  } else if (commandName === '/etavuoro-erikois') {
    const targetName = params.username || actor.username;
    const shift = mem.shifts.find((s) => s.username === targetName && !s.ended_at);
    if (shift) {
      shift.status = 'special';
      shift.responsibility = params.reason || 'Erikoistehtävä';
    }
    result.shift = shift || null;
  } else if (commandName === '/etavuoro-lopeta') {
    const targetName = params.username || actor.username;
    const shift = mem.shifts.find((s) => s.username === targetName && !s.ended_at);
    if (shift) {
      shift.ended_at = new Date().toISOString();
      shift.status = 'ended';
      const mins = Math.max(1, Math.round((Date.now() - new Date(shift.started_at).getTime()) / 60000));
      const acc = await findStaffByUsername(targetName);
      if (acc) {
        const isNight = new Date().getHours() >= 23 || new Date().getHours() < 7;
        await updateStaffAccount(targetName, {
          total_shift_minutes: (acc.total_shift_minutes || 0) + mins,
          night_shift_minutes: (acc.night_shift_minutes || 0) + (isNight ? mins : 0)
        });
      }
      if (shift.discord_id && botBridge?.setRole) await botBridge.setRole(shift.discord_id, IDS.roles.onDuty, 'remove');
      result.minutes = mins;
    }
  } else if (commandName === '/aikakapseli-luo') {
    const capsule = {
      id: crypto.randomUUID(),
      summary: `Avoimet lipukkeet: ${mem.tickets.filter((t) => t.status === 'open').length}, Aktiiviset vuorot: ${mem.shifts.filter((s) => !s.ended_at).length}`,
      office_notes: params.officeNotes || '',
      created_by: actor.username,
      created_at: new Date().toISOString()
    };
    mem.capsules.unshift(capsule);
    if (supabase) await supabase.from('shift_capsules').insert(capsule).catch(() => {});
    result.capsule = capsule;
  } else if (commandName === '/aikakapseli-kuittaa') {
    const cap = mem.capsules.find((c) => c.id === params.capsuleId) || mem.capsules[0];
    if (cap) {
      cap.acked_by = actor.username;
      cap.acked_at = new Date().toISOString();
    }
    result.capsule = cap || null;
  } else if (commandName === '/loa-ilmoita') {
    const loa = {
      id: crypto.randomUUID(),
      user_id: actor.id,
      username: actor.username,
      discord_id: actor.discord_id,
      loa_type: params.loaType || 'Loma',
      ends_at: params.endsAt || '',
      substitute_user: params.substituteUser || '',
      reason: params.reason || '',
      status: 'active',
      created_at: new Date().toISOString()
    };
    mem.absences.unshift(loa);
    if (supabase) await supabase.from('staff_absences').insert(loa).catch(() => {});
    if (actor.discord_id && botBridge?.setRole) {
      await botBridge.setRole(actor.discord_id, IDS.roles.loa, 'add');
      await botBridge.setRole(actor.discord_id, IDS.roles.onDuty, 'remove');
    }
    result.loa = loa;
  } else if (commandName === '/loa-paluu') {
    const loa = mem.absences.find((a) => a.status === 'active' && (!params.loaId || a.id === params.loaId));
    if (loa) loa.status = 'returned';
    if (actor.discord_id && botBridge?.setRole) await botBridge.setRole(actor.discord_id, IDS.roles.loa, 'remove');
    result.loa = loa || null;
  } else if (commandName === '/kalenteri-lisaa') {
    const overlap = mem.absences.find((a) => a.status === 'active' && a.username === params.assignedUser);
    const ev = {
      id: crypto.randomUUID(),
      title: params.title || 'Tapahtuma',
      event_type: params.eventType || 'vuoro',
      room: params.room || '',
      starts_at: params.startsAt || new Date().toISOString(),
      assigned_user: params.assignedUser || actor.username,
      created_by: actor.username,
      created_at: new Date().toISOString()
    };
    mem.calendar.unshift(ev);
    if (supabase) await supabase.from('calendar_events').insert(ev).catch(() => {});
    result.event = ev;
    result.loaWarning = overlap ? `Varoitus: ${params.assignedUser} on LOA-tilassa.` : null;
  } else if (commandName === '/aikataulu-aseta') {
    await updateStaffAccount(actor.username, {
      allow_ticket_ping: params.allowPing !== false,
      schedule_json: {
        focusMode: Boolean(actor.schedule_json?.focusMode),
        blockedDays: Array.isArray(params.blockedDays) ? params.blockedDays : [],
        quietStart: params.quietStart || '',
        quietEnd: params.quietEnd || ''
      }
    });
  } else if (commandName === '/aikataulu-hiljainen-tila') {
    const sched = { ...(actor.schedule_json || {}), focusMode: Boolean(params.focusMode) };
    await updateStaffAccount(actor.username, { schedule_json: sched });
    result.focusMode = sched.focusMode;
  } else if (commandName === '/tiketti-paneeli-julkaise' && botBridge?.publishTicketPanel) {
    result.panel = await botBridge.publishTicketPanel(params.channelId || IDS.channels.tuki);
  } else if (commandName === '/tiketti-ota') {
    const tk = mem.tickets.find((t) => t.ticket_number === params.ticketNumber);
    if (tk) tk.claimed_by = actor.username;
    result.ticket = tk || null;
  } else if (commandName === '/tiketti-siirra') {
    const tk = mem.tickets.find((t) => t.ticket_number === params.ticketNumber);
    if (tk) tk.routed_to = params.target;
    result.ticket = tk || null;
  } else if (commandName === '/tiketti-sulje') {
    const tk = mem.tickets.find((t) => t.ticket_number === params.ticketNumber);
    if (tk) {
      tk.status = 'closed';
      tk.resolution = params.resolution || 'Suljettu';
      tk.closed_at = new Date().toISOString();
      if (botBridge?.closeTicketChannel) await botBridge.closeTicketChannel(tk);
    }
    result.ticket = tk || null;
  } else if (commandName === '/tarkastus-60-ajastettu') {
    const staff = await getAllStaff();
    const reminders = [];
    for (const s of staff) {
      if (s.role === 'Omistaja' || s.role === 'Hallinto' || s.rank_level >= 7) {
        reminders.push(recordCheckReminder(CHECK_RULES_60[19].code, s.username, 'Muistutus: tarkista oma aikataulu ja tila (ei automaattista rangaistusta).'));
      }
    }
    result.checkedRules = CHECK_RULES_60.length;
    result.remindersCreated = reminders.length;
  } else if (commandName.startsWith('/exp-')) {
    const pool = commandName.includes('yhteiso') ? 'community' : commandName.includes('tiimi') ? 'staff' : (params.pool || 'both');
    const isSub = commandName.includes('vahenna');
    const isZero = commandName.includes('nollaa');
    const isBrake = commandName.includes('jarrujakso');
    const delta = isZero ? 0 : (isSub ? -Math.abs(Number(params.amount) || 0) : Math.abs(Number(params.amount) || 0));
    result.exp = await adjustExp({
      username: params.username,
      discordId: params.discordId,
      pool,
      delta,
      reason: params.reason || '',
      actorRole: actor.role,
      actorRank: actor.rank_level,
      setZero: isZero,
      brakeHours: isBrake ? Number(params.hours) || 24 : 0
    });
    if (result.exp?.account?.discord_id && botBridge?.syncExpRoles) {
      await botBridge.syncExpRoles(result.exp.account);
    }
  } else if (commandName === '/rooli-myonna' && botBridge?.setRole) {
    if (params.roleId === IDS.roles.hallinto && actor.role !== 'Omistaja' && actor.role !== 'Hallinto') {
      return { status: 403, body: { error: 'Vain Omistaja voi hallita Hallinto-roolia.' } };
    }
    await botBridge.setRole(params.discordId, params.roleId, 'add');
  } else if (commandName === '/rooli-poista' && botBridge?.setRole) {
    await botBridge.setRole(params.discordId, params.roleId, 'remove');
  } else if (commandName === '/hallintorooli-hallitse' && botBridge?.setRole) {
    if (actor.role !== 'Omistaja') return { status: 403, body: { error: 'Vain Omistaja voi hallita Hallinto-roolia.' } };
    await botBridge.setRole(params.discordId, IDS.roles.hallinto, params.action === 'remove' ? 'remove' : 'add');
  } else if (commandName === '/raid-lukitus-paalle' && botBridge?.setRaidLock) {
    result.raid = await botBridge.setRaidLock(true, params.reason || 'Raid Lock');
  } else if (commandName === '/raid-lukitus-pois' && botBridge?.setRaidLock) {
    result.raid = await botBridge.setRaidLock(false, params.note || 'Purettu');
  } else if (commandName === '/raid-kanava-lukitse' && botBridge?.lockChannel) {
    await botBridge.lockChannel(params.channelId, true);
  } else if (commandName === '/raid-kanava-avaa' && botBridge?.lockChannel) {
    await botBridge.lockChannel(params.channelId, false);
  } else if (commandName === '/raid-viestisiivous' && botBridge?.bulkPurge) {
    result.deleted = await botBridge.bulkPurge(params.channelId, Math.min(100, Math.max(1, Number(params.count) || 10)));
  } else if (commandName === '/toimisto-muistiinpano') {
    if (params.promoteTo === 'task') {
      const task = { id: crypto.randomUUID(), title: params.note || 'Tehtävä', assignee: actor.username, source: 'office', status: 'open', created_by: actor.username, created_at: new Date().toISOString() };
      mem.tasks.unshift(task);
      result.task = task;
    } else if (params.promoteTo === 'capsule') {
      const cap = { id: crypto.randomUUID(), summary: params.note || '', office_notes: params.note || '', created_by: actor.username, created_at: new Date().toISOString() };
      mem.capsules.unshift(cap);
      result.capsule = cap;
    }
  } else if (commandName === '/kriisitila-ilmoitus' || commandName === '/tiedote-kuittauspyynto') {
    const notice = {
      id: crypto.randomUUID(),
      title: params.title || 'Tiedote',
      body: params.guidance || params.body || '',
      severity: commandName === '/kriisitila-ilmoitus' ? 'crisis' : (params.severity || 'info'),
      acked_users: [],
      created_by: actor.username,
      created_at: new Date().toISOString()
    };
    mem.notices.unshift(notice);
    if (supabase) await supabase.from('notices').insert(notice).catch(() => {});
    if (botBridge?.sendChannelNotice) await botBridge.sendChannelNotice(IDS.channels.ilmoitukset, notice.title, notice.body);
    result.notice = notice;
  } else if (commandName === '/media-kortti-luo') {
    const card = { id: crypto.randomUUID(), title: params.title || 'Tuotanto', stage: 'Idea', scheduled_at: params.scheduledAt || null, notes: params.notes || '', created_by: actor.username, created_at: new Date().toISOString() };
    mem.media.unshift(card);
    result.card = card;
  } else if (commandName === '/media-hyvaksy') {
    const card = mem.media.find((m) => m.id === params.mediaId);
    if (card) { card.stage = params.status || 'Hyvaksytty'; card.approved_by = actor.username; }
    result.card = card || null;
  } else if (commandName === '/media-julkaise' && botBridge?.sendChannelNotice) {
    const card = mem.media.find((m) => m.id === params.mediaId);
    await botBridge.sendChannelNotice(params.channelId || IDS.channels.sneakpeak, card?.title || 'Media', card?.notes || '');
  } else if (commandName === '/botti-kaynnista' && botBridge?.startBot) {
    result.bot = await botBridge.startBot();
  } else if (commandName === '/botti-uudelleenkaynnista' && botBridge?.restartBot) {
    result.bot = await botBridge.restartBot();
  } else if (commandName === '/botti-pysayta' && botBridge?.stopBot) {
    result.bot = await botBridge.stopBot();
  } else if (commandName === '/botti-status-teksti') {
    await saveBotConfig({ custom_presence: String(params.customPresence || '') });
    if (botBridge?.applyBotPresence) await botBridge.applyBotPresence();
  } else if (commandName === '/kanava-laheta-tiedote' && botBridge?.sendChannelNotice) {
    const ch = IDS.channels[params.channelKey] || IDS.channels.ilmoitukset;
    await botBridge.sendChannelNotice(ch, params.title || 'Tiedote', params.body || '');
  } else if (commandName === '/virallinen-viesti-300' && botBridge?.sendChannelNotice) {
    const msg = OFFICIAL_MESSAGES_300.find((m) => m.id === Number(params.messageId)) || OFFICIAL_MESSAGES_300[0];
    await botBridge.sendChannelNotice(params.targetChannelId || IDS.channels.ilmoitukset, `Viesti #${msg.id}`, msg.text);
  } else if (commandName === '/tervetuloviesti-kytkin') {
    const item = mem.settings.welcome_disabled || [];
    const id = Number(params.welcomeId);
    const nextDisabled = params.enabled ? item.filter((x) => x !== id) : Array.from(new Set([...item, id]));
    mem.settings.welcome_disabled = nextDisabled;
    result.disabledIds = nextDisabled;
  } else if (commandName === '/yv-laheta-pin') {
    const acc = await findStaffByUsername(params.username);
    if (!acc) return { status: 404, body: { error: 'Tiliä ei löytynyt.' } };
    const newPin = generatePin6();
    const rec = makePinRecord(newPin);
    await updateStaffAccount(acc.username, { ...rec, must_change_pin: true });
    const dmStatus = botBridge?.sendRolePinDM ? await botBridge.sendRolePinDM(acc.discord_id, acc.username, newPin) : 'no_bot';
    result.dmStatus = dmStatus;
  } else if (commandName === '/tili-jaa-tai-poista') {
    const action = params.action === 'revoke' ? 'revoked' : params.action === 'freeze' ? 'frozen' : 'active';
    const updated = await updateStaffAccount(params.username, {
      account_status: action,
      is_active: action === 'active'
    });
    result.account = updated ? { username: updated.username, account_status: updated.account_status } : null;
  } else if (commandName === '/audit-vienti-json') {
    result.exportData = {
      exportedAt: new Date().toISOString(),
      scope: params.scope || 'all',
      auditLogs: mem.auditLogs.slice(0, 200),
      remoteLogs: mem.remoteLogs.slice(0, 200)
    };
  }

  if (botBridge?.syncLiveShiftEmbed && (commandName.startsWith('/etavuoro') || commandName.startsWith('/loa'))) {
    await botBridge.syncLiveShiftEmbed().catch(() => {});
  }

  const logEntry = {
    command: commandName,
    actor: actor.username,
    rank_level: actor.rank_level,
    params,
    result,
    created_at: new Date().toISOString()
  };
  mem.remoteLogs.unshift(logEntry);
  if (mem.remoteLogs.length > 300) mem.remoteLogs.length = 300;
  if (supabase) await supabase.from('remote_command_logs').insert(logEntry).catch(() => {});
  await auditLog(actor.username, 'remote_command', commandName, { params });

  return { status: 200, body: { ok: true, result } };
}

module.exports = { REMOTE_COMMANDS, executeRemoteCommand };
