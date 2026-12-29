import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  computeDurationDays,
  computeEventStage,
  evaluateConflicts,
  filterPublicEvents,
  getTodayWita,
  isValidIsoDate,
  resolveEventColors
} from '../lib/calendar-logic.mjs';
import {
  getExpectedAdminPassphrase,
  getSigningSecret,
  signSessionToken,
  verifySessionToken
} from '../lib/auth.mjs';
import {
  ALLOWED_ASPIRASI_UNITS,
  checkRateLimit
} from '../lib/storage.mjs';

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
    'SUPABASE_SERVICE_ROLE_KEY',
    'ADMIN_DEV_PASSWORD',
    'ADMIN_ROLE_PASSWORDS'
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
