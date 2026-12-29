import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as calLogic from '../lib/calendar-logic.mjs';
import * as authLib from '../lib/auth.mjs';
import * as storageLib from '../lib/storage.mjs';
import adminHandler from '../api/admin.js';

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
