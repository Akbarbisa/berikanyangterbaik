'use strict';

/* Helper fetch JSON */
async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const isJson = (res.headers.get('content-type') || '').includes('json');
  const data = isJson ? await res.json() : await res.text();
  if (!res.ok) throw new Error((data && data.error) || 'Terjadi kesalahan');
  return data;
}

function show(id) {
  for (const v of document.querySelectorAll('.view')) v.classList.add('hidden');
  document.getElementById(id).classList.remove('hidden');
}

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

let pollTimer = null;

/* ---------------- Auth ---------------- */
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = document.getElementById('loginError');
  const btn = e.target.querySelector('button');
  err.textContent = '';
  btn.disabled = true; btn.textContent = 'Memproses...';
  try {
    await api('/api/login', {
      method: 'POST',
      body: {
        username: document.getElementById('username').value,
        password: document.getElementById('password').value,
      },
    });
    await boot();
  } catch (ex) {
    err.textContent = ex.message;
  } finally {
    btn.disabled = false; btn.textContent = 'Masuk';
  }
});

async function logout() {
  clearInterval(pollTimer);
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  location.reload();
}

async function boot() {
  let me;
  try { me = await api('/api/me'); }
  catch { show('loginView'); return; }

  document.getElementById('bizName').textContent = me.business || 'Staff-Ops';
  document.getElementById('bizName2').textContent = me.business || 'Staff-Ops';

  if (me.role === 'admin') {
    document.getElementById('adminName').textContent = me.name;
    show('adminView');
    initAdmin();
  } else {
    document.getElementById('staffName').textContent = me.name;
    document.getElementById('staffShift').textContent = 'Shift ' + me.shift;
    show('staffView');
    initStaff();
  }
}

/* ---------------- Staff ---------------- */
async function initStaff() {
  const sel = document.getElementById('taskSelect');
  const { tasks } = await api('/api/tasks');
  sel.innerHTML = tasks.map((t) => `<option value="${t.id}">${escapeHtml(t.title)}</option>`).join('');
  await renderStaffSlots();
  clearInterval(pollTimer);
  pollTimer = setInterval(renderStaffSlots, 15000);
}

document.getElementById('reportForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('reportMsg');
  const btn = e.target.querySelector('button');
  msg.className = 'msg';
  btn.disabled = true;
  try {
    const r = await api('/api/report', {
      method: 'POST',
      body: {
        taskId: document.getElementById('taskSelect').value,
        content: document.getElementById('reportContent').value,
      },
    });
    msg.textContent = r.message;
    msg.className = 'msg ' + (r.duplicate ? 'warn' : 'ok');
    document.getElementById('reportContent').value = '';
    await renderStaffSlots();
  } catch (ex) {
    msg.textContent = ex.message;
    msg.className = 'msg bad';
  } finally {
    btn.disabled = false;
  }
});

async function renderStaffSlots() {
  const data = await api('/api/my-today?date=' + todayStr());
  const done = data.slots.filter((s) => s.status === 'done').length;
  const past = data.slots.filter((s) => s.status !== 'upcoming').length;
  const pct = past ? Math.round((done / past) * 100) : 0;

  const ring = document.getElementById('progressRing');
  ring.style.setProperty('--pct', pct);
  document.getElementById('progressPct').textContent = pct + '%';
  document.getElementById('progressLabel').textContent = `${done} dari ${data.slots.length} jam beres`;

  const el = document.getElementById('staffSlots');
  el.innerHTML = data.slots.map((s) => `
    <div class="slot ${s.status}">
      <div class="hr">${String(s.hour).padStart(2, '0')}<span>:00</span></div>
      <div class="cnt">${s.count > 0 ? s.count + '×' : '·'}</div>
    </div>`).join('');
}

/* ---------------- Admin ---------------- */
function initAdmin() {
  document.getElementById('dashDate').value = todayStr();
  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      document.querySelectorAll('.tabpage').forEach((p) => p.classList.add('hidden'));
      document.getElementById('tab-' + tab.dataset.tab).classList.remove('hidden');
    });
  }
  loadDashboard();
  loadStaff();
  loadTasks();
  clearInterval(pollTimer);
  pollTimer = setInterval(loadDashboard, 15000);
}

async function loadDashboard() {
  const date = document.getElementById('dashDate').value || todayStr();
  const data = await api('/api/admin/dashboard?date=' + date);
  document.getElementById('dashUpdated').textContent =
    'Diperbarui ' + new Date(data.generatedAt).toLocaleTimeString('id-ID');

  // KPI agregat
  let done = 0, dup = 0, missed = 0;
  for (const r of data.rows) { done += r.summary.done; dup += r.summary.duplicate; missed += r.summary.missed; }
  const accounted = done + dup + missed;
  const rate = accounted ? Math.round((done / accounted) * 100) : 0;
  renderKpis([
    { label: 'Laporan Valid', value: done, tone: 'good' },
    { label: 'On-time Rate', value: rate + '%', tone: rate >= 80 ? 'good' : rate >= 50 ? 'warn' : 'bad' },
    { label: 'Duplikat', value: dup, tone: 'warn' },
    { label: 'Terlewat', value: missed, tone: 'bad' },
  ]);

  // Tabel per shift
  const byShift = {};
  for (const r of data.rows) (byShift[r.shift] || (byShift[r.shift] = [])).push(r);

  const blocks = [];
  for (const shift of ['pagi', 'malam']) {
    const rows = byShift[shift] || [];
    if (!rows.length) continue;
    const hours = rows[0].cells.map((c) => c.hour);
    const head = '<th class="name">Staff</th>' +
      hours.map((h) => `<th>${String(h).padStart(2, '0')}</th>`).join('');
    const body = rows.map((r) => {
      const cells = r.cells.map((c) =>
        `<td class="cell ${c.status}" title="Jam ${c.hour}: ${c.status}${c.count ? ' (' + c.count + '×)' : ''}"></td>`
      ).join('');
      return `<tr><td class="name">
          <div class="sname">${escapeHtml(r.name)}</div>
          <div class="sumline"><b class="g">${r.summary.done}</b> valid · <b class="y">${r.summary.duplicate}</b> dup · <b class="r">${r.summary.missed}</b> lewat</div>
        </td>${cells}</tr>`;
    }).join('');
    blocks.push(`
      <div class="dash-block">
        <div class="dash-block-head"><span class="chip chip-${shift}">Shift ${shift}</span></div>
        <div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
      </div>`);
  }
  document.getElementById('dashboard').innerHTML =
    blocks.join('') || '<div class="empty">Belum ada staff/laporan untuk tanggal ini.</div>';
}

function renderKpis(items) {
  document.getElementById('kpis').innerHTML = items.map((k) => `
    <div class="kpi kpi-${k.tone}">
      <div class="kpi-val">${k.value}</div>
      <div class="kpi-label">${k.label}</div>
    </div>`).join('');
}

function exportCsv() {
  const date = document.getElementById('dashDate').value || todayStr();
  window.open('/api/admin/export?date=' + date, '_blank');
}

async function loadStaff() {
  const { staff } = await api('/api/admin/staff');
  document.getElementById('staffList').innerHTML = staff.map((s) => `
    <div class="list-row">
      <div class="avatar">${escapeHtml(initials(s.name))}</div>
      <div class="grow">
        <div>${escapeHtml(s.name)}</div>
        <div class="muted">@${escapeHtml(s.username)}</div>
      </div>
      <span class="chip chip-${s.shift}">${s.shift}</span>
      <span class="tag ${s.active ? 'on' : 'off'}">${s.active ? 'aktif' : 'nonaktif'}</span>
    </div>`).join('') || '<div class="empty">Belum ada staff.</div>';
}

document.getElementById('staffForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('staffMsg');
  msg.className = 'msg';
  try {
    await api('/api/admin/staff', {
      method: 'POST',
      body: {
        name: document.getElementById('sName').value,
        username: document.getElementById('sUser').value,
        password: document.getElementById('sPass').value,
        shift: document.getElementById('sShift').value,
      },
    });
    msg.textContent = 'Staff berhasil ditambahkan.';
    msg.className = 'msg ok';
    e.target.reset();
    loadStaff();
    loadDashboard();
  } catch (ex) {
    msg.textContent = ex.message;
    msg.className = 'msg bad';
  }
});

async function loadTasks() {
  const { tasks } = await api('/api/admin/tasks');
  document.getElementById('taskList').innerHTML = tasks.map((t) => `
    <div class="list-row">
      <span class="grow ${t.active ? '' : 'muted'}">${escapeHtml(t.title)}</span>
      <button class="ghost sm" onclick="toggleTask('${t.id}')">${t.active ? 'Nonaktifkan' : 'Aktifkan'}</button>
    </div>`).join('') || '<div class="empty">Belum ada tugas.</div>';
}

async function toggleTask(id) {
  await api('/api/admin/tasks/toggle', { method: 'POST', body: { id } });
  loadTasks();
}

document.getElementById('taskForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await api('/api/admin/tasks', { method: 'POST', body: { title: document.getElementById('tTitle').value } });
  e.target.reset();
  loadTasks();
});

/* ---------------- Util ---------------- */
function initials(name) {
  return String(name).trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

boot();
