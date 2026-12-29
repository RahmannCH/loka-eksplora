---
version: 3.0
date: 2026-12-30
change_label: "v3.0: Penguatan Backend API Lokal, RBAC/Revokasi, UI/UX Pro Max, Mobile-Native, Motion Fisik, dan Audit Menyeluruh"
status: Terverifikasi Lokal (Menunggu Uji Hardware Fisik HP, Kredensial Supabase/Vercel Live, & Akses 2 Sheet Privat)
---

# Laporan Audit & Revisi Menyeluruh v3: Kabinet Loka Eksplora 2027

**Tanggal:** `2026-12-30`  
**Label Perubahan:** `v3.0: Penguatan Backend API Lokal, RBAC/Revokasi, UI/UX Pro Max, Mobile-Native, Motion Fisik, dan Audit Menyeluruh`

Dokumen ini merangkum audit menyeluruh lintas lapisan pada iterasi **v3** (Frontend, Mobile-Native, Motion Fisik, UI/UX Pro Max + 9 skill lokal, Backend API lokal, RBAC/Revokasi, Keamanan, SQL v3, Aksesibilitas, SEO, dan Pengujian Otomatis) dengan menjaga berkas `v1` dan `v2` tetap utuh sebagai arsip serta tidak memodifikasi repositori arsip periode 2025 yang bersifat baca-saja.

---

## 1. Hasil Verifikasi Sumber Eksternal (2026-12-30)

Tiga spreadsheet tetap **dipisahkan** sepenuhnya di berkas data, endpoint API, `SHEETS_STATUS_V3`, `sync-preview`, dan tabel SQL `public.data_sync_sources`:

| Sumber | ID / Referensi | Status HTTP Live (2026-12-30) | Keputusan & Penandaan v3 |
|---|---|---|---|
| **Google Sheet Kalender HIMAKOM 2027** | `1M0x-eWZWzLc1fiyfsQVz2tPiPi3q7M0admCrD_sVY7E` | **200 OK** (`text/csv`, 7.750 bytes) | Sinkron 100% dengan `data/kalender-2027.json` (13 agenda publik, 5 OPREC kategori `Rekrutmen`, 3 opsi MUKER `muker-2027`, zona waktu `Asia/Makassar`). Ditandai `public_ok`. |
| **Google Sheet Organigram** | `1_qfAhE3zbUNXIqi3OupS7NAqPa7tfeA7LGR029AQpG4` | **401 Unauthorized** | Masih privat. Data publik memakai `data/organisasi-2027.json` (`jabatan_saja`, DPO, 4 peran BPH, 7 departemen) dari arsip Drive resmi; sinkronisasi sheet otomatis ditandai **tertunda (`pending_401_unauthorized`)**. |
| **Google Sheet Pendataan Proker** | `1lBo3AOS3E1AR8tTb-bp3YR8RJ-goAqR27GHl9hXZgTE` | **401 Unauthorized** | Masih privat. Data publik memakai `data/proker-2027.json` (41 proker terverifikasi) dari rekap Drive resmi; sinkronisasi sheet otomatis ditandai **tertunda (`pending_401_unauthorized`)**. |
| **Google Drive `Doc Wakahima` & `File Kabinet`** | `1mRTfOAdBuRFRtXXnDL0pvhWEOO7NBQWv` & `1xExMJI9yReyWGxokl_u2MM2qSje4thNu` | **200 OK** | Menjadi sumber kebenaran Visi, 4 Misi, Landasan Gerak (`Koheren`, `Kolaboratif`, `Progresif`), definisi DPO/ICRC/PDH/KTA, dan nama terkunci (`Imagine Week of HIMAKOM`, `HIMAKOM Tech Club`). Draf internal/CV/GBHO belum disahkan tidak dipublikasikan. |

---

## 2. Daftar Celah v2 & Perbaikan Terverifikasi di v3

### 2.1 Backend API, Keamanan, RBAC & SQL v3 (`BE-v3-01` sampai `BE-v3-10`)

| ID | Celah yang Ditemukan | Perbaikan pada v3 & Berkas Terkait |
|---|---|---|
| **BE-v3-01** | Panjang `internal_note` UI/Admin (`500`) tidak seragam dengan batas potong diam-diam (`400`) di penyimpanan. | `lib/storage.mjs` dan `supabase/schema_v3_2026-12-30.sql` (`chk_aspirations_internal_note_len`) diselaraskan menjadi maksimal `500` karakter dan menolak `> 500` dengan HTTP `400`. |
| **BE-v3-02** | Logout admin sebelumnya hanya menghapus `sessionStorage` di klien tanpa mencabut token di server. | `lib/auth.mjs` menambahkan `jti` (`crypto.randomUUID()`) pada `signSessionToken` (mempertahankan `verifySessionToken` sinkron) dan `verifyActiveSession(req)` asinkron. `lib/storage.mjs` + `api/admin.js` menambahkan `POST /api/admin?action=logout`, `GET /api/admin?resource=session`, revokasi persisten `.local-revoked-tokens.json` (dengan pruning token kedaluwarsa) serta tabel `public.admin_revoked_tokens`. |
| **BE-v3-03** | Endpoint mutasi belum menegakkan pemeriksaan `Origin` dan `dev-server.mjs` belum memasang `SECURITY_HEADERS` pada rute `/api/*` maupun `Cache-Control: no-store`. | `lib/auth.mjs` menambahkan `verifySameOrigin(req)` yang menolak `Origin: null`, scheme non-http(s), dan host lintas-origin (`403`), sambil mengizinkan request non-browser tanpa header `Origin`. `scripts/dev-server.mjs` menerapkan `SECURITY_HEADERS` di `/api/*`, dan `api/aspirasi.js` / `api/admin.js` mengirim `Cache-Control: no-store`. |
| **BE-v3-04** | Bucket rate limit sebelumnya tidak memisahkan request sukses/gagal login dan cek tiket vs kirim aspirasi. | `api/admin.js` memisahkan `admin-login-req` (30/10m) dan `admin-login-fail` (8 gagal `401`/10m). `api/aspirasi.js` memisahkan `aspirasi-post` (10/10m) dan `aspirasi-ticket` (30/10m). |
| **BE-v3-05** | Belum ada pelacakan tiket aspirasi publik yang aman privasi dan filter `?status=` pada `/api/proker`. | `api/aspirasi.js` + `lib/storage.mjs` menyediakan `GET /api/aspirasi?ticket=ASP-27-XXXXXX` (hanya mengembalikan `{ ok, ticket_code, target_unit, status, updated_at }`, `503` pada `unconfigured_preview`, `400` format invalid, `404` tidak ditemukan). `api/proker.js` mendukung `?status=`. |
| **BE-v3-06** | `kadep` berisiko terpotong batas global `limit=100` pada Supabase jika filter dilakukan setelah query. | `listAspirasiRecords({ targetUnit })` di `lib/storage.mjs` meneruskan `target_unit=eq.*` langsung ke query Supabase dan menyaring store lokal. |
| **BE-v3-07** | Belum ada endpoint `/api/admin?resource=kalender` dan `/api/admin?resource=audit`; `kalender-check` belum menolak tanggal di luar 2027 maupun enum status invalid. | `api/admin.js` dan `lib/calendar-logic.mjs` (`validateCalendarDraftInput`) memvalidasi rentang `2027-01-01..2027-12-31` serta enum `Rencana | Ditunda | Batal`, menangani `Batal` secara bersih, dan membuka `GET ?resource=kalender` + `GET ?resource=audit&limit=1..100`. |
| **BE-v3-08** | `LOKA_LOCAL_STORE_DIR` berisiko ter-cache saat module load dan `.local-revoked-tokens.json` perlu dilindungi dari Git. | `getStoreFilePath(filename)` di `lib/storage.mjs` membaca `LOKA_LOCAL_STORE_DIR` per pemanggilan; `.gitignore` mengabaikan `data/.local-*.json`; `scripts/validate-data.mjs` memeriksa `git ls-files data/`. |
| **BE-v3-09** | `sync-preview` & `/api/health` perlu mencerminkan status 3 sheet secara eksplisit. | `SHEETS_STATUS_V3` disematkan di `api/health.js`, `api/admin.js` (`overview`, `kalender`, `sync-preview`), `api/organisasi.js`, dan `api/proker.js`. |
| **BE-v3-10** | Skema SQL membutuhkan tabel revokasi token, pelacakan 3 sheet, RPC tiket aman, RPC cek bentrok, dan `search_path` terkunci. | Dibuat `supabase/schema_v3_2026-12-30.sql` berisi 15 tabel, `data_sync_sources`, `admin_revoked_tokens` (RLS + `REVOKE ALL`), `get_aspiration_status`, `check_calendar_conflict`, serta `set search_path = public` di seluruh fungsi & trigger. |

### 2.2 Desain, Mobile-Native, Motion Fisik, Hidrasi & Aksesibilitas (`FE-v3-01` sampai `FE-v3-08`)

| ID | Celah yang Ditemukan | Perbaikan pada v3 & Berkas Terkait |
|---|---|---|
| **FE-v3-01** | Skill `ui-ux-pro-max` belum terpasang dan dieksekusi di lingkungan kerja. | Dipasang aman di `C:\Users\LENOVO\.agents\skills\ui-ux-pro-max`, dieksekusi via `search.py` (Swiss Modernism 2.0), dan diselaraskan dengan 9 skill lokal di `docs/DESIGN_v3_2026-12-30.md`. |
| **FE-v3-02** | Input `.field-row-2` di `/admin` berukuran `0.88rem` (~14px) yang memicu auto-zoom iOS, serta kurangnya aturan touch/hover gating. | `css/styles.css` dan `<meta name="viewport">` (`viewport-fit=cover, interactive-widget=resizes-content`) menerapkan `font-size: 1rem` (`>= 16px`) di semua `input, select, textarea`, `touch-action: manipulation`, `-webkit-tap-highlight-color: transparent`, gating `:hover` di `@media (hover: hover) and (pointer: fine)`, `env(safe-area-inset-*)`, dan `overscroll-behavior: contain` pada modal/drawer. |
| **FE-v3-03** | Motion fisik dialog/drawer dan press feedback belum eksplisit. | `css/styles.css` menerapkan `:active` (`100ms`, `scale(0.98)`/`0.99`), animasi masuk compositor-only (`modal-backdrop-in`, `modal-dialog-in`, `nav-drawer-in`), penutupan modal sinkron di `js/app.js`, dan penghormatan penuh `prefers-reduced-motion: reduce`. |
| **FE-v3-04** | `#statusBannerText`, Visi/Misi/Landasan, dan `#oprecLinkStatus` masih hardcoded di HTML alih-alih terhidrasi dari `profil-kabinet.json`. | Ditambahkan `banner_status_ringkas` pada `data/profil-kabinet.json` dan fungsi `hydrateProfil()` di `js/app.js` (termasuk validasi URL `https://` pada `tautan_oprec`). |
| **FE-v3-05** | Opsi `#draftStatus` di `admin/index.html` berisi `Berjalan`/`Selesai`, tombol logout admin belum mengunci status saat request berjalan, dan UI publik belum memiliki form cek tiket. | `#draftStatus` diubah ke `Rencana | Ditunda | Batal`; `#adminLogoutBtn` di `js/admin.js` memakai `try/finally` deterministik; `index.html` + `js/app.js` menambahkan `#ticketCheckForm`; `sync-preview` merender daftar `Status 3 Spreadsheet Terpisah`. |
| **FE-v3-06** | Kartu login `/admin` belum menampilkan monogram L-E versi latar terang. | `admin/index.html` menampilkan `assets/logo-loka-mono-navy.svg` (`.admin-login-logo`) pada latar terang, melengkapi `404.html`, sementara latar gelap `#021446` tetap memakai `logo-loka-mark.webp` dan `logo-loka-badge.webp`. |
| **FE-v3-07** | Lompatan heading `h2 -> h4` pada `<details>` di `#kalender`, serta belum adanya `inert` pada latar belakang saat `#detailModal` terbuka. | Heading di `#kalender` diubah menjadi `<h3>`; `js/app.js` menerapkan `setBackgroundInert(true/false)` pada `.status-bar`, `#siteHeader`, `#main`, dan `.site-footer`. |
| **FE-v3-08** | Copy antarmuka publik dan pesan error masih kaku di beberapa bagian. | Dirapikan ke Bahasa Indonesia santai teman sebaya ("kamu") dengan nol em dash (`\u2014`) di seluruh berkas. |

### 2.3 Perbaikan Lanjutan & Hardening Cycle 2 (`C2-01` sampai `C2-12`)

Hasil review mendalam menghasilkan perbaikan lanjutan lintas backend, SQL, UI admin, mobile-native, dan aksesibilitas berikut:

| ID | Temuan Audit Lanjutan | Perbaikan Terverifikasi pada Kode Aktual |
|---|---|---|
| **C2-01** | Kunci prototype (`toString`, `constructor`, `__proto__`) berpotensi lolos pada lookup objek biasa, dan `ADMIN_ROLE_PASSWORDS` kosong/rusak sempat berisiko fallback ke `ADMIN_DEV_PASSWORD`. | `lib/auth.mjs` membangun `RBAC_ROLES` lewat `Object.assign(Object.create(null), ...)` + `Object.hasOwn(...)`; `getExpectedAdminPassphrase` bersikap fail-closed (`null`) saat `ADMIN_ROLE_PASSWORDS` kosong atau JSON rusak tanpa fallback ke `ADMIN_DEV_PASSWORD`. |
| **C2-02** | Pengecekan bentrok perlu mencakup rutinan mingguan hari Rabu serta normalisasi `group_opsi` yang konsisten di JS dan SQL. | `lib/calendar-logic.mjs` (`hasWednesdayInRange`, `UTCDay === 3`) dan `supabase/schema_v3_2026-12-30.sql` (`extract(isodow from d) = 3`) menambahkan catatan otomatis `HIMAKOM Day (Rutinan Rabu)` (`severity: 'note'`, `himakom-day-rabu`) untuk setiap `Kegiatan Utama` yang menyentuh hari Rabu tanpa membentrokkan `Rutin vs Rutin`, serta menormalisasi `nullif(trim(lower(option_group)), '')`. |
| **C2-03** | `POST /api/admin?action=logout` di mode `unconfigured_preview` tidak boleh mengklaim token berhasil dicabut (`200`). | `api/admin.js` memeriksa hasil `revokeSessionToken()`; bila `!revokeRes.persisted` (mode `unconfigured_preview`), endpoint mengembalikan **`503`** (`{ ok: false, persisted: false, error: 'unconfigured_preview', message }`). |
| **C2-04** | `verifySameOrigin` perlu membatasi kepercayaan header proxy `x-forwarded-*`, menormalisasi port `:80`/`:443`, dan mencocokkan skema `APP_PUBLIC_URL`. | `lib/auth.mjs` hanya membaca `x-forwarded-host` / `x-forwarded-proto` saat `process.env.VERCEL` aktif, menormalisasi port standar lewat `normalizeHostWithProtocol`, dan memverifikasi kecocokan protokol + host terhadap `APP_PUBLIC_URL`. |
| **C2-05** | `validateCalendarDraftInput` belum memvalidasi ketat `jenis_kegiatan`, `kepastian_tanggal`, dan tipe string `group_opsi`. | `lib/calendar-logic.mjs` menolak nilai di luar `Kegiatan Utama \| Rutin / Sampingan`, `Pasti \| Opsi Kemungkinan`, atau `group_opsi` non-string dengan `400`. |
| **C2-06** | `readLocalJson` perlu aman dari file korup/non-array (`{}`/`null`), dan pruning rate limit perlu mempertahankan `windowMs` per kunci. | `lib/storage.mjs` memastikan `readLocalJson` pulih ke tipe `fallback` yang diharapkan, dan `pruneRateLimitMap` menyimpan `{ windowMs, timestamps }` per kunci (+ batas `MAX_RATE_LIMIT_KEYS`). |
| **C2-07** | Tabel `admin_revoked_tokens` di Supabase membutuhkan fungsi pembersihan token kedaluwarsa khusus service role. | `supabase/schema_v3_2026-12-30.sql` menambahkan RPC `public.prune_expired_revoked_tokens()` (`security definer`, `set search_path = public`, `revoke all from public, anon, authenticated`). |
| **C2-08** | Kotak masuk `/admin` belum memiliki toolbar filter status/unit/pencarian, dan `.inbox-existing-note` sempat duplikat saat edit; status hasil bentrok & refresh butuh penanda visual jelas. | `admin/index.html` + `js/admin.js` menambahkan `#inboxToolbar` (`#inboxStatusFilterBar`, `#inboxSearch`, `#inboxUnitFilter` tersembunyi untuk `kadep`), menyembunyikan `.inbox-existing-note` ketika `canUpdate` aktif, memberi kelas `form-status-err`/`form-status-warn`/`form-status-ok` pada `#conflictCheckResult`, serta indikator memuat pada `#adminRefreshBtn`. |
| **C2-09** | Drawer mobile `#siteNav` belum mengisolasi latar belakang dan viewport landscape `<= 480px` butuh ruang vertikal lebih hemat. | `js/app.js` memanggil `setNavBackgroundInert()` (`inert` pada `#main` dan `.site-footer` saat drawer terbuka di `<= 960px`); `css/styles.css` menambahkan `@media (max-width: 960px) and (max-height: 480px)`. |
| **C2-10** | Kontras `:focus-visible` di atas permukaan biru gelap `#021446` perlu ditingkatkan dan tap target link footer/kontak harus `>= 44px`. | `css/styles.css` menetapkan `outline-color: #93c5fd` untuk `:focus-visible` di `.site-footer`, `.oprec-box`, dan `.hero-emblem-card`, serta `min-height: 44px` pada `.brand`, `.channel-item a`, `.footer-col a`, dan `.footer-bottom a`. |
| **C2-11** | Pintasan `#jumpOprecBtn` perlu memindahkan fokus ke bagian kalender setelah menggulir. | `js/app.js` memindahkan fokus secara aksesibel ke `#kalenderTitle` (`tabindex="-1"`, `preventScroll: true`) dengan perilaku gulir yang menghormati `prefers-reduced-motion`. |
| **C2-12** | Setelah kirim aspirasi, pengguna butuh aksi salin kode dan cek cepat status tiket langsung di `#aspFeedback`. | `js/app.js` menambahkan `#copyTicketBtn` dan `#quickCheckTicketBtn` di `#aspFeedback`, dengan `scrollIntoView` yang menghormati `prefers-reduced-motion`. |

---

## 3. Ringkasan Cakupan Pengujian & Bukti Visual (`tests/` & `test-results/visual/`)

1. **Validator Otomatis (`scripts/validate-data.mjs`):**
   - Memindai berkas sumber, konfigurasi, JSON, SQL v3, dan dokumentasi untuk memastikan nol em dash (`\u2014`), nol branding periode lama, nol kebocoran PII (NIM, WA, email pribadi, tautan internal), nol typo nama terkunci, 13 agenda publik (5 OPREC, 3 MUKER, 0 bentrok keras), 41 proker, 7 departemen, kontras WCAG AA (`>= 4.5:1`), keutuhan `logo-loka-mono-navy.svg` & aset WebP, paritas simbol wajib `schema_v3_2026-12-30.sql`, dan kebersihan `git ls-files data/` dari file `.local-*.json`.
2. **Uji Unit (`tests/logic.test.mjs`, 23 kasus uji):**
   - Mencakup `getTodayWita`, `isValidIsoDate`, `computeEventStage`, `filterPublicEvents`, `evaluateConflicts` (4 aturan + Rabu `HIMAKOM Day` + `Ditunda` + `muker-2027` + normalisasi `group_opsi`), `resolveEventColors`, `computeDurationDays`, `verifySessionToken` + `VERCEL` env guard + prototype-key & `ADMIN_ROLE_PASSWORDS` fail-closed, `checkRateLimit` + `pruneRateLimitMap` per-key `windowMs`, `signSessionToken` `jti` + `revokeSessionToken`/`isTokenRevoked` + pruning + isolasi `LOKA_LOCAL_STORE_DIR`, batas `internal_note` 500 karakter + `readLocalJson` recovery, `validateCalendarDraftInput` (`jenis_kegiatan`, `kepastian_tanggal`, `group_opsi`, tanggal 2027, status), `verifySameOrigin` (`VERCEL` proxy check, normalisasi port `:80`/`:443`, skema `APP_PUBLIC_URL`), `getAspirasiByTicketPublic` (zero PII & `503` pada `unconfigured_preview`), `listAspirasiRecords({ targetUnit })`, serta respons `503` pada `POST /api/admin?action=logout` di mode `unconfigured_preview`.
3. **Playwright E2E, API Contract, A11y, SEO & Visual (`tests/e2e.spec.mjs`, 16 blok `test()` / 19 kasus uji):**
   - Menyelaraskan 4 viewport publik (`320px`, `390px`, `980px`, `1440px`), navigasi 1:1 + Escape + `inert` drawer, filter & modal terisolasi Proker dan Kalender + `#jumpOprecBtn` focus transfer, simulasi `Batal`/`Ditunda`/`Utama + Rutin`, keamanan server (`400`, `403`, `405`, `413`, `kadep` scoping), alur E2E Aspirasi -> `#copyTicketBtn`/`#quickCheckTicketBtn` -> Admin `#inboxToolbar` -> `internal_note` -> Audit -> Conflict Checker (`#conflictCheckResult`) -> `sync-preview` -> `staff` RBAC, stress test `break-ui` `320px`, halaman `404` & mode non-JS, kontrak API v3 (`/api/health`, `/api/organisasi`, `/api/proker`, `/api/kalender`, same-origin `403`), cek tiket publik tanpa PII (`#ticketCheckForm`), revokasi logout `jti -> 401`, serta audit aksesibilitas/SEO/mobile-native `/admin` (`320px` & `390px`, `font-size >= 16px`, `inert`, `:focus-visible`, heading hierarchy, monogram L-E terang & gelap).
4. **Tangkapan Layar Visual (`test-results/visual/`):**
   - `desktop-1440-top.png`, `desktop-1440-full.png`, `mobile-390-top.png`, `mobile-390-full.png`, `mobile-320-top.png`, `mobile-desktop-mode-980-top.png`, `admin-desktop.png`, `admin-login-mobile-390.png`, `admin-mobile-390.png`, dan `404-desktop.png`.

---

## 4. Pemisahan Tegas: Bukti Lokal/Playwright vs Keterbatasan Hardware & Layanan Live

Untuk menjaga akurasi laporan dan menghindari klaim berlebih, status verifikasi dipisahkan secara tegas menjadi dua kategori:

| Kategori | Apa yang Sudah Terverifikasi | Batas Jujur (Belum Teruji / Belum Aktif) |
|---|---|---|
| **Bukti Lokal & Playwright (Chromium)** | Validasi data/privasi/kontras/SQL v3, **23 unit test** ESM (`tests/logic.test.mjs`), build bersih ke `dist/`, dan **16 blok `test()` / 19 kasus uji** Playwright E2E + kontrak API + audit layout/tap target/font-size/heading/SEO/CSP di server lokal (`scripts/dev-server.mjs`, mode `local_file`). | Pengujian berjalan pada Chromium desktop & viewport emulasi (`320px`, `390px`, `980px`, `1440px`), bukan di atas perangkat fisik ponsel nyata. |
| **Perangkat HP Fisik Nyata** | Aturan CSS mobile-native (`1rem` input, `interactive-widget=resizes-content`, `touch-action: manipulation`, `@media (hover: hover)`, `safe-area-inset-*`, `overscroll-behavior: contain`) sudah terpasang dan dicek pada level CSS/DOM/viewport emulasi. | Belum diuji langsung pada perangkat keras iOS Safari (iPhone) atau Android Chrome fisik untuk memverifikasi perilaku keyboard virtual OS asli, notch/Dynamic Island fisik, momentum scroll sentuh asli, dan haptic/tap rendering nyata. |
| **Layanan Eksternal & Sheet Privat** | `Kalender HIMAKOM 2027` live terkonfirmasi `200 OK` dan cocok 100%; skema `supabase/schema_v3_2026-12-30.sql` dan konfigurasi `vercel.json` siap pakai. | Belum tersambung ke proyek Supabase live maupun deployment Vercel live (kredensial produksi belum diisi; mode `unconfigured_preview` akan mengembalikan `503` secara jujur). Dua Google Sheet privat (`Organigram` dan `Pendataan Proker`) masih `401 Unauthorized` dan ditandai `pending_401_unauthorized` / tertunda. |
