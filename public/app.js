const SESSION_KEY = 'prp_staff_token';
let token = localStorage.getItem(SESSION_KEY) || '';
let bootstrapData = null;
let pollTimer = null;

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };
}

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function doLogin() {
  const username = document.getElementById('loginUser').value.trim();
  const pin = document.getElementById('loginPin').value.trim();
  const errEl = document.getElementById('loginErr');
  errEl.classList.add('hidden');
  errEl.textContent = '';

  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, pin })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    errEl.textContent = data.error || 'Kirjautuminen epäonnistui.';
    errEl.classList.remove('hidden');
    return;
  }

  token = data.token;
  localStorage.setItem(SESSION_KEY, token);
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('appView').classList.remove('hidden');
  await refreshAll();
  startPolling();
}

async function doLogout() {
  if (token) {
    await fetch('/api/logout', { method: 'POST', headers: authHeaders() }).catch(() => {});
  }
  token = '';
  localStorage.removeItem(SESSION_KEY);
  if (pollTimer) clearInterval(pollTimer);
  document.getElementById('appView').classList.add('hidden');
  document.getElementById('loginView').classList.remove('hidden');
}

function showTab(tabKey, btnEl) {
  document.querySelectorAll('[id^="tab-"]').forEach((el) => el.classList.add('hidden'));
  const target = document.getElementById(`tab-${tabKey}`);
  if (target) target.classList.remove('hidden');
  document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
}

async function shiftAction(action) {
  await fetch('/api/shifts/action', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ action })
  });
  await refreshAll();
}

async function createStaff() {
  const username = document.getElementById('newStaffName').value.trim();
  const role = document.getElementById('newStaffRole').value;
  const discordId = document.getElementById('newStaffDiscord').value.trim();
  const box = document.getElementById('createdPinBox');

  const res = await fetch('/api/staff/create', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ username, role, discordId })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    box.textContent = data.error || 'Tilin luonti epäonnistui.';
    return;
  }
  box.textContent = `Luotu: ${data.username} (${data.role}) • PIN: ${data.pin}`;
  await refreshAll();
}

async function botControl(cmd) {
  await fetch('/api/bot/control', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ cmd })
  });
  await refreshAll();
}

async function saveBotConfig() {
  const body = {
    token: document.getElementById('cfgToken').value,
    guildId: document.getElementById('cfgGuild').value,
    channelId: document.getElementById('cfgChannel').value,
    accessRoleId: document.getElementById('cfgAccessRole').value
  };
  await fetch('/api/bot/config', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body)
  });
  document.getElementById('cfgToken').value = '';
  await refreshAll();
}

function renderRemoteList() {
  if (!bootstrapData) return;
  const q = (document.getElementById('cmdSearch')?.value || '').toLowerCase();
  const grp = document.getElementById('cmdGroupFilter')?.value || '';
  const sel = document.getElementById('cmdSelect');
  if (!sel) return;

  const list = (bootstrapData.remoteCommands || []).filter((c) => {
    if (grp && c.group !== grp) return false;
    if (q && !c.name.toLowerCase().includes(q) && !c.desc.toLowerCase().includes(q)) return false;
    return true;
  });

  sel.innerHTML = list.map((c) => `<option value="${esc(c.name)}">${esc(c.name)} [${esc(c.group)}] — ${esc(c.desc)}</option>`).join('');
}

async function executeRemoteCommand(command, params = {}, confirmed = false) {
  const res = await fetch('/api/remote-commands/execute', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ command, params, confirmed })
  });
  const data = await res.json().catch(() => ({}));
  if (data.needsConfirmation) {
    const ok = window.confirm(data.warning || `Vahvista ${command}?`);
    if (!ok) return { cancelled: true };
    return executeRemoteCommand(command, params, true);
  }
  const out = document.getElementById('remoteOutput');
  if (out) out.textContent = JSON.stringify(data, null, 2);
  await refreshAll();
  return data;
}

async function runSelectedRemoteCommand() {
  const command = document.getElementById('cmdSelect')?.value;
  if (!command) return;
  let params = {};
  try {
    params = JSON.parse(document.getElementById('cmdParamsJson')?.value || '{}');
  } catch {
    alert('Virheellinen JSON parametreissa.');
    return;
  }
  await executeRemoteCommand(command, params, false);
}

async function addCalendarEvent() {
  const title = document.getElementById('calTitle').value.trim();
  const room = document.getElementById('calRoom').value.trim();
  const assignedUser = document.getElementById('calUser').value.trim();
  if (!title) return;
  await executeRemoteCommand('/kalenteri-lisaa', { title, room, assignedUser, eventType: 'vuoro' }, false);
  document.getElementById('calTitle').value = '';
}

async function createCapsule() {
  const officeNotes = document.getElementById('capsuleNote').value.trim();
  await executeRemoteCommand('/aikakapseli-luo', { officeNotes }, false);
  document.getElementById('capsuleNote').value = '';
}

async function ackCapsule(capsuleId) {
  await executeRemoteCommand('/aikakapseli-kuittaa', { capsuleId }, false);
}

async function ackNotice(id) {
  await fetch(`/api/notices/${encodeURIComponent(id)}/ack`, {
    method: 'POST',
    headers: authHeaders()
  });
  await refreshAll();
}

async function quickExp(cmd) {
  const username = document.getElementById('expTargetUser').value.trim();
  const amount = Number(document.getElementById('expAmount').value || 0);
  if (!username || !amount) return;
  await executeRemoteCommand(cmd, { username, amount, reason: 'Toimintakeskus' }, false);
}

async function exportAuditJson() {
  const data = await executeRemoteCommand('/audit-vienti-json', { scope: 'all' }, false);
  if (!data?.result?.exportData) return;
  const blob = new Blob([JSON.stringify(data.result.exportData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pirkanmaa-audit-${Date.now()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function renderData(d) {
  bootstrapData = d;
  document.getElementById('userBadge').textContent = `${d.user.username} (${d.user.role})`;

  document.getElementById('activeShiftsList').innerHTML = (d.shifts || []).length
    ? d.shifts.map((s) => `<div class="list-item"><div><b>${esc(s.username)}</b> <span class="badge">${esc(s.status)}</span><div class="muted">${esc(s.role)} • ${esc(s.responsibility || '')}</div></div></div>`).join('')
    : '<div class="muted">Ei aktiivisia vuoroja.</div>';

  document.getElementById('absencesList').innerHTML = (d.absences || []).length
    ? d.absences.map((a) => `<div class="list-item"><div><b>${esc(a.username)}</b> <span class="badge">${esc(a.loa_type)}</span><div class="muted">Päättyy: ${esc(a.ends_at)}</div></div></div>`).join('')
    : '<div class="muted">Ei aktiivisia LOA-jaksoja.</div>';

  document.getElementById('calendarList').innerHTML = (d.calendar || []).slice(0, 8).map((e) => `<div class="list-item"><div><b>${esc(e.title)}</b> <span class="muted">${esc(e.room || '')} • ${esc(e.assigned_user || '')}</span></div></div>`).join('') || '<div class="muted">Ei kalenterimerkintöjä.</div>';

  document.getElementById('activityList').innerHTML = (d.auditLogs || []).slice(0, 10).length
    ? d.auditLogs.slice(0, 10).map((l) => `<div class="list-item"><div><span class="badge">${esc(l.action)}</span> <b>${esc(l.actor)}</b> ${esc(l.target || '')}</div></div>`).join('')
    : '<div class="muted">Ei tapahtumia.</div>';

  document.getElementById('ticketsList').innerHTML = (d.tickets || []).length
    ? d.tickets.map((t) => `<div class="list-item"><div><b>${esc(t.ticket_number)}</b> <span class="badge">${esc(t.status)}</span> ${esc(t.category)} • Käsittelijä: ${esc(t.claimed_by || '-')}</div></div>`).join('')
    : '<div class="muted">Ei lipukkeita.</div>';

  document.getElementById('staffList').innerHTML = (d.staff || []).map((s) => `<div class="list-item"><div><b>${esc(s.username)}</b> <span class="badge">${esc(s.role)}</span> <span class="muted">Discord: ${esc(s.discord_id || '-')}</span></div></div>`).join('');

  const bot = d.bot || {};
  const cfg = bot.config || {};
  document.getElementById('botStatusText').textContent = `Tila: ${bot.status || 'offline'} | Ping: ${bot.ping || 0} ms | Jäseniä: ${bot.totalMembers || 0} (online: ${bot.onlineMembers || 0}) | Token: ${cfg.token_masked || '-'}`;
  if (document.activeElement?.id !== 'cfgGuild') document.getElementById('cfgGuild').value = cfg.discord_guild_id || '';
  if (document.activeElement?.id !== 'cfgChannel') document.getElementById('cfgChannel').value = cfg.live_channel_id || '';
  if (document.activeElement?.id !== 'cfgAccessRole') document.getElementById('cfgAccessRole').value = cfg.staff_access_role_id || '';
  document.getElementById('botLogs').innerHTML = (bot.logs || []).map((l) => `<div class="list-item"><div>${esc(l)}</div></div>`).join('') || '<div class="muted">Ei lokirivejä.</div>';

  renderRemoteList();

  document.getElementById('capsulesList').innerHTML = (d.capsules || []).map((c) => `
    <div class="list-item">
      <div><b>${esc(c.created_by)}</b>: ${esc(c.summary)} ${c.acked_by ? `<span class="badge">Kuitannut: ${esc(c.acked_by)}</span>` : ''}</div>
      ${!c.acked_by ? `<button class="sm sec" onclick="ackCapsule('${esc(c.id)}')">Kuittaa</button>` : ''}
    </div>
  `).join('') || '<div class="muted">Ei aikakapseleita.</div>';

  document.getElementById('noticesList').innerHTML = (d.notices || []).map((n) => `
    <div class="list-item">
      <div><b>${esc(n.title)}</b> — ${esc(n.body)} <span class="badge">Kuitattu: ${(n.acked_users || []).length}</span></div>
      <button class="sm sec" onclick="ackNotice('${esc(n.id)}')">Kuittaa</button>
    </div>
  `).join('');

  document.getElementById('expList').innerHTML = (d.staff || []).map((s) => `<div class="list-item"><div><b>${esc(s.username)}</b>: Yhteisö ${s.community_xp} | Tiimi ${s.staff_xp}</div></div>`).join('');
  document.getElementById('bankSummary').textContent = `Tervetuloviestejä: ${d.welcomeMessagesCount || 0} | Virallisia viestejä: ${d.officialMessagesCount || 0}`;

  const remHtml = (d.checkReminders || []).map((r) => `<div class="list-item"><div><span class="badge">${esc(r.check_code)}</span> <b>${esc(r.target_username)}</b>: ${esc(r.message)}</div></div>`).join('');
  const chkHtml = (d.checkRules || []).slice(0, 20).map((c) => `<div class="list-item"><div><b>${esc(c.code)}</b> — ${esc(c.title)}</div></div>`).join('');
  document.getElementById('checksList').innerHTML = remHtml + chkHtml;

  const audHtml = (d.auditLogs || []).slice(0, 30).map((a) => `<div class="list-item"><div><b>${esc(a.actor)}</b> ${esc(a.action)} ${esc(a.target || '')}</div></div>`).join('');
  document.getElementById('auditList').innerHTML = audHtml || '<div class="muted">Ei lokimerkintöjä.</div>';
}

async function refreshAll() {
  if (!token) return;
  const res = await fetch('/api/bootstrap', { headers: authHeaders() });
  if (res.status === 401) {
    await doLogout();
    return;
  }
  if (!res.ok) return;
  const data = await res.json();
  renderData(data);
}

function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(refreshAll, 15000);
}

window.doLogin = doLogin;
window.doLogout = doLogout;
window.shiftAction = shiftAction;
window.showTab = showTab;
window.createStaff = createStaff;
window.botControl = botControl;
window.saveBotConfig = saveBotConfig;
window.executeRemoteCommand = executeRemoteCommand;
window.addCalendarEvent = addCalendarEvent;
window.createCapsule = createCapsule;
window.ackCapsule = ackCapsule;
window.ackNotice = ackNotice;
window.quickExp = quickExp;
window.exportAuditJson = exportAuditJson;

if (token) {
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('appView').classList.remove('hidden');
  refreshAll().then(startPolling);
}
