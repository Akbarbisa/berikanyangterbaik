# Cara Deploy Online (GitHub + Render + Supabase)

Hasil akhir: aplikasi bisa dibuka dari HP/komputer mana pun lewat sebuah link,
dan datanya permanen. **Semua gratis.**

Urutan: **1) Supabase (database)** → **2) GitHub (kode)** → **3) Render (server)**.

---

## 1. Supabase — bikin database

1. Buka https://supabase.com → **Sign up** (bisa pakai akun GitHub).
2. **New project**. Isi nama (mis. `staff-ops`), buat **Database Password** (catat!),
   pilih region **Southeast Asia (Singapore)** biar dekat & cepat.
3. Tunggu project selesai dibuat (~1 menit).
4. Klik tombol **Connect** di atas → tab **Connection string** → pilih **URI**.
   - Pilih mode **Session** (host-nya mengandung `pooler.supabase.com`).
   - Copy string-nya, bentuknya seperti:
     ```
     postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres
     ```
   - Ganti `[YOUR-PASSWORD]` dengan Database Password dari langkah 2.
   - **Simpan string ini** — nanti dipakai di Render sebagai `DATABASE_URL`.

> Tabel akan dibuat OTOMATIS oleh aplikasi saat pertama jalan. Tidak perlu jalankan
> SQL manual (tapi `supabase-schema.sql` tersedia kalau mau lihat/atur sendiri).

---

## 2. GitHub — upload kode

Dari dalam folder `staff-ops`:

```bash
git init
git add .
git commit -m "Staff-Ops awal"
```

Buat repo baru kosong di GitHub (mis. `staff-ops`), lalu:

```bash
git branch -M main
git remote add origin https://github.com/USERNAME/staff-ops.git
git push -u origin main
```

> `.gitignore` sudah menyetel agar `data.json`, `node_modules`, dan `.env`
> TIDAK ikut ke-upload. Aman.

---

## 3. Render — jalankan server

1. Buka https://render.com → **Sign up** (login pakai GitHub paling gampang).
2. **New +** → **Web Service** → pilih repo `staff-ops` tadi → **Connect**.
3. Isi pengaturan:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
4. Buka bagian **Environment** → **Add Environment Variable**, tambahkan:

   | Key | Value |
   |-----|-------|
   | `DATABASE_URL` | (connection string dari Supabase langkah 1) |
   | `TZ` | `Asia/Jakarta` |
   | `BUSINESS_NAME` | Nama usaha kamu (opsional) |

   > `TZ=Asia/Jakarta` **penting** — biar jam laporan sesuai WIB, bukan UTC.

5. Klik **Create Web Service**. Tunggu build selesai (~2-3 menit).
6. Render kasih link seperti `https://staff-ops-xxxx.onrender.com` → itu link
   yang dibagikan ke staff. Login admin: `admin` / `admin123`.

---

## Catatan penting

- **Ganti password default** (`admin123` dll) sebelum dipakai serius. Untuk
  sekarang ganti lewat: tab Staff (untuk staff baru) — fitur ganti password
  mandiri bisa ditambah nanti.
- **Render Free tier "tidur"** kalau tidak diakses ~15 menit; request pertama
  setelah tidur agak lambat (~30 detik) lalu normal lagi. Datanya **tidak hilang**
  (tersimpan di Supabase).
- **Update kode nanti:** cukup `git push` lagi — Render otomatis re-deploy.
- Kalau mau balik ke mode lokal (tanpa online), jalankan tanpa `DATABASE_URL`:
  `node server.js` → otomatis pakai `data.json`.
