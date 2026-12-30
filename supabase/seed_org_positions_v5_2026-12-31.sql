-- =============================================================================
-- Kabinet Loka Eksplora 2027 (HIMAKOM FMIPA ULM)
-- Seed Jabatan & Sub-Bidang Organisasi v5 (2026-12-31)
-- Mode Publik: jabatan_saja (holder_name_private = null, show_person_public = false)
-- Sumber: data/organisasi-2027.json (100% sinkron, nol PII, nol nama fiktif)
-- =============================================================================

insert into public.org_positions (
  unit_code,
  title,
  sub_division,
  responsibilities,
  holder_name_private,
  show_person_public,
  sort_order
)
values
  -- Badan Pengurus Harian (BPH)
  (
    'BPH',
    'Ketua HIMAKOM',
    'KETUA',
    'Memimpin, mengoordinasikan, dan memastikan seluruh jalannya kepengurusan HIMAKOM selaras dengan visi, misi, AD/ART, dan landasan gerak Kabinet Loka Eksplora.',
    null,
    false,
    1
  ),
  (
    'BPH',
    'Wakil Ketua (ICRC & Kalender HIMAKOM)',
    'WAKIL',
    'Membawahi Internal Connections and Resource Control (ICRC) untuk mengoptimalkan SDM serta memantau koneksi dan kinerja pengurus, sekaligus mengelola Kalender HIMAKOM 2027.',
    null,
    false,
    2
  ),
  (
    'BPH',
    'Sekretaris Umum (1 & 2)',
    'SEKUM',
    'Mengelola pencatatan administratif surat menyurat, pemeliharaan sekretariat, basis data anggota HIMAKOM, serta mendampingi sekretaris kegiatan.',
    null,
    false,
    3
  ),
  (
    'BPH',
    'Bendahara Umum (1 & 2)',
    'BENDUM',
    'Mengelola iuran HIMAKOM, pencatatan dan transparansi keuangan, pengawasan langsung arus dana program kerja, serta mendampingi bendahara kegiatan.',
    null,
    false,
    4
  ),

  -- 7 Departemen (11 Bidang/Sub-Divisi)
  (
    'HR',
    'Staf Relasi Eksternal',
    'Staf Relasi Eksternal',
    'ORMAWA Visit, Company Visit, dan kemitraan lembaga.',
    null,
    false,
    10
  ),
  (
    'HR',
    'Staf Bisnis dan Kerja Sama',
    'Staf Bisnis dan Kerja Sama',
    'Code Commerce, merchandise (gantungan kunci, stiker, PDH, KTA), pendataan bisnis mahasiswa Ilkom, penyewaan inventaris, dan danusan.',
    null,
    false,
    11
  ),
  (
    'PSDM',
    'Staf Pengembangan',
    'Staf Pengembangan',
    'LKMM Pra Dasar, PKKMB, dan Training Organization.',
    null,
    false,
    20
  ),
  (
    'PSDM',
    'Staf Pemberdayaan',
    'Staf Pemberdayaan',
    'Suporteran, pemetaan kader, apresiasi staf dan wisudawan, serta forum angkatan.',
    null,
    false,
    21
  ),
  (
    'ORSE',
    'Staf Olahraga',
    'Staf Olahraga',
    'Pekan Minat Bakat, latihan rutin olahraga (badminton, voli, tenis meja, basket, futsal), dan Fun Run.',
    null,
    false,
    30
  ),
  (
    'ORSE',
    'Staf Kesenian',
    'Staf Kesenian',
    'Latihan rutin tari, olahraga elektronik, serta informasi konser dan seni budaya.',
    null,
    false,
    31
  ),
  (
    'SOSMA',
    'Staf Pengabdian Masyarakat',
    'Staf Pengabdian Masyarakat',
    'Pijar HIMAKOM (pengabdian desa dan implementasi bidang IT).',
    null,
    false,
    40
  ),
  (
    'SOSMA',
    'Staf Aksi Sosial',
    'Staf Aksi Sosial',
    'Kegiatan Rohani dan HIMAKOM Peduli (berbagi, donasi, tanggap sosial).',
    null,
    false,
    41
  ),
  (
    'KOMINFO',
    'Media & Publikasi',
    'Media & Publikasi',
    'Fun Post IG, Info Lomba dan Beasiswa, Feeds Activity Recap, Tech Pedia, Struktural Kabinet, dan Appreciation.',
    null,
    false,
    50
  ),
  (
    'HARMONI',
    'Momen & Kekeluargaan',
    'Momen & Kekeluargaan',
    'Imagine Week of HIMAKOM dan Rakat Keluarga HIMAKOM.',
    null,
    false,
    60
  ),
  (
    'PADI',
    'Keilmuan & Kompetisi',
    'Keilmuan & Kompetisi',
    'HIMAKOM Tech Club (Web, IoT, Cyber, Labs), HIMAKOM Cendekia, Borneo Youth Tech Competition (BYTECOMP), dan Kalender Akademik.',
    null,
    false,
    70
  )
on conflict (unit_code, title, coalesce(sub_division, '')) do update set
  responsibilities = excluded.responsibilities,
  holder_name_private = null,
  show_person_public = false,
  sort_order = excluded.sort_order,
  updated_at = now();
