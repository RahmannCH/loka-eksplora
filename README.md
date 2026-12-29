# Kabinet Loka Eksplora 2027 (HIMAKOM FMIPA ULM)

Portal publik dan fondasi sistem operasional full-stack **Kabinet Loka Eksplora** (Himpunan Mahasiswa Ilmu Komputer, FMIPA Universitas Lambung Mangkurat, Periode 2027).

## Struktur Proyek

- `index.html`, `404.html`, `css/styles.css`, `js/app.js`: Website publik anti-slop bergaya editorial ("Atlas Kampus") dengan loading/error state, filter struktur, direktori proker 2 kolom (desktop), dan kalender WITA 2027.
- `admin/index.html`, `js/admin.js`: Portal Pengurus internal (login RBAC per peran & unit `kadep`, kotak masuk aspirasi + catatan internal, validator bentrok kalender 4 aturan, pratinjau sinkronisasi data, dan audit log).
- `api/*.js`: Endpoint Serverless kompatibel Vercel & server lokal (`/api/health`, `/api/kalender`, `/api/proker`, `/api/organisasi`, `/api/aspirasi`, `/api/admin`).
- `lib/auth.mjs`, `lib/calendar-logic.mjs`, `lib/storage.mjs`: Autentikasi HMAC + timing-safe compare, mesin kalender `Asia/Makassar` (WITA), validasi tanggal Gregorian, detektor 4 aturan bentrok, rate limiter, dan adapter penyimpanan.
- `data/*.json`: Tiga sumber data terpisah (`kalender-2027.json`, `organisasi-2027.json`, `proker-2027.json`) dan `profil-kabinet.json`.
- `supabase/schema_v2_2026-12-30.sql`: Skema PostgreSQL + RLS lengkap di 13 tabel + public views aman (`programs_public`, `org_positions_public`, `attendance_sessions_public`) + trigger `updated_at` & append-only `audit_logs`. (Versi awal tetap disimpan utuh di `supabase/schema_v1_2026-12-30.sql`).
- `docs/AUDIT_REVISI_v2_2026-12-30.md`, `docs/DESIGN_v2_2026-12-30.md`, `docs/BACKEND_FULLSTACK_BRIEF_v2_2026-12-30.md`: Dokumentasi revisi v2, sistem desain, dan arsitektur backend. (Dokumen `v1` tetap disimpan utuh sebagai arsip).
- `scripts/validate-data.mjs`: Validator otomatis (nama terkunci, zero PII, zero em dash, zero bentrok keras, tanggal Gregorian, dan kontras WCAG AA).

## Perintah Verifikasi (PowerShell 5.1)

```powershell
npm run validate    # Cek integritas data, PII guard, WITA, bentrok, kontras AA
npm run test:unit   # Jalankan 10 uji unit logika kalender, auth RBAC, dan rate limit
npm run build       # Build paket publik bersih ke dist/
npm run dev         # Jalankan server lokal full-stack (http://127.0.0.1:49270)
npm run test        # Jalankan rangkaian lengkap: validate + unit + build + 12 Playwright E2E
```

Catatan PowerShell 5.1: gunakan `;` atau `; if ($?) { ... }` saat merangkai perintah alih-alih `&&`:

```powershell
npm run validate; if ($?) { npm run test:unit }; if ($?) { npm run build }; if ($?) { npm run test }
```

## Konfigurasi Lingkungan & Kesiapan Produksi

1. Salin `.env.example` menjadi `.env.local` untuk pengujian lokal (jangan pernah commit `.env.local`).
2. Variabel penting di `.env.example`:
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: Koneksi database produksi Supabase.
   - `ADMIN_SESSION_SECRET`: String acak minimal 16 karakter (wajib di Vercel produksi; tidak ada secret fallback di lingkungan `VERCEL`).
   - `ADMIN_DEV_PASSWORD` dan/atau `ADMIN_ROLE_PASSWORDS` (JSON opsional per role, misal `{"superadmin_bph":"...","icrc":"..."}`): Kata sandi portal pengurus tahap pratinjau sebelum transisi ke Supabase Auth JWT.
   - `ALLOW_EPHEMERAL_STORAGE`: Biarkan kosong di produksi; bila env Supabase belum diisi di Vercel, pengiriman aspirasi akan jujur mengembalikan `503` (`unconfigured_preview`).
   - `APP_PUBLIC_URL`, `APP_RELEASE_MODE`: Metadata rilis aplikasi (`pratinjau` secara default).
3. Untuk aktivasi database produksi, jalankan `supabase/schema_v2_2026-12-30.sql` di Supabase SQL Editor, lalu pasang variabel lingkungan pada dashboard Vercel. `vercel.json` sudah menyiapkan `cleanUrls: true`, CSP ketat tanpa `'unsafe-inline'` di `style-src`, dan bundling `data/**` untuk fungsi `/api/*.js`.
4. Status indeks mesin pencari saat ini memakai `noindex, nofollow` di HTML, `robots.txt`, `scripts/dev-server.mjs`, dan `vercel.json`. Cabut `noindex` hanya setelah pengurus resmi mengesahkan peluncuran publik.
