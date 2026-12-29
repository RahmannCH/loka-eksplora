# Backend & Full-Stack Architecture Brief v1 (2026-12-30)

**Proyek:** Portal Publik & Sistem Operasional Kabinet Loka Eksplora (HIMAKOM FMIPA ULM 2027)  
**Zona Waktu Sistem:** `Asia/Makassar` (WITA, UTC+8)  
**Status Dokumen:** Blueprint v1 siap eksekusi bertahap

---

## 1. Prinsip Arsitektur

1. **Tiga Spreadsheet Tetap Terpisah:** Kalender HIMAKOM 2027, Organigram HIMAKOM, dan Pendataan Program Kerja HIMAKOM tidak pernah digabung. Masing-masing punya kontrak validasi dan tombol sinkronisasi independen.
2. **PII Guard di Lapisan Validator & API:** Publik dilarang menerima NIM, nomor WhatsApp pribadi, email pribadi, atau link grup WA internal. Skema database memisahkan kolom internal (`private`) dari tampilan publik (`public views` / `RLS`).
3. **Publik Cepat & Tahan Beban, Internal Aman Berbasis Role:** Halaman publik bisa disajikan cepat (static/cached JSON + API) dengan biaya **Rp 0**, sementara fitur dinamis (Aspirasi, Panel Pengurus, Approval, Audit Log, Absensi QR) berjalan lewat Serverless API + PostgreSQL (Supabase).
4. **Honest Storage Fallback:** Di lingkungan lokal/pengembangan atau sebelum kredensial Supabase diisi, API berjalan dengan penyimpanan lokal terverifikasi (`local-file` adapter di dev) atau mengembalikan status konfigurasi yang jujur (tidak pernah berpura-pura tersimpan ke database produksi jika belum tersambung).

---

## 2. Stack & Estimasi Biaya

| Lapisan | Teknologi | Alasan | Estimasi Biaya |
|---|---|---|---|
| Frontend Publik & Portal Admin | HTML/CSS/ESM modular + Vercel Static | Zero bloat, LCP cepat di HP kampus, mudah dirawat pengurus angkatan berikutnya | **Rp 0** (Vercel Hobby) |
| Backend API | Vercel Serverless Functions (`/api/*`) / Node.js 22 HTTP adapter lokal | Kontrak request/response 100% sama antara `npm run dev` lokal dan deploy Vercel | **Rp 0** (Vercel Hobby) |
| Database + Auth + RLS | Supabase PostgreSQL | Postgres sungguhan, Row Level Security bawaan, Auth email/magic link siap pakai | **Rp 0** (Free Tier: 500 MB DB, 50.000 MAU) |
| Penyimpanan Dokumen/Foto | Google Drive Resmi (read-only publik) atau Cloudflare R2 | Hindari beban file besar di DB | **Rp 0** (R2 10 GB gratis) |
| Domain Kustom (Opsional) | `himakom-ulm.or.id` / subdomain `.vercel.app` | Mulai gratis di `loka-eksplora.vercel.app`, upgrade domain kapan saja | Rp 0 (atau ~Rp 150rb-250rb/tahun) |

---

## 3. Role-Based Access Control (RBAC)

| Role | Hak Akses Utama | Batasan |
|---|---|---|
| `superadmin_bph` (Ketua & Wakil) | Semua modul, approval publikasi, manajemen role, audit log, konfigurasi rilis | Setiap aksi tercatat di `audit_logs` |
| `icrc` (Wakil / Tim ICRC) | Kelola kalender, cek bentrok, pantau kehadiran & kinerja pengurus, lihat aspirasi | Tidak bisa ubah transaksi kas bendahara |
| `sekum` (Sekretaris Umum) | Kelola surat/notulensi, basis data anggota internal, arsip dokumen aturan, inventaris | Publikasi aturan ke web butuh status `sah_forum` |
| `bendum` (Bendahara Umum) | Input arus kas internal & terbitkan ringkasan agregat transparansi keuangan | Daftar penunggak iuran dilarang masuk tabel publik |
| `kadep` (7 Kepala Departemen) | Input/edit draft proker & usulan jadwal departemen sendiri, baca aspirasi tujuan departemennya | Draft tidak langsung tayang publik sebelum `approved` |
| `staff` (Staf Pengurus) | Baca jadwal internal, isi presensi QR, lihat notulensi rapat | Read-only pada data lintas departemen |
| `public` (Anonim / Mahasiswa) | Baca data publik (`published`), kirim aspirasi (rate-limited), lihat info OPREC & kalender publik | Nol akses ke data internal/PII |

---

## 4. Kontrak API (`/api/*`)

### Endpoint Publik
- `GET /api/health`: status server, mode penyimpanan (`supabase` / `local-file`), zona waktu (`Asia/Makassar`), versi skema.
- `GET /api/kalender`: daftar agenda publik (`tampil_publik = true` dan `status != Batal`), dilengkapi hasil kalkulasi `tahap` (WITA) dan `catatan_bentrok`. Mendukung query `?bulan=1..12&kategori=...`.
- `GET /api/proker`: daftar proker publik (`publish_status = published`). Mendukung query `?unit=HR|PSDM|...&q=...`.
- `GET /api/organisasi`: struktur jabatan publik (`mode_publik = jabatan_saja`, otomatis menyaring kolom nama/foto jika flag belum dibuka).
- `POST /api/aspirasi`:
  - Body: `{ nama?: string, tujuan: string, pesan: string, anonim?: boolean }`
  - Validasi ketat: `tujuan` wajib masuk daftar unit valid, `pesan` 10 sampai 1000 karakter, rate limit per IP (5 kirim per 10 menit), sanitasi teks polos (anti XSS).
  - Respons `201 Created`: `{ ok: true, id, ticket_code, storage_mode, created_at, message }`.

### Endpoint Internal Pengurus (`/api/admin/*`)
Semua endpoint `/api/admin/*` wajib melewati header `Authorization: Bearer <token>` (sesi Supabase JWT di produksi, atau token sesi HMAC lokal di mode dev).

- `POST /api/admin/login`: autentikasi pengurus -> mengembalikan sesi + role + profil minimal.
- `GET /api/admin/overview`: ringkasan jumlah aspirasi masuk, status kelengkapan kalender, hasil cek bentrok keras, dan 10 log audit terakhir.
- `GET /api/admin/aspirasi` & `PATCH /api/admin/aspirasi`: lihat kotak masuk aspirasi + ubah status (`masuk` -> `diproses` -> `selesai`) + catatan tindak lanjut (otomatis tulis `audit_logs`).
- `POST /api/admin/kalender/validate`: uji draf agenda baru terhadap aturan bentrok 4 kasus sebelum disimpan.
- `POST /api/admin/sync/preview`: pratinjau validasi 3 sumber data terpisah (Kalender, Organigram, Proker) lengkap dengan detektor PII dan nama terkunci.

---

## 5. Urutan Rollout Fitur Operasional 2027

1. **Minggu 1 (Menjelang 5 Jan 2027):** Web publik Loka Eksplora + Kalender 2027 + Info OPREC + Endpoint `/api/aspirasi` & Portal Pengurus dasar.
2. **Februari - Maret 2027 (Pasca-OPREC, Pra-MUKER):** Aktivasi Supabase Auth untuk BPH/Kadep terpilih, modul Arsip Dokumen Aturan (hanya dokumen `sah_forum`), dan sync penuh 49 proker dari Sheet Pendataan Proker.
3. **April - Mei 2027 (Pasca-MUKER):** Modul **Absensi QR** (token dinamis 10 menit + anti titip absen) dan **Notulensi Rapat** terhubung ke ICRC & Sekum.
4. **Mei - Juni 2027:** Modul **Kas & Transparansi Keuangan** (input internal Bendum -> ringkasan agregat publik).
5. **Juni - Agustus 2027:** Modul **Inventaris & Penyewaan Barang** (Sekum + HR Staf Bisnis).

---

## 6. Variabel Lingkungan Produksi (`.env.example`)

```env
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_ROLE_KEY=eyJ...
ADMIN_DEV_PASSWORD=ganti-hanya-untuk-lokal
APP_PUBLIC_URL=https://loka-eksplora.vercel.app
APP_RELEASE_MODE=pratinjau
```

*Penting:* Jangan pernah commit `.env` atau `SUPABASE_SERVICE_ROLE_KEY` ke GitHub.
