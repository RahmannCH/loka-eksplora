# Audit dan Revisi v5 - Integrasi Live Supabase Dual-Tier & Least-Privilege Grants

- **Tanggal:** 31 Desember 2026 (WITA, `Asia/Makassar`)
- **Label Perubahan:** `v5` (Mode `supabase_public` dual-tier, migrasi `schema_v5_2026-12-31.sql`, seed `org_positions` jabatan saja tanpa PII, aktivasi env non-rahasia Vercel, dan verifikasi live end-to-end produksi)
- **Status Dokumen Versi Lama:** `v1`, `v2`, `v3`, dan `v4` disimpan utuh tanpa ditimpa; repositori arsip lama tidak diubah.

## 1. Masalah Arsitektur yang Ditemukan Saat Audit Pasca-v4

1. **Ketergantungan Tunggal pada `SUPABASE_SERVICE_ROLE_KEY`:** Pada v4, `getStorageMode()` hanya mengaktifkan koneksi Supabase jika `SUPABASE_SERVICE_ROLE_KEY` tersedia. Akibatnya, seluruh endpoint publik (`/api/organisasi`, `/api/proker`, `/api/kalender`, `/api/dokumen`, `/api/kas`, `/api/aspirasi`) tetap jatuh ke mode `unconfigured_preview` meskipun `SUPABASE_URL` dan `SUPABASE_ANON_KEY` sudah aman dipasang.
2. **Hak Akses `anon` pada Postgres 17.12 Belum Least-Privilege:** Pemeriksaan `information_schema.role_table_grants` pada project Supabase `bvnaslmqzcfovvshzizb` menunjukkan role `anon` memiliki hak bawaan berlebih (`TRUNCATE`, `REFERENCES`, `TRIGGER`) sekaligus belum memiliki `SELECT` eksplisit pada `org_units`, `calendar_events`, `official_documents`, `finance_public_summaries`, `inventory_items` maupun `INSERT` pada `aspirations`.
3. **Tabel `org_positions` Kosong (0 baris):** `org_units` sudah berisi 9 unit, tetapi `org_positions` belum ter-seed sehingga `org_positions_public` masih kosong.

## 2. Perbaikan v5 yang Diterapkan

### A. Migrasi SQL Aditif & Seed Tanpa PII
- [schema_v5_2026-12-31.sql](file:///C:/Users/LENOVO/OneDrive/Documents/Programming/LokaEksplora2027/supabase/schema_v5_2026-12-31.sql):
  - Mencabut hak `TRUNCATE`, `REFERENCES`, `TRIGGER`, serta seluruh akses `anon` ke tabel internal (`profiles`, `org_positions`, `programs`, `attendance_sessions`, `attendance_sessions_public`, `attendance_records`, `meeting_minutes`, `audit_logs`, `admin_revoked_tokens`).
  - Memberikan hak minimal eksplisit untuk `anon`: `SELECT` pada tabel/view publik yang dikawal RLS (`org_units`, `org_positions_public`, `programs_public`, `calendar_events`, `official_documents`, `finance_public_summaries`, `data_sync_sources`, `inventory_items`), `INSERT` saja pada `aspirations` (dikawal policy `public_insert_aspiration`), serta `EXECUTE` pada `get_aspiration_status(text)`.
- [seed_org_positions_v5_2026-12-31.sql](file:///C:/Users/LENOVO/OneDrive/Documents/Programming/LokaEksplora2027/supabase/seed_org_positions_v5_2026-12-31.sql):
  - Mengisi 4 jabatan BPH (`KETUA`, `WAKIL`, `SEKUM`, `BENDUM`) dan 11 sub-bidang di 7 departemen (`HR`, `PSDM`, `ORSE`, `SOSMA`, `KOMINFO`, `HARMONI`, `PADI`) dengan `holder_name_private = null` dan `show_person_public = false`.

### B. Dual-Tier Backend & UI (`lib/storage.mjs`, `api/*`, `js/*`)
- `getStorageMode()` kini membedakan:
  - `supabase` (penuh: `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`).
  - `supabase_public` (publik live: `SUPABASE_URL` + `SUPABASE_ANON_KEY`): seluruh bacaan publik, pengiriman `POST /api/aspirasi` (`Prefer: return=minimal`), dan cek tiket `GET /api/aspirasi?ticket=...` (`rpc/get_aspiration_status`) berjalan live ke Supabase Postgres. Seluruh mutasi `/api/admin` tetap fail-closed dengan status `503` (`admin_requires_service_role`) sampai secret env diisi pemilik di Vercel Dashboard.
  - `unconfigured_preview` dan `local_file` tetap terjaga kompatibilitas penuhnya.
- `/api/health` kini melaporkan `version: "v5"`, `public_db_connected`, dan `admin_db_connected`.
- `js/app.js` menampilkan lencana `Database Aktif` untuk `supabase` maupun `supabase_public`; `js/admin.js` menampilkan label mode yang jujur dan informatif.

## 3. Batasan yang Tetap Jujur Dilaporkan

- **Mutasi Portal `/admin` Produksi:** Memerlukan 3 variabel rahasia (`SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_SESSION_SECRET`, `ADMIN_ROLE_PASSWORDS`) yang hanya boleh dimasukkan langsung oleh pemilik di Vercel Dashboard (tidak boleh lewat chat atau git).
- **Uji Perangkat HP Fisik:** Pengujian responsif tetap baru berbasis Chromium Playwright; uji di HP Android/iOS fisik dan pratinjau tautan WhatsApp tetap menjadi langkah final pemilik.
- **Data Operasional Eksternal:** 2 spreadsheet privat lama (`1_qfAh...`, `1lBo3A...`) tetap berstatus `pending_401_unauthorized`; tautan pendaftaran OPREC 2027 dan perubahan `APP_RELEASE_MODE` ke `resmi` menunggu konfirmasi pemilik.
