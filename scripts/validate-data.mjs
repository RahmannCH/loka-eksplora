import { readdir, readFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateConflicts, filterPublicEvents, isValidIsoDate } from '../lib/calendar-logic.mjs';
import { SHEETS_STATUS_V4 } from '../lib/storage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

// Construct forbidden-pattern regexes dynamically so this validator never self-matches
const RE_OLD_BRAND = new RegExp('rahman' + '\\s*25', 'i');
const RE_NIM = new RegExp('\\b2511016' + '\\d{6}\\b');
const RE_WA_LINK = new RegExp('chat\\.whatsapp' + '\\.com', 'i');
const RE_PHONE = new RegExp('\\b08\\d{8,12}\\b');
const RE_ULM_EMAIL = new RegExp('[a-z0-9._%+-]+@(student|mhs)\\.ulm' + '\\.ac\\.id', 'i');
const RE_GMAIL = new RegExp('[a-z0-9._%+-]+@gmail' + '\\.com', 'gi');
const RE_TYPO_IMAGINE = new RegExp('Imagene' + '\\s+Week', 'i');
const RE_TYPO_HTC = new RegExp('\\bHima\\s+Tech' + '\\s+Club\\b', 'i');
const RE_GBHO_TAHAP6 = new RegExp('(?:gb' + 'ho\\s*tahap\\s*6|tahap\\s*6[^\\n]{0,40}2027[^\\n]{0,40}(?:unratified|belum\\s*disahkan|draf))', 'i');
const RE_SECRET_TOKEN = new RegExp('(?:sb_' + 'secret_[A-Za-z0-9_-]{12,}|eyJhbGciOi[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,})');

const V1_EM_DASH_BACKTICK_EXEMPT = new Set(['docs/DESIGN_v1_2026-12-30.md']);

const REQUIRED_V4_FILES = [
  'js/spring.mjs',
  'lib/qr-svg.mjs',
  'api/dokumen.js',
  'api/kas.js',
  'css/admin.css',
  'supabase/schema_v4_2026-12-30.sql',
  'supabase/seed_2027_2026-12-30.sql',
  'docs/AUDIT_REVISI_v4_2026-12-30.md',
  'docs/BACKEND_FULLSTACK_BRIEF_v4_2026-12-30.md',
  'docs/DESIGN_v4_2026-12-30.md'
];

const SCAN_DIRS = ['api', 'lib', 'scripts', 'tests', 'css', 'js', 'admin', 'supabase', 'docs', 'data'];
const SCAN_ROOT_FILES = ['index.html', '404.html', 'README.md', 'manifest.json', 'vercel.json', 'playwright.config.mjs'];
const TEXT_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.sql', '.md', '.txt']);

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255
  ];
}

function relativeLuminance([r, g, b]) {
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(hex1, hex2) {
  const l1 = relativeLuminance(hexToRgb(hex1));
  const l2 = relativeLuminance(hexToRgb(hex2));
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

async function collectFiles(relDir, out) {
  const absDir = path.join(ROOT, relDir);
  if (!existsSync(absDir)) return;
  const entries = await readdir(absDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'test-results' || entry.name === 'playwright-report') {
      continue;
    }
    const childRel = path.posix.join(relDir, entry.name);
    if (entry.isDirectory()) {
      await collectFiles(childRel, out);
    } else if (entry.isFile() && TEXT_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(childRel);
    }
  }
}

async function scanTextFile(relPath) {
  const full = path.join(ROOT, relPath);
  if (!existsSync(full)) return;
  const txt = await readFile(full, 'utf-8');

  const emDashText = V1_EM_DASH_BACKTICK_EXEMPT.has(relPath) ? txt.replace(/`\u2014`/g, '') : txt;
  if (emDashText.includes('\u2014')) {
    errors.push(`[EM-DASH] Ditemukan karakter em dash di ${relPath}`);
  }
  if (RE_OLD_BRAND.test(txt)) {
    errors.push(`[BRANDING] Ditemukan sisa referensi periode lama di ${relPath}`);
  }
  if (RE_NIM.test(txt)) {
    errors.push(`[PII-NIM] Ditemukan NIM mahasiswa di ${relPath}`);
  }
  if (RE_WA_LINK.test(txt)) {
    errors.push(`[PII-WA] Ditemukan tautan grup WA internal di ${relPath}`);
  }
  if (RE_PHONE.test(txt)) {
    errors.push(`[PII-PHONE] Ditemukan nomor telepon pribadi di ${relPath}`);
  }
  if (RE_ULM_EMAIL.test(txt)) {
    errors.push(`[PII-EMAIL-ULM] Ditemukan email pribadi mahasiswa ULM di ${relPath}`);
  }
  const gmailMatches = txt.match(RE_GMAIL) || [];
  for (const email of gmailMatches) {
    if (email.toLowerCase() !== 'lokaeksplora@gmail.com') {
      errors.push(`[PII-GMAIL] Ditemukan email gmail pribadi (${email}) di ${relPath}`);
    }
  }
  if (RE_TYPO_IMAGINE.test(txt)) {
    errors.push(`[TYPO-LOCKED] Ditemukan typo penulisan Imagine Week di ${relPath}`);
  }
  if (RE_TYPO_HTC.test(txt)) {
    errors.push(`[TYPO-LOCKED] Ditemukan nama lama non-resmi HIMAKOM Tech Club di ${relPath}`);
  }
  if (RE_GBHO_TAHAP6.test(txt)) {
    errors.push(`[ATURAN-TAHAP6] Ditemukan frasa draf aturan tahap enam yang belum disahkan di ${relPath}`);
  }
  if (RE_SECRET_TOKEN.test(txt)) {
    errors.push(`[SECRET-LEAK] Ditemukan token rahasia atau JWT tersemat di ${relPath}`);
  }
}

// 1. Validate JSON data files
const profil = JSON.parse(await readFile(path.join(ROOT, 'data/profil-kabinet.json'), 'utf-8'));
const kalender = JSON.parse(await readFile(path.join(ROOT, 'data/kalender-2027.json'), 'utf-8'));
const organisasi = JSON.parse(await readFile(path.join(ROOT, 'data/organisasi-2027.json'), 'utf-8'));
const proker = JSON.parse(await readFile(path.join(ROOT, 'data/proker-2027.json'), 'utf-8'));

if (profil.zona_waktu !== 'Asia/Makassar' || kalender.timezone !== 'Asia/Makassar') {
  errors.push('[TIMEZONE] Zona waktu wajib Asia/Makassar (WITA).');
}
if (profil.periode !== '2027') {
  errors.push('[PERIODE] Periode wajib terkunci 2027.');
}

// PDH & KTA definitions
const glossaryMap = new Map((profil.glosarium || []).map((g) => [g.singkatan, g.kepanjangan]));
if (!/Pakaian Dinas Harian/i.test(glossaryMap.get('PDH') || '')) {
  errors.push('[GLOSARIUM] Definisi PDH = Pakaian Dinas Harian wajib ada pada profil-kabinet.json.');
}
if (!/Kartu Tanda Anggota/i.test(glossaryMap.get('KTA') || '')) {
  errors.push('[GLOSARIUM] Definisi KTA = Kartu Tanda Anggota wajib ada pada profil-kabinet.json.');
}

if (organisasi.mode_publik !== 'jabatan_saja') {
  errors.push('[ORG] mode_publik wajib jabatan_saja sampai pelantikan resmi.');
}
if (organisasi.departemen.length !== 7) {
  errors.push(`[ORG] Harus ada tepat 7 departemen, ditemukan ${organisasi.departemen.length}.`);
}
if (/lembaga legislatif/i.test(organisasi.dpo.mandat) && !/bukan lembaga legislatif/i.test(organisasi.dpo.mandat)) {
  errors.push('[AD/ART] DPO tidak boleh disebut lembaga legislatif.');
}
const wakil = (organisasi.bph || []).find((b) => b.kode === 'WAKIL');
if (!wakil || !/ICRC/i.test(wakil.mandat) || !/Kalender HIMAKOM/i.test(wakil.mandat)) {
  errors.push('[ORG] Wakil Ketua wajib membawahi ICRC dan Kalender HIMAKOM.');
}

// Locked program names
const prokerNames = proker.programs.map((p) => p.nama);
if (!prokerNames.includes('Imagine Week of HIMAKOM')) {
  errors.push('[PROKER] Nama terkunci "Imagine Week of HIMAKOM" tidak ditemukan.');
}
if (!prokerNames.includes('HIMAKOM Tech Club')) {
  errors.push('[PROKER] Nama terkunci "HIMAKOM Tech Club" tidak ditemukan.');
}

// Calendar validations
const publicEvents = filterPublicEvents(kalender.events);
const conflicts = evaluateConflicts(publicEvents);
for (const ev of kalender.events) {
  if (!isValidIsoDate(ev.tanggal_mulai) || !isValidIsoDate(ev.tanggal_selesai)) {
    errors.push(`[KALENDER] Tanggal kalender tidak valid (Gregorian) pada ${ev.id}`);
  }
  if (!ev.tanggal_mulai.startsWith('2027-') || !ev.tanggal_selesai.startsWith('2027-')) {
    errors.push(`[KALENDER] Tanggal di luar 2027 pada ${ev.id}`);
  }
  if (ev.tanggal_selesai < ev.tanggal_mulai) {
    errors.push(`[KALENDER] Tanggal terbalik pada ${ev.id}`);
  }
  const hard = (conflicts.get(ev.id) || []).filter((c) => c.severity === 'hard');
  if (hard.length > 0) {
    errors.push(`[KALENDER-BENTROK] Bentrok keras pada ${ev.id}: ${hard.map((h) => h.message).join('; ')}`);
  }
}

const mukerOptions = publicEvents.filter((ev) => ev.group_opsi === 'muker-2027');
if (mukerOptions.length !== 3) {
  errors.push(`[KALENDER] Harus ada tepat 3 opsi MUKER pada kalender publik, ditemukan ${mukerOptions.length}.`);
}
const oprecEvents = publicEvents.filter((ev) => ev.kategori === 'Rekrutmen');
if (oprecEvents.length !== 5) {
  errors.push(`[KALENDER] Harus ada tepat 5 agenda Rekrutmen OPREC, ditemukan ${oprecEvents.length}.`);
}

// Contrast ratio check >= 4.5:1 for ALL calendar categories & custom colors
for (const [groupName, palette] of [
  ['kategori_warna', kalender.kategori_warna],
  ['warna_custom', kalender.warna_custom]
]) {
  for (const [label, pair] of Object.entries(palette)) {
    const ratio = contrastRatio(pair.bg, pair.text);
    if (ratio < 4.5) {
      errors.push(`[CONTRAST] ${groupName}.${label} (${pair.text} di atas ${pair.bg}) gagal AA: ${ratio.toFixed(2)}:1`);
    }
  }
}

// Dynamic scan across all source, data, config, SQL, tests, scripts, and documentation files
const filesToScan = [...SCAN_ROOT_FILES];
for (const dir of SCAN_DIRS) {
  await collectFiles(dir, filesToScan);
}
const scannedSet = new Set(filesToScan);
for (const reqFile of REQUIRED_V4_FILES) {
  if (!existsSync(path.join(ROOT, reqFile))) {
    errors.push(`[V4-FILE] Berkas wajib v4 tidak ditemukan: ${reqFile}`);
  } else if (!scannedSet.has(reqFile)) {
    filesToScan.push(reqFile);
    scannedSet.add(reqFile);
  }
}
for (const file of filesToScan) {
  await scanTextFile(file);
}

// Verify monogram SVG & logo assets exist with valid #021446 / #134192 geometry
const monoSvgPath = path.join(ROOT, 'assets/logo-loka-mono-navy.svg');
if (!existsSync(monoSvgPath)) {
  errors.push('[ASSET-SVG] Berkas assets/logo-loka-mono-navy.svg tidak ditemukan.');
} else {
  const svgText = await readFile(monoSvgPath, 'utf-8');
  const hasSvgTag = /<svg\b[^>]*viewBox="[^"]+"[^>]*>/i.test(svgText) && /<\/svg>/i.test(svgText);
  const hasNavy = /#021446/i.test(svgText);
  const hasRoyalBlue = /#134192/i.test(svgText);
  const hasGeometry = /<(polygon|rect|circle|path)\b/i.test(svgText);
  if (!hasSvgTag || !hasNavy || !hasRoyalBlue || !hasGeometry) {
    errors.push('[ASSET-SVG] assets/logo-loka-mono-navy.svg harus memiliki tag <svg viewBox>, warna #021446 & #134192, serta geometri vektor yang valid.');
  }
}
for (const assetRel of ['assets/logo-loka-mark.webp', 'assets/logo-loka-badge.webp']) {
  const assetAbs = path.join(ROOT, assetRel);
  if (!existsSync(assetAbs)) {
    errors.push(`[ASSET] Berkas ${assetRel} tidak ditemukan.`);
  } else {
    const info = await stat(assetAbs);
    if (info.size <= 0) {
      errors.push(`[ASSET] Berkas ${assetRel} kosong.`);
    }
  }
}

// If schema_v3_*.sql is present, verify v3 SQL parity definitions
const v3SqlFiles = filesToScan.filter((f) => /^supabase\/schema_v3_.*\.sql$/i.test(f));
for (const sqlRel of v3SqlFiles) {
  const sqlTxt = await readFile(path.join(ROOT, sqlRel), 'utf-8');
  for (const requiredSymbol of [
    'data_sync_sources',
    'admin_revoked_tokens',
    'get_aspiration_status',
    'check_calendar_conflict',
    '<= 500'
  ]) {
    if (!sqlTxt.includes(requiredSymbol)) {
      errors.push(`[SQL-V3] ${sqlRel} belum memuat definisi wajib v3: ${requiredSymbol}`);
    }
  }
}

// If schema_v4_*.sql is present, verify v4 additive migration & 3-sheet mirror symbols
const v4SqlFiles = filesToScan.filter((f) => /^supabase\/schema_v4_.*\.sql$/i.test(f));
if (v4SqlFiles.length === 0) {
  errors.push('[SQL-V4] Berkas migrasi supabase/schema_v4_*.sql tidak ditemukan.');
}
for (const sqlRel of v4SqlFiles) {
  const sqlTxt = await readFile(path.join(ROOT, sqlRel), 'utf-8');
  for (const requiredSymbol of [
    'public_mirror_id',
    'public_mirror_format',
    'public_mirror_status',
    'public_mirror_http_status',
    'public_mirror_notes',
    'template_2026_empty',
    'partial_23_programs',
    'pending_401_unauthorized'
  ]) {
    if (!sqlTxt.includes(requiredSymbol)) {
      errors.push(`[SQL-V4] ${sqlRel} belum memuat definisi wajib v4: ${requiredSymbol}`);
    }
  }
}

// Verify SHEETS_STATUS_V4 3-sheet metadata consistency
if (
  !SHEETS_STATUS_V4 ||
  SHEETS_STATUS_V4.kalender_2027?.sheet_id !== '1M0x-eWZWzLc1fiyfsQVz2tPiPi3q7M0admCrD_sVY7E' ||
  SHEETS_STATUS_V4.kalender_2027?.access_status !== 'public_ok' ||
  SHEETS_STATUS_V4.kalender_2027?.http_status !== 200
) {
  errors.push('[SHEETS-V4] Metadata kalender_2027 pada SHEETS_STATUS_V4 tidak konsisten.');
}
if (
  SHEETS_STATUS_V4?.organigram?.sheet_id !== '1_qfAhE3zbUNXIqi3OupS7NAqPa7tfeA7LGR029AQpG4' ||
  SHEETS_STATUS_V4?.organigram?.access_status !== 'pending_401_unauthorized' ||
  SHEETS_STATUS_V4?.organigram?.http_status !== 401 ||
  SHEETS_STATUS_V4?.organigram?.public_mirror_id !== '1IUpL8LNb6GH2TpMBUhS3Iy_x7zhME770' ||
  SHEETS_STATUS_V4?.organigram?.public_mirror_format !== 'xlsx' ||
  SHEETS_STATUS_V4?.organigram?.public_mirror_status !== 'template_2026_empty' ||
  SHEETS_STATUS_V4?.organigram?.public_mirror_http_status !== 200
) {
  errors.push('[SHEETS-V4] Metadata organigram pada SHEETS_STATUS_V4 tidak konsisten.');
}
if (
  SHEETS_STATUS_V4?.pendataan_proker?.sheet_id !== '1lBo3AOS3E1AR8tTb-bp3YR8RJ-goAqR27GHl9hXZgTE' ||
  SHEETS_STATUS_V4?.pendataan_proker?.access_status !== 'pending_401_unauthorized' ||
  SHEETS_STATUS_V4?.pendataan_proker?.http_status !== 401 ||
  SHEETS_STATUS_V4?.pendataan_proker?.public_mirror_id !== '1L7cdJcngTkp5eFtFbIOFWpagc9-_qv4w' ||
  SHEETS_STATUS_V4?.pendataan_proker?.public_mirror_format !== 'xlsx' ||
  SHEETS_STATUS_V4?.pendataan_proker?.public_mirror_status !== 'partial_23_programs' ||
  SHEETS_STATUS_V4?.pendataan_proker?.public_mirror_http_status !== 200
) {
  errors.push('[SHEETS-V4] Metadata pendataan_proker pada SHEETS_STATUS_V4 tidak konsisten.');
}

// Verify no .local-*-store.json or .local-revoked-tokens.json files are tracked in git
if (existsSync(path.join(ROOT, '.git'))) {
  try {
    const trackedData = execFileSync('git', ['ls-files', 'data/'], {
      cwd: ROOT,
      encoding: 'utf-8'
    });
    for (const rawLine of trackedData.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/\.local-(?:.*-store|revoked-tokens)\.json$/i.test(line) || /\/\.local-.*\.json$/i.test(line)) {
        errors.push(`[GIT-LEAK] Store lokal tidak boleh ter-track git: ${line}`);
      }
    }
  } catch (err) {
    errors.push(`[GIT-CHECK] Gagal memeriksa git ls-files data/: ${err.message}`);
  }
}

if (errors.length > 0) {
  console.error('VALIDASI GAGAL:');
  for (const err of errors) console.error('  -', err);
  process.exit(1);
}

console.log(
  `[validate] LULUS! ${publicEvents.length} agenda publik WITA (0 bentrok keras), ${proker.programs.length} proker terverifikasi, ${organisasi.departemen.length} departemen, 0 PII, 0 em dash, ${filesToScan.length} berkas dipindai, semua warna kategori lolos WCAG AA.`
);
