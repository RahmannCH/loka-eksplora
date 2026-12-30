import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CALENDAR_CATEGORIES,
  CALENDAR_CUSTOM_COLORS,
  evaluateConflicts,
  validateCalendarDraftInput
} from './calendar-logic.mjs';
import { generateQrSvg } from './qr-svg.mjs';

const MODULE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveDataDir() {
  const moduleData = path.join(MODULE_ROOT, 'data');
  if (existsSync(moduleData)) return moduleData;
  const cwdData = path.join(process.cwd(), 'data');
  if (existsSync(cwdData)) return cwdData;
  return moduleData;
}

const DATA_DIR = resolveDataDir();

export function getStoreFilePath(filename) {
  const overrideDir = process.env.LOKA_LOCAL_STORE_DIR;
  if (typeof overrideDir === 'string' && overrideDir.trim()) {
    return path.join(path.resolve(overrideDir.trim()), filename);
  }
  return path.join(DATA_DIR, filename);
}

export const ALLOWED_ASPIRASI_UNITS = new Set([
  'BPH', 'DPO', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI', 'UMUM'
]);

export const PROGRAM_UNIT_CODES = new Set([
  'BPH', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI'
]);

export const PROGRAM_UNIT_LABELS = {
  BPH: 'Badan Pengurus Harian',
  HR: 'Hubungan dan Relasi',
  PSDM: 'Pengembangan SDM',
  ORSE: 'Olahraga dan Seni',
  SOSMA: 'Sosial Masyarakat',
  KOMINFO: 'Komunikasi dan Informasi',
  HARMONI: 'Hari dan Momen Inspiratif',
  PADI: 'Pengembangan Akademik & Teknologi'
};

export const PROGRAM_SCHEDULE_STATUSES = new Set([
  'Terjadwal',
  'Opsi Tanggal',
  'Sepanjang 2027',
  'Belum Dijadwalkan'
]);

export const PROGRAM_PUBLISH_STATUSES = new Set([
  'draft',
  'pending_review',
  'published',
  'archived'
]);

export const ATTENDANCE_UNIT_CODES = new Set([
  'BPH', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI'
]);

export const SHEETS_STATUS_V4 = {
  kalender_2027: {
    label: 'Kalender HIMAKOM 2027',
    sheet_id: '1M0x-eWZWzLc1fiyfsQVz2tPiPi3q7M0admCrD_sVY7E',
    access_status: 'public_ok',
    http_status: 200,
    note: 'Terbaca publik (CSV 200 OK), 13 agenda cocok 100% dengan data lokal dan Supabase.'
  },
  organigram: {
    label: 'Organigram HIMAKOM',
    sheet_id: '1_qfAhE3zbUNXIqi3OupS7NAqPa7tfeA7LGR029AQpG4',
    access_status: 'pending_401_unauthorized',
    http_status: 401,
    public_mirror_id: '1IUpL8LNb6GH2TpMBUhS3Iy_x7zhME770',
    public_mirror_format: 'xlsx',
    public_mirror_status: 'template_2026_empty',
    public_mirror_http_status: 200,
    note: 'Sheet privat lama masih 401 Unauthorized. File .xlsx publik (200 OK) berisi template 2026 kosong (placeholder nama, tanpa DPO, departemen contoh), sehingga struktur 2027 jabatan_saja tidak ditimpa.'
  },
  pendataan_proker: {
    label: 'Pendataan Program Kerja HIMAKOM',
    sheet_id: '1lBo3AOS3E1AR8tTb-bp3YR8RJ-goAqR27GHl9hXZgTE',
    access_status: 'pending_401_unauthorized',
    http_status: 401,
    public_mirror_id: '1L7cdJcngTkp5eFtFbIOFWpagc9-_qv4w',
    public_mirror_format: 'xlsx',
    public_mirror_status: 'partial_23_programs',
    public_mirror_http_status: 200,
    note: 'Sheet privat lama masih 401 Unauthorized. File .xlsx publik (200 OK) baru memuat 23 proker (SOSMA dan KOMINFO masih 0, ada typo insdental), sehingga tidak mengarang 49 proker dan data 41 proker 2027 tetap dipertahankan.'
  }
};

export const SHEETS_STATUS_V3 = SHEETS_STATUS_V4;

export const TICKET_CODE_REGEX = /^ASP-27-[0-9A-F]{6}$/;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$/;
const QR_HEX_TOKEN_REGEX = /^[0-9a-f]{16}$/i;

const rateLimitMap = new Map();
const MAX_RATE_LIMIT_KEYS = 5000;
const writeQueues = new Map();

function enqueueFileTask(filePath, task) {
  const prev = writeQueues.get(filePath) || Promise.resolve();
  const next = prev.then(task, task);
  const cleanup = next.then(
    () => {
      if (writeQueues.get(filePath) === cleanup) {
        writeQueues.delete(filePath);
      }
    },
    () => {
      if (writeQueues.get(filePath) === cleanup) {
        writeQueues.delete(filePath);
      }
    }
  );
  writeQueues.set(filePath, cleanup);
  return next;
}

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function sanitizeHttpsUrl(value, { strict = false, fieldLabel = 'tautan' } = {}) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    if (strict) {
      const err = new Error(`Format ${fieldLabel} harus berupa teks URL https:// yang valid.`);
      err.statusCode = 400;
      throw err;
    }
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      throw new Error('non-https');
    }
    return parsed.toString();
  } catch {
    if (strict) {
      const err = new Error(`Format ${fieldLabel} wajib menggunakan alamat https:// yang valid.`);
      err.statusCode = 400;
      throw err;
    }
    return null;
  }
}

export function getClientIp(req) {
  if (process.env.VERCEL) {
    const forwarded = req.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
  }
  return req.socket?.remoteAddress || 'local';
}

function pruneRateLimitMap(now) {
  for (const [k, entry] of rateLimitMap.entries()) {
    const win = entry && typeof entry.windowMs === 'number' ? entry.windowMs : 10 * 60 * 1000;
    const list = Array.isArray(entry?.timestamps) ? entry.timestamps : [];
    const active = list.filter((ts) => now - ts < win);
    if (active.length === 0) {
      rateLimitMap.delete(k);
    } else if (active.length !== list.length) {
      rateLimitMap.set(k, { windowMs: win, timestamps: active });
    }
  }
}

function evictOldestRateLimitIfFull() {
  while (rateLimitMap.size >= MAX_RATE_LIMIT_KEYS) {
    const oldestKey = rateLimitMap.keys().next().value;
    if (oldestKey === undefined) break;
    rateLimitMap.delete(oldestKey);
  }
}

export function checkRateLimit(ipKey, maxReq = 5, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const key = ipKey || 'unknown';
  if (rateLimitMap.size > 200) {
    pruneRateLimitMap(now);
  }
  const existing = rateLimitMap.get(key);
  const effectiveWindow = existing && typeof existing.windowMs === 'number' ? existing.windowMs : windowMs;
  const rawList = Array.isArray(existing?.timestamps) ? existing.timestamps : [];
  const list = rawList.filter((ts) => now - ts < effectiveWindow);
  if (list.length >= maxReq) {
    rateLimitMap.set(key, { windowMs: effectiveWindow, timestamps: list });
    return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((effectiveWindow - (now - list[0])) / 1000) };
  }
  if (!existing) {
    evictOldestRateLimitIfFull();
  }
  list.push(now);
  rateLimitMap.set(key, { windowMs: effectiveWindow, timestamps: list });
  return { allowed: true, remaining: maxReq - list.length, retryAfterSec: 0 };
}

export function peekRateLimit(ipKey, maxReq = 5, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const key = ipKey || 'unknown';
  const existing = rateLimitMap.get(key);
  if (!existing) {
    return { allowed: true, remaining: maxReq, retryAfterSec: 0 };
  }
  const effectiveWindow = typeof existing.windowMs === 'number' ? existing.windowMs : windowMs;
  const rawList = Array.isArray(existing.timestamps) ? existing.timestamps : [];
  const list = rawList.filter((ts) => now - ts < effectiveWindow);
  if (list.length === 0) {
    rateLimitMap.delete(key);
    return { allowed: true, remaining: maxReq, retryAfterSec: 0 };
  }
  if (list.length >= maxReq) {
    rateLimitMap.set(key, { windowMs: effectiveWindow, timestamps: list });
    return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((effectiveWindow - (now - list[0])) / 1000) };
  }
  return { allowed: true, remaining: maxReq - list.length, retryAfterSec: 0 };
}

export function getStorageMode() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return 'supabase';
  }
  if (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
    return 'supabase_public';
  }
  if (process.env.VERCEL && !process.env.ALLOW_EPHEMERAL_STORAGE) {
    return 'unconfigured_preview';
  }
  return 'local_file';
}

export function isSupabasePublicMode(mode = getStorageMode()) {
  return mode === 'supabase' || mode === 'supabase_public';
}

function assertAdminStorageReady(mode, featureLabel) {
  if (mode === 'unconfigured_preview') {
    const err = new Error(`Mode pratinjau tanpa database tidak mendukung ${featureLabel}.`);
    err.statusCode = 503;
    err.code = 'unconfigured_preview';
    throw err;
  }
  if (mode === 'supabase_public') {
    const err = new Error(
      `Mode Supabase publik aktif, tetapi ${featureLabel} memerlukan SUPABASE_SERVICE_ROLE_KEY pada environment produksi.`
    );
    err.statusCode = 503;
    err.code = 'admin_requires_service_role';
    throw err;
  }
}

export function stripUnsafeChars(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\u2014/g, '-')
    .trim();
}

export function sanitizePlainText(value, maxLen = 1000) {
  return stripUnsafeChars(value).slice(0, maxLen);
}

export function generateTicketCode() {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ASP-27-${rand}`;
}

function slugifyId(text, maxLen = 48) {
  const cleaned = stripUnsafeChars(String(text || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen)
    .replace(/-+$/g, '');
  if (cleaned.length >= 3) return cleaned;
  return `item-${crypto.randomBytes(3).toString('hex')}`;
}

async function readLocalJson(filePath, fallback = []) {
  try {
    if (!existsSync(filePath)) return fallback;
    const raw = await readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) {
      return Array.isArray(parsed) ? parsed : fallback;
    }
    if (fallback !== null && typeof fallback === 'object') {
      return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
    }
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

async function writeLocalJson(filePath, data) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

function normalizeOverlayStore(raw) {
  const items = Array.isArray(raw?.items) ? raw.items.filter((i) => i && typeof i === 'object' && typeof i.id === 'string') : [];
  const deletedIds = Array.isArray(raw?.deletedIds)
    ? raw.deletedIds.filter((id) => typeof id === 'string' && id.trim())
    : [];
  return { items, deletedIds };
}

function applyOverlayItems(baseList, overlay) {
  const deleted = new Set(overlay.deletedIds);
  const byId = new Map();
  for (const item of baseList) {
    if (!item || typeof item.id !== 'string' || deleted.has(item.id)) continue;
    byId.set(item.id, item);
  }
  for (const item of overlay.items) {
    if (!item || typeof item.id !== 'string' || deleted.has(item.id)) continue;
    byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

async function supabaseFetchWithKey(endpoint, apiKey, options = {}) {
  const baseUrl = process.env.SUPABASE_URL.replace(/\/+$/, '');
  const res = await fetch(`${baseUrl}/rest/v1/${endpoint}`, {
    ...options,
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(options.headers || {})
    }
  });
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`Supabase error ${res.status}: ${body.slice(0, 240)}`);
    err.supabaseStatus = res.status;
    err.supabaseBody = body;
    throw err;
  }
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

async function supabaseFetch(endpoint, options = {}) {
  return supabaseFetchWithKey(endpoint, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
}

async function supabasePublicFetch(endpoint, options = {}) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  return supabaseFetchWithKey(endpoint, key, options);
}

export async function supabaseRequest(endpoint, options = {}) {
  return supabaseFetch(endpoint, options);
}

export async function supabasePublicRequest(endpoint, options = {}) {
  return supabasePublicFetch(endpoint, options);
}

export async function loadSyncSourcesStatus() {
  const mode = getStorageMode();
  if (!isSupabasePublicMode(mode)) {
    return SHEETS_STATUS_V4;
  }
  let rows = null;
  try {
    rows = await supabasePublicFetch(
      'data_sync_sources?select=source_key,label,sheet_id,access_status,http_status,notes,public_mirror_id,public_mirror_format,public_mirror_status,public_mirror_http_status,public_mirror_notes'
    );
  } catch (err) {
    const msg = `${err.message || ''} ${err.supabaseBody || ''}`;
    if (/42703|PGRST204|column .* does not exist/i.test(msg)) {
      rows = await supabasePublicFetch(
        'data_sync_sources?select=source_key,label,sheet_id,access_status,http_status,notes'
      ).catch(() => null);
    } else {
      return SHEETS_STATUS_V4;
    }
  }
  if (!Array.isArray(rows) || !rows.length) {
    return SHEETS_STATUS_V4;
  }
  const merged = { ...SHEETS_STATUS_V4 };
  for (const row of rows) {
    const base = merged[row.source_key];
    if (!base) continue;
    merged[row.source_key] = {
      ...base,
      label: row.label || base.label,
      sheet_id: row.sheet_id || base.sheet_id,
      access_status: row.access_status || base.access_status,
      http_status: typeof row.http_status === 'number' ? row.http_status : base.http_status,
      note: row.notes || base.note,
      ...(row.public_mirror_id !== undefined
        ? {
            public_mirror_id: row.public_mirror_id ?? base.public_mirror_id ?? null,
            public_mirror_format: row.public_mirror_format ?? base.public_mirror_format ?? null,
            public_mirror_status: row.public_mirror_status ?? base.public_mirror_status ?? null,
            public_mirror_http_status:
              typeof row.public_mirror_http_status === 'number'
                ? row.public_mirror_http_status
                : (base.public_mirror_http_status ?? null)
          }
        : {})
    };
  }
  return merged;
}

// ============================================================================
// EFFECTIVE DATA READERS (Shared by Public APIs & Admin APIs)
// ============================================================================
function mapDbCalendarRow(row) {
  return {
    id: row.id,
    tanggal_mulai: row.start_date,
    tanggal_selesai: row.end_date,
    nama_kegiatan: row.title,
    nama_tampil: row.display_name,
    kategori: row.category,
    penanggung_jawab: row.pic_public ?? null,
    lokasi: row.location ?? null,
    jam: row.time_range_wita ?? null,
    tautan_pendaftaran: sanitizeHttpsUrl(row.registration_url, { strict: false }),
    status: row.status,
    kepastian_tanggal: row.certainty,
    jenis_kegiatan: row.event_kind,
    group_opsi: row.option_group ?? null,
    tampil_publik: Boolean(row.is_public),
    warna_kegiatan: row.custom_color || 'Ikut Kategori',
    deskripsi: row.description ?? null
  };
}

export async function loadEffectiveCalendarEvents({
  includePrivate = false,
  includeCancelled = false
} = {}) {
  const mode = getStorageMode();
  const baseCal = await loadStaticData('kalender-2027.json');
  let events;
  let dataSource = 'local_json';

  if (mode === 'supabase') {
    const filters = [];
    if (!includePrivate) filters.push('is_public=eq.true');
    if (!includeCancelled) filters.push('status=neq.Batal');
    const filterStr = filters.length ? `&${filters.join('&')}` : '';
    const rows = await supabaseFetch(
      `calendar_events?select=*${filterStr}&order=start_date.asc,id.asc`
    );
    events = rows.map(mapDbCalendarRow);
    dataSource = 'supabase';
  } else if (mode === 'supabase_public') {
    const rows = await supabasePublicFetch(
      'calendar_events?select=*&is_public=eq.true&status=neq.Batal&order=start_date.asc,id.asc'
    );
    events = rows.map(mapDbCalendarRow);
    dataSource = 'supabase';
  } else if (mode === 'local_file') {
    const calFile = getStoreFilePath('.local-kalender-store.json');
    const overlay = normalizeOverlayStore(await readLocalJson(calFile, { items: [], deletedIds: [] }));
    events = applyOverlayItems(baseCal.events || [], overlay)
      .filter((ev) => (includePrivate ? true : ev.tampil_publik === true))
      .filter((ev) => (includeCancelled ? true : ev.status !== 'Batal'))
      .sort((a, b) => a.tanggal_mulai.localeCompare(b.tanggal_mulai) || a.id.localeCompare(b.id));
  } else {
    events = (baseCal.events || [])
      .filter((ev) => (includePrivate ? true : ev.tampil_publik === true))
      .filter((ev) => (includeCancelled ? true : ev.status !== 'Batal'))
      .sort((a, b) => a.tanggal_mulai.localeCompare(b.tanggal_mulai) || a.id.localeCompare(b.id));
  }

  return {
    ...baseCal,
    storage_mode: mode,
    data_source: dataSource,
    events
  };
}

function mapDbProgramRow(row) {
  return {
    id: row.id,
    unit: row.unit_code,
    unit_label: row.unit_label,
    nama: row.name,
    status_jadwal: row.schedule_status,
    tanggal_ringkas: row.date_summary ?? null,
    deskripsi: row.description,
    publish_status: row.publish_status || 'published',
    approved_at: row.approved_at ?? null,
    updated_at: row.updated_at ?? null
  };
}

export async function loadEffectivePrograms({
  unit = null,
  status = null,
  q = '',
  includeNonPublished = false
} = {}) {
  const mode = getStorageMode();
  const baseProker = await loadStaticData('proker-2027.json');
  let list;
  let dataSource = 'local_json';

  if (mode === 'supabase') {
    if (!includeNonPublished) {
      const rows = await supabaseFetch(
        'programs_public?select=id,unit_code,unit_label,name,schedule_status,date_summary,description,publish_status,updated_at&order=unit_code.asc,name.asc'
      );
      list = rows.map(mapDbProgramRow);
    } else {
      const rows = await supabaseFetch(
        'programs?select=id,unit_code,unit_label,name,schedule_status,date_summary,description,publish_status,approved_at,created_at,updated_at&order=unit_code.asc,name.asc'
      );
      list = rows.map(mapDbProgramRow);
    }
    dataSource = 'supabase';
  } else if (mode === 'supabase_public') {
    const rows = await supabasePublicFetch(
      'programs_public?select=id,unit_code,unit_label,name,schedule_status,date_summary,description,publish_status,updated_at&order=unit_code.asc,name.asc'
    );
    list = rows.map(mapDbProgramRow);
    dataSource = 'supabase';
  } else if (mode === 'local_file') {
    const prokerFile = getStoreFilePath('.local-proker-store.json');
    const overlay = normalizeOverlayStore(await readLocalJson(prokerFile, { items: [], deletedIds: [] }));
    const baseWithStatus = (baseProker.programs || []).map((p) => ({
      tanggal_ringkas: null,
      ...p,
      publish_status: p.publish_status || 'published',
      approved_at: p.approved_at ?? null
    }));
    list = applyOverlayItems(baseWithStatus, overlay);
  } else {
    list = (baseProker.programs || []).map((p) => ({
      tanggal_ringkas: null,
      ...p,
      publish_status: p.publish_status || 'published',
      approved_at: p.approved_at ?? null
    }));
  }

  if (!includeNonPublished) {
    list = list.filter((p) => p.publish_status === 'published');
  }
  if (unit && unit !== 'all') {
    const target = String(unit).trim().toLowerCase();
    list = list.filter((p) => String(p.unit || '').toLowerCase() === target);
  }
  if (status && status !== 'all') {
    const target = String(status).trim().toLowerCase();
    list = list.filter((p) => String(p.status_jadwal || '').toLowerCase() === target);
  }
  const query = typeof q === 'string' ? q.trim().toLowerCase() : '';
  if (query) {
    list = list.filter(
      (p) =>
        String(p.nama || '').toLowerCase().includes(query) ||
        String(p.deskripsi || '').toLowerCase().includes(query) ||
        String(p.unit_label || '').toLowerCase().includes(query)
    );
  }

  return {
    data_sync_status: baseProker.data_sync_status,
    catatan_sinkronisasi: baseProker.catatan_sinkronisasi,
    storage_mode: mode,
    data_source: dataSource,
    programs: list
  };
}

// ============================================================================
// PUBLIC DOKUMEN & KAS READERS
// ============================================================================
export async function listPublicDocuments() {
  const mode = getStorageMode();
  if (isSupabasePublicMode(mode)) {
    const rows = await supabasePublicFetch(
      'official_documents?ratification_status=eq.sah_forum&select=id,title,hierarchy_level,version_label,ratification_status,ratified_at,public_url,summary,created_at&order=ratified_at.desc.nullslast,created_at.desc'
    );
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      hierarchy_level: row.hierarchy_level,
      version_label: row.version_label,
      ratification_status: row.ratification_status,
      ratified_at: row.ratified_at ?? null,
      public_url: sanitizeHttpsUrl(row.public_url, { strict: false }),
      summary: row.summary ?? null,
      created_at: row.created_at
    }));
  }
  if (mode === 'unconfigured_preview') {
    return [];
  }
  const docFile = getStoreFilePath('.local-dokumen-store.json');
  const docs = await readLocalJson(docFile, []);
  return docs
    .filter((doc) => doc && doc.ratification_status === 'sah_forum')
    .map((doc) => ({
      id: doc.id,
      title: sanitizePlainText(doc.title, 200),
      hierarchy_level: sanitizePlainText(doc.hierarchy_level, 80),
      version_label: sanitizePlainText(doc.version_label, 40),
      ratification_status: 'sah_forum',
      ratified_at: doc.ratified_at ?? null,
      public_url: sanitizeHttpsUrl(doc.public_url, { strict: false }),
      summary: doc.summary ? sanitizePlainText(doc.summary, 600) : null,
      created_at: doc.created_at ?? null
    }));
}

export async function listPublicFinanceSummaries() {
  const mode = getStorageMode();
  if (isSupabasePublicMode(mode)) {
    const rows = await supabasePublicFetch(
      'finance_public_summaries?select=id,period_label,opening_balance_idr,total_income_idr,total_expense_idr,closing_balance_idr,notes,published_at&order=published_at.desc'
    );
    return rows.map((row) => ({
      id: row.id,
      period_label: row.period_label,
      opening_balance_idr: Number(row.opening_balance_idr || 0),
      total_income_idr: Number(row.total_income_idr || 0),
      total_expense_idr: Number(row.total_expense_idr || 0),
      closing_balance_idr: Number(row.closing_balance_idr || 0),
      notes: row.notes ?? null,
      published_at: row.published_at
    }));
  }
  if (mode === 'unconfigured_preview') {
    return [];
  }
  const kasFile = getStoreFilePath('.local-kas-store.json');
  const list = await readLocalJson(kasFile, []);
  return list
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      id: item.id,
      period_label: sanitizePlainText(item.period_label, 80),
      opening_balance_idr: Number(item.opening_balance_idr || 0),
      total_income_idr: Number(item.total_income_idr || 0),
      total_expense_idr: Number(item.total_expense_idr || 0),
      closing_balance_idr: Number(item.closing_balance_idr || 0),
      notes: item.notes ? sanitizePlainText(item.notes, 400) : null,
      published_at: item.published_at ?? null
    }));
}

// ============================================================================
// CALENDAR 2027 CRUD (Admin)
// ============================================================================
function buildValidatedCalendarRecord(input, existing = null) {
  const merged = {
    ...(existing || {}),
    ...input
  };

  const draftCheck = validateCalendarDraftInput(merged);
  if (!draftCheck.ok) {
    const err = new Error(draftCheck.error);
    err.statusCode = 400;
    throw err;
  }

  const namaKegiatan = sanitizePlainText(
    String(merged.nama_kegiatan ?? merged.nama_tampil ?? ''),
    160
  );
  if (namaKegiatan.length < 3) {
    const err = new Error('Nama kegiatan wajib diisi minimal 3 karakter.');
    err.statusCode = 400;
    throw err;
  }

  const namaTampil = sanitizePlainText(
    String(merged.nama_tampil ?? namaKegiatan.slice(0, 40)),
    40
  );
  if (namaTampil.length < 2) {
    const err = new Error('Nama tampil kalender wajib diisi minimal 2 karakter (maks 40 karakter).');
    err.statusCode = 400;
    throw err;
  }

  const kategori = String(merged.kategori || '').trim();
  if (!CALENDAR_CATEGORIES.includes(kategori)) {
    const err = new Error('Kategori kegiatan tidak valid.');
    err.statusCode = 400;
    throw err;
  }

  const warnaKegiatan = String(merged.warna_kegiatan || 'Ikut Kategori').trim();
  if (!CALENDAR_CUSTOM_COLORS.includes(warnaKegiatan)) {
    const err = new Error('Pilihan warna kegiatan tidak valid.');
    err.statusCode = 400;
    throw err;
  }

  const tautanPendaftaran = sanitizeHttpsUrl(merged.tautan_pendaftaran, {
    strict: true,
    fieldLabel: 'tautan pendaftaran'
  });

  const tampilPublik = merged.tampil_publik === undefined ? true : Boolean(merged.tampil_publik);
  const penanggungJawab = merged.penanggung_jawab
    ? sanitizePlainText(String(merged.penanggung_jawab), 120) || null
    : null;
  const lokasi = merged.lokasi
    ? sanitizePlainText(String(merged.lokasi), 120) || null
    : null;
  const jam = merged.jam
    ? sanitizePlainText(String(merged.jam), 60) || null
    : null;
  const deskripsi = merged.deskripsi
    ? sanitizePlainText(String(merged.deskripsi), 600) || null
    : null;
  const groupOpsi = draftCheck.group_opsi ? sanitizePlainText(draftCheck.group_opsi, 40) : null;

  return {
    nama_kegiatan: namaKegiatan,
    nama_tampil: namaTampil,
    tanggal_mulai: draftCheck.tanggal_mulai,
    tanggal_selesai: draftCheck.tanggal_selesai,
    kategori,
    penanggung_jawab: penanggungJawab,
    lokasi,
    jam,
    tautan_pendaftaran: tautanPendaftaran,
    status: draftCheck.status,
    kepastian_tanggal: draftCheck.kepastian_tanggal,
    jenis_kegiatan: draftCheck.jenis_kegiatan,
    group_opsi: groupOpsi,
    tampil_publik: tampilPublik,
    warna_kegiatan: warnaKegiatan,
    deskripsi
  };
}

function toDbCalendarRow(ev) {
  return {
    id: ev.id,
    start_date: ev.tanggal_mulai,
    end_date: ev.tanggal_selesai,
    title: ev.nama_kegiatan,
    display_name: ev.nama_tampil,
    category: ev.kategori,
    pic_public: ev.penanggung_jawab,
    location: ev.lokasi,
    time_range_wita: ev.jam,
    registration_url: ev.tautan_pendaftaran,
    status: ev.status,
    certainty: ev.kepastian_tanggal,
    event_kind: ev.jenis_kegiatan,
    option_group: ev.group_opsi,
    custom_color: ev.warna_kegiatan,
    description: ev.deskripsi,
    is_public: ev.tampil_publik
  };
}

function assertNoHardCalendarConflict(allEvents, candidate) {
  if (candidate.status !== 'Rencana' || candidate.tampil_publik === false) {
    return [];
  }
  const others = allEvents.filter((ev) => ev.id !== candidate.id);
  const conflictMap = evaluateConflicts([...others, candidate]);
  const findings = conflictMap.get(candidate.id) || [];
  const hard = findings.filter((f) => f.severity === 'hard');
  if (hard.length > 0) {
    const err = new Error(`DITOLAK: ${hard.map((h) => h.message).join('; ')}`);
    err.statusCode = 409;
    err.findings = findings;
    throw err;
  }
  return findings;
}

export async function createCalendarEventRecord(input, actor) {
  const mode = getStorageMode();
  assertAdminStorageReady(mode, 'penyimpanan agenda kalender');

  const normalized = buildValidatedCalendarRecord(input, null);
  let eventId;
  if (input.id !== undefined && input.id !== null && String(input.id).trim() !== '') {
    const candidateId = String(input.id).trim().toLowerCase();
    if (!SLUG_ID_REGEX.test(candidateId)) {
      const err = new Error('Format ID agenda harus huruf kecil, angka, dan tanda hubung (3-80 karakter).');
      err.statusCode = 400;
      throw err;
    }
    eventId = candidateId;
  } else {
    eventId = slugifyId(normalized.nama_tampil || normalized.nama_kegiatan);
  }

  const record = { id: eventId, ...normalized };
  const effective = await loadEffectiveCalendarEvents({ includePrivate: true, includeCancelled: true });
  if (effective.events.some((ev) => ev.id === eventId)) {
    const err = new Error(`ID agenda "${eventId}" sudah ada dan masih aktif.`);
    err.statusCode = 409;
    throw err;
  }

  const findings = assertNoHardCalendarConflict(effective.events, record);

  if (mode === 'supabase') {
    const inserted = await supabaseFetch('calendar_events', {
      method: 'POST',
      body: JSON.stringify(toDbCalendarRow(record))
    });
    const saved = inserted[0] ? mapDbCalendarRow(inserted[0]) : record;
    await appendAuditLog({
      actor_role: actor.role,
      actor_label: actor.name,
      action: 'create_calendar_event',
      entity_type: 'calendar_events',
      entity_id: saved.id,
      after_data: saved
    });
    return { record: saved, findings };
  }

  const calFile = getStoreFilePath('.local-kalender-store.json');
  const saved = await enqueueFileTask(calFile, async () => {
    const baseCal = await loadStaticData('kalender-2027.json');
    const overlay = normalizeOverlayStore(await readLocalJson(calFile, { items: [], deletedIds: [] }));
    const activeNow = applyOverlayItems(baseCal.events || [], overlay);
    if (activeNow.some((ev) => ev.id === eventId)) {
      const err = new Error(`ID agenda "${eventId}" sudah ada dan masih aktif.`);
      err.statusCode = 409;
      throw err;
    }
    assertNoHardCalendarConflict(activeNow, record);
    overlay.deletedIds = overlay.deletedIds.filter((delId) => delId !== eventId);
    overlay.items = overlay.items.filter((item) => item.id !== eventId);
    overlay.items.push(record);
    await writeLocalJson(calFile, overlay);
    return record;
  });

  await appendAuditLog({
    actor_role: actor.role,
    actor_label: actor.name,
    action: 'create_calendar_event',
    entity_type: 'calendar_events',
    entity_id: saved.id,
    after_data: saved
  });
  return { record: saved, findings };
}

export async function updateCalendarEventRecord(id, patch, actor) {
  const mode = getStorageMode();
  assertAdminStorageReady(mode, 'perubahan agenda kalender');

  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) {
    const err = new Error('ID agenda wajib diisi.');
    err.statusCode = 400;
    throw err;
  }

  if (mode === 'supabase') {
    const effective = await loadEffectiveCalendarEvents({ includePrivate: true, includeCancelled: true });
    const existing = effective.events.find((ev) => ev.id === cleanId);
    if (!existing) return null;

    const updatedFields = buildValidatedCalendarRecord(patch, existing);
    const candidate = { id: cleanId, ...updatedFields };
    const findings = assertNoHardCalendarConflict(effective.events, candidate);

    const rows = await supabaseFetch(`calendar_events?id=eq.${encodeURIComponent(cleanId)}`, {
      method: 'PATCH',
      body: JSON.stringify(toDbCalendarRow(candidate))
    });
    if (!rows.length) return null;
    const saved = mapDbCalendarRow(rows[0]);
    await appendAuditLog({
      actor_role: actor.role,
      actor_label: actor.name,
      action: 'update_calendar_event',
      entity_type: 'calendar_events',
      entity_id: cleanId,
      before_data: existing,
      after_data: saved
    });
    return { record: saved, findings };
  }

  const calFile = getStoreFilePath('.local-kalender-store.json');
  const result = await enqueueFileTask(calFile, async () => {
    const baseCal = await loadStaticData('kalender-2027.json');
    const overlay = normalizeOverlayStore(await readLocalJson(calFile, { items: [], deletedIds: [] }));
    const activeNow = applyOverlayItems(baseCal.events || [], overlay);
    const existing = activeNow.find((ev) => ev.id === cleanId);
    if (!existing) return null;

    const updatedFields = buildValidatedCalendarRecord(patch, existing);
    const candidate = { id: cleanId, ...updatedFields };
    const findings = assertNoHardCalendarConflict(activeNow, candidate);

    overlay.items = overlay.items.filter((item) => item.id !== cleanId);
    overlay.items.push(candidate);
    await writeLocalJson(calFile, overlay);
    return { before: existing, record: candidate, findings };
  });

  if (!result) return null;

  await appendAuditLog({
    actor_role: actor.role,
    actor_label: actor.name,
    action: 'update_calendar_event',
    entity_type: 'calendar_events',
    entity_id: cleanId,
    before_data: result.before,
    after_data: result.record
  });
  return { record: result.record, findings: result.findings };
}

export async function deleteCalendarEventRecord(id, actor) {
  const mode = getStorageMode();
  assertAdminStorageReady(mode, 'penghapusan agenda kalender');

  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) {
    const err = new Error('ID agenda wajib diisi.');
    err.statusCode = 400;
    throw err;
  }

  if (mode === 'supabase') {
    const existingRows = await supabaseFetch(`calendar_events?id=eq.${encodeURIComponent(cleanId)}&select=*`);
    if (!existingRows.length) return null;
    const before = mapDbCalendarRow(existingRows[0]);
    await supabaseFetch(`calendar_events?id=eq.${encodeURIComponent(cleanId)}`, {
      method: 'DELETE'
    });
    await appendAuditLog({
      actor_role: actor.role,
      actor_label: actor.name,
      action: 'delete_calendar_event',
      entity_type: 'calendar_events',
      entity_id: cleanId,
      before_data: before,
      after_data: null
    });
    return before;
  }

  const calFile = getStoreFilePath('.local-kalender-store.json');
  const removed = await enqueueFileTask(calFile, async () => {
    const baseCal = await loadStaticData('kalender-2027.json');
    const overlay = normalizeOverlayStore(await readLocalJson(calFile, { items: [], deletedIds: [] }));
    const activeNow = applyOverlayItems(baseCal.events || [], overlay);
    const existing = activeNow.find((ev) => ev.id === cleanId);
    if (!existing) return null;

    overlay.items = overlay.items.filter((item) => item.id !== cleanId);
    if ((baseCal.events || []).some((ev) => ev.id === cleanId) && !overlay.deletedIds.includes(cleanId)) {
      overlay.deletedIds.push(cleanId);
    }
    await writeLocalJson(calFile, overlay);
    return existing;
  });

  if (!removed) return null;

  await appendAuditLog({
    actor_role: actor.role,
    actor_label: actor.name,
    action: 'delete_calendar_event',
    entity_type: 'calendar_events',
    entity_id: cleanId,
    before_data: removed,
    after_data: null
  });
  return removed;
}

// ============================================================================
// PROKER APPROVAL WORKFLOW CRUD (Admin)
// ============================================================================
function buildValidatedProgramFields(input, existing = null) {
  const merged = {
    ...(existing || {}),
    ...input
  };

  const unit = String(merged.unit || '').trim().toUpperCase();
  if (!PROGRAM_UNIT_CODES.has(unit)) {
    const err = new Error('Kode unit proker tidak valid. Gunakan BPH atau salah satu dari 7 departemen resmi.');
    err.statusCode = 400;
    throw err;
  }

  const nama = sanitizePlainText(String(merged.nama || ''), 140);
  if (nama.length < 3) {
    const err = new Error('Nama program kerja wajib diisi minimal 3 karakter.');
    err.statusCode = 400;
    throw err;
  }

  const statusJadwal = String(merged.status_jadwal || 'Belum Dijadwalkan').trim();
  if (!PROGRAM_SCHEDULE_STATUSES.has(statusJadwal)) {
    const err = new Error('Status jadwal proker tidak valid.');
    err.statusCode = 400;
    throw err;
  }

  const deskripsi = sanitizePlainText(String(merged.deskripsi || ''), 600);
  if (deskripsi.length < 10) {
    const err = new Error('Deskripsi program kerja wajib diisi minimal 10 karakter.');
    err.statusCode = 400;
    throw err;
  }

  const rawUnitLabel = merged.unit_label !== undefined && merged.unit_label !== null
    ? sanitizePlainText(String(merged.unit_label), 80)
    : '';
  const unitLabel = rawUnitLabel || PROGRAM_UNIT_LABELS[unit] || unit;

  const tanggalRingkas = merged.tanggal_ringkas
    ? sanitizePlainText(String(merged.tanggal_ringkas), 100) || null
    : null;

  const publishStatus = String(merged.publish_status || 'draft').trim();
  if (!PROGRAM_PUBLISH_STATUSES.has(publishStatus)) {
    const err = new Error('Status publikasi proker harus draft, pending_review, published, atau archived.');
    err.statusCode = 400;
    throw err;
  }

  return {
    unit,
    unit_label: unitLabel,
    nama,
    status_jadwal: statusJadwal,
    tanggal_ringkas: tanggalRingkas,
    deskripsi,
    publish_status: publishStatus
  };
}

export async function createProgramRecord(input, actor) {
  const mode = getStorageMode();
  assertAdminStorageReady(mode, 'pembuatan program kerja');

  const normalized = buildValidatedProgramFields(input, null);
  if (actor.role === 'kadep') {
    if (normalized.unit !== actor.unit_code) {
      const err = new Error('Kepala Departemen hanya bisa membuat draf proker untuk departemennya sendiri.');
      err.statusCode = 403;
      throw err;
    }
    if (normalized.publish_status !== 'draft' && normalized.publish_status !== 'pending_review') {
      const err = new Error('Kepala Departemen hanya bisa menyimpan status draft atau pending_review.');
      err.statusCode = 403;
      throw err;
    }
  }

  let programId;
  if (input.id !== undefined && input.id !== null && String(input.id).trim() !== '') {
    const candidateId = String(input.id).trim().toLowerCase();
    if (!SLUG_ID_REGEX.test(candidateId)) {
      const err = new Error('Format ID proker harus huruf kecil, angka, dan tanda hubung (3-80 karakter).');
      err.statusCode = 400;
      throw err;
    }
    programId = candidateId;
  } else {
    programId = slugifyId(`${normalized.unit.toLowerCase()}-${normalized.nama}`);
  }

  const nowIso = new Date().toISOString();
  const record = {
    id: programId,
    ...normalized,
    approved_at: normalized.publish_status === 'published' ? nowIso : null,
    updated_at: nowIso
  };

  const effective = await loadEffectivePrograms({ includeNonPublished: true });
  if (effective.programs.some((p) => p.id === programId)) {
    const err = new Error(`ID program kerja "${programId}" sudah ada dan masih aktif.`);
    err.statusCode = 409;
    throw err;
  }

  if (mode === 'supabase') {
    const inserted = await supabaseFetch('programs', {
      method: 'POST',
      body: JSON.stringify({
        id: record.id,
        unit_code: record.unit,
        unit_label: record.unit_label,
        name: record.nama,
        schedule_status: record.status_jadwal,
        date_summary: record.tanggal_ringkas,
        description: record.deskripsi,
        publish_status: record.publish_status,
        approved_at: record.approved_at
      })
    });
    const saved = inserted[0] ? mapDbProgramRow(inserted[0]) : record;
    await appendAuditLog({
      actor_role: actor.role,
      actor_label: actor.name,
      action: 'create_program',
      entity_type: 'programs',
      entity_id: saved.id,
      after_data: saved
    });
    return saved;
  }

  const prokerFile = getStoreFilePath('.local-proker-store.json');
  await enqueueFileTask(prokerFile, async () => {
    const baseProker = await loadStaticData('proker-2027.json');
    const overlay = normalizeOverlayStore(await readLocalJson(prokerFile, { items: [], deletedIds: [] }));
    const activeNow = applyOverlayItems(baseProker.programs || [], overlay);
    if (activeNow.some((p) => p.id === programId)) {
      const err = new Error(`ID program kerja "${programId}" sudah ada dan masih aktif.`);
      err.statusCode = 409;
      throw err;
    }
    overlay.deletedIds = overlay.deletedIds.filter((delId) => delId !== programId);
    overlay.items = overlay.items.filter((item) => item.id !== programId);
    overlay.items.push(record);
    await writeLocalJson(prokerFile, overlay);
  });

  await appendAuditLog({
    actor_role: actor.role,
    actor_label: actor.name,
    action: 'create_program',
    entity_type: 'programs',
    entity_id: record.id,
    after_data: record
  });
  return record;
}

function validateAndBuildProgramUpdate(cleanId, patch, existing, actor, canPublish) {
  if (actor.role === 'kadep') {
    if (existing.unit !== actor.unit_code) {
      const err = new Error('Kepala Departemen hanya bisa mengubah proker departemennya sendiri.');
      err.statusCode = 403;
      throw err;
    }
    if (existing.publish_status === 'published' || existing.publish_status === 'archived') {
      const err = new Error('Proker yang sudah terbit atau diarsipkan tidak bisa diubah oleh Kepala Departemen.');
      err.statusCode = 403;
      throw err;
    }
  }

  const normalized = buildValidatedProgramFields(patch, existing);
  if (actor.role === 'kadep') {
    if (normalized.unit !== actor.unit_code) {
      const err = new Error('Kepala Departemen tidak dapat memindahkan unit proker ke departemen lain.');
      err.statusCode = 403;
      throw err;
    }
    if (normalized.publish_status === 'published' || normalized.publish_status === 'archived') {
      const err = new Error('Hanya BPH Inti, ICRC, atau Sekretaris Umum yang bisa menerbitkan atau mengarsipkan proker.');
      err.statusCode = 403;
      throw err;
    }
  }

  if (
    (normalized.publish_status === 'published' || normalized.publish_status === 'archived') &&
    normalized.publish_status !== existing.publish_status &&
    !canPublish
  ) {
    const err = new Error('Peran kamu tidak memiliki izin menerbitkan atau mengarsipkan program kerja.');
    err.statusCode = 403;
    throw err;
  }

  const nowIso = new Date().toISOString();
  let approvedAt = existing.approved_at ?? null;
  let approvedByPatch = {};
  if (normalized.publish_status === 'published') {
    approvedAt = existing.publish_status === 'published' && existing.approved_at ? existing.approved_at : nowIso;
  } else if (normalized.publish_status === 'draft' || normalized.publish_status === 'pending_review') {
    approvedAt = null;
    approvedByPatch = { approved_by: null };
  }

  return {
    updated: {
      id: cleanId,
      ...normalized,
      approved_at: approvedAt,
      updated_at: nowIso
    },
    approvedByPatch
  };
}

export async function updateProgramRecord(id, patch, actor, canPublish = false) {
  const mode = getStorageMode();
  assertAdminStorageReady(mode, 'perubahan program kerja');

  const cleanId = typeof id === 'string' ? id.trim() : '';
  if (!cleanId) {
    const err = new Error('ID program kerja wajib diisi.');
    err.statusCode = 400;
    throw err;
  }

  if (mode === 'supabase') {
    const effective = await loadEffectivePrograms({ includeNonPublished: true });
    const existing = effective.programs.find((p) => p.id === cleanId);
    if (!existing) return null;

    const { updated, approvedByPatch } = validateAndBuildProgramUpdate(
      cleanId,
      patch,
      existing,
      actor,
      canPublish
    );

    const rows = await supabaseFetch(`programs?id=eq.${encodeURIComponent(cleanId)}`, {
      method: 'PATCH',
      body: JSON.stringify({
        unit_code: updated.unit,
        unit_label: updated.unit_label,
        name: updated.nama,
        schedule_status: updated.status_jadwal,
        date_summary: updated.tanggal_ringkas,
        description: updated.deskripsi,
        publish_status: updated.publish_status,
        approved_at: updated.approved_at,
        ...approvedByPatch
      })
    });
    if (!rows.length) return null;
    const saved = mapDbProgramRow(rows[0]);
    await appendAuditLog({
      actor_role: actor.role,
      actor_label: actor.name,
      action: 'update_program',
      entity_type: 'programs',
      entity_id: cleanId,
      before_data: existing,
      after_data: saved
    });
    return saved;
  }

  const prokerFile = getStoreFilePath('.local-proker-store.json');
  const result = await enqueueFileTask(prokerFile, async () => {
    const baseProker = await loadStaticData('proker-2027.json');
    const overlay = normalizeOverlayStore(await readLocalJson(prokerFile, { items: [], deletedIds: [] }));
    const baseWithStatus = (baseProker.programs || []).map((p) => ({
      tanggal_ringkas: null,
      ...p,
      publish_status: p.publish_status || 'published',
      approved_at: p.approved_at ?? null
    }));
    const activeNow = applyOverlayItems(baseWithStatus, overlay);
    const existing = activeNow.find((p) => p.id === cleanId);
    if (!existing) return null;

    const { updated } = validateAndBuildProgramUpdate(
      cleanId,
      patch,
      existing,
      actor,
      canPublish
    );

    overlay.items = overlay.items.filter((item) => item.id !== cleanId);
    overlay.items.push(updated);
    await writeLocalJson(prokerFile, overlay);
    return { before: existing, updated };
  });

  if (!result) return null;

  await appendAuditLog({
    actor_role: actor.role,
    actor_label: actor.name,
    action: 'update_program',
    entity_type: 'programs',
    entity_id: cleanId,
    before_data: result.before,
    after_data: result.updated
  });
  return result.updated;
}

// ============================================================================
// ATTENDANCE QR SESSIONS & VERIFIER (Admin)
// ============================================================================
export function signAttendanceQrToken(qrSecret, sessionId) {
  return crypto
    .createHmac('sha256', String(qrSecret))
    .update(String(sessionId))
    .digest('hex')
    .slice(0, 16);
}

export function buildAttendanceQrPayload(sessionId, qrToken) {
  return `LOKA27-ABS:${sessionId}:${qrToken}`;
}

function canViewAttendanceQrSecret(actor, unitCode) {
  if (!actor) return false;
  if (actor.role === 'superadmin_bph' || actor.role === 'icrc' || actor.role === 'sekum') {
    return true;
  }
  return actor.role === 'kadep' && Boolean(actor.unit_code) && actor.unit_code === unitCode;
}

function formatAttendanceSessionForRole(session, actor, checkinCount = 0) {
  const base = {
    id: session.id,
    title: session.title,
    unit_code: session.unit_code ?? null,
    starts_at: session.starts_at,
    expires_at: session.expires_at,
    created_at: session.created_at,
    checkin_count: checkinCount
  };
  if (canViewAttendanceQrSecret(actor, session.unit_code) && session.qr_secret) {
    const qrToken = signAttendanceQrToken(session.qr_secret, session.id);
    const qrPayload = buildAttendanceQrPayload(session.id, qrToken);
    return {
      ...base,
      qr_secret: session.qr_secret,
      qr_token: qrToken,
      qr_payload: qrPayload,
      qr_svg: generateQrSvg(qrPayload, { label: `QR Absensi ${session.title}` })
    };
  }
  return base;
}

export async function listAttendanceSessions(actor) {
  const mode = getStorageMode();
  if (mode === 'unconfigured_preview' || mode === 'supabase_public') {
    return { sessions: [], checkins: [] };
  }

  if (mode === 'supabase') {
    const canAllSecrets = actor.role === 'superadmin_bph' || actor.role === 'icrc' || actor.role === 'sekum';
    const sessionEndpoint = canAllSecrets
      ? 'attendance_sessions?select=id,title,unit_code,qr_secret,starts_at,expires_at,created_at&order=created_at.desc&limit=50'
      : actor.role === 'kadep'
        ? `attendance_sessions?select=id,title,unit_code,qr_secret,starts_at,expires_at,created_at&order=created_at.desc&limit=50`
        : 'attendance_sessions?select=id,title,unit_code,starts_at,expires_at,created_at&order=created_at.desc&limit=50';
    const rows = await supabaseFetch(sessionEndpoint);
    const records = await supabaseFetch(
      'attendance_records?select=id,session_id,member_profile_id,checked_in_at&order=checked_in_at.desc&limit=100'
    ).catch(() => []);
    const countBySession = new Map();
    for (const rec of records) {
      countBySession.set(rec.session_id, (countBySession.get(rec.session_id) || 0) + 1);
    }
    return {
      sessions: rows.map((row) =>
        formatAttendanceSessionForRole(row, actor, countBySession.get(row.id) || 0)
      ),
      checkins: records
    };
  }

  const absFile = getStoreFilePath('.local-absensi-store.json');
  const raw = await readLocalJson(absFile, { sessions: [], checkins: [] });
  const sessions = Array.isArray(raw.sessions) ? raw.sessions : [];
  const checkins = Array.isArray(raw.checkins) ? raw.checkins : [];
  const countBySession = new Map();
  for (const rec of checkins) {
    if (rec?.session_id) {
      countBySession.set(rec.session_id, (countBySession.get(rec.session_id) || 0) + 1);
    }
  }
  return {
    sessions: sessions.map((s) => formatAttendanceSessionForRole(s, actor, countBySession.get(s.id) || 0)),
    checkins: checkins.slice(0, 50)
  };
}

export async function createAttendanceSessionRecord(input, actor) {
  const mode = getStorageMode();
  assertAdminStorageReady(mode, 'pembuatan sesi absensi QR');

  const title = sanitizePlainText(String(input.title || ''), 120);
  if (title.length < 3) {
    const err = new Error('Judul sesi absensi wajib diisi minimal 3 karakter.');
    err.statusCode = 400;
    throw err;
  }

  let unitCode = null;
  if (actor.role === 'kadep') {
    if (input.unit_code !== undefined && input.unit_code !== null && String(input.unit_code).trim() !== '') {
      const requested = String(input.unit_code).trim().toUpperCase();
      if (requested !== actor.unit_code) {
        const err = new Error('Kepala Departemen hanya bisa membuat sesi absensi untuk departemennya sendiri.');
        err.statusCode = 403;
        throw err;
      }
    }
    unitCode = actor.unit_code;
  } else if (input.unit_code !== undefined && input.unit_code !== null && String(input.unit_code).trim() !== '') {
    const normalized = String(input.unit_code).trim().toUpperCase();
    if (!ATTENDANCE_UNIT_CODES.has(normalized)) {
      const err = new Error('Kode unit absensi tidak valid.');
      err.statusCode = 400;
      throw err;
    }
    unitCode = normalized;
  }

  const startsAtDate = new Date(String(input.starts_at || ''));
  const expiresAtDate = new Date(String(input.expires_at || ''));
  if (Number.isNaN(startsAtDate.getTime()) || Number.isNaN(expiresAtDate.getTime())) {
    const err = new Error('Waktu mulai dan berakhir sesi absensi harus berupa timestamp ISO yang valid.');
    err.statusCode = 400;
    throw err;
  }
  if (expiresAtDate.getTime() <= startsAtDate.getTime()) {
    const err = new Error('Waktu berakhir sesi absensi harus lebih lambat dari waktu mulai.');
    err.statusCode = 400;
    throw err;
  }

  const session = {
    id: crypto.randomUUID(),
    title,
    unit_code: unitCode,
    qr_secret: crypto.randomBytes(16).toString('hex'),
    starts_at: startsAtDate.toISOString(),
    expires_at: expiresAtDate.toISOString(),
    created_at: new Date().toISOString()
  };

  if (mode === 'supabase') {
    const inserted = await supabaseFetch('attendance_sessions', {
      method: 'POST',
      body: JSON.stringify({
        id: session.id,
        title: session.title,
        unit_code: session.unit_code,
        qr_secret: session.qr_secret,
        starts_at: session.starts_at,
        expires_at: session.expires_at
      })
    });
    const saved = inserted[0] || session;
    await appendAuditLog({
      actor_role: actor.role,
      actor_label: actor.name,
      action: 'create_attendance_session',
      entity_type: 'attendance_sessions',
      entity_id: saved.id,
      after_data: { title: saved.title, unit_code: saved.unit_code, starts_at: saved.starts_at, expires_at: saved.expires_at }
    });
    return formatAttendanceSessionForRole(saved, actor, 0);
  }

  const absFile = getStoreFilePath('.local-absensi-store.json');
  await enqueueFileTask(absFile, async () => {
    const store = await readLocalJson(absFile, { sessions: [], checkins: [] });
    const sessions = Array.isArray(store.sessions) ? store.sessions : [];
    const checkins = Array.isArray(store.checkins) ? store.checkins : [];
    sessions.unshift(session);
    await writeLocalJson(absFile, { sessions, checkins });
  });

  await appendAuditLog({
    actor_role: actor.role,
    actor_label: actor.name,
    action: 'create_attendance_session',
    entity_type: 'attendance_sessions',
    entity_id: session.id,
    after_data: { title: session.title, unit_code: session.unit_code, starts_at: session.starts_at, expires_at: session.expires_at }
  });
  return formatAttendanceSessionForRole(session, actor, 0);
}

function parseQrVerifyInput(input) {
  let sessionId = '';
  let qrToken = '';
  if (typeof input.qr_payload === 'string' && input.qr_payload.trim()) {
    const trimmed = input.qr_payload.trim();
    const parts = trimmed.split(':');
    if (parts.length !== 3 || parts[0] !== 'LOKA27-ABS') {
      const err = new Error('Format payload QR absensi tidak valid. Gunakan format LOKA27-ABS:<id>:<token>.');
      err.statusCode = 400;
      throw err;
    }
    sessionId = parts[1].trim();
    qrToken = parts[2].trim();
  } else {
    sessionId = typeof input.session_id === 'string' ? input.session_id.trim() : '';
    qrToken = typeof input.qr_token === 'string' ? input.qr_token.trim() : '';
  }

  if (!isValidUuid(sessionId) || !QR_HEX_TOKEN_REGEX.test(qrToken)) {
    const err = new Error('ID sesi atau token QR absensi tidak valid.');
    err.statusCode = 400;
    throw err;
  }
  return { sessionId, qrToken: qrToken.toLowerCase() };
}

export async function verifyAttendanceQrCheckin(input, actor) {
  const mode = getStorageMode();
  assertAdminStorageReady(mode, 'verifikasi absensi QR');

  const { sessionId, qrToken } = parseQrVerifyInput(input);
  const nowMs = Date.now();

  if (mode === 'supabase') {
    const rows = await supabaseFetch(
      `attendance_sessions?id=eq.${encodeURIComponent(sessionId)}&select=id,title,unit_code,qr_secret,starts_at,expires_at&limit=1`
    );
    if (!rows.length) {
      const err = new Error('Sesi absensi QR tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }
    const session = rows[0];
    const expectedToken = signAttendanceQrToken(session.qr_secret, session.id);
    const providedBuf = Buffer.from(qrToken, 'utf-8');
    const expectedBuf = Buffer.from(expectedToken, 'utf-8');
    if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      const err = new Error('Token QR absensi tidak sesuai.');
      err.statusCode = 400;
      throw err;
    }

    const startsMs = Date.parse(session.starts_at);
    const expiresMs = Date.parse(session.expires_at);
    if (nowMs < startsMs) {
      const err = new Error('Sesi absensi QR belum dimulai.');
      err.statusCode = 400;
      throw err;
    }
    if (nowMs > expiresMs) {
      const err = new Error('Sesi absensi QR sudah berakhir.');
      err.statusCode = 400;
      throw err;
    }

    const checkedInAt = new Date(nowMs).toISOString();
    const memberProfileId = isValidUuid(input.member_profile_id) ? input.member_profile_id.trim() : null;

    if (memberProfileId) {
      try {
        const inserted = await supabaseFetch('attendance_records', {
          method: 'POST',
          body: JSON.stringify({
            session_id: session.id,
            member_profile_id: memberProfileId,
            checked_in_at: checkedInAt
          })
        });
        await appendAuditLog({
          actor_role: actor.role,
          actor_label: actor.name,
          action: 'verify_attendance_qr',
          entity_type: 'attendance_records',
          entity_id: session.id,
          after_data: { session_title: session.title, member_profile_id: memberProfileId }
        });
        return {
          ok: true,
          verified: true,
          already_checked_in: false,
          session_id: session.id,
          session_title: session.title,
          checked_in_at: inserted[0]?.checked_in_at || checkedInAt,
          persistence_note: 'Kehadiran tercatat di Supabase attendance_records.'
        };
      } catch (err) {
        if (err.supabaseStatus === 409 || /23505|duplicate key/i.test(err.supabaseBody || '')) {
          return {
            ok: true,
            verified: true,
            already_checked_in: true,
            session_id: session.id,
            session_title: session.title,
            checked_in_at: checkedInAt,
            persistence_note: 'Kamu sudah tercatat hadir pada sesi absensi ini.'
          };
        }
        throw err;
      }
    }

    await appendAuditLog({
      actor_role: actor.role,
      actor_label: actor.name,
      action: 'verify_attendance_qr',
      entity_type: 'attendance_sessions',
      entity_id: session.id,
      after_data: { session_title: session.title, profile_link_pending: true }
    });
    return {
      ok: true,
      verified: true,
      already_checked_in: false,
      profile_link_pending: true,
      session_id: session.id,
      session_title: session.title,
      checked_in_at: checkedInAt,
      persistence_note: 'QR valid dan tercatat di log audit. Penyimpanan attendance_records menunggu penautan akun profiles pasca-MUKER.'
    };
  }

  const absFile = getStoreFilePath('.local-absensi-store.json');
  const actorLabel = sanitizePlainText(String(actor.name || 'Pengurus'), 80) || 'Pengurus';
  const result = await enqueueFileTask(absFile, async () => {
    const store = await readLocalJson(absFile, { sessions: [], checkins: [] });
    const sessions = Array.isArray(store.sessions) ? store.sessions : [];
    const checkins = Array.isArray(store.checkins) ? store.checkins : [];
    const session = sessions.find((s) => s && s.id === sessionId);
    if (!session) {
      const err = new Error('Sesi absensi QR tidak ditemukan.');
      err.statusCode = 404;
      throw err;
    }

    const expectedToken = signAttendanceQrToken(session.qr_secret, session.id);
    const providedBuf = Buffer.from(qrToken, 'utf-8');
    const expectedBuf = Buffer.from(expectedToken, 'utf-8');
    if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      const err = new Error('Token QR absensi tidak sesuai.');
      err.statusCode = 400;
      throw err;
    }

    const startsMs = Date.parse(session.starts_at);
    const expiresMs = Date.parse(session.expires_at);
    if (nowMs < startsMs) {
      const err = new Error('Sesi absensi QR belum dimulai.');
      err.statusCode = 400;
      throw err;
    }
    if (nowMs > expiresMs) {
      const err = new Error('Sesi absensi QR sudah berakhir.');
      err.statusCode = 400;
      throw err;
    }

    const existingCheckin = checkins.find(
      (c) => c && c.session_id === session.id && c.actor_label === actorLabel
    );
    if (existingCheckin) {
      return {
        already_checked_in: true,
        session,
        checkin: existingCheckin
      };
    }

    const checkin = {
      id: crypto.randomUUID(),
      session_id: session.id,
      session_title: session.title,
      actor_label: actorLabel,
      actor_role: actor.role,
      unit_code: actor.unit_code || session.unit_code || null,
      checked_in_at: new Date(nowMs).toISOString()
    };
    checkins.unshift(checkin);
    await writeLocalJson(absFile, { sessions, checkins });
    return {
      already_checked_in: false,
      session,
      checkin
    };
  });

  if (result.already_checked_in) {
    return {
      ok: true,
      verified: true,
      already_checked_in: true,
      session_id: result.session.id,
      session_title: result.session.title,
      checked_in_at: result.checkin.checked_in_at,
      persistence_note: 'Kamu sudah tercatat hadir pada sesi absensi ini (penyimpanan lokal).'
    };
  }

  await appendAuditLog({
    actor_role: actor.role,
    actor_label: actor.name,
    action: 'verify_attendance_qr',
    entity_type: 'attendance_records',
    entity_id: result.session.id,
    after_data: {
      session_title: result.session.title,
      actor_label: actorLabel,
      checked_in_at: result.checkin.checked_in_at
    }
  });

  return {
    ok: true,
    verified: true,
    already_checked_in: false,
    session_id: result.session.id,
    session_title: result.session.title,
    checked_in_at: result.checkin.checked_in_at,
    persistence_note: 'Kehadiran berhasil diverifikasi dan tersimpan di penyimpanan lokal.'
  };
}

// ============================================================================
// ASPIRASI, REVOKASI TOKEN & AUDIT LOGS (Preserved v3 Contracts)
// ============================================================================
export async function createAspirasiRecord({ nama, tujuan, pesan, anonim }) {
  const mode = getStorageMode();
  const nowIso = new Date().toISOString();
  const record = {
    id: crypto.randomUUID(),
    ticket_code: generateTicketCode(),
    sender_name: anonim || !nama ? null : nama,
    is_anonymous: Boolean(anonim || !nama),
    target_unit: tujuan,
    message: pesan,
    status: 'masuk',
    internal_note: null,
    created_at: nowIso,
    updated_at: nowIso
  };

  if (mode === 'supabase') {
    const inserted = await supabaseFetch('aspirations', {
      method: 'POST',
      body: JSON.stringify(record)
    });
    return { persisted: true, storage_mode: 'supabase', record: inserted[0] || record };
  }

  if (mode === 'supabase_public') {
    await supabasePublicFetch('aspirations', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify(record)
    });
    return { persisted: true, storage_mode: 'supabase_public', record };
  }

  if (mode === 'unconfigured_preview') {
    return { persisted: false, storage_mode: 'unconfigured_preview', record };
  }

  const aspirasiFile = getStoreFilePath('.local-aspirasi-store.json');
  await enqueueFileTask(aspirasiFile, async () => {
    const list = await readLocalJson(aspirasiFile, []);
    list.unshift(record);
    await writeLocalJson(aspirasiFile, list);
  });
  return { persisted: true, storage_mode: 'local_file', record };
}

export async function listAspirasiRecords(options = {}) {
  const mode = getStorageMode();
  const targetUnit =
    typeof options.targetUnit === 'string' && options.targetUnit.trim()
      ? options.targetUnit.trim().toUpperCase()
      : null;

  if (mode === 'supabase') {
    const unitQuery = targetUnit ? `&target_unit=eq.${encodeURIComponent(targetUnit)}` : '';
    return await supabaseFetch(`aspirations?select=*${unitQuery}&order=created_at.desc&limit=100`);
  }
  if (mode === 'unconfigured_preview' || mode === 'supabase_public') {
    return [];
  }
  const aspirasiFile = getStoreFilePath('.local-aspirasi-store.json');
  const list = await readLocalJson(aspirasiFile, []);
  if (targetUnit) {
    return list.filter((item) => item.target_unit === targetUnit);
  }
  return list;
}

export async function getAspirasiByTicketPublic(ticketCode) {
  const mode = getStorageMode();
  if (mode === 'unconfigured_preview') {
    const err = new Error('Database produksi belum tersambung sehingga status tiket belum bisa dicek di pratinjau ini.');
    err.statusCode = 503;
    throw err;
  }

  const normalized = typeof ticketCode === 'string' ? ticketCode.trim().toUpperCase() : '';
  if (!TICKET_CODE_REGEX.test(normalized)) {
    const err = new Error('Format kode tiket tidak valid. Contoh yang benar: ASP-27-A1B2C3.');
    err.statusCode = 400;
    throw err;
  }

  if (mode === 'supabase') {
    const rows = await supabaseFetch(
      `aspirations?ticket_code=eq.${encodeURIComponent(normalized)}&select=ticket_code,target_unit,status,updated_at&limit=1`
    );
    if (!rows.length) return null;
    const row = rows[0];
    return {
      ticket_code: row.ticket_code,
      target_unit: row.target_unit,
      status: row.status,
      updated_at: row.updated_at
    };
  }

  if (mode === 'supabase_public') {
    const rows = await supabasePublicFetch('rpc/get_aspiration_status', {
      method: 'POST',
      body: JSON.stringify({ p_ticket_code: normalized })
    });
    if (!Array.isArray(rows) || !rows.length) return null;
    const row = rows[0];
    return {
      ticket_code: row.ticket_code,
      target_unit: row.target_unit,
      status: row.status,
      updated_at: row.updated_at
    };
  }

  const aspirasiFile = getStoreFilePath('.local-aspirasi-store.json');
  const list = await readLocalJson(aspirasiFile, []);
  const found = list.find((item) => item.ticket_code === normalized);
  if (!found) return null;
  return {
    ticket_code: found.ticket_code,
    target_unit: found.target_unit,
    status: found.status,
    updated_at: found.updated_at
  };
}

export async function updateAspirasiRecord(id, patch, actor) {
  const mode = getStorageMode();
  const allowedStatuses = new Set(['masuk', 'diproses', 'selesai', 'arsip']);
  if (patch.status !== undefined && patch.status !== null && patch.status !== '') {
    if (!allowedStatuses.has(patch.status)) {
      const err = new Error('Status aspirasi tidak valid.');
      err.statusCode = 400;
      throw err;
    }
  }
  const hasStatus = typeof patch.status === 'string' && allowedStatuses.has(patch.status);
  const hasNote = typeof patch.internal_note === 'string';
  if (!hasStatus && !hasNote) {
    const err = new Error('Minimal satu perubahan (status atau catatan internal) wajib diisi.');
    err.statusCode = 400;
    throw err;
  }

  let cleanNote;
  if (hasNote) {
    const stripped = stripUnsafeChars(patch.internal_note);
    if (stripped.length > 500) {
      const err = new Error('Catatan internal maksimal 500 karakter.');
      err.statusCode = 400;
      throw err;
    }
    cleanNote = stripped;
  }

  const nowIso = new Date().toISOString();

  if (mode === 'supabase') {
    if (!isValidUuid(id)) {
      const err = new Error('Format ID aspirasi tidak valid.');
      err.statusCode = 400;
      throw err;
    }
    const existingRows = await supabaseFetch(
      `aspirations?id=eq.${encodeURIComponent(id)}&select=id,status,internal_note`
    );
    if (!existingRows.length) return null;
    const before = {
      status: existingRows[0].status,
      internal_note: existingRows[0].internal_note
    };

    const updateBody = { updated_at: nowIso };
    if (hasStatus) updateBody.status = patch.status;
    if (cleanNote !== undefined) updateBody.internal_note = cleanNote;

    const rows = await supabaseFetch(`aspirations?id=eq.${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(updateBody)
    });
    if (!rows.length) return null;
    const after = {
      status: rows[0].status,
      internal_note: rows[0].internal_note
    };
    await appendAuditLog({
      actor_role: actor.role,
      actor_label: actor.name,
      action: 'update_aspirasi',
      entity_type: 'aspirations',
      entity_id: id,
      before_data: before,
      after_data: after
    });
    return rows[0];
  }

  if (mode === 'unconfigured_preview') return null;
  if (mode === 'supabase_public') {
    assertAdminStorageReady(mode, 'pembaruan status aspirasi');
  }

  const aspirasiFile = getStoreFilePath('.local-aspirasi-store.json');
  const updatedResult = await enqueueFileTask(aspirasiFile, async () => {
    const list = await readLocalJson(aspirasiFile, []);
    const idx = list.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    const before = { status: list[idx].status, internal_note: list[idx].internal_note };
    if (hasStatus) list[idx].status = patch.status;
    if (cleanNote !== undefined) list[idx].internal_note = cleanNote;
    list[idx].updated_at = nowIso;
    await writeLocalJson(aspirasiFile, list);
    return {
      record: list[idx],
      before,
      after: { status: list[idx].status, internal_note: list[idx].internal_note }
    };
  });

  if (!updatedResult) return null;

  await appendAuditLog({
    actor_role: actor.role,
    actor_label: actor.name,
    action: 'update_aspirasi',
    entity_type: 'aspirations',
    entity_id: id,
    before_data: updatedResult.before,
    after_data: updatedResult.after
  });

  return updatedResult.record;
}

export async function revokeSessionToken(jti, expSec) {
  if (typeof jti !== 'string' || !jti.trim()) {
    return { persisted: false, storage_mode: getStorageMode() };
  }
  const cleanJti = jti.trim();
  const mode = getStorageMode();
  const nowSec = Math.floor(Date.now() / 1000);
  const expUnix = Number.isFinite(expSec) && expSec > nowSec ? Math.floor(expSec) : nowSec + 60 * 60 * 8;
  const expiresAtIso = new Date(expUnix * 1000).toISOString();

  if (mode === 'supabase') {
    await supabaseFetch('admin_revoked_tokens?on_conflict=jti', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({ jti: cleanJti, expires_at: expiresAtIso })
    });
    return { persisted: true, storage_mode: 'supabase' };
  }

  if (mode === 'unconfigured_preview' || mode === 'supabase_public') {
    return { persisted: false, storage_mode: mode };
  }

  const revokedFile = getStoreFilePath('.local-revoked-tokens.json');
  await enqueueFileTask(revokedFile, async () => {
    const entries = await readLocalJson(revokedFile, []);
    const active = (Array.isArray(entries) ? entries : []).filter(
      (entry) => entry && typeof entry.jti === 'string' && typeof entry.exp === 'number' && entry.exp > nowSec
    );
    if (!active.some((entry) => entry.jti === cleanJti)) {
      active.push({ jti: cleanJti, exp: expUnix, revoked_at: new Date().toISOString() });
    }
    await writeLocalJson(revokedFile, active);
  });

  return { persisted: true, storage_mode: 'local_file' };
}

export async function isTokenRevoked(jti) {
  if (typeof jti !== 'string' || !jti.trim()) return false;
  const cleanJti = jti.trim();
  const mode = getStorageMode();
  const nowSec = Math.floor(Date.now() / 1000);

  if (mode === 'supabase') {
    const rows = await supabaseFetch(
      `admin_revoked_tokens?jti=eq.${encodeURIComponent(cleanJti)}&select=jti,expires_at&limit=1`
    );
    if (!rows.length) return false;
    const expMs = Date.parse(rows[0].expires_at);
    return Number.isNaN(expMs) ? true : expMs > Date.now();
  }

  if (mode === 'unconfigured_preview' || mode === 'supabase_public') {
    return false;
  }

  const revokedFile = getStoreFilePath('.local-revoked-tokens.json');
  const entries = await readLocalJson(revokedFile, []);
  if (!Array.isArray(entries) || entries.length === 0) return false;

  const active = entries.filter(
    (entry) => entry && typeof entry.jti === 'string' && typeof entry.exp === 'number' && entry.exp > nowSec
  );

  if (active.length !== entries.length) {
    await enqueueFileTask(revokedFile, async () => {
      const latest = await readLocalJson(revokedFile, []);
      const cleaned = (Array.isArray(latest) ? latest : []).filter(
        (entry) => entry && typeof entry.jti === 'string' && typeof entry.exp === 'number' && entry.exp > nowSec
      );
      await writeLocalJson(revokedFile, cleaned);
    });
  }

  return active.some((entry) => entry.jti === cleanJti);
}

export async function appendAuditLog(entry) {
  const mode = getStorageMode();
  const row = {
    id: crypto.randomUUID(),
    actor_role: entry.actor_role || 'system',
    actor_label: entry.actor_label || 'Pengurus',
    action: entry.action,
    entity_type: entry.entity_type,
    entity_id: String(entry.entity_id),
    before_data: entry.before_data || null,
    after_data: entry.after_data || null,
    created_at: new Date().toISOString()
  };

  if (mode === 'supabase') {
    await supabaseFetch('audit_logs', {
      method: 'POST',
      body: JSON.stringify({
        actor_role: row.actor_role,
        actor_label: row.actor_label,
        action: row.action,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        before_data: row.before_data,
        after_data: row.after_data
      })
    });
    return row;
  }

  if (mode === 'unconfigured_preview' || mode === 'supabase_public') return row;

  const auditFile = getStoreFilePath('.local-audit-store.json');
  await enqueueFileTask(auditFile, async () => {
    const logs = await readLocalJson(auditFile, []);
    logs.unshift(row);
    await writeLocalJson(auditFile, logs.slice(0, 200));
  });
  return row;
}

export async function listAuditLogs(limit = 30) {
  const parsed = Number(limit);
  const safeLimit = Number.isInteger(parsed) && parsed >= 1 && parsed <= 100 ? parsed : 30;
  const mode = getStorageMode();
  if (mode === 'supabase') {
    return await supabaseFetch(`audit_logs?select=*&order=created_at.desc&limit=${safeLimit}`);
  }
  if (mode === 'unconfigured_preview' || mode === 'supabase_public') return [];
  const auditFile = getStoreFilePath('.local-audit-store.json');
  const logs = await readLocalJson(auditFile, []);
  return logs.slice(0, safeLimit);
}

export async function loadStaticData(filename) {
  const filePath = path.join(DATA_DIR, filename);
  const raw = await readFile(filePath, 'utf-8');
  return JSON.parse(raw);
}
