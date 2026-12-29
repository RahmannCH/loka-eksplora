# Kabinet Loka Eksplora 2027 (HIMAKOM FMIPA ULM)

Portal publik dan sistem operasional full-stack **Kabinet Loka Eksplora** (Himpunan Mahasiswa Ilmu Komputer, Fakultas Matematika dan Ilmu Pengetahuan Alam, Universitas Lambung Mangkurat, Periode 2027, zona waktu `Asia/Makassar` / WITA).

## Struktur Proyek

- `index.html`, `404.html`, `css/styles.css`, `js/app.js`: Website publik bergaya *Atlas Kampus x Swiss Modernism 2.0* dengan mobile-native feel, drawer navigasi dengan `inert`, loading/error states jujur, hidrasi penuh `data/profil-kabinet.json`, filter struktur (`jabatan_saja`), direktori proker 2 kolom (desktop), kalender WITA 2027, form aspirasi dengan salin kode & cek cepat tiket (`#copyTicketBtn`, `#quickCheckTicketBtn`), serta pelacakan status tiket aspirasi (`#ticketCheckForm`).
- `admin/index.html`, `js/admin.js`: Portal Pengurus internal dengan monogram `logo-loka-mono-navy.svg` di layar login, autentikasi RBAC 6 peran (termasuk scoping `kadep`), logout revokasi token `jti` di server, kotak masuk aspirasi dengan toolbar filter status/pencarian/unit (`#inboxToolbar`) + `internal_note` (maksimal 500 karakter), validator bentrok kalender 4 aturan + pengecekan otomatis Rabu `HIMAKOM Day` (`Rencana | Ditunda | Batal`), pratinjau sinkronisasi 3 spreadsheet, dan audit log.
- `api/*.js`: Endpoint Serverless kompatibel Vercel & server lokal (`/api/health`, `/api/organisasi`, `/api/proker`, `/api/kalender`, `/api/aspirasi`, `/api/admin`).
- `lib/auth.mjs`, `lib/calendar-logic.mjs`, `lib/storage.mjs`: Autentikasi HMAC-SHA256 dengan `jti`, hardening prototype-key (`Object.create(null)` + `Object.hasOwn`) + `ADMIN_ROLE_PASSWORDS` fail-closed, revokasi token asinkron (`isTokenRevoked`, `revokeSessionToken`, `verifyActiveSession`), same-origin guard (`verifySameOrigin` dengan `VERCEL` proxy check, normalisasi port, dan skema `APP_PUBLIC_URL`), mesin kalender `Asia/Makassar` (WITA), validasi ketat draf kalender (`validateCalendarDraftInput`), detektor 4 aturan bentrok + rutinan Rabu `HIMAKOM Day`, rate limiter per-key `windowMs`, pemulihan `readLocalJson`, dan adapter penyimpanan (`supabase` / `local_file` / `unconfigured_preview`).
- `data/*.json`: Tiga sumber data terpisah (`kalender-2027.json`, `organisasi-2027.json`, `proker-2027.json`) dan `profil-kabinet.json`. Status live per 2026-12-30: `Kalender HIMAKOM 2027` terbaca publik (`200 OK`, cocok 100%), sedangkan Google Sheet `Organigram` dan `Pendataan Proker` masih privat (`401 Unauthorized`, ditandai `pending_401_unauthorized` / tertunda dan bersumber sementara dari arsip Drive resmi).
- `supabase/schema_v3_2026-12-30.sql`: Skema PostgreSQL + RLS aktif di 15 tabel (termasuk `data_sync_sources` dan `admin_revoked_tokens`), 3 safe public/internal views (`org_positions_public`, `programs_public`, `attendance_sessions_public`), RPC `get_aspiration_status`, `check_calendar_conflict` (termasuk cek Rabu `HIMAKOM Day`), & `prune_expired_revoked_tokens`, constraint `internal_note <= 500` & format tiket `ASP-27-XXXXXX`, `set search_path = public` pada seluruh fungsi/trigger, serta trigger `updated_at` dan append-only `audit_logs`. (Berkas `schema_v1_*` dan `schema_v2_*` tetap disimpan utuh).
- `docs/DESIGN_v3_2026-12-30.md`, `docs/BACKEND_FULLSTACK_BRIEF_v3_2026-12-30.md`, `docs/AUDIT_REVISI_v3_2026-12-30.md`: Dokumentasi v3 lengkap (sintesis UI/UX Pro Max & 9 skill lokal, kontrak API v3, matriks RBAC, SQL v3, dan audit revisi). (Berkas `v1` dan `v2` tetap disimpan utuh sebagai arsip).
- `scripts/validate-data.mjs`: Validator otomatis (nama terkunci, zero PII, zero em dash, zero bentrok keras, tanggal Gregorian, kontras WCAG AA, monogram SVG, paritas simbol SQL v3, dan kebersihan git terhadap `.local-*.json`).

## Ringkasan Kemampuan Endpoint & Keamanan v3

- `GET /api/health`: Status layanan, versi `v3`, tanggal WITA (`Asia/Makassar`), mode penyimpanan, dan `sheets_status` untuk 3 spreadsheet terpisah.
- `GET /api/proker`: Mendukung filter `?unit=`, `?status=`, dan `?q=` serta menyertakan `sheet_sync_status: 'pending_401_unauthorized'`.
- `GET /api/aspirasi?ticket=ASP-27-XXXXXX`: Pelacakan status tiket publik tanpa PII (`ticket_code`, `target_unit`, `status`, `updated_at`), dengan rate limit terpisah (`aspirasi-ticket`), `400` jika format salah, `404` jika tidak ada, dan `503` jujur di mode `unconfigured_preview`.
- `POST /api/admin?action=logout` & `GET /api/admin?resource=session`: Revokasi token `jti` di server (`admin_revoked_tokens` / `.local-revoked-tokens.json`) sehingga token bekas logout langsung ditolak `401`. Pada mode `unconfigured_preview` saat revokasi persisten tidak tersedia, endpoint logout mengembalikan **`503`** (`{ ok: false, persisted: false, error: 'unconfigured_preview' }`).
- `GET /api/admin?resource=kalender` & `GET /api/admin?resource=audit`: Kalender internal pengurus (mencakup `Batal` dan non-publik) dan log audit terpaginasi (`?limit=1..100`).
- Perlindungan mutasi & rate limit: `verifySameOrigin` menolak `Origin: null` dan permintaan lintas-origin (`403`), bucket login gagal (`admin-login-fail`: 8/10m) dipisah dari request login (`admin-login-req`: 30/10m), `SECURITY_HEADERS` aktif pada `/api/*` di `scripts/dev-server.mjs`, dan `Cache-Control: no-store` pada endpoint `/api/aspirasi` serta `/api/admin`.

## Perintah Verifikasi (PowerShell 5.1)

```powershell
npm run validate    # Cek integritas data, PII guard, WITA, bentrok, kontras AA, SVG & SQL v3
npm run test:unit   # Jalankan 23 uji unit (kalender WITA & Rabu HIMAKOM Day, auth/revokasi jti, same-origin, rate limit, storage)
npm run build       # Build paket publik bersih ke dist/
npm run dev         # Jalankan server lokal full-stack (http://127.0.0.1:49270)
npm run test        # Jalankan rangkaian lengkap: validate + 23 uji unit + build + 16 blok / 19 kasus Playwright E2E
```

Catatan PowerShell 5.1: gunakan `;` atau `; if ($?) { ... }` saat merangkai perintah alih-alih `&&`:

```powershell
npm run validate; if ($?) { npm run test:unit }; if ($?) { npm run build }; if ($?) { npm run test }
```

## Konfigurasi Lingkungan & Kesiapan Produksi

1. Salin `.env.example` menjadi `.env.local` untuk pengujian lokal (jangan pernah commit `.env.local` maupun berkas `data/.local-*.json`).
2. Variabel penting di `.env.example`:
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: Koneksi database produksi Supabase.
   - `ADMIN_SESSION_SECRET`: String acak minimal 16 karakter (wajib di Vercel produksi; tidak ada secret fallback di lingkungan `VERCEL`).
   - `ADMIN_DEV_PASSWORD` dan/atau `ADMIN_ROLE_PASSWORDS` (JSON opsional per role, misal `{"superadmin_bph":"...","icrc":"..."}`): Kata sandi portal pengurus tahap pratinjau sebelum transisi ke Supabase Auth JWT.
   - `ALLOW_EPHEMERAL_STORAGE`: Biarkan kosong di produksi; bila env Supabase belum diisi di Vercel, pengiriman aspirasi dan cek tiket akan jujur mengembalikan `503` (`unconfigured_preview`).
   - `APP_PUBLIC_URL`, `APP_RELEASE_MODE`: Metadata rilis aplikasi (`pratinjau` secara default).
3. Untuk aktivasi database produksi, jalankan `supabase/schema_v3_2026-12-30.sql` di Supabase SQL Editor, lalu pasang variabel lingkungan pada dashboard Vercel. `vercel.json` sudah menyiapkan `cleanUrls: true`, CSP ketat tanpa `'unsafe-inline'` di `style-src`, dan bundling `data/**` untuk fungsi `/api/*.js`.
4. Status indeks mesin pencari saat ini memakai `noindex, nofollow` di HTML, `robots.txt`, `scripts/dev-server.mjs`, dan `vercel.json`. Cabut `noindex` hanya setelah pengurus resmi mengesahkan peluncuran publik.
