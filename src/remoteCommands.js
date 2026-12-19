const crypto = require('crypto');
const {
  mem,
  supabase,
  auditLog,
  saveSetting,
  saveBotConfig,
  getAllStaff,
  findStaffByUsername,
  updateStaffAccount,
  insertShift,
  updateShift,
  insertAbsence,
  updateAbsence,
  adjustExp,
  generatePin6,
  makePinRecord,
  recordCheckReminder
} = require('./db');
const { IDS, OFFICIAL_MESSAGES_300, CHECK_RULES_60 } = require('./config');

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

function isOwnerOrAdminAccount(acc) {
  return Boolean(acc && (acc.role === 'Omistaja' || acc.role === 'Hallinto' || acc.rank_level >= 7));
}

async function executeRemoteCommand(commandName, params = {}, actor, botBridge) {
  const cmd = REMOTE_COMMANDS.find((c) => c.name === commandName);
  if (!cmd) return { status: 404, body: { error: 'Tuntematon etäkomento.' } };

  if (actor.rank_level < cmd.minRank) {
    await auditLog(actor.username, 'remote_command_denied', commandName, { rank: actor.rank_level, minRank: cmd.minRank });
    return { status: 403, body: { error: `Ei riittävää roolitasoa (vaaditaan taso ${cmd.minRank}).` } };
  }

  if (cmd.requiresConfirm && !params.confirmed) {
    return {
      status: 200,
      body: { needsConfirmation: true, command: cmd.name, warning: `Vahvista komento ${cmd.name}: ${cmd.desc}` }
    };
  }

  const result = { ok: true, command: cmd.name };
  const targetName = params.username || actor.username;

  if (commandName === '/etavuoro-aloita') {
    if (targetName !== actor.username && actor.rank_level < 5) {
      return { status: 403, body: { error: 'Toisen vuoron aloitus vaatii tason 5+.' } };
    }
    const targetAcc = (await findStaffByUsername(targetName)) || actor;
    const shift = await insertShift({
      id: crypto.randomUUID(),
      user_id: targetAcc.id,
      username: targetAcc.username,
      role: targetAcc.role,
      discord_id: params.discordId || targetAcc.discord_id,
      status: 'active',
      responsibility: params.responsibility || targetAcc.responsibility_area || 'Päivystys',
      contact_method: params.contactMethod || 'Tiketti',
      break_until: null,
      substitute_user: null,
      started_at: new Date().toISOString(),
      ended_at: null
    });
    if (shift.discord_id && botBridge?.setRole) await botBridge.setRole(shift.discord_id, IDS.roles.onDuty, 'add');
    result.shift = shift;
  } else if (commandName === '/etavuoro-tauko') {
    const sh = mem.shifts.find((s) => s.username === targetName && !s.ended_at);
    const mins = Math.max(1, Number(params.estimatedMinutes) || 15);
    const updated = sh ? await updateShift(sh.id, { status: 'break', break_until: new Date(Date.now() + mins * 60000).toISOString() }) : null;
    result.shift = updated;
  } else if (commandName === '/etavuoro-paluu') {
    const sh = mem.shifts.find((s) => s.username === targetName && !s.ended_at);
    const updated = sh ? await updateShift(sh.id, { status: 'active', break_until: null }) : null;
    result.shift = updated;
  } else if (commandName === '/etavuoro-erikois') {
    const sh = mem.shifts.find((s) => s.username === targetName && !s.ended_at);
    const updated = sh ? await updateShift(sh.id, { status: 'special', responsibility: params.reason || 'Erikoistehtävä' }) : null;
    result.shift = updated;
  } else if (commandName === '/etavuoro-lopeta') {
    if (targetName !== actor.username && actor.rank_level < 5) {
      return { status: 403, body: { error: 'Toisen vuoron lopetus vaatii tason 5+.' } };
    }
    const sh = mem.shifts.find((s) => s.username === targetName && !s.ended_at);
    if (sh) {
      const mins = Math.max(1, Math.round((Date.now() - new Date(sh.started_at).getTime()) / 60000));
      const isNight = new Date().getHours() >= 23 || new Date().getHours() < 7;
      await updateShift(sh.id, { ended_at: new Date().toISOString(), status: 'ended' });
      const acc = await findStaffByUsername(targetName);
      if (acc) {
        await updateStaffAccount(targetName, {
          total_shift_minutes: (acc.total_shift_minutes || 0) + mins,
          night_shift_minutes: (acc.night_shift_minutes || 0) + (isNight ? mins : 0)
        });
      }
      if (sh.discord_id && botBridge?.setRole) await botBridge.setRole(sh.discord_id, IDS.roles.onDuty, 'remove');
      result.minutes = mins;
    }
  } else if (commandName === '/etavuoro-maaraa') {
    const loaOverlap = mem.absences.find((a) => a.status === 'active' && a.username === params.targetUser);
    if (loaOverlap) {
      return { status: 409, body: { error: `Kohde ${params.targetUser} on LOA-tilassa — määrätty vuoro estetty.` } };
    }
    const ev = {
      id: crypto.randomUUID(),
      title: `Määrätty vuoro: ${params.responsibility || 'Päivystys'}`,
      event_type: 'assigned_shift',
      room: params.instructions || '',
      starts_at: params.startsAt || new Date().toISOString(),
      assigned_user: params.targetUser,
      created_by: actor.username,
      created_at: new Date().toISOString()
    };
    mem.calendar.unshift(ev);
    if (supabase) await supabase.from('calendar_events').insert(ev).catch(() => {});
    result.event = ev;
  } else if (commandName === '/etavuoro-tuuraaja') {
    const sh = mem.shifts.find((s) => s.id === params.shiftId && !s.ended_at) || mem.shifts.find((s) => !s.ended_at);
    if (sh) await updateShift(sh.id, { substitute_user: params.substituteUser || '' });
    result.shift = sh || null;
  } else if (commandName === '/etavuoro-embed-paivita' && botBridge?.syncLiveShiftEmbed) {
    result.messageId = await botBridge.syncLiveShiftEmbed(Boolean(params.forceNewMessage));
  } else if (commandName === '/aikakapseli-luo') {
    const capsule = {
      id: crypto.randomUUID(),
      summary: `Avoimet lipukkeet: ${mem.tickets.filter((t) => t.status === 'open').length}, Vuorossa: ${mem.shifts.filter((s) => !s.ended_at).length}`,
      office_notes: params.officeNotes || '',
      created_by: actor.username,
      acked_by: null,
      acked_at: null,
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
      if (supabase) await supabase.from('shift_capsules').update({ acked_by: cap.acked_by, acked_at: cap.acked_at }).eq('id', cap.id).catch(() => {});
    }
    result.capsule = cap || null;
  } else if (commandName === '/loa-ilmoita') {
    const loa = await insertAbsence({
      id: crypto.randomUUID(),
      user_id: actor.id,
      username: actor.username,
      discord_id: actor.discord_id,
      loa_type: params.loaType || 'Loma',
      ends_at: params.endsAt || '',
      substitute_user: params.substituteUser || '',
      reason: params.reason || '',
      approved_by: null,
      status: 'active',
      created_at: new Date().toISOString()
    });
    if (actor.discord_id && botBridge?.setRole) {
      await botBridge.setRole(actor.discord_id, IDS.roles.loa, 'add');
      await botBridge.setRole(actor.discord_id, IDS.roles.onDuty, 'remove');
    }
    result.loa = loa;
  } else if (commandName === '/loa-paluu') {
    const loa = mem.absences.find((a) => a.status === 'active' && (!params.loaId || a.id === params.loaId || a.username === actor.username));
    if (loa) await updateAbsence(loa.id, { status: 'returned' });
    if (actor.discord_id && botBridge?.setRole) await botBridge.setRole(actor.discord_id, IDS.roles.loa, 'remove');
    result.loa = loa || null;
  } else if (commandName === '/loa-jatka') {
    const loa = mem.absences.find((a) => a.status === 'active' && (!params.loaId || a.id === params.loaId));
    if (loa) await updateAbsence(loa.id, { ends_at: params.newEndsAt || loa.ends_at, reason: params.reason || loa.reason });
    result.loa = loa || null;
  } else if (commandName === '/loa-hyvaksy') {
    const loa = mem.absences.find((a) => a.id === params.loaId) || mem.absences.find((a) => a.status === 'active');
    if (loa) await updateAbsence(loa.id, { approved_by: `${actor.username} (${params.decision || 'Hyvaksytty'})` });
    result.loa = loa || null;
  } else if (commandName === '/loa-rooli-sync' && botBridge?.setRole) {
    const activeSet = new Set(mem.absences.filter((a) => a.status === 'active').map((a) => a.discord_id).filter(Boolean));
    for (const did of activeSet) await botBridge.setRole(did, IDS.roles.loa, 'add');
    result.syncedCount = activeSet.size;
  } else if (commandName === '/kalenteri-lisaa') {
    const onLoa = mem.absences.some((a) => a.status === 'active' && a.username === params.assignedUser);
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
    result.loaWarning = onLoa ? `Varoitus: ${params.assignedUser} on LOA-tilassa.` : null;
  } else if (commandName === '/kalenteri-poista') {
    const idx = mem.calendar.findIndex((e) => e.id === params.eventId);
    if (idx !== -1) {
      const [removed] = mem.calendar.splice(idx, 1);
      if (supabase) await supabase.from('calendar_events').delete().eq('id', removed.id).catch(() => {});
      result.removed = removed;
    }
  } else if (commandName === '/kalenteri-peittoanalyysi') {
    const hours = Math.min(72, Math.max(1, Number(params.hoursAhead) || 24));
    const activeNow = mem.shifts.filter((s) => !s.ended_at && s.status === 'active').length;
    result.coverage = Array.from({ length: hours }, (_, h) => ({
      hourOffset: h,
      activeShifts: activeNow,
      deficit: Math.max(0, 2 - activeNow)
    }));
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
    result.panelMessageId = await botBridge.publishTicketPanel(params.channelId || IDS.channels.tuki);
  } else if (commandName === '/tiketti-ota') {
    const tk = mem.tickets.find((t) => t.ticket_number === params.ticketNumber);
    if (tk) tk.claimed_by = actor.username;
    result.ticket = tk || null;
  } else if (commandName === '/tiketti-siirra') {
    const tk = mem.tickets.find((t) => t.ticket_number === params.ticketNumber);
    if (tk) tk.routed_to = params.target;
    result.ticket = tk || null;
  } else if (commandName === '/tiketti-lisatiedot') {
    const log = { ticket_number: params.ticketNumber, action: 'waiting_info', actor: actor.username, details: { note: params.note || '' }, created_at: new Date().toISOString() };
    mem.ticketLogs.unshift(log);
    result.log = log;
  } else if (commandName === '/tiketti-sulje') {
    const tk = mem.tickets.find((t) => t.ticket_number === params.ticketNumber);
    if (tk) {
      tk.status = 'closed';
      tk.resolution = params.resolution || 'Suljettu';
      tk.closed_at = new Date().toISOString();
      if (botBridge?.closeTicketChannel) await botBridge.closeTicketChannel(tk);
    }
    result.ticket = tk || null;
  } else if (commandName === '/tiketti-pingaa-vuorossa' && botBridge?.getTicketPingMentions) {
    result.mentions = await botBridge.getTicketPingMentions(params.topicKey || 'yleinen');
  } else if (commandName === '/tiketti-sla-tarkista') {
    const open = mem.tickets.filter((t) => t.status === 'open');
    result.openCount = open.length;
    result.overdue = open.filter((t) => Date.now() - new Date(t.created_at).getTime() > 3600000).map((t) => t.ticket_number);
  } else if (commandName === '/hakemus-hyvaksy' || commandName === '/hakemus-hylkaa' || commandName === '/perehdytys-etene') {
    const appRow = mem.applications.find((a) => a.id === params.appId);
    if (appRow) {
      if (commandName === '/hakemus-hyvaksy') { appRow.status = 'approved'; appRow.stage = 'Hyvaksytty'; appRow.mentor = params.mentor || ''; }
      if (commandName === '/hakemus-hylkaa') { appRow.status = 'rejected'; appRow.note = params.reason || ''; }
      if (commandName === '/perehdytys-etene') { appRow.stage = params.nextStage || 'Koejakso'; }
      appRow.updated_at = new Date().toISOString();
    }
    result.application = appRow || null;
  } else if (commandName.startsWith('/tarkastus-kirjaa-') || commandName === '/tarkastus-tauko-1h' || commandName === '/tarkastus-poisto-palvelimelta' || commandName === '/tarkastus-esto-2pv' || commandName === '/tarkastus-kriittinen-nollaus' || commandName === '/tarkastus-nollaa-merkinnat') {
    const targetAcc = await findStaffByUsername(params.username || '');
    if (targetAcc && isOwnerOrAdminAccount(targetAcc)) {
      const rem = recordCheckReminder('CHK-6.3', targetAcc.username, `Muistutus: Omistaja/Hallinto-tilille ei tehdä automaattista rangaistusta (${commandName}).`);
      result.exemptReminder = rem;
    } else if (commandName === '/tarkastus-kriittinen-nollaus') {
      await adjustExp({ username: params.username, discordId: params.discordId, pool: 'both', delta: 0, reason: params.reason || 'Kriittinen nollaus', actorRole: actor.role, actorRank: actor.rank_level, setZero: true });
      if (botBridge?.banMember) await botBridge.banMember(params.discordId, params.reason || 'Pysyva esto');
    } else if (commandName === '/tarkastus-poisto-palvelimelta' && botBridge?.kickMember) {
      await botBridge.kickMember(params.discordId, params.reason || 'Poistettu');
    } else if (commandName === '/tarkastus-tauko-1h' && botBridge?.timeoutMember) {
      await botBridge.timeoutMember(params.discordId, 3600000, params.reason || '1h tauko');
    } else if (commandName === '/tarkastus-nollaa-merkinnat') {
      result.clearedFor = params.username || params.discordId || 'all';
    } else {
      result.recorded = recordCheckReminder('CHK-3.1', params.username || params.discordId || 'unknown', params.reason || commandName);
    }
  } else if (commandName === '/tarkastussaanto-laheta' && botBridge?.sendChannelNotice) {
    const rule = CHECK_RULES_60.find((r) => r.code === params.ruleCode) || CHECK_RULES_60[0];
    await botBridge.sendChannelNotice(params.channelId || IDS.channels.ilmoitukset, rule.code, rule.title);
    result.rule = rule;
  } else if (commandName === '/tarkastus-60-ajastettu') {
    const staff = await getAllStaff();
    const reminders = staff
      .filter((s) => isOwnerOrAdminAccount(s))
      .map((s) => recordCheckReminder('CHK-2.3', s.username, 'Muistutus: tarkista oma aikataulu ja tila (ei automaattista rangaistusta).'));
    result.checkedRules = CHECK_RULES_60.length;
    result.remindersCreated = reminders.length;
  } else if (commandName === '/jasenkortti-lukitse') {
    mem.settings.locked_cards[params.targetDiscordId] = { lockedBy: actor.username, at: Date.now() };
    result.locked = true;
  } else if (commandName.startsWith('/exp-')) {
    if (commandName === '/exp-tasoroolit-sync') {
      const staff = await getAllStaff();
      for (const s of staff) {
        if (s.discord_id && botBridge?.syncExpRoles) await botBridge.syncExpRoles(s);
      }
      result.synced = staff.length;
    } else {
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
        brakeHours: isBrake ? Number(params.hours)
