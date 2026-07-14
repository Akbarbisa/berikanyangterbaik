'use strict';
/*
 * Lapisan penyimpanan (storage) yang bisa dipilih otomatis:
 *
 *   - Kalau env DATABASE_URL ada  -> pakai Postgres (Supabase).  [produksi/online]
 *   - Kalau tidak ada             -> pakai file data.json lokal. [dev di komputer]
 *
 * Semua fungsi bersifat async supaya kode server tidak peduli backend-nya apa.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATABASE_URL = process.env.DATABASE_URL;
const DATA_FILE = path.join(__dirname, 'data.json');

/* ---------- Konfigurasi (statis) ---------- */
const config = {
  businessName: process.env.BUSINESS_NAME || 'Usaha Saya',
  shifts: {
    pagi: { start: 8, end: 20 },  // 08:00 - 20:00
    malam: { start: 20, end: 8 }, // 20:00 - 08:00 (lintas hari)
  },
};

/* ---------- Util seed (dipakai kedua backend) ---------- */
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

function makeUser(name, username, password, role, shift) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    id: crypto.randomUUID(),
    name,
    username: username.toLowerCase(),
    salt,
    passHash: hashPassword(password, salt),
    role,
    shift,
    active: true,
  };
}

function seedUsers() {
  return [
    makeUser('Admin', 'admin', 'admin123', 'admin', null),
    // Staff Pagi
    makeUser('Muhammad Arifin Tanjung', 'arifin', 'arifin123', 'staff', 'pagi'),
    makeUser('Septiyantinur Tabitha', 'tabitha', 'tabitha123', 'staff', 'pagi'),
    makeUser('Ahmad Dani', 'dani', 'dani123', 'staff', 'pagi'),
    makeUser('Rio Farrona', 'rio', 'rio123', 'staff', 'pagi'),
    makeUser('Muhammad Khairil', 'khairil', 'khairil123', 'staff', 'pagi'),
    // Staff Malam
    makeUser('Derry Manuel', 'derry', 'derry123', 'staff', 'malam'),
    makeUser('Rahmansyah Pangdam', 'rahmansyah', 'rahmansyah123', 'staff', 'malam'),
    makeUser('Muhamad Febi Andika Dermawan', 'febi', 'febi123', 'staff', 'malam'),
    makeUser('Eryanto Tanjung', 'eryanto', 'eryanto123', 'staff', 'malam'),
    makeUser('Nur Rohman Choir', 'rohman', 'rohman123', 'staff', 'malam'),
  ];
}

function seedTasks() {
  return [
    { id: crypto.randomUUID(), title: 'Balas chat/pesan pelanggan', active: true },
    { id: crypto.randomUUID(), title: 'Update stok & pesanan', active: true },
    { id: crypto.randomUUID(), title: 'Posting promo produk di sosial media usaha', active: true },
  ];
}

/* ================================================================== *
 * Backend 1: File JSON (lokal)
 * ================================================================== */
function jsonBackend() {
  let db = null;

  function save() {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DATA_FILE);
  }

  return {
    async init() {
      if (fs.existsSync(DATA_FILE)) {
        db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      } else {
        db = { users: seedUsers(), tasks: seedTasks(), reports: [] };
        save();
      }
    },
    async getUserByUsername(username) {
      return db.users.find((u) => u.username === username && u.active) || null;
    },
    async getUserById(id) {
      return db.users.find((u) => u.id === id && u.active) || null;
    },
    async listStaff() {
      return db.users.filter((u) => u.role === 'staff');
    },
    async addStaff(user) { db.users.push(user); save(); },
    async usernameExists(username) {
      return db.users.some((u) => u.username === username);
    },
    async listTasks(activeOnly) {
      return activeOnly ? db.tasks.filter((t) => t.active) : db.tasks.slice();
    },
    async getTask(id) { return db.tasks.find((t) => t.id === id) || null; },
    async addTask(task) { db.tasks.push(task); save(); },
    async toggleTask(id) {
      const t = db.tasks.find((x) => x.id === id);
      if (!t) return null;
      t.active = !t.active; save(); return t.active;
    },
    async hasReportWithHash(userId, hash) {
      return db.reports.some((r) => r.userId === userId && r.contentHash === hash);
    },
    async addReport(report) { db.reports.push(report); save(); },
    async getReports({ date, userId }) {
      return db.reports.filter((r) =>
        (date == null || r.date === date) && (userId == null || r.userId === userId));
    },
  };
}

/* ================================================================== *
 * Backend 2: Postgres / Supabase (online)
 * ================================================================== */
function pgBackend() {
  const { Pool } = require('pg'); // hanya di-load kalau dipakai
  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false }, // Supabase butuh SSL
    max: 5,
  });

  const q = (text, params) => pool.query(text, params);

  const mapUser = (r) => r && ({
    id: r.id, name: r.name, username: r.username, salt: r.salt,
    passHash: r.pass_hash, role: r.role, shift: r.shift, active: r.active,
  });
  const mapReport = (r) => ({
    id: r.id, userId: r.user_id, taskId: r.task_id, slot: r.slot, date: r.date,
    hour: r.hour, content: r.content, contentHash: r.content_hash,
    serverTs: new Date(r.server_ts).toISOString(), duplicate: r.duplicate,
  });

  return {
    async init() {
      await q(`CREATE TABLE IF NOT EXISTS users (
        id uuid PRIMARY KEY, name text NOT NULL, username text UNIQUE NOT NULL,
        salt text NOT NULL, pass_hash text NOT NULL, role text NOT NULL,
        shift text, active boolean NOT NULL DEFAULT true)`);
      await q(`CREATE TABLE IF NOT EXISTS tasks (
        id uuid PRIMARY KEY, title text NOT NULL, active boolean NOT NULL DEFAULT true)`);
      await q(`CREATE TABLE IF NOT EXISTS reports (
        id uuid PRIMARY KEY, user_id uuid NOT NULL, task_id uuid,
        slot text NOT NULL, date text NOT NULL, hour int NOT NULL,
        content text NOT NULL, content_hash text NOT NULL,
        server_ts timestamptz NOT NULL, duplicate boolean NOT NULL DEFAULT false)`);
      await q(`CREATE INDEX IF NOT EXISTS idx_reports_date ON reports(date)`);
      await q(`CREATE INDEX IF NOT EXISTS idx_reports_user_hash ON reports(user_id, content_hash)`);

      const { rows } = await q('SELECT count(*)::int AS c FROM users');
      if (rows[0].c === 0) {
        for (const u of seedUsers()) {
          await q(`INSERT INTO users (id,name,username,salt,pass_hash,role,shift,active)
                   VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [u.id, u.name, u.username, u.salt, u.passHash, u.role, u.shift, u.active]);
        }
        for (const t of seedTasks()) {
          await q(`INSERT INTO tasks (id,title,active) VALUES ($1,$2,$3)`, [t.id, t.title, t.active]);
        }
      }
    },
    async getUserByUsername(username) {
      const { rows } = await q('SELECT * FROM users WHERE username=$1 AND active=true', [username]);
      return mapUser(rows[0]);
    },
    async getUserById(id) {
      const { rows } = await q('SELECT * FROM users WHERE id=$1 AND active=true', [id]);
      return mapUser(rows[0]);
    },
    async listStaff() {
      const { rows } = await q(`SELECT * FROM users WHERE role='staff' ORDER BY shift, name`);
      return rows.map(mapUser);
    },
    async addStaff(u) {
      await q(`INSERT INTO users (id,name,username,salt,pass_hash,role,shift,active)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [u.id, u.name, u.username, u.salt, u.passHash, u.role, u.shift, u.active]);
    },
    async usernameExists(username) {
      const { rows } = await q('SELECT 1 FROM users WHERE username=$1', [username]);
      return rows.length > 0;
    },
    async listTasks(activeOnly) {
      const { rows } = activeOnly
        ? await q('SELECT * FROM tasks WHERE active=true ORDER BY title')
        : await q('SELECT * FROM tasks ORDER BY title');
      return rows;
    },
    async getTask(id) {
      const { rows } = await q('SELECT * FROM tasks WHERE id=$1', [id]);
      return rows[0] || null;
    },
    async addTask(t) { await q('INSERT INTO tasks (id,title,active) VALUES ($1,$2,$3)', [t.id, t.title, t.active]); },
    async toggleTask(id) {
      const { rows } = await q('UPDATE tasks SET active = NOT active WHERE id=$1 RETURNING active', [id]);
      return rows[0] ? rows[0].active : null;
    },
    async hasReportWithHash(userId, hash) {
      const { rows } = await q('SELECT 1 FROM reports WHERE user_id=$1 AND content_hash=$2 LIMIT 1', [userId, hash]);
      return rows.length > 0;
    },
    async addReport(r) {
      await q(`INSERT INTO reports (id,user_id,task_id,slot,date,hour,content,content_hash,server_ts,duplicate)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [r.id, r.userId, r.taskId, r.slot, r.date, r.hour, r.content, r.contentHash, r.serverTs, r.duplicate]);
    },
    async getReports({ date, userId }) {
      let sql = 'SELECT * FROM reports WHERE 1=1', params = [], i = 1;
      if (date != null) { sql += ` AND date=$${i++}`; params.push(date); }
      if (userId != null) { sql += ` AND user_id=$${i++}`; params.push(userId); }
      sql += ' ORDER BY server_ts';
      const { rows } = await q(sql, params);
      return rows.map(mapReport);
    },
  };
}

/* ---------- Pemilih backend ---------- */
const impl = DATABASE_URL ? pgBackend() : jsonBackend();

module.exports = { config, makeUser, hashPassword, ...impl,
  backendName: DATABASE_URL ? 'Supabase/Postgres' : 'file lokal (data.json)' };
