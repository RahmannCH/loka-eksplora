# Backend & Full-Stack Architecture Brief v3 (2026-12-30)

**Versi:** `3.0`  
**Tanggal:** `2026-12-30`  
**Label Perubahan:** `v3.0: Penguatan Backend API Lokal, Revokasi Token jti, Same-Origin Guard, Pemisahan Rate Limit, Status 3 Spreadsheet, dan SQL v3`  
**Zona Waktu Sistem:** `Asia/Makassar` (WITA, UTC+8)  
**Skema SQL Aktif:** `supabase/schema_v3_2026-12-30.sql`  
**Status:** Terverifikasi penuh di runtime lokal (`scripts/dev-server.mjs`) dan Playwright E2E/API contract; menunggu kredensial Supabase live, Environment Variables Vercel produksi, dan pembukaan akses 2 Google Sheet privat.

*(Catatan arsip: berkas `docs/BACKEND_FULLSTACK_BRIEF_v1_2026-12-30.md`, `docs/BACKEND_FULLSTACK_BRIEF_v2_2026-12-30.md`, `supabase/schema_v1_2026-12-30.sql`, dan `supabase/schema_v2_2026-12-30.sql` dipertahankan utuh tanpa modifikasi.)*

---

## 1. Status Verifikasi 3 Sumber Spreadsheet Terpisah (2026-12-30)

Sesuai ketetapan arsitektur, tiga sumber data utama tetap **dipisahkan** dalam berkas JSON, endpoint API, metadata `SHEETS_STATUS_V3` (`lib/storage.mjs`), `sync-preview` (`api/admin.js`), dan tabel `public.data_sync_sources` (`supabase/schema_v3_2026-12-30.sql`):

| Kunci Sumber | Label | ID Spreadsheet | Status HTTP Live (2026-12-30) | Status Sinkronisasi v3 | Sumber Data Aktif Sekarang |
|---|---|---|---|---|---|
| `kalender_2027` | Kalender HIMAKOM 2027 | `1M0x-eWZWzLc1fiyfsQVz2tPiPi3q7M0admCrD_sVY7E` | **200 OK** (`text/csv`, 7.750 bytes) | `public_ok` (100% cocok) | `data/kalender-2027.json` (13 agenda publik, 5 OPREC, 3 opsi MUKER). |
| `organigram` | Organigram HIMAKOM | `1_qfAhE3zbUNXIqi3OupS7NAqPa7tfeA7LGR029AQpG4` | **401 Unauthorized** | `pending_401_unauthorized` (tertunda) | `data/organisasi-2027.json` (`jabatan_saja`, DPO, 4 BPH, 7 departemen dari arsip Drive resmi). |
| `pendataan_proker` | Pendataan Program Kerja HIMAKOM | `1lBo3AOS3E1AR8tTb-bp3YR8RJ-goAqR27GHl9hXZgTE` | **401 Unauthorized** | `pending_401_unauthorized` (tertunda) | `data/proker-2027.json` (41 program kerja terverifikasi dari rekap Drive resmi). |

*Catatan:* Kedua sheet privat (`Organigram` dan `Pendataan Proker`) tidak pernah ditarik paksa tanpa kredensial Google dan ditandai secara jujur sebagai `pending_401_unauthorized` di `/api/health`, `/api/organisasi`, `/api/proker`, `/api/admin?resource=overview`, `/api/admin?resource=kalender`, `/api/admin?resource=sync-preview`, serta tabel SQL `public.data_sync_sources`.

---

## 2. Mode Penyimpanan, Isolasi Direktori Dinamis, dan Keamanan Transport

### 2.1 Mode Penyimpanan (`getStorageMode()` di `lib/storage.mjs`)

1. `supabase`: Aktif bila `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` terisi.
2. `unconfigured_preview`: Aktif di lingkungan `VERCEL` ketika kredensial Supabase belum diisi dan `ALLOW_EPHEMERAL_STORAGE` kosong. Pengiriman aspirasi (`POST /api/aspirasi`) dan pengecekan tiket (`GET /api/aspirasi?ticket=...`) mengembalikan **`503 Service Unavailable`** secara jujur.
3. `local_file`: Aktif di pengembangan lokal. Membaca/menulis `data/.local-aspirasi-store.json`, `data/.local-audit-store.json`, dan `data/.local-revoked-tokens.json` melalui antrean tulis berurutan per file (`enqueueFileTask`).

### 2.2 Resolusi Dinamis `LOKA_LOCAL_STORE_DIR` & Kebersihan Git

- Helper `getStoreFilePath(filename)` membaca `process.env.LOKA_LOCAL_STORE_DIR` secara dinamis di setiap pemanggilan (bukan konstanta yang di-cache saat module load), sehingga skenario tes unit ESM yang mengganti `LOKA_LOCAL_STORE_DIR` per test terisolasi penuh.
- `.gitignore` mengecualikan `data/.local-aspirasi-store.json`, `data/.local-audit-store.json`, `data/.local-revoked-tokens.json`, dan `data/.local-*.json`.
- `scripts/build.mjs` mengecualikan seluruh dot-file dari `dist/`, dan `scripts/dev-server.mjs` memblokir akses HTTP ke segmen berawalan titik dengan **`403 Forbidden`**.

### 2.3 Security Headers, Cache Control, dan Same-Origin Guard

- `scripts/dev-server.mjs` menerapkan seluruh `SECURITY_HEADERS` (`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy`, `Content-Security-Policy` tanpa `'unsafe-inline'`, `X-Robots-Tag: noindex, nofollow`) baik pada berkas statis maupun seluruh respons `/api/*` (setara dengan `vercel.json`).
- Batas body JSON di `scripts/dev-server.mjs`: > 64KB mengembalikan `413 Payload Too Large`; JSON rusak mengembalikan `400 Bad Request`.
- Seluruh respons `/api/aspirasi` dan `/api/admin` menyertakan header `Cache-Control: no-store`.
- Semua endpoint mutasi (`POST`, `PATCH`, `DELETE`) di `api/aspirasi.js` dan `api/admin.js` memanggil `verifySameOrigin(req)` (`lib/auth.mjs`):
  - Jika header `Origin` tidak dikirim (misalnya klien CLI atau server-to-server non-browser), permintaan diizinkan agar pengujian kontrak API tetap berjalan.
  - Jika header `Origin` ada: nilai `'null'`, format URL invalid, atau skema selain `http:`/`https:` langsung ditolak dengan **`403`**.
  - Menormalisasi port standar `:80` (`http:`) dan `:443` (`https:`) melalui `normalizeHostWithProtocol`, serta mencocokkan **protokol + host** jika `APP_PUBLIC_URL` diisi.
  - Header `x-forwarded-host` dan `x-forwarded-proto` hanya dipercaya saat `process.env.VERCEL` aktif (di luar Vercel, pencocokan langsung memakai header `host` / `APP_PUBLIC_URL` agar header proxy palsu tidak bisa mem-bypass guard). Jika protokol atau host tidak cocok, dikembalikan **`403`**.

---

## 3. Kontrak Lengkap Endpoint API v3 (`/api/*`)

### 3.1 Endpoint Publik

| Endpoint | Method | Parameter / Body | Respons & Kode Status |
|---|---|---|---|
| `/api/health` | `GET` | - | `200`: `{ ok: true, service: 'loka-eksplora-2027-api', version: 'v3', timezone: 'Asia/Makassar', today_wita, storage_mode, release_mode, sheets_status }`. `405` untuk non-GET. |
| `/api/organisasi` | `GET` | - | `200`: `{ ok: true, mode_publik: 'jabatan_saja', sync_status: 'pending_401_unauthorized', ...data }`. `405` untuk non-GET. |
| `/api/proker` | `GET` | `?unit=`, `?status=`, `?q=` | `200`: `{ ok: true, data_sync_status, sheet_sync_status: 'pending_401_unauthorized', catatan_sinkronisasi, total, programs }`. Mendukung filter `status_jadwal` lewat `?status=`. `405` untuk non-GET. |
| `/api/kalender` | `GET` | `?bulan=1..12\|all`, `?kategori=` | `200`: `{ ok: true, timezone: 'Asia/Makassar', today_wita, sheet_sync_status: 'public_ok', total, aturan_bentrok, kategori_warna, warna_custom, events, pengingat_belum_terjadwal }`. `400` jika `bulan` bukan angka `1..12` atau `all`. `405` untuk non-GET. |
| `/api/aspirasi` | `GET` | Tanpa query | `200`: `{ ok: true, storage_mode, accepting_submissions, allowed_units, message }`. |
| `/api/aspirasi` | `GET` | `?ticket=ASP-27-XXXXXX` | Rate limit `aspirasi-ticket:${ipKey}` (30/10 menit -> `429`). Mengembalikan `200`: `{ ok: true, ticket_code, target_unit, status, updated_at }` (zero `sender_name`, `message`, `internal_note`, `id`). `400` jika format tidak cocok `^ASP-27-[0-9A-F]{6}$`; `404` jika tidak ada; `503` bila `unconfigured_preview`. |
| `/api/aspirasi` | `POST` | `{ nama?, tujuan, pesan, anonim? }` | Same-origin (`403`), rate limit `aspirasi-post:${ipKey}` (10/10 menit -> `429`). Validasi `tujuan` di 10 kode unit resmi dan `pesan` 10..1000 karakter. `201` berisi `id`, `ticket_code`, `created_at`, `message`; `503` bila `unconfigured_preview`. |

### 3.2 Endpoint Pengurus (`/api/admin`)

Kecuali `POST /api/admin?action=login`, seluruh request `/api/admin` diautentikasi lewat `await verifyActiveSession(req)` (mengembalikan `401` bila header `Authorization: Bearer <token>` kosong, signature salah, expired, atau `jti` sudah direvokasi).

| Query / Method | Izin RBAC | Validasi & Perilaku Khusus v3 |
|---|---|---|
| `POST ?action=login` | Publik + Same-Origin | Rate limit terpisah: `admin-login-req:${ipKey}` (30 req/10m) + `peekRateLimit('admin-login-fail:${ipKey}', 8, 10m)`; bucket gagal hanya bertambah jika passphrase salah (`401`). Role `kadep` wajib menyertakan `unit_code` dari 7 departemen resmi (`400` jika kosong/invalid). Menandatangani token HMAC-SHA256 dengan `jti` (`crypto.randomUUID()`) + mencatat `admin_login` ke audit log. `503` di `VERCEL`/prod jika secret/passphrase kosong. |
| `POST ?action=logout` | Bearer + Same-Origin | Memanggil `revokeSessionToken(session.jti, session.exp)`. Pada penyimpanan persisten (`supabase` / `local_file`), mencatat `admin_logout` ke audit log dan mengembalikan **`200`** (`{ ok: true, persisted: true, message }`); token lama langsung ditolak `401`. Pada mode `unconfigured_preview` (saat `revokeSessionToken()` gagal persisten, `persisted: false`), endpoint mengembalikan **`503`** (`{ ok: false, persisted: false, error: 'unconfigured_preview', message }`). |
| `GET ?resource=session` | Bearer | Mengembalikan `{ ok: true, user, exp }` untuk verifikasi sesi aktif. |
| `GET ?resource=overview` | Bearer | Mengembalikan `storage_mode`, `user`, `summary`, `aspirasi`, `audit_logs`, dan `sheets_status`. Untuk `kadep`, `listAspirasiRecords({ targetUnit })` menyaring per departemen sampai level query Supabase/lokal agar tidak terpotong `limit=100`. Role tanpa `aspirasi:read` menerima `aspirasi: null`, `summary.total_aspirasi: null`, `summary.aspirasi_baru: null`; tanpa `audit:read` menerima `audit_logs: null`. |
| `GET ?resource=aspirasi` | `aspirasi:read` | Mengembalikan `{ ok: true, aspirasi }` (tersaring `targetUnit` untuk `kadep`); `403` jika tanpa izin. |
| `PATCH ?resource=aspirasi` | `aspirasi:update` + Same-Origin | Hanya `superadmin_bph` dan `icrc` (`403` untuk `sekum`, `bendum`, `kadep`, `staff`). Menolak patch kosong (`400`), status invalid (`400`), atau `internal_note > 500` karakter dengan **`400`** (tidak memotong diam-diam). Mencatat `before_data` & `after_data` ke `audit_logs`. |
| `GET ?resource=kalender` | `kalender:validate` | Menampilkan seluruh event internal (termasuk `Batal` dan `tampil_publik: false`) beserta `sheets_status`. |
| `POST ?resource=kalender-check` | `kalender:validate` + Same-Origin | Memakai `validateCalendarDraftInput(body)`: wajib tanggal kalender Gregorian nyata, wajib dalam `2027-01-01..2027-12-31`, `tanggal_selesai >= tanggal_mulai`, enum `status` opsional (`Rencana \| Ditunda \| Batal`), validasi ketat `jenis_kegiatan` (`Kegiatan Utama \| Rutin / Sampingan`), `kepastian_tanggal` (`Pasti \| Opsi Kemungkinan`), dan tipe string `group_opsi` (menolak nilai invalid dengan `400`). Jika `status === 'Batal'`, mengembalikan `can_schedule: true` dengan verdict aman. `evaluateConflicts` mengevaluasi 4 aturan bentrok dasar (dengan normalisasi `group_opsi` `trim().toLowerCase()`) serta pengecekan otomatis rutinan mingguan **`HIMAKOM Day (Rutinan Rabu)`** (`hasWednesdayInRange` / `UTCDay === 3`) yang menghasilkan `severity: 'note'` (`himakom-day-rabu`) untuk setiap `Kegiatan Utama` yang menyentuh hari Rabu tanpa membentrokkan `Rutin vs Rutin`. |
| `GET ?resource=audit` | `audit:read` | Menerima `?limit=1..100` (`400` jika di luar rentang atau bukan bilangan bulat). Hanya `superadmin_bph` dan `icrc`. |
| `POST ?resource=sync-preview` | `sync:preview` + Same-Origin | Hanya `superadmin_bph`, `icrc`, `sekum`. Menjalankan 6 pemeriksaan konsistensi JSON (`timezone_wita`, `departemen_7`, `locked_names`, `calendar_dates_valid`, `zero_hard_conflicts`, `zero_pii_or_emdash`) serta menyertakan `external_sheets: SHEETS_STATUS_V3`. |

---

## 4. Matriks RBAC, Token `jti`, Ketahanan Storage & Pemisahan Rate Limit

### 4.1 Matriks RBAC Terkunci & Hardening Auth (`lib/auth.mjs`)

| Role | `aspirasi:read` | `aspirasi:update` | `kalender:validate` | `audit:read` | `sync:preview` | Ruang Lingkup |
|---|---|---|---|---|---|---|
| `superadmin_bph` | Ya | Ya | Ya | Ya | Ya | Akses penuh |
| `icrc` | Ya | Ya | Ya | Ya | Ya | Kelola kalender, aspirasi & sinkronisasi |
| `sekum` | Ya | Tidak | Ya | Tidak | Ya | Baca aspirasi, validator kalender & sync preview |
| `bendum` | Ya | Tidak | Ya | Tidak | Tidak | Baca aspirasi & validator kalender |
| `kadep` | Ya (unit sendiri) | Tidak | Ya | Tidak | Tidak | Terkunci ke `unit_code` dari 7 departemen resmi |
| `staff` | Tidak | Tidak | Ya | Tidak | Tidak | Hanya validator kalender |

Hardening kunci autentikasi di `lib/auth.mjs`:
- `RBAC_ROLES` dibuat dengan `Object.assign(Object.create(null), ...)` dan seluruh pemeriksaan role (`getExpectedAdminPassphrase`, `verifySessionToken`, `hasPermission`, `api/admin.js`) memakai `Object.hasOwn(...)` untuk menolak kunci prototype seperti `toString`, `constructor`, dan `__proto__`.
- `getExpectedAdminPassphrase(role)` bersikap **fail-closed** (`null`) apabila `ADMIN_ROLE_PASSWORDS` bernilai JSON rusak, non-objek, atau entri role bernilai string kosong `""`, tanpa pernah fallback diam-diam ke `ADMIN_DEV_PASSWORD`.

### 4.2 Sinkronisasi vs Asinkron pada Verifikasi Token & Ketahanan Storage

- `verifySessionToken(token)` di `lib/auth.mjs` dipertahankan **sinkron** demi kompatibilitas langsung verifikasi HMAC-SHA256 (termasuk penolakan token multi-dot, expired, tampered, dan `kadep` tanpa `unit_code` valid).
- Payload token kini selalu memuat `jti` (UUID v4 dari `crypto.randomUUID()`).
- Pemeriksaan daftar cabut (`admin_revoked_tokens` di Supabase atau `.local-revoked-tokens.json` di mode lokal) dijalankan secara **asinkron** oleh `verifyActiveSession(req)` -> `await isTokenRevoked(session.jti)`.
- `isTokenRevoked` dan `revokeSessionToken` otomatis melakukan pruning entri `exp` yang sudah kedaluwarsa agar berkas revokasi lokal tidak tumbuh tanpa batas.
- `readLocalJson(filePath, fallback)` di `lib/storage.mjs` pulih aman ke `fallback` apabila berkas lokal rusak atau berisi tipe JSON yang tidak sesuai (misalnya `{}` atau `null` saat `fallback` adalah array `[]`).

### 4.3 Pemisahan Bucket Rate Limit (`lib/storage.mjs`)

| Bucket Prefix | Batas | Jendela | Tujuan |
|---|---|---|---|
| `admin-login-req:${ip}` | 30 request | 10 menit | Mencegah spam endpoint login tanpa memblokir rangkaian multi-login valid dari IP sama. |
| `admin-login-fail:${ip}` | 8 gagal (`401`) | 10 menit | Hanya dicatat saat passphrase salah untuk menahan brute-force. |
| `aspirasi-post:${ip}` | 10 kiriman | 10 menit | Mencegah spam pengisian kotak masuk aspirasi. |
| `aspirasi-ticket:${ip}` | 30 cek tiket | 10 menit | Terpisah dari `aspirasi-post` agar cek status tiket tidak menghabiskan kuota kirim aspirasi. |

Mekanisme `pruneRateLimitMap` menyimpan `{ windowMs, timestamps }` per kunci sehingga jendela waktu kunci berdurasi panjang tidak ikut terhapus oleh pemangkasan kunci berjendela pendek, disertai batas kapasitas `MAX_RATE_LIMIT_KEYS` (`5000` entri) untuk mencegah pertumbuhan memori tanpa batas.

---

## 5. Skema SQL v3 (`supabase/schema_v3_2026-12-30.sql`)

Skema `v3` mempertahankan seluruh desain 13 tabel dan 3 safe views dari `v2`, serta menambahkan penguatan berikut:

1. **Tabel Baru `public.data_sync_sources`:**
   - Menyimpan status 3 sumber spreadsheet terpisah (`kalender_2027` = `public_ok` HTTP `200`, `organigram` = `pending_401_unauthorized` HTTP `401`, `pendataan_proker` = `pending_401_unauthorized` HTTP `401`) dengan seed idempotent (`on conflict (source_key) do nothing`).
   - RLS aktif: kebijakan baca `public_read_data_sync_sources` + `grant select ... to anon, authenticated`, serta kebijakan tulis khusus `superadmin_bph` dan `icrc`.
2. **Tabel Baru `public.admin_revoked_tokens`:**
   - Kolom `jti text primary key`, `revoked_at timestamptz`, `expires_at timestamptz` + indeks `idx_admin_revoked_tokens_exp`.
   - RLS aktif dan **seluruh hak akses `public`, `anon`, `authenticated` dicabut (`REVOKE ALL`)**, sehingga hanya diakses dari server via `SUPABASE_SERVICE_ROLE_KEY`.
3. **RPC Publik Aman `public.get_aspiration_status(p_ticket_code text)`:**
   - `SECURITY DEFINER`, `set search_path = public`, `REVOKE ALL` dari `public`, `GRANT EXECUTE ... TO anon, authenticated`.
   - Hanya mengembalikan `(ticket_code, target_unit, status, updated_at)` dengan validasi regex `^ASP-27-[0-9A-F]{6}$`, tanpa membocorkan `sender_name`, `message`, atau `internal_note`.
4. **RPC Internal `public.check_calendar_conflict(...)`:**
   - Menerima `(p_start_date, p_end_date, p_event_kind, p_certainty, p_option_group, p_status, p_exclude_id)`, `STABLE SECURITY DEFINER`, `set search_path = public`, `GRANT EXECUTE ... TO authenticated`.
   - Memvalidasi rentang tahun `2027-01-01..2027-12-31`, mengecualikan baris `id = p_exclude_id`, `status in ('Batal', 'Ditunda')`, dan `is_public = false`, menormalisasi `option_group` lewat `nullif(trim(lower(option_group)), '')` agar selaras dengan JS, menerapkan 4 aturan bentrok resmi tanpa membentrokkan `Rutin vs Rutin`, serta menjalankan pengecekan otomatis rutinan mingguan **`HIMAKOM Day (Rutinan Rabu)`** (`extract(isodow from d) = 3`) yang mengeluarkan `conflict_severity = 'note'` (`himakom-day-rabu`) untuk setiap `Kegiatan Utama` yang menyentuh hari Rabu.
5. **RPC Pembersihan Token `public.prune_expired_revoked_tokens()`:**
   - Fungsi `SECURITY DEFINER` (`set search_path = public`) untuk menghapus entri `public.admin_revoked_tokens` yang sudah kedaluwarsa (`expires_at <= now()`).
   - Hak eksekusi dibatasi ketat khusus service role melalui `revoke all on function public.prune_expired_revoked_tokens() from public, anon, authenticated`.
6. **Constraint & Hardening Fungsi:**
   - `chk_aspirations_internal_note_len`: `internal_note is null or char_length(internal_note) <= 500` (selaras dengan API `lib/storage.mjs` dan UI `admin/index.html`).
   - `chk_aspirations_ticket_format`: `ticket_code ~ '^ASP-27-[0-9A-F]{6}$'`.
   - `idx_aspirations_target_unit` untuk mempercepat query scoping `kadep`.
   - Seluruh fungsi (`set_updated_at`, `prevent_audit_log_mutation`, `is_active_role`, `is_active_role_in_unit`, `get_aspiration_status`, `check_calendar_conflict`, `prune_expired_revoked_tokens`) mengunci `set search_path = public`.

---

## 6. Batas Kejujuran & Tahap Aktivasi Produksi

1. **Transisi Auth Pasca-OPREC/MUKER (Feb-Mar 2027):** Portal `/admin` saat ini memakai HMAC-SHA256 berbasis passphrase (`ADMIN_ROLE_PASSWORDS` / `ADMIN_DEV_PASSWORD`) + tabel revokasi `jti` untuk masa persiapan kabinet. Setelah pengurus 2027 resmi ditetapkan dan baris `public.profiles` terhubung ke `auth.users`, login dapat dialihkan ke Supabase Auth JWT tanpa mengubah struktur tabel SQL v3.
2. **Layanan Live Eksternal Belum Dikonfigurasi:** Skema SQL v3 dan handler Vercel belum dihubungkan ke proyek Supabase live maupun domain Vercel live karena kredensial produksi tidak tersedia di lingkungan kerja lokal. Ketika dijalankan di Vercel tanpa env Supabase, sistem secara jujur berada di mode `unconfigured_preview` dan mengembalikan HTTP `503`.
