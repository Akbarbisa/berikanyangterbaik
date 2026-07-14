'use strict';
/*
 * Staff-Ops — sistem manajemen & laporan kinerja staff (generik, untuk UMKM).
 *
 * Penyimpanan diatur di store.js:
 *   - lokal  : file data.json (cukup `node server.js`)
 *   - online : Supabase/Postgres (set env DATABASE_URL)
 *
 * Konsep anti-akal-akalan:
 *  - Waktu laporan diambil dari JAM SERVER, bukan input staff.
 *  - Laporan menempel ke "slot jam" saat ini -> tidak bisa diisi mundur.
 *  - Isi laporan di-hash -> kiriman yang sama persis ditandai "duplikat".
 *
 * CATATAN ZONA WAKTU: jam server dipakai apa adanya. Saat deploy (server UTC),
 * set env TZ=Asia/Jakarta supaya jam sesuai WIB.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = process.env.PORT || 3000;

/* ---------- Util waktu / slot ---------- */
function pad(n) { return String(n).padStart(2, '0'); }
function dateKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function slotKey(d) { return `${dateKey(d)} ${pad(d.getHours())}`; }

// Daftar jam (0-23) yang termasuk sebuah shift.
function shiftHours(shift) {
  const s = store.config.shifts[shift];
  if (!s) return [];
  const hours = [];
  let h = s.start;
  for (let i = 0; i < 24; i++) {
    if (h === s.end) break;
    hours.push(h);
    h = (h + 1) % 24;
  }
  return hours;
}

/* ---------- Sesi (token di memori) ---------- */
const sessions = new Map(); // token -> userId
function newSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, userId);
  return token;
}
async function userFromReq(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/(?:^|;\s*)sid=([a-f0-9]+)/);
  if (!m) return null;
  const userId = sessions.get(m[1]);
  if (!userId) return null;
  return store.getUserById(userId);
}

/* ---------- Helper HTTP ---------- */
function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(data);
}
function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); } });
  });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
function serveStatic(req, res) {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(PUBLIC_DIR, path.normalize(urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) return send(res, 403, { error: 'forbidden' });
  fs.readFile(filePath, (err, buf) => {
    if (err) return send(res, 404, { error: 'not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(buf);
  });
}

/* ---------- Logika laporan (inti anti-akal-akalan) ---------- */
async function submitReport(user, taskId, content) {
  const now = new Date();
  const task = await store.getTask(taskId);
  if (!task || !task.active) return { error: 'Tugas tidak ditemukan atau nonaktif.' };
  if (!content || !content.trim()) return { error: 'Isi laporan tidak boleh kosong.' };

  const trimmed = content.trim();
  const contentHash = crypto.createHash('sha256').update(trimmed.toLowerCase()).digest('hex');
  const duplicate = await store.hasReportWithHash(user.id, contentHash);

  const report = {
    id: crypto.randomUUID(),
    userId: user.id,
    taskId,
    slot: slotKey(now),
    date: dateKey(now),
    hour: now.getHours(),
    content: trimmed,
    contentHash,
    serverTs: now.toISOString(),
    duplicate,
  };
  await store.addReport(report);
  return { report };
}

async function staffToday(user, dateStr) {
  const hours = shiftHours(user.shift);
  const now = new Date();
  const nowHour = now.getHours();
  const isToday = dateStr === dateKey(now);
  const reports = await store.getReports({ date: dateStr, userId: user.id });

  const slots = hours.map((h) => {
    const reps = reports.filter((r) => r.hour === h);
    let status;
    if (reps.length > 0) status = reps.some((r) => !r.duplicate) ? 'done' : 'duplicate';
    else if (isToday && h >= nowHour) status = 'upcoming';
    else status = 'missed';
    return { hour: h, status, count: reps.length };
  });
  return { shift: user.shift, hours, slots, currentHour: nowHour, isToday };
}

async function dashboard(dateStr) {
  const staff = (await store.listStaff()).filter((u) => u.active);
  const reports = await store.getReports({ date: dateStr });
  const now = new Date();
  const isToday = dateStr === dateKey(now);
  const nowHour = now.getHours();

  const rows = staff.map((u) => {
    const hours = shiftHours(u.shift);
    let done = 0, dup = 0, missed = 0;
    const cells = hours.map((h) => {
      const reps = reports.filter((r) => r.userId === u.id && r.hour === h);
      let status;
      if (reps.length > 0) {
        if (reps.some((r) => !r.duplicate)) { status = 'done'; done++; }
        else { status = 'duplicate'; dup++; }
      } else if (isToday && h >= nowHour) status = 'upcoming';
      else { status = 'missed'; missed++; }
      return { hour: h, status, count: reps.length };
    });
    return { id: u.id, name: u.name, shift: u.shift, cells,
      summary: { done, duplicate: dup, missed, total: hours.length } };
  });
  return { date: dateStr, rows, generatedAt: now.toISOString() };
}

async function toCsv(dateStr) {
  const [reports, staff, tasks] = await Promise.all([
    store.getReports({ date: dateStr }), store.listStaff(), store.listTasks(false),
  ]);
  const lines = ['tanggal,jam,staff,shift,tugas,duplikat,waktu_server,isi'];
  const esc = (s) => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
  for (const r of reports) {
    const u = staff.find((x) => x.id === r.userId);
    const t = tasks.find((x) => x.id === r.taskId);
    lines.push([r.date, r.hour, esc(u ? u.name : '?'), u ? u.shift : '',
      esc(t ? t.title : '?'), r.duplicate ? 'ya' : 'tidak', r.serverTs, esc(r.content)].join(','));
  }
  return lines.join('\n');
}

/* ---------- Router API ---------- */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  const me = await userFromReq(req);

  if (p === '/api/login' && method === 'POST') {
    const { username, password } = await readJsonBody(req);
    const u = await store.getUserByUsername(String(username || '').toLowerCase());
    if (!u || store.hashPassword(String(password || ''), u.salt) !== u.passHash) {
      return send(res, 401, { error: 'Username atau password salah.' });
    }
    const token = newSession(u.id);
    return send(res, 200, { name: u.name, role: u.role, shift: u.shift },
      { 'Set-Cookie': `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=86400` });
  }

  if (p === '/api/logout' && method === 'POST') {
    const m = (req.headers.cookie || '').match(/sid=([a-f0-9]+)/);
    if (m) sessions.delete(m[1]);
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' });
  }

  if (p === '/api/me' && method === 'GET') {
    if (!me) return send(res, 401, { error: 'belum login' });
    return send(res, 200, { name: me.name, role: me.role, shift: me.shift, business: store.config.businessName });
  }

  if (!me) return send(res, 401, { error: 'belum login' });

  // --- Staff ---
  if (p === '/api/tasks' && method === 'GET') {
    const tasks = await store.listTasks(true);
    return send(res, 200, { tasks: tasks.map((t) => ({ id: t.id, title: t.title })) });
  }

  if (p === '/api/report' && method === 'POST') {
    if (me.role !== 'staff') return send(res, 403, { error: 'hanya staff yang lapor' });
    const { taskId, content } = await readJsonBody(req);
    const result = await submitReport(me, taskId, content);
    if (result.error) return send(res, 400, result);
    return send(res, 200, {
      ok: true, duplicate: result.report.duplicate, slot: result.report.slot,
      message: result.report.duplicate
        ? 'Laporan tercatat, tapi DITANDAI DUPLIKAT (isi sama dengan sebelumnya).'
        : 'Laporan tercatat pada jam server ' + result.report.slot + '.',
    });
  }

  if (p === '/api/my-today' && method === 'GET') {
    if (me.role !== 'staff') return send(res, 403, { error: 'khusus staff' });
    const date = url.searchParams.get('date') || dateKey(new Date());
    return send(res, 200, await staffToday(me, date));
  }

  // --- Admin ---
  if (p.startsWith('/api/admin/')) {
    if (me.role !== 'admin') return send(res, 403, { error: 'khusus admin' });

    if (p === '/api/admin/dashboard' && method === 'GET') {
      const date = url.searchParams.get('date') || dateKey(new Date());
      return send(res, 200, await dashboard(date));
    }
    if (p === '/api/admin/export' && method === 'GET') {
      const date = url.searchParams.get('date') || dateKey(new Date());
      return send(res, 200, await toCsv(date), {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="laporan-${date}.csv"`,
      });
    }
    if (p === '/api/admin/staff' && method === 'GET') {
      const staff = await store.listStaff();
      return send(res, 200, { staff: staff.map((u) => ({
        id: u.id, name: u.name, username: u.username, shift: u.shift, active: u.active })) });
    }
    if (p === '/api/admin/staff' && method === 'POST') {
      const { name, username, password, shift } = await readJsonBody(req);
      if (!name || !username || !password) return send(res, 400, { error: 'Nama, username, password wajib.' });
      if (await store.usernameExists(String(username).toLowerCase()))
        return send(res, 400, { error: 'Username sudah dipakai.' });
      const shiftVal = shift === 'malam' ? 'malam' : 'pagi';
      await store.addStaff(store.makeUser(name, username, password, 'staff', shiftVal));
      return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/tasks' && method === 'GET') {
      return send(res, 200, { tasks: await store.listTasks(false) });
    }
    if (p === '/api/admin/tasks' && method === 'POST') {
      const { title } = await readJsonBody(req);
      if (!title || !title.trim()) return send(res, 400, { error: 'Judul tugas kosong.' });
      await store.addTask({ id: crypto.randomUUID(), title: title.trim(), active: true });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/tasks/toggle' && method === 'POST') {
      const { id } = await readJsonBody(req);
      const active = await store.toggleTask(id);
      if (active === null) return send(res, 404, { error: 'tidak ada' });
      return send(res, 200, { ok: true, active });
    }
  }

  return send(res, 404, { error: 'endpoint tidak ada' });
}

/* ---------- Start ---------- */
store.init().then(() => {
  http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) {
      handleApi(req, res, url).catch((e) => { console.error(e); send(res, 500, { error: 'kesalahan server' }); });
    } else {
      serveStatic(req, res);
    }
  }).listen(PORT, () => {
    console.log(`\n  Staff-Ops jalan di  http://localhost:${PORT}`);
    console.log(`  Penyimpanan         : ${store.backendName}\n`);
    console.log('  Login admin : admin / admin123');
    console.log('  Login staff : pakai username masing-masing (mis. arifin / arifin123)\n');
    console.log('  GANTI password default sebelum dipakai beneran!\n');
  });
}).catch((e) => {
  console.error('Gagal inisialisasi penyimpanan:', e);
  process.exit(1);
});
