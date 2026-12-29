# Backend & Full-Stack Architecture Brief v2 (2026-12-30)

**Proyek:** Portal Publik & Sistem Operasional Kabinet Loka Eksplora (HIMAKOM FMIPA ULM 2027)  
**Zona Waktu Sistem:** `Asia/Makassar` (WITA, UTC+8)  
**Skema SQL Aktif:** `supabase/schema_v2_2026-12-30.sql`  
**Status:** Fondasi lokal, API kontrak Vercel, hardening keamanan, dan SQL v2 terverifikasi; menunggu pengisian kredensial live Supabase & Environment Variables Vercel.

---

## 1. Prinsip Arsitektur

1. **Tiga Sumber Data Terpisah:** Kalender HIMAKOM 2027 (`kalender-2027.json`), Organigram (`organisasi-2027.json`), dan Pendataan Program Kerja (`proker-2027.json`) tetap berdiri sendiri dengan kontrak validasi masing-masing.
2. **PII Guard Berlapis:** Validator (`scripts/validate-data.mjs`), sanitasi input API (`lib/storage.mjs`), dan view publik SQL (`public.programs_public`, `public.org_positions_public`) menjaga agar NIM, nomor HP/WA pribadi, email pribadi, tautan grup internal, `pic_internal`, dan `budget_estimate_idr` tidak pernah bocor ke publik.
3. **Paritas Lingkungan Lokal & Vercel:** Server lokal (`scripts/dev-server.mjs`) memakai handler `api/*.js` yang sama persis dengan Vercel Serverless Functions, lengkap dengan `cleanUrls`, blokir dot-file, batas body 64KB (`413`), penolakan JSON rusak (`400`), dan header CSP ketat.
4. **Mode Penyimpanan Jujur (`getStorageMode()`):**
   - `supabase`: jika `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` terisi.
   - `local_file`: lingkungan lokal dev dengan penyimpanan `.local-aspirasi-store.json` dan `.local-audit-store.json` (dikecualikan dari `dist/` saat `npm run build` dan diblokir HTTP `403`).
   - `unconfigured_preview`: di Vercel saat env Supabase belum diisi (mengembalikan `503` secara jujur saat pengiriman aspirasi, bukan sukses palsu).

---

## 2. Kontrak Endpoint API (`/api/*`)

### 2.1 Endpoint Publik
- `GET /api/health`: Mengembalikan `{ ok: true, service: 'loka-eksplora-2027-api', timezone: 'Asia/Makassar', today_wita, storage_mode, release_mode }`.
- `GET /api/kalender`:
  - Query opsional: `?bulan=1..12` (atau `'all'`; angka di luar `1..12` atau non-angka mengembalikan `400`) dan `?kategori=...`.
  - Menyaring agenda dengan `tampil_publik === true` dan `status !== 'Batal'`.
  - Mengembalikan `{ ok: true, timezone, today_wita, total, aturan_bentrok, kategori_warna, warna_custom, events, pengingat_belum_terjadwal }`.
  - Setiap item event diperkaya `durasi_hari`, `tahap`, `warna` (`{ bg, text, border, source, label }`, dengan prioritas warna custom atas kategori dan fallback AA `#475569`/`#FFFFFF`), `konflik`, `bulan_mulai`, dan `bulan_selesai`.
- `GET /api/proker`: Mendukung `?unit=...` dan `?q=...`; mengembalikan daftar 41 program kerja terverifikasi.
- `GET /api/organisasi`: Mengembalikan struktur organisasi `jabatan_saja` (DPO, 4 peran BPH, 7 departemen).
- `GET /api/aspirasi` & `POST /api/aspirasi`:
  - `GET`: Menginformasikan `storage_mode`, `accepting_submissions`, dan `allowed_units`.
  - `POST`: Validasi `tujuan` di `ALLOWED_ASPIRASI_UNITS` (`BPH`, `DPO`, `HR`, `PSDM`, `ORSE`, `SOSMA`, `KOMINFO`, `HARMONI`, `PADI`, `UMUM`), panjang `pesan` 10 sampai 1000 karakter, rate limit 10 kiriman per 10 menit per IP (`x-forwarded-for` hanya dibaca saat `VERCEL` aktif), dan sanitasi teks polos. Mengembalikan `201` berisi `ticket_code` (`ASP-27-XXXXXX`) atau `503` pada `unconfigured_preview`. Error `500` tidak pernah membocorkan `err.message`.

### 2.2 Endpoint Internal Pengurus (`/api/admin`)
Semua endpoint selain `action=login` wajib menyertakan header `Authorization: Bearer <token>`.

- `POST /api/admin?action=login`:
  - Rate limit: maksimal 8 percobaan per 10 menit per IP (`429`).
  - Body: `{ name, role, passphrase, unit_code? }`.
  - Untuk `role === 'kadep'`, `unit_code` opsional divalidasi terhadap 7 departemen resmi (`HR`, `PSDM`, `ORSE`, `SOSMA`, `KOMINFO`, `HARMONI`, `PADI`) dan disematkan di token sesi.
  - Verifikasi kata sandi memakai SHA-256 + `crypto.timingSafeEqual`. `getExpectedAdminPassphrase(role)` memeriksa peta JSON opsional `ADMIN_ROLE_PASSWORDS` per role sebelum fallback ke `ADMIN_DEV_PASSWORD`.
  - Di lingkungan `VERCEL` / `production`, `getSigningSecret()` dan `getExpectedAdminPassphrase()` tidak memiliki fallback bawaan (wajib env var; jika kosong, login mengembalikan `503` dan verifikasi token mengembalikan `null`).
- `GET /api/admin?resource=overview`:
  - Mengembalikan `storage_mode`, `user`, `summary`, `aspirasi`, dan `audit_logs`.
  - Paritas RBAC:
    - Jika `role === 'kadep'` memiliki `unit_code`, daftar `aspirasi` dan hitungan ringkasannya disaring hanya untuk `target_unit === unit_code`.
    - Jika peran tidak memiliki izin `aspirasi:read` (misal `staff`), `aspirasi`, `summary.total_aspirasi`, dan `summary.aspirasi_baru` bernilai `null` (tidak pernah menyamar menjadi `0` atau `[]`).
    - Jika peran tidak memiliki izin `audit:read`, `audit_logs` bernilai `null`.
- `GET /api/admin?resource=aspirasi`:
  - Membutuhkan izin `aspirasi:read`; mendukung penyaringan `unit_code` untuk `kadep`.
- `PATCH /api/admin?resource=aspirasi`:
  - Membutuhkan izin `aspirasi:update` (`superadmin_bph`, `icrc`).
  - Body: `{ id, status?, internal_note? }`. Menolak body kosong tanpa perubahan (`400`) dan memvalidasi UUID di mode `supabase`.
  - Mencatat `audit_logs` dengan `actor_label` dan `before_data`/`after_data` secara konsisten baik di mode `local_file` maupun `supabase`.
- `POST /api/admin?resource=kalender-check`:
  - Membutuhkan izin `kalender:validate`.
  - Body: `{ nama_tampil, tanggal_mulai, tanggal_selesai, jenis_kegiatan, kepastian_tanggal, group_opsi?, status? }`.
  - Memvalidasi tanggal kalender Gregorian nyata lewat `isValidIsoDate` (menolak tanggal rollover seperti `2027-02-30` dengan `400`) dan mengevaluasi 4 aturan bentrok (termasuk pengecualian `Ditunda` dan `group_opsi` yang sama seperti `muker-2027`).
- `POST /api/admin?resource=sync-preview`:
  - Membutuhkan izin `sync:preview` (`superadmin_bph`, `icrc`, `sekum`).
  - Memeriksa integritas gabungan 4 berkas data JSON (zona waktu WITA, 7 departemen, nama terkunci, tanggal valid, 0 bentrok keras, 0 PII / em dash) dan mengembalikan daftar `checks` berformat `{ id, label, ok }` plus `summary`.

---

## 3. Hardening Skema SQL v2 (`supabase/schema_v2_2026-12-30.sql`)

Skema v1 tetap dipertahankan utuh; seluruh perbaikan keamanan ditempatkan di `supabase/schema_v2_2026-12-30.sql`:

1. **Perlindungan Kolom Internal lewat Safe Views:**
   - Akses `SELECT` langsung untuk peran `anon` pada `public.programs`, `public.org_positions`, `public.profiles`, `public.attendance_sessions`, `public.attendance_records`, `public.meeting_minutes`, dan `public.audit_logs` dicabut (`REVOKE ALL`).
   - Akses baca publik diarahkan ke view `public.programs_public` (tanpa `pic_internal` dan `budget_estimate_idr`), `public.org_positions_public` (menjaga `holder_name_private` tetap tersembunyi saat `show_person_public = false`), dan `public.attendance_sessions_public` (menyembunyikan `qr_secret` dari staf non-pembuat).
2. **RLS Lengkap di Seluruh 13 Tabel:**
   - Termasuk kebijakan `UPDATE` `aspirations` khusus `superadmin_bph` dan `icrc`, pembacaan `aspirations` untuk `kadep` yang dikunci ke `p.unit_code = aspirations.target_unit`, serta pembatasan `attendance_sessions` agar `qr_secret` hanya terbaca oleh pembuat sesi atau BPH/ICRC/Sekum.
3. **Integritas Data & Audit Append-Only:**
   - `audit_logs` dilengkapi kolom `actor_label`, kebijakan `INSERT`, dan trigger `trg_audit_logs_immutable` (`BEFORE UPDATE OR DELETE`) yang menolak mutasi log.
   - Trigger `trg_*_updated_at` aktif di seluruh 7 tabel mutable.
   - Kendala `CHECK` mencakup batas tahun `2027` di `calendar_events`, konsistensi `is_anonymous = false or sender_name is null` di `aspirations`, `quantity_available <= quantity_total` di `inventory_items`, `expires_at > starts_at` di `attendance_sessions`, serta syarat `ratification_status = 'sah_forum' or public_url is null` di `official_documents`.

---

## 4. Batas Transisi Auth: Passphrase HMAC ke Supabase Auth JWT (Tahap Feb-Mar 2027)

Penting untuk dipahami secara arsitektural bagaimana mekanisme masuk `/admin` saat ini dirancang sebagai jembatan menuju fase pelantikan pengurus:

- **Fase Sekarang (Tahap 1 / Pratinjau & Persiapan OPREC):**
  - Karena kepengurusan 2027 belum dilantik dan akun individu belum dibuat, `api/admin.js` memakai autentikasi passphrase bersama/per-peran (`ADMIN_ROLE_PASSWORDS` atau `ADMIN_DEV_PASSWORD`) yang menerbitkan token sesi **HMAC-SHA256** (`lib/auth.mjs`) berumur 8 jam dengan payload `{ role, name, unit_code, iat, exp }`.
  - Seluruh akses ke tabel Supabase tetap dilakukan dari server API menggunakan `SUPABASE_SERVICE_ROLE_KEY`, sementara otorisasi dan audit log di tingkat aplikasi ditegakkan oleh `api/admin.js` dan `lib/auth.mjs`.
- **Fase Pasca-OPREC & Pra-MUKER (Februari - Maret 2027):**
  - Setelah pengurus resmi ditetapkan dan tabel `public.profiles` terisi dari `auth.users`, `POST /api/admin?action=login` (atau klien `@supabase/supabase-js`) beralih menggunakan **Supabase Auth (email + password / magic link)** yang menghasilkan **Supabase JWT** standar.
  - Token Supabase JWT diverifikasi di server (`auth.getUser(jwt)`), lalu `role` dan `unit_code` diambil langsung dari tabel `public.profiles` alih-alih input klien, sehingga kebijakan RLS berbasis `auth.uid()` di `schema_v2_2026-12-30.sql` bekerja penuh end-to-end hingga modul Absensi QR, Notulensi, Keuangan, dan Inventaris.

---

## 5. Konfigurasi Vercel & Variabel Lingkungan (`.env.example`)

`vercel.json` telah dikonfigurasi untuk proyek statis + Serverless Functions tanpa framework:
- `"cleanUrls": true` (melayani `/admin` tanpa akhiran `.html`).
- `"outputDirectory": "dist"` dengan `"functions": { "api/*.js": { "includeFiles": "data/**" } }`.
- Header keamanan lengkap termasuk CSP ketat tanpa `'unsafe-inline'` di `style-src` dan `X-Robots-Tag: noindex, nofollow` selama masa pratinjau.

Variabel lingkungan yang relevan (`.env.example`):

```env
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

ADMIN_DEV_PASSWORD=loka-dev-2027
ADMIN_SESSION_SECRET=ganti-dengan-string-acak-minimal-32-karakter
ADMIN_ROLE_PASSWORDS=

ALLOW_EPHEMERAL_STORAGE=
APP_PUBLIC_URL=https://loka-eksplora.vercel.app
APP_RELEASE_MODE=pratinjau
```

*Catatan Keamanan:* Di Vercel produksi, selalu isi `ADMIN_SESSION_SECRET` (minimal 16 karakter acak, disarankan >= 32 karakter) dan `ADMIN_ROLE_PASSWORDS` atau `ADMIN_DEV_PASSWORD` yang kuat. Jangan pernah menyimpan `.env.local` atau `SUPABASE_SERVICE_ROLE_KEY` ke repositori Git.
