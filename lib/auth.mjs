import crypto from 'node:crypto';
import { isTokenRevoked } from './storage.mjs';

export const DEPT_UNIT_CODES = new Set([
  'HR',
  'PSDM',
  'ORSE',
  'SOSMA',
  'KOMINFO',
  'HARMONI',
  'PADI'
]);

export const RBAC_ROLES = Object.assign(Object.create(null), {
  superadmin_bph: {
    label: 'BPH Inti (Ketua / Wakil)',
    permissions: [
      'aspirasi:read',
      'aspirasi:update',
      'kalender:validate',
      'kalender:manage',
      'proker:read',
      'proker:draft',
      'proker:publish',
      'absensi:read',
      'absensi:create',
      'absensi:verify',
      'audit:read',
      'sync:preview'
    ]
  },
  icrc: {
    label: 'ICRC & Kalender HIMAKOM',
    permissions: [
      'aspirasi:read',
      'aspirasi:update',
      'kalender:validate',
      'kalender:manage',
      'proker:read',
      'proker:draft',
      'proker:publish',
      'absensi:read',
      'absensi:create',
      'absensi:verify',
      'audit:read',
      'sync:preview'
    ]
  },
  sekum: {
    label: 'Sekretaris Umum',
    permissions: [
      'aspirasi:read',
      'kalender:validate',
      'proker:read',
      'proker:draft',
      'proker:publish',
      'absensi:read',
      'absensi:create',
      'absensi:verify',
      'sync:preview'
    ]
  },
  bendum: {
    label: 'Bendahara Umum',
    permissions: [
      'aspirasi:read',
      'kalender:validate',
      'proker:read',
      'absensi:read',
      'absensi:verify'
    ]
  },
  kadep: {
    label: 'Kepala Departemen',
    permissions: [
      'aspirasi:read',
      'kalender:validate',
      'proker:read',
      'proker:draft',
      'absensi:read',
      'absensi:create',
      'absensi:verify'
    ]
  },
  staff: {
    label: 'Staf Pengurus',
    permissions: [
      'kalender:validate',
      'proker:read',
      'absensi:read',
      'absensi:verify'
    ]
  }
});

function isProdEnv() {
  return Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';
}

export function getSigningSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (typeof secret === 'string' && secret.trim().length >= 16) {
    return secret.trim();
  }
  if (typeof process.env.SUPABASE_SERVICE_ROLE_KEY === 'string' && process.env.SUPABASE_SERVICE_ROLE_KEY.trim().length > 0) {
    return process.env.SUPABASE_SERVICE_ROLE_KEY.trim();
  }
  if (isProdEnv()) {
    return null;
  }
  return 'loka-eksplora-local-dev-secret-2027';
}

export function getExpectedAdminPassphrase(role) {
  if (typeof role !== 'string' || !Object.hasOwn(RBAC_ROLES, role)) {
    return null;
  }
  const roleMapRaw = process.env.ADMIN_ROLE_PASSWORDS;
  if (typeof roleMapRaw === 'string' && roleMapRaw.trim()) {
    let parsed;
    try {
      parsed = JSON.parse(roleMapRaw);
    } catch {
      return null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    if (Object.hasOwn(parsed, role)) {
      return typeof parsed[role] === 'string' && parsed[role].length > 0 ? parsed[role] : null;
    }
  }
  if (typeof process.env.ADMIN_DEV_PASSWORD === 'string' && process.env.ADMIN_DEV_PASSWORD.length > 0) {
    return process.env.ADMIN_DEV_PASSWORD;
  }
  if (isProdEnv()) {
    return null;
  }
  return 'loka-dev-2027';
}

export function getExpectedDevPassphrase() {
  return getExpectedAdminPassphrase('superadmin_bph');
}

export function verifyPassphraseTimingSafe(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected.length) {
    return false;
  }
  const hashA = crypto.createHash('sha256').update(provided, 'utf-8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf-8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function signSessionToken(payload) {
  const secret = getSigningSecret();
  if (!secret) {
    throw new Error('ADMIN_SESSION_SECRET belum dikonfigurasi pada environment produksi.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const jti = typeof payload.jti === 'string' && payload.jti.trim() ? payload.jti.trim() : crypto.randomUUID();
  const body = {
    jti,
    role: payload.role,
    name: payload.name,
    ...(payload.unit_code ? { unit_code: payload.unit_code } : {}),
    iat: nowSec,
    exp: nowSec + 60 * 60 * 8 // 8 hours
  };
  const encoded = Buffer.from(JSON.stringify(body), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token) {
  const secret = getSigningSecret();
  if (!secret) return null;
  if (!token || typeof token !== 'string') return null;

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [encoded, sig] = parts;

  const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf-8');
  const expBuf = Buffer.from(expectedSig, 'utf-8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    if (payload.jti !== undefined && (typeof payload.jti !== 'string' || !payload.jti.trim())) return null;
    if (typeof payload.name !== 'string' || !payload.name.trim()) return null;
    if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (typeof payload.role !== 'string' || !Object.hasOwn(RBAC_ROLES, payload.role)) return null;
    if (payload.role === 'kadep') {
      if (typeof payload.unit_code !== 'string' || !DEPT_UNIT_CODES.has(payload.unit_code)) {
        return null;
      }
    } else if (payload.unit_code !== undefined && payload.unit_code !== null) {
      if (typeof payload.unit_code !== 'string' || !DEPT_UNIT_CODES.has(payload.unit_code)) {
        return null;
      }
    }
    return payload;
  } catch {
    return null;
  }
}

export async function verifyActiveSession(req) {
  const token = extractBearerToken(req);
  const session = verifySessionToken(token);
  if (!session) return null;
  if (session.jti && (await isTokenRevoked(session.jti))) {
    return null;
  }
  return session;
}

function normalizeHostWithProtocol(rawHost, protocol) {
  const first = String(rawHost || '').split(',')[0].trim().toLowerCase();
  if (!first) return '';
  try {
    const parsed = new URL(`${protocol}//${first}`);
    return parsed.host.toLowerCase();
  } catch {
    return '';
  }
}

export function verifySameOrigin(req) {
  const rawOrigin = req?.headers?.origin ?? req?.headers?.Origin;
  if (rawOrigin === undefined || rawOrigin === null || rawOrigin === '') {
    // Allow non-browser / same-origin requests that omit Origin header
    return true;
  }
  if (typeof rawOrigin !== 'string') return false;
  const originTrimmed = rawOrigin.trim();
  if (!originTrimmed || originTrimmed.toLowerCase() === 'null') {
    return false;
  }

  let originUrl;
  try {
    originUrl = new URL(originTrimmed);
  } catch {
    return false;
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
    return false;
  }

  const originHost = originUrl.host.toLowerCase();
  const isVercel = Boolean(process.env.VERCEL);

  // Check APP_PUBLIC_URL match (requires both protocol and host match)
  if (typeof process.env.APP_PUBLIC_URL === 'string' && process.env.APP_PUBLIC_URL.trim()) {
    try {
      const appUrl = new URL(process.env.APP_PUBLIC_URL.trim());
      if (
        (appUrl.protocol === 'http:' || appUrl.protocol === 'https:') &&
        originUrl.protocol === appUrl.protocol &&
        originHost === appUrl.host.toLowerCase()
      ) {
        return true;
      }
    } catch {
      // Ignore invalid APP_PUBLIC_URL
    }
  }

  // Only trust x-forwarded-* headers when running behind Vercel proxy
  let expectedProto = originUrl.protocol;
  if (isVercel) {
    const rawProto = req?.headers?.['x-forwarded-proto'];
    if (typeof rawProto === 'string' && rawProto.trim()) {
      const firstProto = rawProto.split(',')[0].trim().toLowerCase();
      if (firstProto === 'http' || firstProto === 'https') {
        expectedProto = `${firstProto}:`;
        if (originUrl.protocol !== expectedProto) {
          return false;
        }
      }
    }
  }

  const rawHost =
    (isVercel && typeof req?.headers?.['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host'].trim())
      ? req.headers['x-forwarded-host']
      : (req?.headers?.host || req?.headers?.Host || '');

  const normalizedTargetHost = normalizeHostWithProtocol(rawHost, expectedProto);
  if (!normalizedTargetHost) return false;

  return originHost === normalizedTargetHost;
}

export function hasPermission(role, permission) {
  if (typeof role !== 'string' || !Object.hasOwn(RBAC_ROLES, role)) return false;
  const def = RBAC_ROLES[role];
  return Boolean(def && def.permissions.includes(permission));
}

export function extractBearerToken(req) {
  const auth = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim();
}
