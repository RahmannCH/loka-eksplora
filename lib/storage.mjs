import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

export const SHEETS_STATUS_V3 = {
  kalender_2027: {
    label: 'Kalender HIMAKOM 2027',
    sheet_id: '1M0x-eWZWzLc1fiyfsQVz2tPiPi3q7M0admCrD_sVY7E',
    access_status: 'public_ok',
    http_status: 200,
    note: 'Terbaca publik (CSV 200 OK), 13 agenda cocok 100% dengan data lokal.'
  },
  organigram: {
    label: 'Organigram HIMAKOM',
    sheet_id: '1_qfAhE3zbUNXIqi3OupS7NAqPa7tfeA7LGR029AQpG4',
    access_status: 'pending_401_unauthorized',
    http_status: 401,
    note: 'Sheet privat (401 Unauthorized). Data sementara bersumber dari arsip Drive resmi (jabatan_saja).'
  },
  pendataan_proker: {
    label: 'Pendataan Program Kerja HIMAKOM',
    sheet_id: '1lBo3AOS3E1AR8tTb-bp3YR8RJ-goAqR27GHl9hXZgTE',
    access_status: 'pending_401_unauthorized',
    http_status: 401,
    note: 'Sheet privat (401 Unauthorized). Data sementara bersumber dari rekap Drive resmi (41 proker).'
  }
};

export const TICKET_CODE_REGEX = /^ASP-27-[0-9A-F]{6}$/;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  if (process.env.VERCEL && !process.env.ALLOW_EPHEMERAL_STORAGE) {
    return 'unconfigured_preview';
  }
  return 'local_file';
}

export function stripUnsafeChars(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim();
}

export function sanitizePlainText(value, maxLen = 1000) {
  return stripUnsafeChars(value).slice(0, maxLen);
}

export function generateTicketCode() {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ASP-27-${rand}`;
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

async function supabaseFetch(endpoint, options = {}) {
  const baseUrl = process.env.SUPABASE_URL.replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const res = await fetch(`${baseUrl}/rest/v1/${endpoint}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(options.headers || {})
    }
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Supabase error ${res.status}: ${body.slice(0, 200)}`);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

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
  if (mode === 'unconfigured_preview') {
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

  if (mode === 'unconfigured_preview') {
    return { persisted: false, storage_mode: 'unconfigured_preview' };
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

  if (mode === 'unconfigured_preview') {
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

  if (mode === 'unconfigured_preview') return row;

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
  if (mode === 'unconfigured_preview') return [];
  const auditFile = getStoreFilePath('.local-audit-store.json');
  const logs = await readLocalJson(auditFile, []);
  return logs.slice(0, safeLimit);
}

export async function loadStaticData(filename) {
  const filePath = path.join(DATA_DIR, filename);
  const raw = await readFile(filePath, 'utf-8');
  return JSON.parse(raw);
}
