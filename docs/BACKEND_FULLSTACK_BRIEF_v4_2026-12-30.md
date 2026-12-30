# Backend & Full-Stack Architecture Brief v4 (2026-12-30)

**Versi:** `4.0`
**Tanggal:** `2026-12-30`
**Label Perubahan:** `v4.0: Integrasi Supabase + Fallback Lokal Terpadu, /api/dokumen & /api/kas, CRUD RBAC Kalender/Proker/Absensi QR (ISO/IEC 18004), SHEETS_STATUS_V4, dan Migrasi Aditif SQL v4`
**Zona Waktu Sistem:** `Asia/Makassar` (WITA, UTC+8)
**Skema SQL Aktif:** `supabase/schema_v3_2026-12-30.sql` + migrasi aditif `supabase/schema_v4_2026-12-30.sql` + seed `supabase/seed_2027_2026-12-30.sql`
**Status Layanan Live:** Skema dan seed sudah diterapkan di Supabase `bvnaslmqzcfovvshzizb`, sedangkan deployment Vercel `prj_MPynOma5oy7qGibuheUs124ZYCiS` (`https://loka-eksplora.vercel.app/`) masih berada pada mode `unconfigured_preview` karena `envs: []` (variabel lingkungan produksi menunggu diisi oleh pengguna).

*(Catatan arsip: berkas `docs/BACKEND_FULLSTACK_BRIEF_v1_2026-12-30.md`, `v2`, `v3` serta `supabase/schema_v1`, `schema_v2`, `schema_v3` dipertahankan utuh tanpa modifikasi.)*

---

## 1. Integrasi Supabase + Fallback Lokal Terpadu (`lib/storage.mjs`)

Seluruh handler publik dan pengurus membaca mode penyimpanan secara dinamis melalui `getStorageMode()` di `lib/storage.mjs`:

1. **`supabase`**: Aktif apabila `SUPABASE_URL` dan kredensial service-role server Supabase tersedia di environment runtime.
2. **`unconfigured_preview`**: Aktif di lingkungan `VERCEL` ketika kredensial Supabase belum dikonfigurasi dan `ALLOW_EPHEMERAL_STORAGE` tidak diaktifkan. Pembacaan publik `/api/kalender`, `/api/proker`, dan `/api/organisasi` jatuh aman ke berkas JSON statis (`data/*.json`), `/api/dokumen` dan `/api/kas` mengembalikan daftar kosong `[]` dengan `empty_state_message` yang jujur, sedangkan mutasi (`/api/aspirasi`, `/api/admin` POST/PATCH/DELETE, dan revokasi logout) mengembalikan **`503 Service Unavailable`** (`error: 'unconfigured_preview'`).
3. **`local_file`**: Aktif di pengembangan lokal dan suite pengujian (`scripts/dev-server.mjs`). Pembacaan dan mutasi menggabungkan data dasar `data/*.json` dengan store overlay lokal di `getStoreFilePath(...)` (membaca `process.env.LOKA_LOCAL_STORE_DIR` secara dinamis di setiap pemanggilan) dan diamankan oleh antrean tulis berurutan per file (`enqueueFileTask`).

Daftar berkas store lokal (seluruhnya dikecualikan di `.gitignore`, tidak disalin ke `dist/` oleh `scripts/build.mjs`, dan diblokir akses HTTP langsung dengan `403` oleh `scripts/dev-server.mjs`):
- `.local-aspirasi-store.json`
- `.local-audit-store.json`
- `.local-revoked-tokens.json`
- `.local-kalender-store.json` (`{ items: [...], deletedIds: [...] }` overlay di atas `data/kalender-2027.json`)
- `.local-proker-store.json` (`{ items: [...], deletedIds: [...] }` overlay di atas `data/proker-2027.json`)
- `.local-dokumen-store.json` (array catatan `official_documents`, default `[]`)
- `.local-kas-store.json` (array catatan `finance_public_summaries`, default `[]`)
- `.local-absensi-store.json` (`{ sessions: [...], checkins: [...] }`)

### Reader Bersama (`loadEffectiveCalendarEvents` & `loadEffectivePrograms`)

Baik endpoint publik (`/api/kalender`, `/api/proker`) maupun endpoint pengurus (`/api/admin` pada `overview`, `kalender`, `kalender-check`, `proker`, dan `sync-preview`) memanggil reader bersama `loadEffectiveCalendarEvents()` dan `loadEffectivePrograms()`. Dengan pola ini, setiap agenda atau proker yang baru dibuat, diubah, atau dihapus lewat `/admin` langsung konsisten terbaca di KPI `overview`, pengecekan 4 aturan bentrok, maupun pratinjau sinkronisasi.

---

## 2. Metadata 3 Spreadsheet Terpisah (`SHEETS_STATUS_V4` & `schema_v4_2026-12-30.sql`)

Tiga spreadsheet tetap dipisahkan secara tegas di JSON, endpoint API, `SHEETS_STATUS_V4` (`lib/storage.mjs`), dan tabel `public.data_sync_sources`:

| Kunci Sumber | Sheet Privat / Utama | Status Privat | Cermin Publik `.xlsx` (`v4`) | Status Cermin Publik | Keputusan Data 2027 |
|---|---|---|---|---|---|
| `kalender_2027` | `1M0x-eWZWzLc1fiyfsQVz2tPiPi3q7M0admCrD_sVY7E` | `public_ok` (`200`) | - | - | 13 agenda publik cocok 100% dengan `data/kalender-2027.json` dan Supabase `calendar_events`. |
| `organigram` | `1_qfAhE3zbUNXIqi3OupS7NAqPa7tfeA7LGR029AQpG4` | `pending_401_unauthorized` (`401`) | `1IUpL8LNb6GH2TpMBUhS3Iy_x7zhME770` (`.xlsx`) | `template_2026_empty` (`200`) | Cermin `.xlsx` hanya berisi template 2026 kosong (placeholder nama, tanpa DPO, departemen contoh), sehingga struktur 2027 `jabatan_saja` tidak ditimpa. |
| `pendataan_proker` | `1lBo3AOS3E1AR8tTb-bp3YR8RJ-goAqR27GHl9hXZgTE` | `pending_401_unauthorized` (`401`) | `1L7cdJcngTkp5eFtFbIOFWpagc9-_qv4w` (`.xlsx`) | `partial_23_programs` (`200`) | Cermin `.xlsx` baru memuat 23 proker (SOSMA dan KOMINFO masih 0, ada typo insdental), sehingga tidak mengarang 49 proker dan 41 proker 2027 tetap dipertahankan. |

Migrasi aditif `supabase/schema_v4_2026-12-30.sql` menambahkan kolom `public_mirror_id`, `public_mirror_format` (dengan constraint `chk_data_sync_mirror_format` in `'csv', 'xlsx', 'json'`), `public_mirror_status`, `public_mirror_http_status`, dan `public_mirror_notes` pada `public.data_sync_sources`, lalu menjalankan `INSERT ... ON CONFLICT (source_key) DO UPDATE` secara idempoten. Fungsi `loadSyncSourcesStatus()` di `lib/storage.mjs` juga memiliki fallback aman ke `SHEETS_STATUS_V4` apabila query membaca skema sebelum kolom cermin tersedia.

---

## 3. Kontrak Endpoint Publik v4 (`/api/*`)

Seluruh endpoint mengembalikan `Cache-Control: no-store` dan `405` untuk metode HTTP yang tidak diizinkan.

| Endpoint | Sumber Data Supabase / Lokal | Aturan Privasi & Kejujuran v4 |
|---|---|---|
| `GET /api/health` | `loadSyncSourcesStatus()` | Mengembalikan `version: 'v4'`, `timezone: 'Asia/Makassar'`, `today_wita`, `storage_mode`, `release_mode`, dan `sheets_status` (`SHEETS_STATUS_V4`). |
| `GET /api/organisasi` | `org_units` + `org_positions_public` atau `data/organisasi-2027.json` | Saat `org_positions_public` masih 0 baris di Supabase, mandat unit tetap dibaca dari `org_units` dan digabung dengan peran `bph` serta `bidang` departemen dari `organisasi-2027.json` tanpa mengarang nama/foto (`mode_publik: 'jabatan_saja'`). |
| `GET /api/proker` | `programs_public` (`publish_status = 'published'`) atau `data/proker-2027.json` + `.local-proker-store.json` | Mendukung `?unit=`, `?status=`, `?q=`. Hanya menampilkan proker berstatus `published`; item `draft`, `pending_review`, dan `archived` tidak pernah bocor ke publik. |
| `GET /api/kalender` | `calendar_events` (`is_public = true`, `status != 'Batal'`) atau `data/kalender-2027.json` + `.local-kalender-store.json` | Mendukung `?bulan=1..12\|all` (`400` jika invalid) dan `?kategori=`. Mengembalikan event ter-enrich (`warna`, `durasi_hari`, `tahap`, `konflik` 4 aturan + Rabu `HIMAKOM Day`). |
| `GET /api/dokumen` | `official_documents?ratification_status=eq.sah_forum` atau `.local-dokumen-store.json` | Hanya menampilkan dokumen berstatus `sah_forum` (`draft_internal` tidak pernah dikembalikan); `public_url` disanitasi ketat (`https://` saja atau `null`). Mengembalikan array kosong dan `empty_state_message` jujur bila 0 dokumen. |
| `GET /api/kas` | `finance_public_summaries` atau `.local-kas-store.json` | Hanya menampilkan ringkasan agregat publik (`period_label`, `opening_balance_idr`, `total_income_idr`, `total_expense_idr`, `closing_balance_idr`, `notes`, `published_at`) tanpa UUID `published_by` atau rincian transaksi individu. |
| `GET/POST /api/aspirasi` | `aspirations` / `.local-aspirasi-store.json` | Mempertahankan seluruh kontrak v3 (`ticket` lookup tanpa PII, bucket rate limit terpisah `aspirasi-post` & `aspirasi-ticket`, same-origin `403`, `503` pada `unconfigured_preview`). |

---

## 4. Matriks RBAC & Endpoint CRUD `/api/admin`

### 4.1 Matriks Peran (`RBAC_ROLES` di `lib/auth.mjs`)

| Role | Izin v3 | Izin Baru v4 | Batasan Ruang Lingkup |
|---|---|---|---|
| `superadmin_bph` | `aspirasi:read`, `aspirasi:update`, `kalender:validate`, `audit:read`, `sync:preview` | `kalender:manage`, `proker:read`, `proker:draft`, `proker:publish`, `absensi:read`, `absensi:create`, `absensi:verify` | Akses penuh |
| `icrc` | `aspirasi:read`, `aspirasi:update`, `kalender:validate`, `audit:read`, `sync:preview` | `kalender:manage`, `proker:read`, `proker:draft`, `proker:publish`, `absensi:read`, `absensi:create`, `absensi:verify` | Akses operasional penuh |
| `sekum` | `aspirasi:read`, `kalender:validate`, `sync:preview` | `proker:read`, `proker:draft`, `proker:publish`, `absensi:read`, `absensi:create`, `absensi:verify` | Tidak dapat mutasi kalender maupun aspirasi |
| `bendum` | `aspirasi:read`, `kalender:validate` | `proker:read`, `absensi:read`, `absensi:verify` | Baca proker & verifikasi check-in QR |
| `kadep` | `aspirasi:read`, `kalender:validate` | `proker:read`, `proker:draft`, `absensi:read`, `absensi:create`, `absensi:verify` | Aspirasi, draf proker (`draft`/`pending_review`, dilarang `publish`), dan buat sesi absensi dikunci ke `session.unit_code` |
| `staff` | `kalender:validate` | `proker:read`, `absensi:read`, `absensi:verify` | Baca proker & verifikasi check-in QR |

### 4.2 CRUD Kalender 2027 (`?resource=kalender`)

- `GET`: membutuhkan `kalender:validate`. Menampilkan seluruh agenda termasuk `Batal` dan `tampil_publik: false` beserta status bentrok dan `sheets_status`.
- `POST` / `PATCH` / `DELETE`: membutuhkan `kalender:manage` (`superadmin_bph`, `icrc`) dan `verifySameOrigin(req)`.
- Validasi ketat: `nama_tampil <= 40` karakter, kategori di 11 kategori resmi, warna di 9 nilai resmi, `tautan_pendaftaran` wajib `https://` atau `null` (`400` jika tidak valid), rentang tanggal Gregorian `2027-01-01..2027-12-31`, `status` di `Rencana | Ditunda | Batal`.
- Evaluasi 4 aturan bentrok dengan pengecualian `id` sendiri saat `PATCH`: bentrok keras (`hard`) pada agenda `Rencana` publik ditolak dengan HTTP **`409 Conflict`** bersama daftar `findings`.
- Setiap mutasi dicatat ke `audit_logs` (`create_calendar_event`, `update_calendar_event` dengan `before_data`/`after_data`, `delete_calendar_event`).
- `scripts/dev-server.mjs` mendukung pembacaan body JSON pada metode `DELETE` (selain parameter query `?id=`).

### 4.3 Alur Persetujuan Proker (`?resource=proker`)

- `GET`: membutuhkan `proker:read`. Mendukung `?unit=`, `?status=`, `?q=`, dan `?publish_status=`.
- `POST`: membutuhkan `proker:draft`. Menghasilkan slug `id` unik (menolak duplikat aktif dengan `409`), memetakan `unit_label` kanonik bila kosong, memaksa `kadep` hanya pada `session.unit_code` serta status awal `draft` atau `pending_review` (`403` jika mencoba `published`/`archived`), dan mencatat `create_program` ke `audit_logs`.
- `PATCH`: membutuhkan `proker:draft` atau `proker:publish`.
  - `kadep` hanya boleh mengubah draf `draft`/`pending_review` milik unitnya sendiri (`403` jika sudah `published`/`archived`, unit berbeda, atau mencoba menerbitkan).
  - Transisi ke `published` atau `archived` wajib izin `proker:publish` (`superadmin_bph`, `icrc`, `sekum`). Transisi ke `published` mengisi `approved_at`, sedangkan pengembalian ke `draft`/`pending_review` mengosongkan `approved_at` dan `approved_by`.
  - Pada mode `local_file`, seluruh siklus baca-gabung-validasi-tulis `updateProgramRecord` dijalankan atomik di dalam `enqueueFileTask(prokerFile, ...)` untuk mencegah lost update pada `PATCH` konkuren.
  - Mencatat `update_program` (`before_data`, `after_data`) ke `audit_logs`.

### 4.4 Sesi & Verifikator Absensi QR (`?resource=absensi` & `?resource=absensi-verify`)

- **Generator QR ISO/IEC 18004 Pure-ESM (`lib/qr-svg.mjs`):** Menghasilkan matriks QR Byte-mode asli versi 1..10 (level ECC `M` maksimal `213` byte / level `L` maksimal `271` byte yang dihitung dinamis di `selectVersion`, finder/timing/alignment patterns, format info, dan polinomial Reed-Solomon GF(256)), memancarkan SVG deterministik aman CSP dengan `<rect>`/`<path>` ber-atribut `fill` tanpa atribut `style=""` atau skrip inline.
- `GET ?resource=absensi`: membutuhkan `absensi:read`. Payload QR (`qr_secret`, `qr_token`, `qr_svg`) hanya dibuka untuk pembuat berwenang (`superadmin_bph`, `icrc`, `sekum`, atau `kadep` pada `unit_code` miliknya), dan disembunyikan dari `bendum` maupun `staff`.
- `POST ?resource=absensi`: membutuhkan `absensi:create`. Memvalidasi judul (`3..120` karakter), `unit_code` (`kadep` dipaksa ke unit sendiri), serta `expires_at > starts_at`. Menghasilkan `qr_secret` acak, token `HMAC-SHA256(qr_secret, session_id).slice(0, 16)`, payload `LOKA27-ABS:<session_id>:<qr_token>`, dan `qr_svg`, lalu mencatat `create_attendance_session` ke `audit_logs`.
- `POST ?resource=absensi-verify`: membutuhkan `absensi:verify` (semua 6 role). Memverifikasi `qr_token` dengan `crypto.timingSafeEqual`, memeriksa jendela waktu `starts_at <= now <= expires_at` (`400` jika belum mulai atau kedaluwarsa):
  - Pada mode `local_file`: melakukan deduplikasi check-in per `(session_id, actor_label)` di `.local-absensi-store.json` (`already_checked_in: true` bila duplikat, `false` untuk check-in baru) dan mencatat `verify_attendance_qr` ke `audit_logs`.
  - Pada mode `supabase`: memvalidasi sesi & waktu, mencatat `verify_attendance_qr` ke `audit_logs`, dan hanya menulis ke `public.attendance_records` apabila tersedia `member_profile_id` UUID yang terhubung ke `public.profiles` (mengembalikan `verified: true, profile_link_pending: true` secara jujur selama `public.profiles` masih 0 baris sebelum pelantikan pengurus).

---

## 5. Keadaan Live Supabase & Vercel (Jujur & Terukur)

1. **Supabase (`bvnaslmqzcfovvshzizb`):**
   - Seluruh 15 tabel RLS dari `schema_v3` sudah aktif dan terisi seed `supabase/seed_2027_2026-12-30.sql`: `9` `org_units`, `13` `calendar_events`, `41` `programs`, `3` `data_sync_sources`, `0` `official_documents`, `0` `finance_public_summaries`, `0` `attendance_sessions`, `0` `profiles`.
   - Kolom cermin publik pada `data_sync_sources` ditambah secara idempoten melalui `supabase/schema_v4_2026-12-30.sql`.
2. **Vercel (`prj_MPynOma5oy7qGibuheUs124ZYCiS`, `https://loka-eksplora.vercel.app/`):**
   - Daftar environment variable di Vercel saat ini kosong (`envs: []`), sehingga deployment produksi berada di mode `unconfigured_preview` dan seluruh endpoint baca mengandalkan berkas data statis sementara mutasi mengembalikan `503`.
   - Nilai kredensial rahasia Supabase dan passphrase admin tidak pernah disimpan ke repo maupun dituliskan ke dokumentasi.
