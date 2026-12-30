import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as calLogic from '../lib/calendar-logic.mjs';
import * as authLib from '../lib/auth.mjs';
import * as storageLib from '../lib/storage.mjs';
import * as qrSvgLib from '../lib/qr-svg.mjs';
import adminHandler from '../api/admin.js';
import healthHandler from '../api/health.js';
import organisasiHandler from '../api/organisasi.js';
import prokerHandler from '../api/proker.js';
import kalenderHandler from '../api/kalender.js';
import dokumenHandler from '../api/dokumen.js';
import kasHandler from '../api/kas.js';
import aspirasiHandler from '../api/aspirasi.js';

const {
  computeDurationDays,
  computeEventStage,
  evaluateConflicts,
  filterPublicEvents,
  getTodayWita,
  isValidIsoDate,
  resolveEventColors
} = calLogic;
const {
  getExpectedAdminPassphrase,
  getSigningSecret,
  signSessionToken,
  verifySessionToken
} = authLib;
const {
  ALLOWED_ASPIRASI_UNITS,
  checkRateLimit,
  createAspirasiRecord,
  listAspirasiRecords,
  updateAspirasiRecord
} = storageLib;

test('getTodayWita menggunakan Asia/Makassar (UTC+8), bukan WIB (UTC+7)', () => {
  // 2027-01-04T16:30:00Z = 2027-01-04 23:30 WIB, tapi sudah 2027-01-05 00:30 WITA!
  const boundaryUtc = new Date('2027-01-04T16:30:00Z');
  assert.equal(getTodayWita(boundaryUtc), '2027-01-05');
});

test('isValidIsoDate menerima tanggal nyata dan menolak rollover seperti 2027-02-30', () => {
  assert.equal(isValidIsoDate('2027-02-28'), true);
  assert.equal(isValidIsoDate('2027-01-01'), true);
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2027-02-29'), false);
  assert.equal(isValidIsoDate('2027-02-30'), false);
  assert.equal(isValidIsoDate('2027-02-31'), false);
  assert.equal(isValidIsoDate('2027-13-01'), false);
  assert.equal(isValidIsoDate('2027-04-31'), false);
  assert.equal(isValidIsoDate('bad'), false);
  assert.equal(isValidIsoDate(''), false);
  assert.equal(isValidIsoDate(null), false);
});

test('computeEventStage membedakan Batal, Ditunda, Mendatang, Berlangsung, Selesai', () => {
  const ev = { tanggal_mulai: '2027-01-05', tanggal_selesai: '2027-01-15', status: 'Rencana' };
  assert.equal(computeEventStage(ev, '2027-01-04'), 'Mendatang');
  assert.equal(computeEventStage(ev, '2027-01-05'), 'Berlangsung');
  assert.equal(computeEventStage(ev, '2027-01-15'), 'Berlangsung');
  assert.equal(computeEventStage(ev, '2027-01-16'), 'Selesai');
  assert.equal(computeEventStage({ ...ev, status: 'Ditunda' }, '2027-01-10'), 'Ditunda');
  assert.equal(computeEventStage({ ...ev, status: 'Batal' }, '2027-01-10'), 'Batal');
});

test('filterPublicEvents menyembunyikan kegiatan Batal dan tampil_publik=false', () => {
  const list = [
    { id: 'a', tampil_publik: true, status: 'Rencana' },
    { id: 'b', tampil_publik: true, status: 'Ditunda' },
    { id: 'c', tampil_publik: true, status: 'Batal' },
    { id: 'd', tampil_publik: false, status: 'Rencana' }
  ];
  assert.deepEqual(filterPublicEvents(list).map((e) => e.id), ['a', 'b']);
});

test('evaluateConflicts menerapkan 4 aturan bentrok terkunci dengan tepat', () => {
  const events = [
    { id: 'u1', nama_tampil: 'TO', tanggal_mulai: '2027-04-24', tanggal_selesai: '2027-04-25', jenis_kegiatan: 'Kegiatan Utama', kepastian_tanggal: 'Pasti', status: 'Rencana', tampil_publik: true },
    { id: 'u2', nama_tampil: 'Proker A', tanggal_mulai: '2027-04-25', tanggal_selesai: '2027-04-25', jenis_kegiatan: 'Kegiatan Utama', kepastian_tanggal: 'Pasti', status: 'Rencana', tampil_publik: true },
    { id: 'r1', nama_tampil: 'HIMAKOM Day', tanggal_mulai: '2027-04-24', tanggal_selesai: '2027-04-24', jenis_kegiatan: 'Rutin / Sampingan', kepastian_tanggal: 'Pasti', status: 'Rencana', tampil_publik: true },
    { id: 'r2', nama_tampil: 'Latrut', tanggal_mulai: '2027-04-24', tanggal_selesai: '2027-04-24', jenis_kegiatan: 'Rutin / Sampingan', kepastian_tanggal: 'Pasti', status: 'Rencana', tampil_publik: true },
    { id: 'o1', nama_tampil: 'Opsi MUKER 1', tanggal_mulai: '2027-03-27', tanggal_selesai: '2027-03-28', jenis_kegiatan: 'Kegiatan Utama', kepastian_tanggal: 'Opsi Kemungkinan', group_opsi: 'muker', status: 'Rencana', tampil_publik: true },
    { id: 'o2', nama_tampil: 'Opsi MUKER 2', tanggal_mulai: '2027-03-28', tanggal_selesai: '2027-03-29', jenis_kegiatan: 'Kegiatan Utama', kepastian_tanggal: 'Opsi Kemungkinan', group_opsi: 'muker', status: 'Rencana', tampil_publik: true }
  ];
  const map = evaluateConflicts(events);

  // Utama Pasti vs Utama Pasti => hard
  assert.ok(map.get('u1').some((c) => c.severity === 'hard' && c.with_id === 'u2'));
  // Utama vs Rutin => note (bukan hard)
  assert.ok(map.get('u1').some((c) => c.severity === 'note' && c.with_id === 'r1'));
  assert.ok(!map.get('u1').some((c) => c.severity === 'hard' && c.with_id === 'r1'));
  // Rutin vs Rutin => tidak bentrok sama sekali
  assert.ok(!map.get('r1').some((c) => c.with_id === 'r2'));
  // Opsi vs Opsi dalam group_opsi sama => bukan bentrok
  assert.equal(map.get('o1').length, 0);
  assert.equal(map.get('o2').length, 0);
});

test('evaluateConflicts mengecualikan Ditunda serta menandai Opsi vs Pasti (warning) dan Opsi beda grup (info)', () => {
  const events = [
    { id: 'pasti', nama_tampil: 'Agenda Pasti', tanggal_mulai: '2027-05-10', tanggal_selesai: '2027-05-10', jenis_kegiatan: 'Kegiatan Utama', kepastian_tanggal: 'Pasti', status: 'Rencana', tampil_publik: true },
    { id: 'ditunda', nama_tampil: 'Agenda Ditunda', tanggal_mulai: '2027-05-10', tanggal_selesai: '2027-05-10', jenis_kegiatan: 'Kegiatan Utama', kepastian_tanggal: 'Pasti', status: 'Ditunda', tampil_publik: true },
    { id: 'opsi-a', nama_tampil: 'Opsi Grup A', tanggal_mulai: '2027-05-10', tanggal_selesai: '2027-05-10', jenis_kegiatan: 'Kegiatan Utama', kepastian_tanggal: 'Opsi Kemungkinan', group_opsi: 'grup-a', status: 'Rencana', tampil_publik: true },
    { id: 'opsi-b', nama_tampil: 'Opsi Grup B', tanggal_mulai: '2027-05-10', tanggal_selesai: '2027-05-10', jenis_kegiatan: 'Kegiatan Utama', kepastian_tanggal: 'Opsi Kemungkinan', group_opsi: 'grup-b', status: 'Rencana', tampil_publik: true }
  ];
  const map = evaluateConflicts(events);

  assert.equal(map.get('ditunda').length, 0);
  assert.ok(!map.get('pasti').some((c) => c.with_id === 'ditunda'));
  assert.ok(map.get('pasti').some((c) => c.severity === 'warning' && c.with_id === 'opsi-a'));
  assert.ok(map.get('opsi-a').some((c) => c.severity === 'warning' && c.with_id === 'pasti'));
  assert.ok(map.get('opsi-a').some((c) => c.severity === 'info' && c.with_id === 'opsi-b'));
  assert.ok(map.get('opsi-b').some((c) => c.severity === 'info' && c.with_id === 'opsi-a'));
});

test('resolveEventColors: warna custom mengalahkan warna kategori dan fallback AA aman', () => {
  const cal = {
    kategori_warna: { Rekrutmen: { bg: '#134192', text: '#FFFFFF', border: '#0D2F6E' } },
    warna_custom: { Oranye: { bg: '#C2410C', text: '#FFFFFF', border: '#9A3412' } }
  };
  const customRes = resolveEventColors({ kategori: 'Rekrutmen', warna_kegiatan: 'Oranye' }, cal);
  assert.equal(customRes.source, 'custom');
  assert.equal(customRes.bg, '#C2410C');

  const catRes = resolveEventColors({ kategori: 'Rekrutmen', warna_kegiatan: 'Ikut Kategori' }, cal);
  assert.equal(catRes.source, 'kategori');
  assert.equal(catRes.bg, '#134192');

  const fallbackRes = resolveEventColors({ kategori: 'Kategori Tidak Ada', warna_kegiatan: 'Ikut Kategori' }, { kategori_warna: {} });
  assert.equal(fallbackRes.source, 'kategori');
  assert.equal(fallbackRes.bg, '#475569');
  assert.equal(fallbackRes.text, '#FFFFFF');
});

test('computeDurationDays menghitung durasi inklusif dengan benar', () => {
  assert.equal(computeDurationDays('2027-01-05', '2027-01-15'), 11);
  assert.equal(computeDurationDays('2027-02-05', '2027-02-05'), 1);
  assert.equal(computeDurationDays('2027-02-06', '2027-02-05'), 0);
  assert.equal(computeDurationDays('2027-02-30', '2027-03-01'), 0);
});

function withEnv(overrides, fn) {
  const keys = [
    'VERCEL',
    'NODE_ENV',
    'ADMIN_SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'ADMIN_DEV_PASSWORD',
    'ADMIN_ROLE_PASSWORDS',
    'ALLOW_EPHEMERAL_STORAGE',
    'LOKA_LOCAL_STORE_DIR',
    'APP_PUBLIC_URL'
  ];
  const saved = {};
  for (const k of keys) saved[k] = process.env[k];
  try {
    for (const k of keys) {
      if (overrides[k] === undefined) delete process.env[k];
      else process.env[k] = overrides[k];
    }
    return fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

async function withEnvAsync(overrides, fn) {
  const keys = [
    'VERCEL',
    'NODE_ENV',
    'ADMIN_SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'ADMIN_DEV_PASSWORD',
    'ADMIN_ROLE_PASSWORDS',
    'ALLOW_EPHEMERAL_STORAGE',
    'LOKA_LOCAL_STORE_DIR',
    'APP_PUBLIC_URL'
  ];
  const saved = {};
  for (const k of keys) saved[k] = process.env[k];
  try {
    for (const k of keys) {
      if (overrides[k] === undefined) delete process.env[k];
      else process.env[k] = overrides[k];
    }
    return await fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

function makeTempStoreDir() {
  return mkdtempSync(path.join(os.tmpdir(), 'loka-eksplora-unit-'));
}

test('verifySessionToken menolak token expired, dimodifikasi, multi-dot, dan VERCEL tanpa secret', () => {
  withEnv({ VERCEL: undefined, NODE_ENV: 'test', ADMIN_SESSION_SECRET: 'unit-test-secret-2027-abcdef' }, () => {
    const valid = signSessionToken({ role: 'kadep', name: 'Kadep PADI', unit_code: 'PADI' });
    const decoded = verifySessionToken(valid);
    assert.equal(decoded?.role, 'kadep');
    assert.equal(decoded?.unit_code, 'PADI');

    // Multi-dot token rejected
    assert.equal(verifySessionToken(`${valid}.extra`), null);
    assert.equal(verifySessionToken('a.b.c'), null);

    // Tampered token rejected
    const [enc, sig] = valid.split('.');
    const flippedSig = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
    assert.equal(verifySessionToken(`${enc}.${flippedSig}`), null);

    // Expired token signed with the real secret is still rejected
    const expiredBody = Buffer.from(
      JSON.stringify({ role: 'superadmin_bph', name: 'Expired', iat: 1000, exp: 1001 }),
      'utf-8'
    ).toString('base64url');
    const expiredSig = crypto
      .createHmac('sha256', 'unit-test-secret-2027-abcdef')
      .update(expiredBody)
      .digest('base64url');
    assert.equal(verifySessionToken(`${expiredBody}.${expiredSig}`), null);

    // kadep token without unit_code or with unknown unit_code must be rejected
    const nowSec = Math.floor(Date.now() / 1000);
    for (const badUnit of [undefined, '', 'INVALID']) {
      const kadepPayload = {
        role: 'kadep',
        name: 'Kadep Bad',
        ...(badUnit !== undefined ? { unit_code: badUnit } : {}),
        iat: nowSec,
        exp: nowSec + 3600
      };
      const kadepBody = Buffer.from(JSON.stringify(kadepPayload), 'utf-8').toString('base64url');
      const kadepSig = crypto
        .createHmac('sha256', 'unit-test-secret-2027-abcdef')
        .update(kadepBody)
        .digest('base64url');
      assert.equal(verifySessionToken(`${kadepBody}.${kadepSig}`), null);
    }
  });

  // Production VERCEL without secrets/passphrases returns null
  withEnv({ VERCEL: '1', NODE_ENV: undefined, ADMIN_SESSION_SECRET: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined, ADMIN_DEV_PASSWORD: undefined, ADMIN_ROLE_PASSWORDS: undefined }, () => {
    assert.equal(getSigningSecret(), null);
    assert.equal(getExpectedAdminPassphrase('superadmin_bph'), null);
    assert.equal(verifySessionToken('anything.invalid'), null);
    assert.throws(() => signSessionToken({ role: 'superadmin_bph', name: 'Tester' }));
  });

  // Production VERCEL with ADMIN_ROLE_PASSWORDS and ADMIN_SESSION_SECRET works per role
  withEnv({
    VERCEL: '1',
    ADMIN_SESSION_SECRET: 'prod-secret-at-least-16-chars',
    ADMIN_ROLE_PASSWORDS: JSON.stringify({ staff: 'staff-pass-2027' })
  }, () => {
    assert.equal(getSigningSecret(), 'prod-secret-at-least-16-chars');
    assert.equal(getExpectedAdminPassphrase('staff'), 'staff-pass-2027');
    assert.equal(getExpectedAdminPassphrase('superadmin_bph'), null);
  });
});

test('ALLOWED_ASPIRASI_UNITS dan checkRateLimit menegakkan batas serta reset bersih', async () => {
  for (const unit of ['BPH', 'DPO', 'HR', 'PSDM', 'ORSE', 'SOSMA', 'KOMINFO', 'HARMONI', 'PADI', 'UMUM']) {
    assert.equal(ALLOWED_ASPIRASI_UNITS.has(unit), true);
  }
  assert.equal(ALLOWED_ASPIRASI_UNITS.has('INVALID'), false);

  const key = `unit-rate-${Date.now()}-${Math.random()}`;
  const windowMs = 40;
  assert.equal(checkRateLimit(key, 2, windowMs).allowed, true);
  assert.equal(checkRateLimit(key, 2, windowMs).allowed, true);

  const blocked = checkRateLimit(key, 2, windowMs);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSec >= 1);

  await new Promise((r) => setTimeout(r, windowMs + 20));
  const afterReset = checkRateLimit(key, 2, windowMs);
  assert.equal(afterReset.allowed, true);
});

test('signSessionToken menyertakan jti + revokeSessionToken/isTokenRevoked + pruning & isolasi LOKA_LOCAL_STORE_DIR', async () => {
  const revokeSessionToken = storageLib.revokeSessionToken ?? authLib.revokeSessionToken;
  const isTokenRevoked = storageLib.isTokenRevoked ?? authLib.isTokenRevoked;
  assert.equal(typeof revokeSessionToken, 'function', 'revokeSessionToken harus diekspor');
  assert.equal(typeof isTokenRevoked, 'function', 'isTokenRevoked harus diekspor');

  const tmpDir = makeTempStoreDir();
  try {
    await withEnvAsync(
      {
        VERCEL: undefined,
        NODE_ENV: 'test',
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        ADMIN_SESSION_SECRET: 'unit-test-secret-2027-abcdef',
        LOKA_LOCAL_STORE_DIR: tmpDir
      },
      async () => {
        const token = signSessionToken({ role: 'superadmin_bph', name: 'Ketua Uji' });
        const decoded = verifySessionToken(token);
        assert.ok(decoded && typeof decoded.jti === 'string' && decoded.jti.trim().length >= 8, 'jti wajib ter-generate');
        assert.equal(await isTokenRevoked(decoded.jti), false);

        // Seed an expired entry in tmpDir store, then revoke active token to verify expired pruning
        const revokedStorePath = path.join(tmpDir, '.local-revoked-tokens.json');
        const expiredJti = `expired-${crypto.randomUUID()}`;
        const pastExp = Math.floor(Date.now() / 1000) - 120;
        writeFileSync(revokedStorePath, JSON.stringify([{ jti: expiredJti, exp: pastExp }]), 'utf-8');

        await revokeSessionToken(decoded.jti, decoded.exp);

        assert.equal(await isTokenRevoked(decoded.jti), true);
        assert.equal(await isTokenRevoked(expiredJti), false);

        assert.equal(existsSync(revokedStorePath), true, 'Store revokasi harus dibuat di LOKA_LOCAL_STORE_DIR');
        const entries = JSON.parse(readFileSync(revokedStorePath, 'utf-8'));
        assert.equal(entries.some((e) => e.jti === decoded.jti), true);
        assert.equal(entries.some((e) => e.jti === expiredJti), false, 'Token kedaluwarsa wajib di-prune');
      }
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('internal_note menerima <= 500 karakter penuh dan menolak > 500 karakter tanpa memotong diam-diam', async () => {
  const tmpDir = makeTempStoreDir();
  try {
    await withEnvAsync(
      {
        VERCEL: undefined,
        NODE_ENV: 'test',
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        LOKA_LOCAL_STORE_DIR: tmpDir
      },
      async () => {
        const created = await createAspirasiRecord({
          nama: '',
          tujuan: 'PADI',
          pesan: 'Uji panjang catatan internal maksimal 500 karakter.',
          anonim: true
        });
        assert.equal(created.persisted, true);
        const actor = { role: 'superadmin_bph', name: 'Ketua Uji' };

        const note500 = 'X'.repeat(500);
        const updatedOk = await updateAspirasiRecord(
          created.record.id,
          { status: 'diproses', internal_note: note500 },
          actor
        );
        assert.equal(updatedOk?.internal_note?.length, 500);
        assert.equal(updatedOk?.internal_note, note500);

        const note501 = 'Y'.repeat(501);
        await assert.rejects(
          () => updateAspirasiRecord(created.record.id, { internal_note: note501 }, actor),
          (err) => err?.statusCode === 400
        );
      }
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validateCalendarDraftInput menolak tanggal di luar 2027 dan status di luar Rencana|Ditunda|Batal', () => {
  const validateCalendarDraftInput = calLogic.validateCalendarDraftInput;
  assert.equal(typeof validateCalendarDraftInput, 'function', 'validateCalendarDraftInput harus diekspor dari calendar-logic.mjs');

  const checkResult = (res) => {
    if (typeof res === 'boolean') return res;
    if (res && typeof res.ok === 'boolean') return res.ok;
    if (res && typeof res.valid === 'boolean') return res.valid;
    return false;
  };

  const base = {
    nama_tampil: 'Agenda Uji 2027',
    tanggal_mulai: '2027-05-10',
    tanggal_selesai: '2027-05-10',
    jenis_kegiatan: 'Kegiatan Utama',
    kepastian_tanggal: 'Pasti',
    group_opsi: null,
    status: 'Rencana'
  };

  for (const okStatus of ['Rencana', 'Ditunda', 'Batal']) {
    assert.equal(checkResult(validateCalendarDraftInput({ ...base, status: okStatus })), true);
  }

  for (const badDraft of [
    { ...base, tanggal_mulai: '2026-12-31', tanggal_selesai: '2026-12-31' },
    { ...base, tanggal_mulai: '2028-01-01', tanggal_selesai: '2028-01-01' },
    { ...base, tanggal_mulai: '2027-02-30', tanggal_selesai: '2027-02-30' },
    { ...base, tanggal_mulai: '2027-05-12', tanggal_selesai: '2027-05-10' },
    { ...base, status: 'Berjalan' },
    { ...base, status: 'Selesai' },
    { ...base, status: 'TidakValid' }
  ]) {
    assert.equal(checkResult(validateCalendarDraftInput(badDraft)), false);
  }
});

test('verifySameOrigin menolak Origin null dan cross-origin, serta mengizinkan same-host dan tanpa Origin', () => {
  const verifySameOrigin = authLib.verifySameOrigin ?? storageLib.verifySameOrigin;
  assert.equal(typeof verifySameOrigin, 'function', 'verifySameOrigin harus diekspor');

  const isAllowed = (res) => (typeof res === 'boolean' ? res : Boolean(res?.ok));

  withEnv({ VERCEL: undefined, APP_PUBLIC_URL: undefined }, () => {
    assert.equal(isAllowed(verifySameOrigin({ headers: { host: '127.0.0.1:49270' } })), true);
    assert.equal(isAllowed(verifySameOrigin({ headers: { host: '127.0.0.1:49270', origin: 'http://127.0.0.1:49270' } })), true);
    assert.equal(isAllowed(verifySameOrigin({ headers: { host: '127.0.0.1:49270', origin: 'null' } })), false);
    assert.equal(isAllowed(verifySameOrigin({ headers: { host: '127.0.0.1:49270', origin: 'https://evil.example' } })), false);
    assert.equal(isAllowed(verifySameOrigin({ headers: { host: '127.0.0.1:49270', origin: 'ftp://127.0.0.1:49270' } })), false);
  });

  withEnv({ VERCEL: '1', APP_PUBLIC_URL: undefined }, () => {
    assert.equal(
      isAllowed(
        verifySameOrigin({
          headers: {
            host: 'internal:3000',
            'x-forwarded-host': 'loka-eksplora.vercel.app',
            origin: 'https://loka-eksplora.vercel.app'
          }
        })
      ),
      true
    );
  });
});

test('getAspirasiByTicketPublic hanya mengembalikan field publik aman tanpa PII dan menolak unconfigured_preview', async () => {
  const getAspirasiByTicketPublic = storageLib.getAspirasiByTicketPublic;
  assert.equal(typeof getAspirasiByTicketPublic, 'function', 'getAspirasiByTicketPublic harus diekspor');

  const tmpDir = makeTempStoreDir();
  try {
    await withEnvAsync(
      {
        VERCEL: undefined,
        NODE_ENV: 'test',
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        LOKA_LOCAL_STORE_DIR: tmpDir
      },
      async () => {
        const created = await createAspirasiRecord({
          nama: 'Nama Rahasia Uji',
          tujuan: 'KOMINFO',
          pesan: 'Isi pesan aspirasi sensitif yang tidak boleh bocor saat cek tiket.',
          anonim: false
        });
        await updateAspirasiRecord(
          created.record.id,
          { status: 'diproses', internal_note: 'Catatan internal rahasia pengurus.' },
          { role: 'superadmin_bph', name: 'Ketua Uji' }
        );

        const found = await getAspirasiByTicketPublic(created.record.ticket_code);
        const ticketRecord = found?.record ?? found;
        assert.equal(ticketRecord?.ticket_code, created.record.ticket_code);
        assert.equal(ticketRecord?.target_unit, 'KOMINFO');
        assert.equal(ticketRecord?.status, 'diproses');
        assert.ok(typeof ticketRecord?.updated_at === 'string' && ticketRecord.updated_at.length > 0);
        assert.equal('sender_name' in ticketRecord, false);
        assert.equal('message' in ticketRecord, false);
        assert.equal('internal_note' in ticketRecord, false);
        assert.equal('id' in ticketRecord, false);

        const missing = await getAspirasiByTicketPublic('ASP-27-000000');
        assert.equal(missing === null || missing?.record === null || missing?.found === false, true);
      }
    );

    await withEnvAsync(
      {
        VERCEL: '1',
        ALLOW_EPHEMERAL_STORAGE: undefined,
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined
      },
      async () => {
        let threw503 = false;
        let res = null;
        try {
          res = await getAspirasiByTicketPublic('ASP-27-ABCDEF');
        } catch (err) {
          threw503 = err?.statusCode === 503;
        }
        assert.equal(
          threw503 || res?.statusCode === 503 || res?.storage_mode === 'unconfigured_preview',
          true,
          'unconfigured_preview wajib ditolak secara jujur (503 / unconfigured_preview)'
        );
      }
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('listAspirasiRecords({ targetUnit }) menyaring aspirasi per unit dengan akurat', async () => {
  const tmpDir = makeTempStoreDir();
  try {
    await withEnvAsync(
      {
        VERCEL: undefined,
        NODE_ENV: 'test',
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        LOKA_LOCAL_STORE_DIR: tmpDir
      },
      async () => {
        await createAspirasiRecord({ nama: '', tujuan: 'PADI', pesan: 'Aspirasi satu untuk PADI.', anonim: true });
        await createAspirasiRecord({ nama: '', tujuan: 'HR', pesan: 'Aspirasi satu untuk HR.', anonim: true });
        await createAspirasiRecord({ nama: '', tujuan: 'PADI', pesan: 'Aspirasi dua untuk PADI.', anonim: true });

        const all = await listAspirasiRecords();
        assert.equal(all.length, 3);

        const padiOnly = await listAspirasiRecords({ targetUnit: 'PADI' });
        assert.equal(padiOnly.length, 2);
        assert.equal(padiOnly.every((r) => r.target_unit === 'PADI'), true);

        const hrOnly = await listAspirasiRecords({ targetUnit: 'HR' });
        assert.equal(hrOnly.length, 1);
        assert.equal(hrOnly[0].target_unit, 'HR');
      }
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('evaluateConflicts mendeteksi rutinan mingguan HIMAKOM Day (Rabu) untuk Kegiatan Utama tanpa membentrokkan Rutin vs Rutin', () => {
  // 2027-05-12 is Wednesday; 2027-05-11 is Tuesday
  const wedMain = {
    id: 'wed-main',
    nama_tampil: 'Acara Utama Rabu',
    tanggal_mulai: '2027-05-12',
    tanggal_selesai: '2027-05-12',
    jenis_kegiatan: 'Kegiatan Utama',
    kepastian_tanggal: 'Pasti',
    status: 'Rencana',
    tampil_publik: true
  };
  const spanMain = {
    id: 'span-main',
    nama_tampil: 'Acara Multi-Hari',
    tanggal_mulai: '2027-05-10',
    tanggal_selesai: '2027-05-14',
    jenis_kegiatan: 'Kegiatan Utama',
    kepastian_tanggal: 'Pasti',
    status: 'Rencana',
    tampil_publik: true
  };
  const wedRoutine = {
    id: 'wed-routine',
    nama_tampil: 'Rutin Rabu Lain',
    tanggal_mulai: '2027-05-12',
    tanggal_selesai: '2027-05-12',
    jenis_kegiatan: 'Rutin / Sampingan',
    kepastian_tanggal: 'Pasti',
    status: 'Rencana',
    tampil_publik: true
  };
  const tueMain = {
    id: 'tue-main',
    nama_tampil: 'Acara Selasa',
    tanggal_mulai: '2027-05-11',
    tanggal_selesai: '2027-05-11',
    jenis_kegiatan: 'Kegiatan Utama',
    kepastian_tanggal: 'Pasti',
    status: 'Rencana',
    tampil_publik: true
  };

  const singleWedMap = evaluateConflicts([wedMain]);
  assert.ok(singleWedMap.get('wed-main').some((c) => c.severity === 'note' && /HIMAKOM Day/i.test(c.with_name || c.message)));

  const spanMap = evaluateConflicts([spanMain]);
  assert.ok(spanMap.get('span-main').some((c) => c.severity === 'note' && /HIMAKOM Day/i.test(c.with_name || c.message)));

  const routineMap = evaluateConflicts([wedRoutine]);
  assert.deepEqual(routineMap.get('wed-routine'), []);

  const tueMap = evaluateConflicts([tueMain]);
  assert.deepEqual(tueMap.get('tue-main'), []);
});

test('validateCalendarDraftInput menolak jenis_kegiatan dan kepastian_tanggal yang tidak valid', () => {
  const { validateCalendarDraftInput } = calLogic;
  const base = {
    nama_tampil: 'Uji Validasi',
    tanggal_mulai: '2027-05-11',
    tanggal_selesai: '2027-05-11',
    jenis_kegiatan: 'Kegiatan Utama',
    kepastian_tanggal: 'Pasti',
    status: 'Rencana'
  };
  assert.equal(validateCalendarDraftInput(base).ok, true);
  assert.equal(validateCalendarDraftInput({ ...base, jenis_kegiatan: 'Rutin / Sampingan', kepastian_tanggal: 'Opsi Kemungkinan' }).ok, true);
  assert.equal(validateCalendarDraftInput({ ...base, jenis_kegiatan: 'Rutin' }).ok, false);
  assert.equal(validateCalendarDraftInput({ ...base, kepastian_tanggal: 'Tentatif' }).ok, false);
});

test('readLocalJson pulih aman bila .local-aspirasi-store.json berisi {} atau null', async () => {
  const tmpDir = makeTempStoreDir();
  try {
    await withEnvAsync(
      {
        VERCEL: undefined,
        NODE_ENV: 'test',
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        LOKA_LOCAL_STORE_DIR: tmpDir
      },
      async () => {
        const storeFile = path.join(tmpDir, '.local-aspirasi-store.json');

        writeFileSync(storeFile, '{}', 'utf-8');
        assert.deepEqual(await listAspirasiRecords(), []);
        const rec1 = await createAspirasiRecord({ nama: '', tujuan: 'PADI', pesan: 'Pemulihan dari objek JSON.', anonim: true });
        assert.equal(rec1.persisted, true);
        assert.equal((await listAspirasiRecords()).length, 1);

        writeFileSync(storeFile, 'null', 'utf-8');
        assert.deepEqual(await listAspirasiRecords(), []);
        const rec2 = await createAspirasiRecord({ nama: '', tujuan: 'HR', pesan: 'Pemulihan dari null JSON.', anonim: true });
        assert.equal(rec2.persisted, true);
        assert.equal((await listAspirasiRecords()).length, 1);
      }
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('verifySameOrigin abaikan x-forwarded-host tanpa VERCEL, normalisasi port :443/:80, dan cek skema APP_PUBLIC_URL', () => {
  const { verifySameOrigin } = authLib;

  withEnv({ VERCEL: undefined, APP_PUBLIC_URL: undefined }, () => {
    assert.equal(
      verifySameOrigin({
        headers: {
          host: '127.0.0.1:49270',
          'x-forwarded-host': 'evil.example',
          origin: 'https://evil.example'
        }
      }),
      false
    );
    assert.equal(
      verifySameOrigin({
        headers: {
          host: 'loka-eksplora.vercel.app',
          origin: 'https://loka-eksplora.vercel.app:443'
        }
      }),
      true
    );
    assert.equal(
      verifySameOrigin({
        headers: {
          host: 'loka-eksplora.vercel.app',
          origin: 'http://loka-eksplora.vercel.app:80'
        }
      }),
      true
    );
  });

  withEnv({ VERCEL: '1', APP_PUBLIC_URL: 'https://loka-eksplora.vercel.app' }, () => {
    assert.equal(
      verifySameOrigin({
        headers: {
          host: 'wrong.internal',
          origin: 'http://loka-eksplora.vercel.app'
        }
      }),
      false
    );
    assert.equal(
      verifySameOrigin({
        headers: {
          host: 'wrong.internal',
          origin: 'https://loka-eksplora.vercel.app:443'
        }
      }),
      true
    );
  });
});

test('checkRateLimit mempertahankan windowMs per-key saat pruning >200 kunci berjendela pendek', async () => {
  const longKey = `long-win-${Date.now()}-${Math.random()}`;
  assert.equal(checkRateLimit(longKey, 2, 60_000).allowed, true);
  assert.equal(checkRateLimit(longKey, 2, 60_000).allowed, true);
  assert.equal(checkRateLimit(longKey, 2, 60_000).allowed, false);

  for (let i = 0; i < 205; i++) {
    checkRateLimit(`short-win-${Date.now()}-${i}-${Math.random()}`, 5, 15);
  }
  await new Promise((r) => setTimeout(r, 30));
  // Trigger pruneRateLimitMap using a short 15ms window
  checkRateLimit(`short-trigger-${Date.now()}`, 5, 15);

  const stillBlocked = checkRateLimit(longKey, 2, 60_000);
  assert.equal(stillBlocked.allowed, false, 'Kunci berjendela 60 detik tidak boleh ter-prune oleh window 15ms');
});

test('getExpectedAdminPassphrase tidak fallback ke ADMIN_DEV_PASSWORD saat ADMIN_ROLE_PASSWORDS kosong atau rusak, serta menolak kunci prototype', () => {
  const getRolePass = authLib.getRolePassphrase ?? getExpectedAdminPassphrase;

  withEnv(
    {
      VERCEL: undefined,
      NODE_ENV: 'test',
      ADMIN_DEV_PASSWORD: 'fallback-dev-password',
      ADMIN_ROLE_PASSWORDS: JSON.stringify({ staff: '' })
    },
    () => {
      assert.equal(getRolePass('staff'), null);
      assert.equal(getRolePass('toString'), null);
      assert.equal(getRolePass('constructor'), null);
      assert.equal(getRolePass('__proto__'), null);
    }
  );

  withEnv(
    {
      VERCEL: undefined,
      NODE_ENV: 'test',
      ADMIN_DEV_PASSWORD: 'fallback-dev-password',
      ADMIN_ROLE_PASSWORDS: '{malformed-json'
    },
    () => {
      assert.equal(getRolePass('superadmin_bph'), null);
    }
  );
});

test('POST /api/admin?action=logout pada mode unconfigured_preview mengembalikan 503 dengan persisted: false dan error unconfigured_preview', async () => {
  await withEnvAsync(
    {
      VERCEL: '1',
      SUPABASE_URL: undefined,
      SUPABASE_SERVICE_ROLE_KEY: undefined,
      ALLOW_EPHEMERAL_STORAGE: undefined,
      ADMIN_SESSION_SECRET: 'unit-test-secret-2027-abcdef'
    },
    async () => {
      const token = signSessionToken({ role: 'superadmin_bph', name: 'Ketua Logout Test' });
      const headersSent = {};
      const res = {
        statusCode: 200,
        body: null,
        setHeader(k, v) {
          headersSent[k.toLowerCase()] = v;
        },
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(obj) {
          this.body = obj;
          return this;
        }
      };
      const req = {
        method: 'POST',
        url: '/api/admin?action=logout',
        headers: {
          host: 'loka-eksplora.vercel.app',
          authorization: `Bearer ${token}`
        },
        body: {}
      };

      await adminHandler(req, res);
      assert.equal(res.statusCode, 503);
      assert.equal(res.body?.ok, false);
      assert.equal(res.body?.persisted, false);
      assert.equal(res.body?.error, 'unconfigured_preview');
      assert.equal(headersSent['cache-control'], 'no-store');
    }
  );
});

async function invokeApi(handler, { method = 'GET', url = '/', headers = {}, body = undefined, token = null } = {}) {
  const headersSent = {};
  const res = {
    statusCode: 200,
    body: null,
    setHeader(k, v) {
      headersSent[String(k).toLowerCase()] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(obj) {
      this.body = obj;
      return this;
    }
  };
  const reqHeaders = {
    host: '127.0.0.1:49270',
    ...headers,
    ...(token ? { authorization: `Bearer ${token}` } : {})
  };
  await handler({ method, url, headers: reqHeaders, body }, res);
  return { status: res.statusCode, body: res.body, headers: headersSent };
}

test('SHEETS_STATUS_V4 metadata dan loadSyncSourcesStatus resilience (termasuk fallback kolom unmigrated)', async () => {
  const { SHEETS_STATUS_V4, loadSyncSourcesStatus } = storageLib;

  assert.equal(SHEETS_STATUS_V4.kalender_2027.access_status, 'public_ok');
  assert.equal(SHEETS_STATUS_V4.kalender_2027.http_status, 200);

  assert.equal(SHEETS_STATUS_V4.organigram.access_status, 'pending_401_unauthorized');
  assert.equal(SHEETS_STATUS_V4.organigram.http_status, 401);
  assert.equal(SHEETS_STATUS_V4.organigram.public_mirror_format, 'xlsx');
  assert.equal(SHEETS_STATUS_V4.organigram.public_mirror_status, 'template_2026_empty');
  assert.equal(SHEETS_STATUS_V4.organigram.public_mirror_http_status, 200);

  assert.equal(SHEETS_STATUS_V4.pendataan_proker.access_status, 'pending_401_unauthorized');
  assert.equal(SHEETS_STATUS_V4.pendataan_proker.http_status, 401);
  assert.equal(SHEETS_STATUS_V4.pendataan_proker.public_mirror_format, 'xlsx');
  assert.equal(SHEETS_STATUS_V4.pendataan_proker.public_mirror_status, 'partial_23_programs');
  assert.equal(SHEETS_STATUS_V4.pendataan_proker.public_mirror_http_status, 200);

  // Local mode returns SHEETS_STATUS_V4
  await withEnvAsync(
    { VERCEL: undefined, SUPABASE_URL: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined },
    async () => {
      const localStatus = await loadSyncSourcesStatus();
      assert.deepEqual(localStatus, SHEETS_STATUS_V4);

      const healthRes = await invokeApi(healthHandler, { method: 'GET', url: '/api/health' });
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers['cache-control'], 'no-store');
      assert.equal(healthRes.body?.version, 'v5');
      assert.equal(healthRes.body?.public_db_connected, false);
      assert.equal(healthRes.body?.admin_db_connected, false);
      assert.deepEqual(healthRes.body?.sheets_status, SHEETS_STATUS_V4);

      const healthPost = await invokeApi(healthHandler, { method: 'POST', url: '/api/health' });
      assert.equal(healthPost.status, 405);

      const orgRes = await invokeApi(organisasiHandler, { method: 'GET', url: '/api/organisasi' });
      assert.equal(orgRes.status, 200);
      assert.equal(orgRes.body?.mode_publik, 'jabatan_saja');
      assert.equal(orgRes.body?.departemen?.length, 7);
      assert.deepEqual(orgRes.body?.sheets_status_entry, SHEETS_STATUS_V4.organigram);
    }
  );

  // Supabase mode resilience: fallback when public_mirror_* columns do not exist (42703 / PGRST204)
  const originalFetch = globalThis.fetch;
  try {
    await withEnvAsync(
      {
        VERCEL: undefined,
        SUPABASE_URL: 'https://mock-project.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-key-2027'
      },
      async () => {
        let calls = 0;
        globalThis.fetch = async (url) => {
          calls++;
          if (String(url).includes('public_mirror_id')) {
            return new Response(
              JSON.stringify({ code: '42703', message: 'column data_sync_sources.public_mirror_id does not exist' }),
              { status: 400, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify([
              {
                source_key: 'kalender_2027',
                label: 'Kalender HIMAKOM 2027',
                sheet_id: SHEETS_STATUS_V4.kalender_2027.sheet_id,
                access_status: 'public_ok',
                http_status: 200,
                notes: 'DB fallback note'
              }
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        };
        const status = await loadSyncSourcesStatus();
        assert.equal(calls, 2);
        assert.equal(status.kalender_2027.note, 'DB fallback note');
        assert.equal(status.organigram.public_mirror_status, 'template_2026_empty');
        assert.equal(status.pendataan_proker.public_mirror_status, 'partial_23_programs');

        // Network/500 failure also falls back safely to SHEETS_STATUS_V4
        globalThis.fetch = async () => new Response('Server error', { status: 500 });
        const fallbackOnErr = await loadSyncSourcesStatus();
        assert.deepEqual(fallbackOnErr, SHEETS_STATUS_V4);
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('lib/qr-svg.mjs menghasilkan matriks ISO/IEC 18004 valid, SVG deterministik bebas style/script, dan data URI valid', () => {
  const { encodeQrMatrix, generateQrSvg, generateQrDataUri } = qrSvgLib;
  const payload = 'LOKA27-ABS:11111111-2222-4333-8444-555555555555:0123456789abcdef';

  const matrix = encodeQrMatrix(payload);
  assert.ok(matrix.version >= 1 && matrix.version <= 10);
  assert.equal(matrix.size, 17 + 4 * matrix.version);
  assert.equal(matrix.modules.length, matrix.size);
  for (const row of matrix.modules) {
    assert.equal(row.length, matrix.size);
  }

  // Verify 7x7 finder patterns at 3 corners (top-left, top-right, bottom-left) + symmetry
  const n = matrix.size;
  const assertFinderAt = (topR, topC) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const expectedDark =
          r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
        assert.equal(
          matrix.modules[topR + r][topC + c],
          expectedDark ? 1 : 0,
          `Finder pattern mismatch at (${topR + r}, ${topC + c})`
        );
      }
    }
  };
  assertFinderAt(0, 0);
  assertFinderAt(0, n - 7);
  assertFinderAt(n - 7, 0);

  // Verify 1-module white separators adjacent to finder patterns
  for (let i = 0; i < 8; i++) {
    assert.equal(matrix.modules[7][i], 0);
    assert.equal(matrix.modules[i][7], 0);
    assert.equal(matrix.modules[7][n - 8 + i], 0);
    assert.equal(matrix.modules[i][n - 8], 0);
    assert.equal(matrix.modules[n - 8][i], 0);
    assert.equal(matrix.modules[n - 8 + i][7], 0);
  }

  // Verify timing strips (row 6 and col 6 between separators)
  for (let i = 8; i < n - 8; i++) {
    assert.equal(matrix.modules[6][i], i % 2 === 0 ? 1 : 0);
    assert.equal(matrix.modules[i][6], i % 2 === 0 ? 1 : 0);
  }

  // Deterministic SVG output, CSP-safe (no style=, no <script), proper viewBox
  const svg1 = generateQrSvg(payload);
  const svg2 = generateQrSvg(payload);
  assert.equal(svg1, svg2);
  const expectedViewSize = n + 8; // default quietZone = 4 on both sides
  assert.ok(svg1.startsWith('<svg ') && svg1.endsWith('</svg>'));
  assert.ok(svg1.includes(`viewBox="0 0 ${expectedViewSize} ${expectedViewSize}"`));
  assert.equal(/\bstyle\s*=/i.test(svg1), false);
  assert.equal(/<script/i.test(svg1), false);
  assert.ok(svg1.includes('<rect ') && svg1.includes('fill="#FFFFFF"'));
  assert.ok(svg1.includes('<path ') && svg1.includes('fill="#021446"'));

  // Data URI round-trip
  const dataUri = generateQrDataUri(payload);
  assert.ok(dataUri.startsWith('data:image/svg+xml;base64,'));
  const decodedSvg = Buffer.from(dataUri.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf-8');
  assert.equal(decodedSvg, svg1);

  // Guard invalid / oversized payloads
  assert.throws(() => encodeQrMatrix(''));
  assert.throws(() => encodeQrMatrix('A'.repeat(300)));
});

test('/api/dokumen dan /api/kas: filtering sah_forum, sanitasi URL, strip published_by, empty state jujur, dan 405 POST', async () => {
  const tmpDir = makeTempStoreDir();
  try {
    await withEnvAsync(
      {
        VERCEL: undefined,
        NODE_ENV: 'test',
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        LOKA_LOCAL_STORE_DIR: tmpDir
      },
      async () => {
        // Empty states
        const emptyDocs = await invokeApi(dokumenHandler, { method: 'GET', url: '/api/dokumen' });
        assert.equal(emptyDocs.status, 200);
        assert.equal(emptyDocs.headers['cache-control'], 'no-store');
        assert.equal(emptyDocs.body?.total, 0);
        assert.deepEqual(emptyDocs.body?.documents, []);
        assert.ok(typeof emptyDocs.body?.empty_state_message === 'string' && emptyDocs.body.empty_state_message.length > 10);

        const emptyKas = await invokeApi(kasHandler, { method: 'GET', url: '/api/kas' });
        assert.equal(emptyKas.status, 200);
        assert.equal(emptyKas.headers['cache-control'], 'no-store');
        assert.equal(emptyKas.body?.total, 0);
        assert.deepEqual(emptyKas.body?.summaries, []);
        assert.ok(typeof emptyKas.body?.empty_state_message === 'string' && emptyKas.body.empty_state_message.length > 10);

        // Method guards (405 on POST)
        assert.equal((await invokeApi(dokumenHandler, { method: 'POST', url: '/api/dokumen' })).status, 405);
        assert.equal((await invokeApi(kasHandler, { method: 'POST', url: '/api/kas' })).status, 405);

        // Populate .local-dokumen-store.json with sah_forum + draft_internal + javascript: URL
        writeFileSync(
          path.join(tmpDir, '.local-dokumen-store.json'),
          JSON.stringify([
            {
              id: 'doc-1',
              title: 'AD/ART HIMAKOM 2027',
              hierarchy_level: 'AD/ART',
              version_label: 'v2027.1',
              ratification_status: 'sah_forum',
              ratified_at: '2027-03-30T10:00:00Z',
              public_url: 'https://loka-eksplora.vercel.app/dokumen/ad-art-2027',
              summary: 'Disahkan pada MUKER 2027.'
            },
            {
              id: 'doc-2',
              title: 'SOP dengan tautan berbahaya',
              hierarchy_level: 'SOP',
              version_label: 'v1',
              ratification_status: 'sah_forum',
              public_url: 'javascript:alert(1)',
              summary: 'Tautan tidak aman harus disanitasi menjadi null.'
            },
            {
              id: 'doc-3',
              title: 'Draf GBHO Belum Sah',
              hierarchy_level: 'GBHO',
              version_label: 'draft-0',
              ratification_status: 'draft_internal',
              public_url: 'https://loka-eksplora.vercel.app/internal-draft',
              summary: 'Tidak boleh tampil ke publik.'
            }
          ]),
          'utf-8'
        );

        const populatedDocs = await invokeApi(dokumenHandler, { method: 'GET', url: '/api/dokumen' });
        assert.equal(populatedDocs.status, 200);
        assert.equal(populatedDocs.body?.total, 2);
        assert.equal(populatedDocs.body?.empty_state_message, null);
        assert.equal(populatedDocs.body?.documents.some((d) => d.id === 'doc-3'), false);
        const doc1 = populatedDocs.body?.documents.find((d) => d.id === 'doc-1');
        const doc2 = populatedDocs.body?.documents.find((d) => d.id === 'doc-2');
        assert.equal(doc1?.public_url, 'https://loka-eksplora.vercel.app/dokumen/ad-art-2027');
        assert.equal(doc2?.public_url, null);

        // Populate .local-kas-store.json with published_by UUID & raw items that must be stripped
        writeFileSync(
          path.join(tmpDir, '.local-kas-store.json'),
          JSON.stringify([
            {
              id: 'kas-triwulan-1',
              period_label: 'Triwulan I 2027',
              opening_balance_idr: 1500000,
              total_income_idr: 2500000,
              total_expense_idr: 1200000,
              closing_balance_idr: 2800000,
              notes: 'Rekapitulasi kas triwulan pertama.',
              published_at: '2027-04-01T08:00:00Z',
              published_by: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
              raw_transactions: [{ item: 'Rahasia internal', amount: 50000 }]
            }
          ]),
          'utf-8'
        );

        const populatedKas = await invokeApi(kasHandler, { method: 'GET', url: '/api/kas' });
        assert.equal(populatedKas.status, 200);
        assert.equal(populatedKas.body?.total, 1);
        assert.equal(populatedKas.body?.empty_state_message, null);
        const kasRow = populatedKas.body?.summaries[0];
        assert.equal(kasRow?.period_label, 'Triwulan I 2027');
        assert.equal(kasRow?.closing_balance_idr, 2800000);
        assert.equal('published_by' in kasRow, false);
        assert.equal('raw_transactions' in kasRow, false);
      }
    );

    // Honest empty state in unconfigured_preview mode
    await withEnvAsync(
      {
        VERCEL: '1',
        ALLOW_EPHEMERAL_STORAGE: undefined,
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined
      },
      async () => {
        const prevDocs = await invokeApi(dokumenHandler, { method: 'GET', url: '/api/dokumen' });
        assert.equal(prevDocs.status, 200);
        assert.equal(prevDocs.body?.storage_mode, 'unconfigured_preview');
        assert.equal(prevDocs.body?.total, 0);

        const prevKas = await invokeApi(kasHandler, { method: 'GET', url: '/api/kas' });
        assert.equal(prevKas.status, 200);
        assert.equal(prevKas.body?.storage_mode, 'unconfigured_preview');
        assert.equal(prevKas.body?.total, 0);
      }
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('/api/kalender dan /api/proker menggabungkan overlay lokal serta menyembunyikan non-published/Batal/privat dari publik', async () => {
  const tmpDir = makeTempStoreDir();
  try {
    await withEnvAsync(
      {
        VERCEL: undefined,
        NODE_ENV: 'test',
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        ADMIN_SESSION_SECRET: 'unit-test-secret-2027-abcdef',
        LOKA_LOCAL_STORE_DIR: tmpDir
      },
      async () => {
        const bphToken = signSessionToken({ role: 'superadmin_bph', name: 'Ketua Uji Overlay' });

        // Baseline public counts before overlay
        const baseCalPublic = await invokeApi(kalenderHandler, { method: 'GET', url: '/api/kalender' });
        assert.equal(baseCalPublic.status, 200);
        assert.equal(baseCalPublic.body?.total, 13);

        const baseProkerPublic = await invokeApi(prokerHandler, { method: 'GET', url: '/api/proker' });
        assert.equal(baseProkerPublic.status, 200);
        assert.equal(baseProkerPublic.body?.total, 41);

        // Create non-published programs (draft, pending_review, archived) -> hidden publicly, visible in /api/admin
        for (const [idx, pubStatus] of ['draft', 'pending_review', 'archived'].entries()) {
          const idSlug = `uji-overlay-${pubStatus.replace(/_/g, '-')}`;
          const res = await invokeApi(adminHandler, {
            method: 'POST',
            url: '/api/admin?resource=proker',
            token: bphToken,
            body: {
              id: idSlug,
              unit: 'KOMINFO',
              nama: `Program Uji ${idx + 1} ${pubStatus}`,
              status_jadwal: 'Belum Dijadwalkan',
              deskripsi: 'Program uji overlay untuk memastikan status non-terbit tidak tampil publik.',
              publish_status: pubStatus
            }
          });
          assert.equal(res.status, 201);
        }

        const pubProkerAfterDrafts = await invokeApi(prokerHandler, { method: 'GET', url: '/api/proker' });
        assert.equal(pubProkerAfterDrafts.body?.total, 41);

        const adminProkerAll = await invokeApi(adminHandler, {
          method: 'GET',
          url: '/api/admin?resource=proker',
          token: bphToken
        });
        assert.equal(adminProkerAll.status, 200);
        assert.equal(adminProkerAll.body?.total, 44);

        // Publish one of the programs -> immediately appears in /api/proker
        const pubPatch = await invokeApi(adminHandler, {
          method: 'PATCH',
          url: '/api/admin?resource=proker',
          token: bphToken,
          body: { id: 'uji-overlay-pending-review', publish_status: 'published' }
        });
        assert.equal(pubPatch.status, 200);

        const pubProkerAfterPublish = await invokeApi(prokerHandler, { method: 'GET', url: '/api/proker' });
        assert.equal(pubProkerAfterPublish.body?.total, 42);
        assert.equal(
          pubProkerAfterPublish.body?.programs.some((p) => p.id === 'uji-overlay-pending-review'),
          true
        );

        // Create private event and Batal event -> hidden in /api/kalender, visible in /api/admin?resource=kalender
        const privRes = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=kalender',
          token: bphToken,
          body: {
            id: 'uji-agenda-privat',
            nama_kegiatan: 'Rapat Internal Privat 2027',
            nama_tampil: 'Rapat Privat',
            tanggal_mulai: '2027-08-18',
            tanggal_selesai: '2027-08-18',
            kategori: 'Rapat dan Sidang',
            status: 'Rencana',
            tampil_publik: false
          }
        });
        assert.equal(privRes.status, 201);

        const cancelRes = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=kalender',
          token: bphToken,
          body: {
            id: 'uji-agenda-batal',
            nama_kegiatan: 'Agenda Batal Uji 2027',
            nama_tampil: 'Agenda Batal',
            tanggal_mulai: '2027-08-19',
            tanggal_selesai: '2027-08-19',
            kategori: 'Lainnya',
            status: 'Batal',
            tampil_publik: true
          }
        });
        assert.equal(cancelRes.status, 201);

        const pubCalAfterHidden = await invokeApi(kalenderHandler, { method: 'GET', url: '/api/kalender' });
        assert.equal(pubCalAfterHidden.body?.total, 13);

        const adminCalAll = await invokeApi(adminHandler, {
          method: 'GET',
          url: '/api/admin?resource=kalender',
          token: bphToken
        });
        assert.equal(adminCalAll.status, 200);
        assert.equal(adminCalAll.body?.total, 15);
        assert.equal(adminCalAll.body?.events.some((e) => e.id === 'uji-agenda-privat'), true);
        assert.equal(adminCalAll.body?.events.some((e) => e.id === 'uji-agenda-batal'), true);
      }
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('/api/admin RBAC CRUD Kalender 2027, Proker Workflow, Absensi QR, dan guard 503 unconfigured_preview', async () => {
  const tmpDir = makeTempStoreDir();
  try {
    // 1. unconfigured_preview 503 guard for all v4 mutations
    await withEnvAsync(
      {
        VERCEL: '1',
        ALLOW_EPHEMERAL_STORAGE: undefined,
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        ADMIN_SESSION_SECRET: 'unit-test-secret-2027-abcdef'
      },
      async () => {
        const bphToken = signSessionToken({ role: 'superadmin_bph', name: 'Ketua Preview' });
        const previewHost = { host: 'loka-eksplora.vercel.app' };
        const checks = [
          {
            method: 'POST',
            url: '/api/admin?resource=kalender',
            body: {
              nama_kegiatan: 'Uji Preview Kalender',
              nama_tampil: 'Uji Preview',
              tanggal_mulai: '2027-06-10',
              tanggal_selesai: '2027-06-10',
              kategori: 'Lainnya'
            }
          },
          {
            method: 'PATCH',
            url: '/api/admin?resource=kalender',
            body: { id: 'uji-preview', nama_tampil: 'Ubah Preview' }
          },
          {
            method: 'DELETE',
            url: '/api/admin?resource=kalender&id=uji-preview'
          },
          {
            method: 'POST',
            url: '/api/admin?resource=proker',
            body: {
              unit: 'PADI',
              nama: 'Proker Preview',
              status_jadwal: 'Belum Dijadwalkan',
              deskripsi: 'Deskripsi minimal sepuluh karakter untuk preview.'
            }
          },
          {
            method: 'PATCH',
            url: '/api/admin?resource=proker',
            body: { id: 'proker-preview', publish_status: 'pending_review' }
          },
          {
            method: 'POST',
            url: '/api/admin?resource=absensi',
            body: {
              title: 'Rapat Preview',
              starts_at: '2027-05-01T08:00:00Z',
              expires_at: '2027-05-01T10:00:00Z'
            }
          },
          {
            method: 'POST',
            url: '/api/admin?resource=absensi-verify',
            body: {
              qr_payload: 'LOKA27-ABS:11111111-2222-4333-8444-555555555555:0123456789abcdef'
            }
          }
        ];

        for (const item of checks) {
          const res = await invokeApi(adminHandler, {
            method: item.method,
            url: item.url,
            headers: previewHost,
            body: item.body,
            token: bphToken
          });
          assert.equal(res.status, 503, `Expected 503 for ${item.method} ${item.url}`);
          assert.equal(res.body?.persisted, false);
          assert.equal(res.body?.error, 'unconfigured_preview');
        }
      }
    );

    // 2. Full local_file RBAC CRUD tests
    await withEnvAsync(
      {
        VERCEL: undefined,
        NODE_ENV: 'test',
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        ADMIN_SESSION_SECRET: 'unit-test-secret-2027-abcdef',
        LOKA_LOCAL_STORE_DIR: tmpDir
      },
      async () => {
        const tokens = {
          bph: signSessionToken({ role: 'superadmin_bph', name: 'Ketua Uji' }),
          icrc: signSessionToken({ role: 'icrc', name: 'ICRC Uji' }),
          sekum: signSessionToken({ role: 'sekum', name: 'Sekum Uji' }),
          bendum: signSessionToken({ role: 'bendum', name: 'Bendum Uji' }),
          kadepPadi: signSessionToken({ role: 'kadep', name: 'Kadep PADI', unit_code: 'PADI' }),
          kadepHr: signSessionToken({ role: 'kadep', name: 'Kadep HR', unit_code: 'HR' }),
          staff: signSessionToken({ role: 'staff', name: 'Staf Uji' })
        };

        // --- A. Kalender 2027 CRUD + RBAC + 4 conflict rules + recreation ---
        for (const deniedToken of [tokens.sekum, tokens.bendum, tokens.kadepPadi, tokens.staff]) {
          const denied = await invokeApi(adminHandler, {
            method: 'POST',
            url: '/api/admin?resource=kalender',
            token: deniedToken,
            body: {
              nama_kegiatan: 'Coba Buat Agenda',
              nama_tampil: 'Coba Agenda',
              tanggal_mulai: '2027-07-05',
              tanggal_selesai: '2027-07-05',
              kategori: 'Lainnya'
            }
          });
          assert.equal(denied.status, 403);
        }

        // Reject invalid tautan_pendaftaran
        const badUrlCal = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=kalender',
          token: tokens.icrc,
          body: {
            id: 'agenda-url-buruk',
            nama_kegiatan: 'Agenda URL Tidak Aman',
            nama_tampil: 'URL Buruk',
            tanggal_mulai: '2027-07-05',
            tanggal_selesai: '2027-07-05',
            kategori: 'Program Kerja',
            tautan_pendaftaran: 'http://tidak-aman.example'
          }
        });
        assert.equal(badUrlCal.status, 400);

        // Create valid calendar event
        const createdCal = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=kalender',
          token: tokens.icrc,
          body: {
            id: 'agenda-crud-uji',
            nama_kegiatan: 'Workshop Nasional Loka 2027',
            nama_tampil: 'Workshop Loka',
            tanggal_mulai: '2027-07-05',
            tanggal_selesai: '2027-07-05',
            kategori: 'Program Kerja',
            tautan_pendaftaran: 'https://loka-eksplora.vercel.app/daftar-workshop'
          }
        });
        assert.equal(createdCal.status, 201);
        assert.equal(createdCal.body?.record?.id, 'agenda-crud-uji');

        // Duplicate active id -> 409
        const dupCal = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=kalender',
          token: tokens.icrc,
          body: {
            id: 'agenda-crud-uji',
            nama_kegiatan: 'Duplikat ID Agenda',
            nama_tampil: 'Duplikat',
            tanggal_mulai: '2027-07-08',
            tanggal_selesai: '2027-07-08',
            kategori: 'Program Kerja'
          }
        });
        assert.equal(dupCal.status, 409);

        // Hard conflict against active Utama Pasti event (2027-07-05) -> 409 with findings
        const conflictCal = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=kalender',
          token: tokens.bph,
          body: {
            id: 'agenda-bentrok-keras',
            nama_kegiatan: 'Acara Lain Tanggal Sama',
            nama_tampil: 'Bentrok Keras',
            tanggal_mulai: '2027-07-05',
            tanggal_selesai: '2027-07-05',
            kategori: 'Program Kerja',
            jenis_kegiatan: 'Kegiatan Utama',
            kepastian_tanggal: 'Pasti',
            status: 'Rencana'
          }
        });
        assert.equal(conflictCal.status, 409);
        assert.equal(Array.isArray(conflictCal.body?.findings), true);
        assert.equal(conflictCal.body.findings.some((f) => f.severity === 'hard'), true);

        // Reflection in overview + kalender-check + audit_logs
        const overviewAfterCreate = await invokeApi(adminHandler, {
          method: 'GET',
          url: '/api/admin?resource=overview',
          token: tokens.bph
        });
        assert.equal(overviewAfterCreate.status, 200);
        assert.equal(overviewAfterCreate.body?.summary?.total_agenda_publik, 14);

        const checkOverlap = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=kalender-check',
          token: tokens.icrc,
          body: {
            nama_tampil: 'Cek Bentrok 5 Juli',
            tanggal_mulai: '2027-07-05',
            tanggal_selesai: '2027-07-05',
            jenis_kegiatan: 'Kegiatan Utama',
            kepastian_tanggal: 'Pasti',
            status: 'Rencana'
          }
        });
        assert.equal(checkOverlap.status, 200);
        assert.equal(checkOverlap.body?.can_schedule, false);

        // PATCH update + verify audit log
        const patchedCal = await invokeApi(adminHandler, {
          method: 'PATCH',
          url: '/api/admin?resource=kalender',
          token: tokens.bph,
          body: {
            id: 'agenda-crud-uji',
            nama_tampil: 'Workshop Loka v2',
            tanggal_mulai: '2027-07-06',
            tanggal_selesai: '2027-07-06'
          }
        });
        assert.equal(patchedCal.status, 200);
        assert.equal(patchedCal.body?.record?.nama_tampil, 'Workshop Loka v2');

        // DELETE via body/query + allow recreating deleted id
        const deletedCal = await invokeApi(adminHandler, {
          method: 'DELETE',
          url: '/api/admin?resource=kalender',
          token: tokens.icrc,
          body: { id: 'agenda-crud-uji' }
        });
        assert.equal(deletedCal.status, 200);
        assert.equal(deletedCal.body?.deleted_id, 'agenda-crud-uji');

        const recreatedCal = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=kalender',
          token: tokens.icrc,
          body: {
            id: 'agenda-crud-uji',
            nama_kegiatan: 'Workshop Nasional Loka Reborn',
            nama_tampil: 'Workshop Reborn',
            tanggal_mulai: '2027-07-09',
            tanggal_selesai: '2027-07-09',
            kategori: 'Program Kerja'
          }
        });
        assert.equal(recreatedCal.status, 201);

        // Delete cleanly so public count returns to 13
        await invokeApi(adminHandler, {
          method: 'DELETE',
          url: '/api/admin?resource=kalender&id=agenda-crud-uji',
          token: tokens.icrc
        });

        // --- B. Proker Approval Workflow + kadep unit scoping ---
        // kadep PADI blocked from HR and blocked from direct publish
        assert.equal(
          (
            await invokeApi(adminHandler, {
              method: 'POST',
              url: '/api/admin?resource=proker',
              token: tokens.kadepPadi,
              body: {
                unit: 'HR',
                nama: 'Proker Lintas Unit',
                status_jadwal: 'Belum Dijadwalkan',
                deskripsi: 'Tidak boleh dibuat oleh kadep PADI.'
              }
            })
          ).status,
          403
        );
        assert.equal(
          (
            await invokeApi(adminHandler, {
              method: 'POST',
              url: '/api/admin?resource=proker',
              token: tokens.kadepPadi,
              body: {
                unit: 'PADI',
                nama: 'Proker Langsung Terbit',
                status_jadwal: 'Belum Dijadwalkan',
                deskripsi: 'Kadep tidak boleh langsung menerbitkan proker.',
                publish_status: 'published'
              }
            })
          ).status,
          403
        );

        // kadep PADI creates draft without unit_label -> auto-derived unit_label
        const draftProker = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=proker',
          token: tokens.kadepPadi,
          body: {
            id: 'padi-riset-ai-2027',
            unit: 'PADI',
            nama: 'Riset Terapan PADI 2027',
            status_jadwal: 'Belum Dijadwalkan',
            deskripsi: 'Program kerja draf PADI untuk menguji alur persetujuan proker.'
          }
        });
        assert.equal(draftProker.status, 201);
        assert.equal(draftProker.body?.record?.publish_status, 'draft');
        assert.equal(draftProker.body?.record?.unit_label, 'Pengembangan Akademik & Teknologi');
        assert.equal(draftProker.body?.record?.approved_at, null);

        // kadep HR blocked from modifying PADI draft
        assert.equal(
          (
            await invokeApi(adminHandler, {
              method: 'PATCH',
              url: '/api/admin?resource=proker',
              token: tokens.kadepHr,
              body: { id: 'padi-riset-ai-2027', publish_status: 'pending_review' }
            })
          ).status,
          403
        );

        // kadep PADI moves draft -> pending_review (200), but blocked from published (403)
        const pendingProker = await invokeApi(adminHandler, {
          method: 'PATCH',
          url: '/api/admin?resource=proker',
          token: tokens.kadepPadi,
          body: { id: 'padi-riset-ai-2027', publish_status: 'pending_review' }
        });
        assert.equal(pendingProker.status, 200);
        assert.equal(pendingProker.body?.record?.publish_status, 'pending_review');

        assert.equal(
          (
            await invokeApi(adminHandler, {
              method: 'PATCH',
              url: '/api/admin?resource=proker',
              token: tokens.kadepPadi,
              body: { id: 'padi-riset-ai-2027', publish_status: 'published' }
            })
          ).status,
          403
        );

        // sekum approves pending_review -> published (stamps approved_at)
        const publishedProker = await invokeApi(adminHandler, {
          method: 'PATCH',
          url: '/api/admin?resource=proker',
          token: tokens.sekum,
          body: { id: 'padi-riset-ai-2027', publish_status: 'published' }
        });
        assert.equal(publishedProker.status, 200);
        assert.equal(publishedProker.body?.record?.publish_status, 'published');
        assert.ok(typeof publishedProker.body?.record?.approved_at === 'string' && publishedProker.body.record.approved_at.length > 0);

        // Revert published -> draft clears approved_at
        const revertedProker = await invokeApi(adminHandler, {
          method: 'PATCH',
          url: '/api/admin?resource=proker',
          token: tokens.bph,
          body: { id: 'padi-riset-ai-2027', publish_status: 'draft' }
        });
        assert.equal(revertedProker.status, 200);
        assert.equal(revertedProker.body?.record?.publish_status, 'draft');
        assert.equal(revertedProker.body?.record?.approved_at, null);

        // --- C. Attendance QR Sessions & Verifier ---
        // kadep PADI cannot create session for HR
        assert.equal(
          (
            await invokeApi(adminHandler, {
              method: 'POST',
              url: '/api/admin?resource=absensi',
              token: tokens.kadepPadi,
              body: {
                title: 'Rapat Departemen HR',
                unit_code: 'HR',
                starts_at: new Date(Date.now() - 60_000).toISOString(),
                expires_at: new Date(Date.now() + 3600_000).toISOString()
              }
            })
          ).status,
          403
        );

        // kadep PADI creates active session for PADI
        const activeSessionRes = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=absensi',
          token: tokens.kadepPadi,
          body: {
            title: 'Rapat Internal PADI',
            unit_code: 'PADI',
            starts_at: new Date(Date.now() - 60_000).toISOString(),
            expires_at: new Date(Date.now() + 3600_000).toISOString()
          }
        });
        assert.equal(activeSessionRes.status, 201);
        const createdSession = activeSessionRes.body?.session;
        assert.ok(createdSession?.qr_secret && createdSession?.qr_token && createdSession?.qr_payload);
        assert.ok(createdSession?.qr_svg?.includes('<svg ') && !/\bstyle\s*=/i.test(createdSession.qr_svg));

        // Create an expired session for expiry validation
        const expiredSessionRes = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=absensi',
          token: tokens.sekum,
          body: {
            title: 'Sesi Kedaluwarsa',
            unit_code: 'BPH',
            starts_at: new Date(Date.now() - 7200_000).toISOString(),
            expires_at: new Date(Date.now() - 3600_000).toISOString()
          }
        });
        assert.equal(expiredSessionRes.status, 201);

        // Verify qr_secret / qr_token / qr_svg visibility per role
        const listStaff = await invokeApi(adminHandler, { method: 'GET', url: '/api/admin?resource=absensi', token: tokens.staff });
        const listBendum = await invokeApi(adminHandler, { method: 'GET', url: '/api/admin?resource=absensi', token: tokens.bendum });
        const listKadepHr = await invokeApi(adminHandler, { method: 'GET', url: '/api/admin?resource=absensi', token: tokens.kadepHr });
        const listKadepPadi = await invokeApi(adminHandler, { method: 'GET', url: '/api/admin?resource=absensi', token: tokens.kadepPadi });
        const listBph = await invokeApi(adminHandler, { method: 'GET', url: '/api/admin?resource=absensi', token: tokens.bph });

        for (const restrictedList of [listStaff, listBendum]) {
          assert.equal(restrictedList.status, 200);
          for (const s of restrictedList.body.sessions) {
            assert.equal('qr_secret' in s, false);
            assert.equal('qr_token' in s, false);
            assert.equal('qr_payload' in s, false);
            assert.equal('qr_svg' in s, false);
          }
        }
        const padiSessionForHr = listKadepHr.body.sessions.find((s) => s.id === createdSession.id);
        assert.equal('qr_secret' in padiSessionForHr, false);
        const padiSessionForPadi = listKadepPadi.body.sessions.find((s) => s.id === createdSession.id);
        assert.ok(padiSessionForPadi.qr_secret && padiSessionForPadi.qr_svg);
        const padiSessionForBph = listBph.body.sessions.find((s) => s.id === createdSession.id);
        assert.ok(padiSessionForBph.qr_secret && padiSessionForBph.qr_svg);

        // Tampered HMAC token rejected (400)
        const tamperedVerify = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=absensi-verify',
          token: tokens.staff,
          body: {
            qr_payload: `LOKA27-ABS:${createdSession.id}:0000000000000000`
          }
        });
        assert.equal(tamperedVerify.status, 400);

        // Expired session rejected (400)
        const expiredVerify = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=absensi-verify',
          token: tokens.staff,
          body: {
            qr_payload: expiredSessionRes.body.session.qr_payload
          }
        });
        assert.equal(expiredVerify.status, 400);

        // Valid check-in by staff (200, already_checked_in: false)
        const validVerify = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=absensi-verify',
          token: tokens.staff,
          body: {
            qr_payload: createdSession.qr_payload
          }
        });
        assert.equal(validVerify.status, 200);
        assert.equal(validVerify.body?.ok, true);
        assert.equal(validVerify.body?.verified, true);
        assert.equal(validVerify.body?.already_checked_in, false);

        // Duplicate check-in by same staff actor (200, already_checked_in: true)
        const dupVerify = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=absensi-verify',
          token: tokens.staff,
          body: {
            qr_payload: createdSession.qr_payload
          }
        });
        assert.equal(dupVerify.status, 200);
        assert.equal(dupVerify.body?.ok, true);
        assert.equal(dupVerify.body?.verified, true);
        assert.equal(dupVerify.body?.already_checked_in, true);

        // Audit logs captured all CRUD & QR actions
        const auditRes = await invokeApi(adminHandler, {
          method: 'GET',
          url: '/api/admin?resource=audit&limit=50',
          token: tokens.bph
        });
        assert.equal(auditRes.status, 200);
        const actions = new Set(auditRes.body.audit_logs.map((l) => l.action));
        for (const expectedAction of [
          'create_calendar_event',
          'update_calendar_event',
          'delete_calendar_event',
          'create_program',
          'update_program',
          'create_attendance_session',
          'verify_attendance_qr'
        ]) {
          assert.equal(actions.has(expectedAction), true, `Audit log wajib mencatat ${expectedAction}`);
        }
      }
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Regresi Gate 2: PATCH /api/admin?resource=proker konkuren bebas lost-update dan QR ECC M batas tepat 213 byte', async () => {
  // 1. QR ECC M boundary: 213 bytes accepted (version 10), 214 bytes rejected mentioning 213
  const { encodeQrMatrix, generateQrSvg } = qrSvgLib;
  const maxPayload = 'Q'.repeat(213);
  const okMatrix = encodeQrMatrix(maxPayload, { ecc: 'M' });
  assert.equal(okMatrix.version, 10);
  assert.equal(okMatrix.ecc, 'M');
  assert.ok(generateQrSvg(maxPayload, { ecc: 'M' }).includes('<svg '));

  const overPayload = 'Q'.repeat(214);
  assert.throws(
    () => encodeQrMatrix(overPayload, { ecc: 'M' }),
    (err) => err instanceof Error && /213/.test(err.message) && /214/.test(err.message)
  );

  // 2. Concurrent PATCH /api/admin?resource=proker on same ID preserves both updates (zero lost-update)
  const tmpDir = makeTempStoreDir();
  try {
    await withEnvAsync(
      {
        VERCEL: undefined,
        NODE_ENV: 'test',
        SUPABASE_URL: undefined,
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        ADMIN_SESSION_SECRET: 'unit-test-secret-2027-abcdef',
        LOKA_LOCAL_STORE_DIR: tmpDir
      },
      async () => {
        const bphToken = signSessionToken({ role: 'superadmin_bph', name: 'Ketua Konkuren' });

        const created = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=proker',
          token: bphToken,
          body: {
            id: 'proker-uji-konkuren',
            unit: 'PADI',
            nama: 'Proker Awal Konkuren',
            status_jadwal: 'Belum Dijadwalkan',
            deskripsi: 'Deskripsi awal sebelum dua pembaruan konkuren dikirim bersamaan.',
            publish_status: 'draft'
          }
        });
        assert.equal(created.status, 201);

        const nextNama = 'Proker Setelah Update Konkuren';
        const nextDeskripsi = 'Deskripsi baru hasil PATCH konkuren kedua yang wajib tetap tersimpan.';

        const [patchNama, patchDeskripsi] = await Promise.all([
          invokeApi(adminHandler, {
            method: 'PATCH',
            url: '/api/admin?resource=proker',
            token: bphToken,
            body: { id: 'proker-uji-konkuren', nama: nextNama }
          }),
          invokeApi(adminHandler, {
            method: 'PATCH',
            url: '/api/admin?resource=proker',
            token: bphToken,
            body: { id: 'proker-uji-konkuren', deskripsi: nextDeskripsi }
          })
        ]);

        assert.equal(patchNama.status, 200);
        assert.equal(patchDeskripsi.status, 200);

        const listRes = await invokeApi(adminHandler, {
          method: 'GET',
          url: '/api/admin?resource=proker',
          token: bphToken
        });
        assert.equal(listRes.status, 200);
        const target = listRes.body?.programs?.find((p) => p.id === 'proker-uji-konkuren');
        assert.ok(target);
        assert.equal(target.nama, nextNama);
        assert.equal(target.deskripsi, nextDeskripsi);
      }
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Mode v5 supabase_public: baca publik + kirim aspirasi (return=minimal) + cek tiket RPC + blokir mutasi admin 503', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  let savedTicket = null;
  let savedTargetUnit = null;

  globalThis.fetch = async (url, init = {}) => {
    const urlStr = String(url);
    calls.push({ url: urlStr, method: init.method || 'GET', headers: init.headers || {}, body: init.body });

    if (urlStr.includes('/rest/v1/data_sync_sources')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (urlStr.includes('/rest/v1/org_units')) {
      return new Response(
        JSON.stringify([
          { code: 'DPO', name: 'Dewan Pertimbangan Organisasi', tier: 'dpo', mandate: 'Arahan strategis sesuai AD/ART.', sort_order: 0 },
          { code: 'BPH', name: 'Badan Pengurus Harian', tier: 'bph', mandate: 'Pengurus inti kabinet.', sort_order: 1 },
          { code: 'HR', name: 'Hubungan dan Relasi', tier: 'departemen', mandate: 'Relasi eksternal dan bisnis.', sort_order: 2 }
        ]),
        { status: 200 }
      );
    }
    if (urlStr.includes('/rest/v1/org_positions_public')) {
      return new Response(
        JSON.stringify([
          { id: 'p1', unit_code: 'BPH', title: 'Ketua HIMAKOM', sub_division: 'KETUA', responsibilities: 'Memimpin kabinet.', public_holder_name: null, show_person_public: false, sort_order: 1 },
          { id: 'p2', unit_code: 'HR', title: 'Staf Relasi Eksternal', sub_division: 'Staf Relasi Eksternal', responsibilities: 'ORMAWA Visit.', public_holder_name: null, show_person_public: false, sort_order: 10 }
        ]),
        { status: 200 }
      );
    }
    if (urlStr.includes('/rest/v1/aspirations') && init.method === 'POST') {
      const parsed = JSON.parse(String(init.body || '{}'));
      savedTicket = parsed.ticket_code;
      savedTargetUnit = parsed.target_unit;
      return new Response('', { status: 201 });
    }
    if (urlStr.includes('/rest/v1/rpc/get_aspiration_status') && init.method === 'POST') {
      const parsed = JSON.parse(String(init.body || '{}'));
      if (parsed.p_ticket_code === savedTicket) {
        return new Response(
          JSON.stringify([
            {
              ticket_code: savedTicket,
              target_unit: savedTargetUnit,
              status: 'masuk',
              updated_at: '2026-12-31T00:00:00.000Z'
            }
          ]),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  };

  try {
    await withEnvAsync(
      {
        VERCEL: '1',
        SUPABASE_URL: 'https://mock-public-v5.supabase.co',
        SUPABASE_ANON_KEY: 'mock-public-anon-key-2027',
        SUPABASE_SERVICE_ROLE_KEY: undefined,
        ADMIN_SESSION_SECRET: 'unit-test-secret-2027-abcdef'
      },
      async () => {
        assert.equal(storageLib.getStorageMode(), 'supabase_public');

        // 1. /api/health melaporkan public_db_connected=true dan admin_db_connected=false
        const healthRes = await invokeApi(healthHandler, { method: 'GET', url: '/api/health' });
        assert.equal(healthRes.status, 200);
        assert.equal(healthRes.body?.version, 'v5');
        assert.equal(healthRes.body?.storage_mode, 'supabase_public');
        assert.equal(healthRes.body?.public_db_connected, true);
        assert.equal(healthRes.body?.admin_db_connected, false);

        // 2. /api/organisasi membaca live dari Supabase pakai SUPABASE_ANON_KEY
        const orgRes = await invokeApi(organisasiHandler, { method: 'GET', url: '/api/organisasi' });
        assert.equal(orgRes.status, 200);
        assert.equal(orgRes.body?.data_source, 'supabase');
        assert.equal(orgRes.body?.storage_mode, 'supabase_public');

        // 3. POST /api/aspirasi memakai Prefer: return=minimal dan menyimpan tiket
        const postAsp = await invokeApi(aspirasiHandler, {
          method: 'POST',
          url: '/api/aspirasi',
          body: {
            tujuan: 'PADI',
            pesan: 'Usul kelas pelatihan keamanan siber untuk mahasiswa baru Ilmu Komputer 2027.',
            anonim: true
          }
        });
        assert.equal(postAsp.status, 201);
        assert.equal(postAsp.body?.persisted, true);
        assert.equal(postAsp.body?.storage_mode, 'supabase_public');
        assert.ok(savedTicket && postAsp.body?.ticket_code === savedTicket);

        const insertCall = calls.find((c) => c.url.includes('/rest/v1/aspirations') && c.method === 'POST');
        assert.ok(insertCall);
        assert.equal(insertCall.headers.Prefer, 'return=minimal');
        assert.equal(insertCall.headers.apikey, 'mock-public-anon-key-2027');

        // 4. GET /api/aspirasi?ticket= memanggil RPC get_aspiration_status tanpa PII
        const ticketRes = await invokeApi(aspirasiHandler, {
          method: 'GET',
          url: `/api/aspirasi?ticket=${encodeURIComponent(savedTicket)}`
        });
        assert.equal(ticketRes.status, 200);
        assert.equal(ticketRes.body?.ticket_code, savedTicket);
        assert.equal(ticketRes.body?.target_unit, 'PADI');
        assert.equal(ticketRes.body?.status, 'masuk');
        assert.equal(ticketRes.body?.sender_name, undefined);
        assert.equal(ticketRes.body?.message, undefined);

        // 5. Mutasi admin tetap fail-closed 503 admin_requires_service_role
        const bphToken = signSessionToken({ role: 'superadmin_bph', name: 'Ketua Uji' });
        const adminCalCreate = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?resource=kalender',
          token: bphToken,
          body: {
            nama_kegiatan: 'Agenda Uji v5',
            nama_tampil: 'Uji v5',
            tanggal_mulai: '2027-05-10',
            tanggal_selesai: '2027-05-10',
            kategori: 'Program Kerja'
          }
        });
        assert.equal(adminCalCreate.status, 503);
        assert.equal(adminCalCreate.body?.error, 'admin_requires_service_role');

        const adminLogout = await invokeApi(adminHandler, {
          method: 'POST',
          url: '/api/admin?action=logout',
          token: bphToken
        });
        assert.equal(adminLogout.status, 503);
        assert.equal(adminLogout.body?.error, 'admin_requires_service_role');
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
