-- Skema database Staff-Ops (Supabase / Postgres).
-- OPSIONAL: server.js otomatis membuat tabel ini saat pertama jalan.
-- File ini hanya sebagai referensi / kalau ingin membuat manual di SQL Editor Supabase.

CREATE TABLE IF NOT EXISTS users (
  id         uuid PRIMARY KEY,
  name       text NOT NULL,
  username   text UNIQUE NOT NULL,
  salt       text NOT NULL,
  pass_hash  text NOT NULL,
  role       text NOT NULL,          -- 'admin' | 'staff'
  shift      text,                   -- 'pagi' | 'malam' | NULL (admin)
  active     boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS tasks (
  id      uuid PRIMARY KEY,
  title   text NOT NULL,
  active  boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS reports (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL,
  task_id       uuid,
  slot          text NOT NULL,       -- "YYYY-MM-DD HH" (jam server)
  date          text NOT NULL,       -- "YYYY-MM-DD"
  hour          int  NOT NULL,       -- 0-23
  content       text NOT NULL,
  content_hash  text NOT NULL,       -- sha256 isi (untuk deteksi duplikat)
  server_ts     timestamptz NOT NULL,
  duplicate     boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_reports_date ON reports(date);
CREATE INDEX IF NOT EXISTS idx_reports_user_hash ON reports(user_id, content_hash);
