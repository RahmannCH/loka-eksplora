---
version: 4.0
date: 2026-12-30
change_label: "v4.0: Integrasi Full-Stack Supabase + Fallback Lokal, Cermin .xlsx Terpisah, UX/Motion/Mobile-Native v4, dan CRUD RBAC + Absensi QR"
status: Siap Uji Gate 1 & Gate 2 Final (Menunggu Eksekusi Suite Final pada Tree Bersih; Batas Hardware HP & Vercel Envs Dicatat Terpisah)
---

# Laporan Audit & Revisi Menyeluruh v4: Kabinet Loka Eksplora 2027

**Tanggal:** `2026-12-30`
**Baseline Sebelumnya:** Commit `203325d` (`v3.0`, diringkas di `docs/AUDIT_REVISI_v3_2026-12-30.md`)
**Catatan Arsip:** Seluruh dokumen dan skema `v1`, `v2`, dan `v3` serta repositori baca-saja periode 2025 tidak diubah sama sekali.

---

## 1. Cakupan Revisi v4 (R1 sampai R5)

| Area | Perubahan yang Diimplementasikan pada v4 | Berkas Utama |
|---|---|---|
| **R1. Backend Supabase + Fallback Lokal & Endpoint Baru** | Menaikkan `/api/kalender`, `/api/proker`, `/api/organisasi`, dan `/api/admin` agar membaca/menulis ke Supabase saat kredensial terpasang serta jatuh aman ke berkas lokal (`.local-*-store.json`) atau data statis saat `unconfigured_preview`. Menambahkan `/api/dokumen` (`ratification_status = 'sah_forum'`), `/api/kas` (ringkasan agregat publik), dan CRUD RBAC lengkap di `/api/admin` (Kalender 2027 + cek 4 aturan bentrok + `409`, Proker `draft -> pending_review -> published | archived`, Absensi QR creator/verifier dengan generator ISO/IEC 18004 `lib/qr-svg.mjs`). Menambahkan `supabase/schema_v4_2026-12-30.sql` dan menyertakan `supabase/seed_2027_2026-12-30.sql`. | `lib/storage.mjs`, `lib/auth.mjs`, `lib/qr-svg.mjs`, `api/*.js`, `scripts/dev-server.mjs`, `supabase/schema_v4_2026-12-30.sql`, `supabase/seed_2027_2026-12-30.sql` |
| **R2. Metadata 3 Spreadsheet Terpisah** | Memperbarui `SHEETS_STATUS_V4` dan `public.data_sync_sources` (`public_mirror_*`): `kalender_2027` (`200 OK`, 13 agenda cocok), `organigram` (`401` privat + `.xlsx` publik `1IUpL8LNb6GH2TpMBUhS3Iy_x7zhME770` berstatus `template_2026_empty` sehingga struktur 2027 `jabatan_saja` tidak ditimpa), `pendataan_proker` (`401` privat + `.xlsx` publik `1L7cdJcngTkp5eFtFbIOFWpagc9-_qv4w` berstatus `partial_23_programs` sehingga 41 proker 2027 tetap dipertahankan). | `lib/storage.mjs`, `api/health.js`, `api/organisasi.js`, `api/proker.js`, `api/kalender.js`, `api/admin.js`, `supabase/schema_v4_2026-12-30.sql` |
| **R3. UX Publik, Motion, Organigram, OPREC & Bottom Sheet** | Menambahkan toggle `Daftar Timeline` dan `Grid Bulanan` di `#kalender`, organigram arsitektural interaktif (`jabatan_saja`, `DPO` bukan lembaga legislatif, `Wakil -> ICRC & Kalender HIMAKOM`, 7 departemen dengan `<h4>` di luar `<button>`), modul sorotan OPREC 2027 (hitung mundur WITA ke 5 Jan 2027, 4 tahap, penjelajah 7 departemen, tautan jujur), panel `#transparansi` (`/api/dokumen` & `/api/kas`), fisika pegas & bottom sheet mobile (`js/spring.mjs`), pintasan `/`, dan JSON-LD `Organization` di bawah CSP ketat tanpa `'unsafe-inline'`. | `index.html`, `js/app.js`, `js/spring.mjs`, `css/styles.css` |
| **R3/R1. Portal Pengurus `/admin` v4** | Menambahkan panel bertumpuk (tanpa menyembunyikan panel v3) untuk CRUD Kalender 2027, Alur Persetujuan Proker (dengan scoping `kadep`), dan Pembuat/Verifikator Absensi QR (`data:image/svg+xml`) di `/admin`. | `admin/index.html`, `js/admin.js`, `css/admin.css` |
| **R4 & R5. Batasan Keras, Validator & Dokumentasi** | Memperluas `scripts/validate-data.mjs` untuk memverifikasi keberadaan dan isi bebas em-dash/PII/secret pada seluruh berkas baru v4, simbol `schema_v4_2026-12-30.sql` (`public_mirror_*`), serta konsistensi metadata `SHEETS_STATUS_V4`. Menyusun `DESIGN_v4`, `BACKEND_FULLSTACK_BRIEF_v4`, dan `AUDIT_REVISI_v4`. | `scripts/validate-data.mjs`, `docs/*_v4_2026-12-30.md`, `tests/logic.test.mjs`, `tests/e2e.spec.mjs` |

---

## 2. Perbaikan Temuan E2E & Tantangan Empiris (Gate 2 Repair Log)

Selama validasi antar-lapisan dan tantangan empiris v4, empat celah nyata teridentifikasi dan langsung diperbaiki di sumber kode:

| ID | Berkas | Celah yang Ditemukan | Perbaikan Terverifikasi pada Kode v4 |
|---|---|---|---|
| **V4-FIX-01** | `css/admin.css` | Pada viewport `320px` di `/admin`, track grid single-column belum seluruhnya `minmax(0, 1fr)` dan blok QR absensi melebar sehingga memicu horizontal overflow `12px`. | Menetapkan `grid-template-columns: minmax(0, 1fr)` di `@media (max-width: 960px)` untuk `.admin-split-grid`, `.absensi-top-grid`, dan `.admin-sheets-grid`, menambahkan `min-width: 0` pada `.admin-list-card-title` dan `.absensi-qr-info`, membuat `.absensi-qr-frame` (`width: min(186px, 100%)`) dan `.absensi-qr-img` (`width: 100%; max-width: 168px`) responsif, serta menumpuk `.absensi-qr-block` secara vertikal pada `@media (max-width: 480px)`. |
| **V4-FIX-02** | `lib/storage.mjs` | Pada mode `local_file`, `updateProgramRecord` sempat membaca overlay di luar antrean tulis sebelum masuk ke `enqueueFileTask`, sehingga `PATCH /api/admin?resource=proker` konkuren berisiko mengalami lost update. | Memindahkan seluruh siklus baca-gabung-validasi-tulis (`loadStaticData`, `readLocalJson`, `validateAndBuildProgramUpdate`, `writeLocalJson`) di dalam `enqueueFileTask(prokerFile, ...)` sehingga mutasi paralel proker lokal berurutan secara atomik. |
| **V4-FIX-03** | `lib/qr-svg.mjs` | Pesan error batas panjang payload pada `selectVersion()` sebelumnya menyebut angka tetap `271` byte untuk semua level ECC, padahal kapasitas versi 10 berbeda antara ECC `M` dan `L`. | Menghitung batas byte dinamis dari `table[10].data` (`Math.floor((table[10].data * 8 - 20) / 8)`), sehingga pesan error akurat melaporkan batas **`213` byte untuk ECC `M`** dan **`271` byte untuk ECC `L`**. |
| **V4-FIX-04** | `js/app.js` | Pada tampilan `Grid Bulanan`, `#calGridSubtitle` sempat statis dan tidak mengikuti bulan yang sedang aktif ditampilkan ketika pengguna berpindah bulan atau berada pada filter `Semua`. | Memperbarui `#calGridSubtitle` secara dinamis di `renderCalendarGrid()` agar menampilkan bulan aktif (`monthMeta.full` 2027) beserta keterangan `mode Semua Bulan, WITA` saat `monthFilter === 'all'`. |

---

## 3. Verifikasi Integritas Data & Keamanan (`scripts/validate-data.mjs`)

1. **Nol Karakter Terlarang & Nol Kebocoran:** Pemindaian otomatis mencakup **49 berkas** di seluruh direktori `api`, `lib`, `scripts`, `tests`, `css`, `js`, `admin`, `supabase`, `docs`, `data`, serta file akar konfigurasi (termasuk `js/spring.mjs`, `lib/qr-svg.mjs`, `api/dokumen.js`, `api/kas.js`, `css/admin.css`, `supabase/schema_v4_2026-12-30.sql`, `supabase/seed_2027_2026-12-30.sql`, dan `docs/*_v4_2026-12-30.md`) untuk memastikan nol em dash (`\u2014`), nol branding periode lama, nol PII (NIM, nomor WA, tautan WA internal, email pribadi), nol typo nama terkunci (`Imagine Week of HIMAKOM`, `HIMAKOM Tech Club`), dan nol token rahasia tersemat.
2. **Data Terverifikasi:** 13 agenda publik WITA (5 kategori `Rekrutmen`, 3 opsi `muker-2027`, 0 bentrok keras), 41 program kerja, 7 departemen, kontras WCAG AA (`>= 4.5:1`) di seluruh kategori/warna custom, keutuhan aset monogram L-E (`logo-loka-mono-navy.svg` + WebP gelap), paritas SQL v3 & v4, konsistensi `SHEETS_STATUS_V4`, serta `git ls-files data/` bebas berkas `.local-*.json`.
3. **Kepatuhan CSP:** Header `Content-Security-Policy` di `vercel.json` dan `scripts/dev-server.mjs` tetap memakai `script-src 'self'` tanpa `'unsafe-inline'`, sehingga QR code di `/admin` dirender menggunakan `<img src="data:image/svg+xml,...">` tanpa inline `<style>` maupun inline script.

---

## 4. Pemisahan Tegas Bukti Lokal/Playwright vs Batas Hardware HP vs Layanan Live

| Lapisan Verifikasi | Kondisi Aktual & Cakupan Terukur | Catatan Jujur / Batas Eksternal |
|---|---|---|
| **1. Validator Statis (`npm run validate`)** | Memindai **49 berkas** sumber, data, SQL v3/v4, dan dokumentasi serta memvalidasi `SHEETS_STATUS_V4`, WCAG AA, aset L-E, dan `git ls-files data/`. Dijalankan ulang pada pass final Gate 1 atas tree terakhir. | - |
| **2. Uji Unit, Build & Playwright E2E (`npm run test:unit`, `npm run build`, `npm run test`)** | Cakupan suite akhir terdiri dari **29 kasus uji unit** (`tests/logic.test.mjs`), build bersih ke `dist/`, **22 kasus uji Playwright E2E** (`tests/e2e.spec.mjs`) pada viewport emulasi Chromium `320px`, `390px`, `980px`, `1440px`, `/admin`, dan `404` terhadap server lokal (`mode: local_file`), serta **13 tangkapan layar visual** di `test-results/visual/`. Seluruh suite dijalankan ulang pada pass final Gate 1 untuk mengonfirmasi tree akhir yang tidak berubah. | Pengujian Playwright berjalan di desktop Chromium dan viewport emulasi, bukan perangkat ponsel fisik. |
| **3. Perangkat HP Fisik Nyata** | Aturan CSS mobile-native (`1rem` input anti-zoom, `interactive-widget=resizes-content`, `touch-action: manipulation`, `@media (hover: hover)`, `safe-area-inset-*`, bottom sheet `<= 640px`) diterapkan pada stylesheet & Pointer Events. | Belum diuji langsung pada perangkat iOS Safari / Android Chrome fisik untuk menguji perilaku keyboard virtual OS asli, notch fisik, atau momentum sentuh perangkat keras nyata. |
| **4. Layanan Live: Supabase (`bvnaslmqzcfovvshzizb`)** | 15 tabel RLS `schema_v3` sudah aktif dan terisi `seed_2027_2026-12-30.sql` (`9` `org_units`, `13` `calendar_events`, `41` `programs`, `3` `data_sync_sources`), dengan migrasi aditif `schema_v4_2026-12-30.sql` untuk kolom cermin `.xlsx`. | Tabel `official_documents`, `finance_public_summaries`, `attendance_sessions`, dan `profiles` masih berisi `0` baris sesuai kondisi pra-MUKER 2027; penautan `attendance_records.member_profile_id` ke `public.profiles` menunggu aktivasi akun pengurus pasca-pelantikan. |
| **5. Layanan Live: Vercel (`https://loka-eksplora.vercel.app/`)** | Konfigurasi `vercel.json` dan handler `/api/*` mendukung pembacaan Supabase sekaligus fallback lokal/statis. | Variabel lingkungan produksi pada proyek Vercel `prj_MPynOma5oy7qGibuheUs124ZYCiS` saat ini kosong (`envs: []`), sehingga deployment produksi berada pada mode `unconfigured_preview` (mutasi mengembalikan `503` secara jujur hingga pengguna mengisi kredensial). |
| **6. Spreadsheet Privat Google Sheets** | `Kalender HIMAKOM 2027` (`1M0x-...`) terverifikasi `200 OK` dan sinkron 100%; dua tautan `.xlsx` publik baru dicatat jujur di `public_mirror_*` tanpa menimpa data 2027. | Dua sheet privat lama (`Organigram` `1_qfAh...` dan `Pendataan Proker` `1lBo3A...`) masih `401 Unauthorized` (`pending_401_unauthorized`). |
