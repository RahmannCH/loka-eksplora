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
const LOCAL_ASPIRASI_FILE = path.join(DATA_DIR, '.local-aspirasi-store.json');
const LOCAL_AUDIT_FILE = path.join(DATA_DIR, '.local-audit-store.json');

export const ALLOWED_ASPIRASI_UNITS = new Set([
  'BPH', 'DPO', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI', 'UMUM'
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const rateLimitMap = new Map();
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

function pruneRateLimitMap(now, windowMs) {
  for (const [k, timestamps] of rateLimitMap.entries()) {
    const active = timestamps.filter((ts) => now - ts < windowMs);
    if (active.length === 0) {
      rateLimitMap.delete(k);
    } else if (active.length !== timestamps.length) {
      rateLimitMap.set(k, active);
    }
  }
}

export function checkRateLimit(ipKey, maxReq = 5, windowMs = 10 * 60 * 1000) {
  const now = Date.now();
  const key = ipKey || 'unknown';
  if (rateLimitMap.size > 200) {
    pruneRateLimitMap(now, windowMs);
  }
  const list = (rateLimitMap.get(key) || []).filter((ts) => now - ts < windowMs);
  if (list.length >= maxReq) {
    rateLimitMap.set(key, list);
    return { allowed: false, remaining: 0, retryAfterSec: Math.ceil((windowMs - (now - list[0])) / 1000) };
  }
  list.push(now);
  rateLimitMap.set(key, list);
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

export function sanitizePlainText(value, maxLen = 1000) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

export function generateTicketCode() {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ASP-27-${rand}`;
}

async function readLocalJson(filePath, fallback = []) {
  try {
    if (!existsSync(filePath)) return fallback;
    const raw = await readFile(filePath, 'utf-8');
    return JSON.parse(raw);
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

  await enqueueFileTask(LOCAL_ASPIRASI_FILE, async () => {
    const list = await readLocalJson(LOCAL_ASPIRASI_FILE, []);
    list.unshift(record);
    await writeLocalJson(LOCAL_ASPIRASI_FILE, list);
  });
  return { persisted: true, storage_mode: 'local_file', record };
}

export async function listAspirasiRecords() {
  const mode = getStorageMode();
  if (mode === 'supabase') {
    return await supabaseFetch('aspirations?select=*&order=created_at.desc&limit=100');
  }
  if (mode === 'unconfigured_preview') {
    return [];
  }
  return await readLocalJson(LOCAL_ASPIRASI_FILE, []);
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

  const cleanNote = hasNote ? sanitizePlainText(patch.internal_note, 400) : undefined;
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

  const updatedResult = await enqueueFileTask(LOCAL_ASPIRASI_FILE, async () => {
    const list = await readLocalJson(LOCAL_ASPIRASI_FILE, []);
    const idx = list.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    const before = { status: list[idx].status, internal_note: list[idx].internal_note };
    if (hasStatus) list[idx].status = patch.status;
    if (cleanNote !== undefined) list[idx].internal_note = cleanNote;
    list[idx].updated_at = nowIso;
    await writeLocalJson(LOCAL_ASPIRASI_FILE, list);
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

  await enqueueFileTask(LOCAL_AUDIT_FILE, async () => {
    const logs = await readLocalJson(LOCAL_AUDIT_FILE, []);
    logs.unshift(row);
    await writeLocalJson(LOCAL_AUDIT_FILE, logs.slice(0, 200));
  });
  return row;
}

export async function listAuditLogs(limit = 30) {
  const mode = getStorageMode();
  if (mode === 'supabase') {
    return await supabaseFetch(`audit_logs?select=*&order=created_at.desc&limit=${limit}`);
  }
  if (mode === 'unconfigured_preview') return [];
  const logs = await readLocalJson(LOCAL_AUDIT_FILE, []);
  return logs.slice(0, limit);
}

export async function loadStaticData(filename) {
  const filePath = path.join(DATA_DIR, filename);
  const raw = await readFile(filePath, 'utf-8');
  return JSON.parse(raw);
}
