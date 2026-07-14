# Staff-Ops — Sistem Laporan Kinerja Staff

Aplikasi web ringan untuk mengatur staff & memantau laporan kerja harian mereka
secara transparan. Cocok untuk usaha kecil-menengah (toko, laundry, gudang,
agensi, customer service, dll).

Dibangun **hanya dengan modul bawaan Node.js** — tidak perlu `npm install`.

## Cara Menjalankan

1. Pastikan Node.js sudah terpasang (`node -v`).
2. Buka folder ini di terminal.
3. Jalankan:

   ```
   node server.js
   ```

4. Buka browser ke **http://localhost:3000**

### Akun demo

| Peran | Username | Password |
|-------|----------|----------|
| Admin | `admin`  | `admin123` |
| Staff pagi | `pagi1` | `staff123` |
| Staff malam | `malam1` | `staff123` |

> **Ganti password default sebelum dipakai sungguhan.** Password disimpan
> ter-hash (scrypt + salt), bukan teks polos.

## Fitur

- **Login** admin & staff (sesi berbasis cookie).
- **Laporan per jam anti-akal-akalan:**
  - Waktu diambil dari **jam server**, bukan input staff → tidak bisa dikarang.
  - Laporan otomatis menempel ke slot jam saat ini → **tidak bisa diisi mundur**
    (batch di akhir shift jadi percuma; jam yang lewat ditandai "terlewat").
  - Isi laporan di-hash → kiriman yang **sama persis ditandai "duplikat"**.
- **Manajemen shift 8-ke-8** (pagi 08:00–20:00, malam 20:00–08:00).
- **Dashboard admin real-time** (auto-refresh 15 dtk): matriks staff × jam,
  KPI (laporan valid, on-time rate, duplikat, terlewat), per shift.
- **Kelola staff & tugas** langsung dari dashboard.
- **Export CSV** laporan harian.

## Menyesuaikan untuk usaha lain (kalau mau dijual/dipakai ulang)

- **Nama usaha & shift:** edit `data.json` bagian `config` (atau hapus
  `data.json` untuk mengulang dari awal dengan data contoh).
- **Daftar tugas:** ubah lewat tab **Tugas** di dashboard admin.
- **Interval laporan:** saat ini per jam (mengikuti jam shift). Bisa diubah di
  fungsi `shiftHours` / `slotKey` pada `server.js`.

## Naik ke produksi (opsional)

`data.json` cukup untuk 1 lokasi/skala kecil. Untuk multi-perangkat & lebih
tahan lama, backend bisa dipindah ke database cloud (mis. Supabase/Postgres):
tabel `users`, `tasks`, `reports` mengikuti struktur yang sama di `server.js`.
Deploy bisa ke VPS kecil atau layanan Node (Render/Railway/Fly).

---

Tool ini **generik dan netral** — isi tugas ditentukan oleh pemilik usaha.
