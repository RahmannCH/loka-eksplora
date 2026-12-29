---
version: 2.0
date: 2026-12-30
change_label: Audit Menyeluruh UI/UX Anti-Slop, Integrasi Kalender 2027, Hardening API/RBAC/Vercel, dan SQL v2
status: Terverifikasi Lokal (Siap Konfigurasi Produksi Supabase & Vercel)
---

# Laporan Audit & Revisi Menyeluruh v2: Kabinet Loka Eksplora 2027

Dokumen ini mencatat hasil audit teknis, perbaikan menyeluruh lintas lapisan (Backend, Keamanan, SQL v2, UI/UX Anti-Slop, Aset Brand, dan Pengujian E2E/Visual), serta batas jujur antara fondasi lokal yang sudah terverifikasi dan integrasi eksternal yang masih menunggu konfigurasi produksi.

---

## 1. Ringkasan Pembandingan Sumber Referensi

Seluruh pembaruan v2 diselaraskan dengan tiga sumber acuan utama secara baca-saja (read-only):

1. **Arsip Portal Kabinet Periode 2025 (Pembanding Konseptual Lokal):**
   - Portal arsip lama bersifat statis penuh tanpa endpoint penyimpanan nyata, memakai angka statistik pengantar tanpa sumber data dinamis, dan memuat profil placeholder serta daftar tanya jawab generik.
   - Portal **Kabinet Loka Eksplora 2027** membuang seluruh statistik karangan, nama personal/foto fiktif (`mode_publik: "jabatan_saja"`), serta form simulasi, lalu menggantinya dengan API nyata, mesin kalender WITA (`Asia/Makassar`), dan panel admin berbasis peran (RBAC).
   - Dari pembandingan keterbacaan visual, Loka Eksplora v2 juga memperbaiki ritme daftar Program Kerja agar tidak menjadi dinding vertikal panjang di layar desktop.
2. **Google Sheet Kalender HIMAKOM 2027 (`1M0x-eWZWzLc1fiyfsQVz2tPiPi3q7M0admCrD_sVY7E`):**
   - Menjadi sumber tunggal bagi 13 agenda publik 2027 (termasuk 5 agenda kategori `Rekrutmen` untuk OPREC dan 3 opsi `MUKER` dengan `group_opsi: "muker-2027"`), aturan 4 kasus bentrok, prioritas warna custom atas warna kategori, serta daftar pengingat kegiatan yang belum memiliki tanggal pasti.
3. **Google Drive Publik HIMAKOM (`Doc Wakahima`: `1mRTfOAdBuRFRtXXnDL0pvhWEOO7NBQWv` & `File Kabinet`: `1xExMJI9yReyWGxokl_u2MM2qSje4thNu`):**
   - Menjadi rujukan struktur organisasi resmi (DPO sebagai Dewan Pertimbangan Organisasi dan bukan lembaga legislatif, BPH 4 peran dengan Wakil Ketua membawahi ICRC & Kalender HIMAKOM, serta 7 departemen: `HR`, `PSDM`, `ORSE`, `SOSMA`, `KOMINFO`, `HARMONI`, `PADI`), definisi glosarium (`PDH = Pakaian Dinas Harian`, `KTA = Kartu Tanda Anggota`), dan nama program terkunci (`Imagine Week of HIMAKOM`, `HIMAKOM Tech Club`).
   - Draf dokumen aturan organisasi yang belum disahkan forum resmi tidak dipublikasikan ke halaman web maupun skema publik (diblokir di lapisan SQL lewat status `sah_forum` dan dipindai oleh `scripts/validate-data.mjs`).

---

## 2. Audit UI/UX & Anti-AI-Slop (`antislop`, `antislop-ui`, `design-taste-frontend-v1`)

Audit dilakukan terhadap seluruh tampilan publik (`index.html`, `404.html`, `css/styles.css`, `js/app.js`), portal admin (`admin/index.html`, `js/admin.js`), serta inspeksi langsung atas berkas aset logo dan tangkapan layar hasil rendering Playwright.

### 2.1 Daftar Temuan & Perbaikan UI/UX (`UI-1` sampai `UI-7`)

| ID | Aturan / Prinsip | Kondisi Sebelumnya | Perbaikan di v2 & Alasan |
|---|---|---|---|
| **UI-1** | `R-27` (Loading & Error States) | `#orgContainer`, `#prokerList`, dan `#calendarList` kosong sebelum JS selesai; kegagalan fetch hanya mencetak `console.error`; `/admin` sempat berkedip menampilkan `#adminLoginSection` saat mengecek token `sessionStorage`. | Ditambahkan placeholder pemuatan jujur di DOM, `#dataErrorBanner` dengan tombol muat ulang `#dataRetryBtn`, serta `#adminLoadingSection` di `admin/index.html` dan `js/admin.js` agar bootstrap sesi tidak berkedip. |
| **UI-2** | `R-03` (Tap Target >= 44px) | Tombol `.btn-sm` (38px), `.filter-btn` (40px), `.month-btn` (38px), `.modal-close` (40x40px), `.rules-details summary` (32px), dan `.inbox-controls select` (38px) berada di bawah ambang nyaman sentuh mobile. | Seluruh kontrol interaktif utama dinaikkan menjadi `min-height: 44px` (`44x44px` pada `.modal-close`) dan diuji otomatis di seluruh viewport E2E. |
| **UI-3** | `R-05`, `R-14` & Ritme Halaman | `#prokerList` menumpuk 41 baris secara vertikal satu kolom di desktop (~3.000px monoton) tanpa jumlah per unit di tombol filter; 4 kotak `.bph-grid` tampak seragam tanpa hirarki peran. | Pada desktop (`>= 900px`), `.proker-list` ditata menjadi direktori 2 kolom rapi dengan garis pemisah tipis; tombol filter menampilkan hitungan nyata (`Semua (41)`, `BPH (8)`, `HR (6)`, dst.); BPH dipisah secara struktural menjadi 2 tingkat (`bph-tier-lead` untuk Ketua & Wakil/ICRC, `bph-tier-support` untuk Sekum & Bendum). |
| **UI-4** | `R-03` (Status Bar & Stabilitas Viewport) | `.status-bar` memakai kuning peringatan `#FEF3C7` yang terkesan seperti banner error permanen dan membungkus 4 baris di lebar `320px`; `.not-found-wrap` memakai `100vh`. | Teks `.status-bar` diringkas agar ringkas di layar kecil, warnanya diganti menjadi tint merek yang tenang (`#EAF0FA` dengan teks `#0D2F6E`, kontras 11.4:1), dan `.not-found-wrap` diganti menjadi `min-height: 100dvh`. |
| **UI-5** | Paritas Logo & Aset di `404.html` dan `/admin` | `404.html` tidak menampilkan logo Kabinet; `404.html` dan `admin/index.html` belum menyertakan tautan `favicon.ico` dan `apple-touch-icon.png`. | Dibuat `assets/logo-loka-mono-navy.svg` (monogram geometris `#021446` + `#134192` yang kontras di latar terang `#FFFFFF`) untuk `404.html`, sementara `logo-loka-mark.webp` tetap terkunci eksklusif di panel `#021446`. Tautan favicon & ikon Apple dilengkapi di semua halaman. |
| **UI-6** | Paritas Kalender & `/api/kalender` | `js/app.js` langsung mengambil JSON statis, baris kalender belum menampilkan pil catatan bentrok (`ev.konflik`) secara langsung, legenda belum menjelaskan override warna custom, dan `/admin` belum punya input `group_opsi` maupun `internal_note`. | `js/app.js` kini mengambil `/api/kalender` dengan fallback `/data/kalender-2027.json` (mendeteksi `isAlreadyEnrichedCalendar` agar tidak diolah dua kali), menampilkan pil ringkas bentrok (`Bentrok Keras`, `Cek Irisan Jadwal`, `Utama + Rutin`, `Opsi Beririsan`) pada `.event-row`, menjelaskan aturan warna garis di legenda + modal, dan melengkapi form `group_opsi` serta kolom `internal_note` di `/admin`. |
| **UI-7** | Kebersihan HTML, CSP & Copy Publik | `index.html` memiliki atribut inline `style=""`, `admin/index.html` mencetak kata sandi dev secara literal di teks UI, dan `#prokerSyncNote` memakai kata teknis internal. | Atribut inline `style=""` dipindahkan ke kelas CSS sehingga CSP `style-src` bisa ketat tanpa `'unsafe-inline'`; teks sandi literal dihapus dari HTML admin (tetap terdokumentasi di `.env.example` dan `README.md`); salinan `#prokerSyncNote` dirapikan menjadi bahasa publik yang wajar. |
| **UI-8** | Temuan Inspeksi Screenshot `admin-desktop.png` (`sync-preview` `c.label`) | Pada inspeksi visual tangkapan layar awal `admin-desktop.png`, panel hasil `Pratinjau Sinkronisasi Data` sempat menampilkan `"undefined: LULUS"` karena `js/admin.js` membaca properti yang berbeda dari `c.label` pada respons `/api/admin?resource=sync-preview`. | Diperbaiki di `js/admin.js` agar membaca `c.label \|\| c.name \|\| c.check \|\| c.id` serta menampilkan `summary.passed/summary.total` dengan bersih; E2E kini memverifikasi hasil panel tidak mengandung `"undefined"` dan menampilkan `"Zona waktu Asia/Makassar (WITA): LULUS"`. |

### 2.2 Checklist Delivery Gate (`antislop` + `antislop-ui`)

| Pemeriksaan Delivery Gate | Status | Bukti / Verifikasi |
|---|---|---|
| **DG-1: Zero horizontal overflow di 320px, 390px, 980px, 1440px** | **LULUS** | Terverifikasi oleh Playwright `documentElement.scrollWidth <= clientWidth` termasuk stress-test judul proker panjang tanpa spasi di `320px`. |
| **DG-2: Tap target minimum >= 44px pada kontrol interaktif** | **LULUS** | Diuji otomatis lewat `assertMinTapTargets` pada tombol filter proker, bulan kalender, navigasi desktop/drawer, tombol kirim aspirasi, dan tombol tutup modal. |
| **DG-3: Nol AI-slop visual (tanpa glow, glass blur, claymorphism, atau angka karangan)** | **LULUS** | Kanvas terang `#FFFFFF` / `#F5F7FB`, jangkar tunggal `#021446`, border structural `1px solid #DCE3EE`, fakta hero terhitung langsung dari JSON. |
| **DG-4: Loading, empty, dan error states jujur** | **LULUS** | Placeholder muat awal, empty state untuk pencarian proker & bulan Mei kosong, `#dataErrorBanner` dengan retry, serta `#adminLoadingSection`. |
| **DG-5: Kontras WCAG AA (>= 4.5:1) di seluruh pasangan teks dan warna kalender** | **LULUS** | Diperiksa otomatis oleh `scripts/validate-data.mjs` untuk seluruh 11 kategori dan 8 warna custom (termasuk Kuning `#FEF08A` + `#1E293B`). |
| **DG-6: Aksesibilitas keyboard, `focus-visible`, CSP ketat, zero em dash, zero PII** | **LULUS** | 0 pelanggaran CSP di Playwright (tanpa `unsafe-inline` di `style-src`), focus trap modal + Escape aktif, dan `npm run validate` memindai 29 berkas tanpa temuan. |

---

## 3. Audit Backend, RBAC, Logika Kalender, Vercel & SQL v2 (`BE-1` sampai `BE-10`)

| ID | Tingkat | Area | Temuan & Solusi Implementasi v2 |
|---|---|---|---|
| **BE-1** | **HIGH** | `lib/auth.mjs` | Menghilangkan secret penandatanganan fallback di lingkungan `VERCEL` / `production`. Jika `ADMIN_SESSION_SECRET` (>= 16 karakter) atau `SUPABASE_SERVICE_ROLE_KEY` tidak terpasang di produksi, login mengembalikan `503` dan verifikasi token selalu mengembalikan `null`. |
| **BE-2** | **HIGH** | `api/admin.js`, `lib/auth.mjs` | Pembandingan kata sandi kini menggunakan hash SHA-256 + `crypto.timingSafeEqual`, mendukung peta sandi per peran opsional lewat `ADMIN_ROLE_PASSWORDS` (dengan fallback `ADMIN_DEV_PASSWORD` dan `503` di `VERCEL` bila kosong), serta dibatasi `checkRateLimit` (maksimal 8 percobaan per 10 menit per IP -> `429`). |
| **BE-3** | **HIGH** | `api/admin.js`, `js/admin.js` | Menyamakan perilaku RBAC dengan RLS Supabase: `kadep` disaring sesuai `session.unit_code` (divalidasi terhadap 7 kode departemen resmi), dan peran tanpa `aspirasi:read` atau `audit:read` menerima `null` (`summary.total_aspirasi: null`, `summary.aspirasi_baru: null`) alih-alih `0` atau `[]` palsu; UI admin menampilkan `"Terbatas"` dengan aman. |
| **BE-4** | **HIGH** | `vercel.json`, `lib/storage.mjs` | Menambahkan `"cleanUrls": true` (agar `/admin` berjalan bersih), `"functions": { "api/*.js": { "includeFiles": "data/**" } }` agar folder `data/` ikut terbundel ke Vercel Serverless, fallback `process.cwd()` pada `resolveDataDir()`, serta menghapus `'unsafe-inline'` dari `style-src` CSP. |
| **BE-5** | **MEDIUM** | `lib/auth.mjs` | `verifySessionToken` kini mewajibkan tepat 2 segmen (`parts.length === 2`) untuk menolak token multi-titik serta memvalidasi tipe `name`, `iat`, `exp`, `role`, dan `unit_code`. |
| **BE-6** | **MEDIUM** | `lib/storage.mjs`, `api/aspirasi.js` | Menambahkan pemangkasan entri kadaluarsa (`pruneRateLimitMap`) pada `rateLimitMap` agar memori tidak tumbuh tanpa batas, dan hanya membaca header `x-forwarded-for` saat `process.env.VERCEL` aktif. |
| **BE-7** | **MEDIUM** | `lib/storage.mjs`, `api/admin.js`, `api/aspirasi.js` | Menambahkan antrean tulis berurutan per berkas (`enqueueFileTask`) di mode `local_file`, memakai `crypto.randomUUID()` untuk `audit_logs.id`, menyamakan audit `before_data` & `actor_label` pada mode `supabase`, menolak patch kosong (`400`), memvalidasi format UUID sebelum query Supabase, dan menghapus kebocoran `err.message` pada respons `500`. |
| **BE-8** | **MEDIUM** | `lib/calendar-logic.mjs`, `api/kalender.js`, `api/admin.js` | Menambahkan `isValidIsoDate` untuk menolak tanggal rollover (misal `2027-02-30`), fallback warna kategori AA (`#475569` / `#FFFFFF`), validasi `?bulan=` (`400` jika di luar `1..12`), menyertakan `warna_custom` pada respons `/api/kalender`, serta menambahkan endpoint `GET /api/admin?resource=aspirasi` dan `POST /api/admin?resource=sync-preview`. |
| **BE-9** | **MEDIUM** | `scripts/dev-server.mjs` | Memblokir seluruh akses segmen berawalan titik (`.env.example`, `.local-*-store.json`) dengan `403`, mengembalikan `400` untuk JSON rusak dan `413` untuk payload > 64KB, serta menyamakan header keamanan & CSP dengan `vercel.json`. |
| **BE-10** | **HIGH** | `supabase/schema_v2_2026-12-30.sql` | Membuat skema baru v2 (tanpa menimpa v1): mencabut akses `SELECT` anon langsung ke tabel `programs` dan `org_positions` serta menyediakan view aman `programs_public`, `org_positions_public`, dan `attendance_sessions_public` (melindungi `pic_internal`, `budget_estimate_idr`, `holder_name_private`, dan `qr_secret`); menambahkan kebijakan RLS eksplisit di seluruh 13 tabel + `UPDATE` policy `aspirations`, kolom `actor_label` dan trigger append-only pada `audit_logs`, trigger `updated_at`, serta `CHECK` domain (tahun 2027, anonimitas, `sah_forum`, ketersediaan inventaris). |

---

## 4. Inventaris Bukti Visual & Hasil Pengujian Terakhir

### 4.1 Tangkapan Layar Visual (`test-results/visual/`)

Seluruh 8 tangkapan layar segar hasil Playwright berada di direktori `test-results/visual/`:
1. `test-results/visual/desktop-1440-top.png` (above-the-fold desktop 1440px, status bar `#EAF0FA`, header flat, hero asimetris dengan logo `#021446`).
2. `test-results/visual/desktop-1440-full.png` (halaman penuh desktop 1440px, direktori Proker 2 kolom, BPH 2 tingkat, kalender 2027, form aspirasi, dan footer).
3. `test-results/visual/mobile-390-top.png` (above-the-fold mobile 390px, zero horizontal overflow).
4. `test-results/visual/mobile-390-full.png` (halaman penuh mobile 390px, tombol filter >= 44px dan baris ringkas).
5. `test-results/visual/mobile-320-top.png` (layar sangat kecil 320px, status bar rapi 1 sampai 2 baris tanpa overflow).
6. `test-results/visual/mobile-desktop-mode-980-top.png` (mode desktop 980px di perangkat mobile, layout grid tetap stabil).
7. `test-results/visual/admin-desktop.png` (portal pengurus terautentikasi: KPI, kotak masuk aspirasi dengan `internal_note`, validator bentrok, hasil `sync-preview` bersih tanpa `undefined`, dan audit log).
8. `test-results/visual/404-desktop.png` (halaman 404 dengan `100dvh` dan `assets/logo-loka-mono-navy.svg` di atas panel terang).

### 4.2 Ringkasan Hasil Uji (`npm run validate`, Unit, Build, dan Playwright E2E)

- **Validator Data & Keamanan Konten (`npm run validate`):** LULUS, 13 agenda publik WITA (0 bentrok keras), 41 proker terverifikasi, 7 departemen, 0 PII, 0 em dash, seluruh berkas dipindai, seluruh warna kategori & custom lolos WCAG AA.
- **Uji Unit (`npm run test:unit`):** **10/10 lulus** (`getTodayWita`, `isValidIsoDate` menolak `2027-02-30`, `computeEventStage`, `filterPublicEvents`, `evaluateConflicts` 4 aturan + pengecualian `Ditunda` + `Opsi` vs `Pasti` + `Opsi` beda grup, `resolveEventColors` + fallback AA, `computeDurationDays`, `verifySessionToken` + `VERCEL` tanpa secret + `ADMIN_ROLE_PASSWORDS`, serta `ALLOWED_ASPIRASI_UNITS` + `checkRateLimit`).
- **Build Produksi (`npm run build`):** LULUS bersih ke `dist/` (hanya aset publik yang diizinkan, tanpa `.local-*-store.json`, `docs/`, `supabase/`, atau `tests/`).
- **Playwright End-to-End (`npm run test`):** **12/12 skenario E2E lulus** (4 viewport + tap targets + gambar + 0 console/CSP error, navigasi 1:1 + Escape mobile, filter/search/empty/modal Proker terisolasi, kalender 12 bulan + 5 OPREC + 3 MUKER + custom color + Mei kosong, simulasi UI `Batal`/`Ditunda`/`Utama + Rutin`, keamanan `/api/kalender?bulan=13` `400` + blokir dot-file `403`, alur penuh Aspirasi -> Admin `superadmin_bph` -> `internal_note` -> Audit Log -> Conflict Checker `muker-2027` & `2027-02-30` -> `sync-preview` -> login `staff` `"Terbatas"`, stress test `break-ui` 320px, dan `404.html` + mode tanpa JavaScript).

---

## 5. Batas Kejujuran: Fondasi Lokal Terverifikasi vs Integrasi Eksternal

| Status | Cakupan | Keterangan Jujur |
|---|---|---|
| **Fondasi Lokal Terverifikasi** | Seluruh HTML, CSS, ESM client/server, 6 Vercel API handlers, logika kalender WITA, validator data, `vercel.json`, `supabase/schema_v2_2026-12-30.sql`, 10 unit test, dan 12 E2E test + 8 tangkapan layar. | Berjalan penuh dan lulus seluruh pengujian pada `node scripts/dev-server.mjs` dengan mode penyimpanan `local_file`. |
| **Integrasi Eksternal Belum Dihubungkan** | Instance Supabase live (tabel + proyek SQL Editor), deployment Vercel live beserta Environment Variables produksi, dan sinkronisasi otomatis Google Sheets API. | Skema SQL v2 dan kontrak kode siap pakai tersedia, namun belum dieksekusi ke proyek Supabase maupun dideploy ke domain Vercel live. Tanpa env produksi, mode `unconfigured_preview` di Vercel secara sengaja mengembalikan `503` jujur daripada berpura-pura menyimpan data. |
