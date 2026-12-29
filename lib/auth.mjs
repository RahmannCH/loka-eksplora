import crypto from 'node:crypto';

export const DEPT_UNIT_CODES = new Set([
  'HR',
  'PSDM',
  'ORSE',
  'SOSMA',
  'KOMINFO',
  'HARMONI',
  'PADI'
]);

export const RBAC_ROLES = {
  superadmin_bph: {
    label: 'BPH Inti (Ketua / Wakil)',
    permissions: ['aspirasi:read', 'aspirasi:update', 'kalender:validate', 'audit:read', 'sync:preview']
  },
  icrc: {
    label: 'ICRC & Kalender HIMAKOM',
    permissions: ['aspirasi:read', 'aspirasi:update', 'kalender:validate', 'audit:read', 'sync:preview']
  },
  sekum: {
    label: 'Sekretaris Umum',
    permissions: ['aspirasi:read', 'kalender:validate', 'sync:preview']
  },
  bendum: {
    label: 'Bendahara Umum',
    permissions: ['aspirasi:read', 'kalender:validate']
  },
  kadep: {
    label: 'Kepala Departemen',
    permissions: ['aspirasi:read', 'kalender:validate']
  },
  staff: {
    label: 'Staf Pengurus',
    permissions: ['kalender:validate']
  }
};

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
  const roleMapRaw = process.env.ADMIN_ROLE_PASSWORDS;
  if (typeof roleMapRaw === 'string' && roleMapRaw.trim()) {
    try {
      const parsed = JSON.parse(roleMapRaw);
      if (parsed && typeof parsed === 'object' && typeof parsed[role] === 'string' && parsed[role].length > 0) {
        return parsed[role];
      }
    } catch {
      // Ignore malformed JSON map and fall back to ADMIN_DEV_PASSWORD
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
  const body = {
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
    if (!payload || typeof payload !== 'object') return null;
    if (typeof payload.name !== 'string' || !payload.name.trim()) return null;
    if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!RBAC_ROLES[payload.role]) return null;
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

export function hasPermission(role, permission) {
  const def = RBAC_ROLES[role];
  return Boolean(def && def.permissions.includes(permission));
}

export function extractBearerToken(req) {
  const auth = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim();
}
