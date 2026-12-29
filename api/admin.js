import {
  DEPT_UNIT_CODES,
  getExpectedAdminPassphrase,
  getSigningSecret,
  hasPermission,
  RBAC_ROLES,
  signSessionToken,
  verifyActiveSession,
  verifyPassphraseTimingSafe,
  verifySameOrigin
} from '../lib/auth.mjs';
import {
  computeDurationDays,
  computeEventStage,
  enrichCalendarEvents,
  evaluateConflicts,
  filterPublicEvents,
  getTodayWita,
  isValidIsoDate,
  resolveEventColors,
  validateCalendarDraftInput,
  WITA_TIMEZONE
} from '../lib/calendar-logic.mjs';
import {
  appendAuditLog,
  checkRateLimit,
  getClientIp,
  getStorageMode,
  listAspirasiRecords,
  listAuditLogs,
  loadStaticData,
  peekRateLimit,
  revokeSessionToken,
  sanitizePlainText,
  SHEETS_STATUS_V3,
  updateAspirasiRecord
} from '../lib/storage.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  const url = new URL(req.url, 'http://localhost');
  const action = url.searchParams.get('action') || '';
  const resource = url.searchParams.get('resource') || 'overview';

  // 1. Login endpoint (POST /api/admin?action=login)
  if (req.method === 'POST' && action === 'login') {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({
        ok: false,
        error: 'Permintaan lintas origin tidak diizinkan.'
      });
    }

    const ipKey = getClientIp(req);
    const reqLimit = checkRateLimit(`admin-login-req:${ipKey}`, 30, 10 * 60 * 1000);
    if (!reqLimit.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Terlalu banyak permintaan masuk. Coba lagi dalam ${reqLimit.retryAfterSec} detik ya.`
      });
    }

    const failPeek = peekRateLimit(`admin-login-fail:${ipKey}`, 8, 10 * 60 * 1000);
    if (!failPeek.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Terlalu banyak percobaan kata sandi gagal. Coba lagi dalam ${failPeek.retryAfterSec} detik ya.`
      });
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ ok: false, error: 'Body login harus berupa objek JSON yang valid.' });
    }
    const body = req.body;
    const role = String(body.role || 'superadmin_bph');
    if (!Object.hasOwn(RBAC_ROLES, role)) {
      return res.status(400).json({ ok: false, error: 'Role tidak dikenal.' });
    }

    const secret = getSigningSecret();
    const expected = getExpectedAdminPassphrase(role);
    if (!secret || !expected) {
      return res.status(503).json({
        ok: false,
        error: 'Auth portal belum dikonfigurasi pada environment produksi (set ADMIN_SESSION_SECRET dan ADMIN_DEV_PASSWORD / ADMIN_ROLE_PASSWORDS).'
      });
    }

    let unitCode = null;
    if (role === 'kadep') {
      if (typeof body.unit_code !== 'string' || body.unit_code.trim() === '') {
        return res.status(400).json({
          ok: false,
          error: 'Departemen (unit_code) wajib diisi untuk peran Kepala Departemen.'
        });
      }
      const normalized = sanitizePlainText(body.unit_code, 16).toUpperCase();
      if (!DEPT_UNIT_CODES.has(normalized)) {
        return res.status(400).json({
          ok: false,
          error: 'Kode departemen kadep tidak valid. Pilih salah satu dari 7 departemen resmi.'
        });
      }
      unitCode = normalized;
    }

    const passphrase = String(body.passphrase || '');
    const name = sanitizePlainText(String(body.name || 'Pengurus Inti'), 60) || 'Pengurus Inti';

    if (!verifyPassphraseTimingSafe(passphrase, expected)) {
      checkRateLimit(`admin-login-fail:${ipKey}`, 8, 10 * 60 * 1000);
      return res.status(401).json({ ok: false, error: 'Kata sandi akses tidak sesuai.' });
    }

    const token = signSessionToken({ role, name, unit_code: unitCode });
    try {
      await appendAuditLog({
        actor_role: role,
        actor_label: name,
        action: 'admin_login',
        entity_type: 'admin_session',
        entity_id: role,
        after_data: { unit_code: unitCode }
      });
    } catch (err) {
      console.error('[api/admin:login:audit]', err);
    }

    return res.status(200).json({
      ok: true,
      token,
      user: {
        name,
        role,
        role_label: RBAC_ROLES[role].label,
        unit_code: unitCode,
        permissions: RBAC_ROLES[role].permissions
      }
    });
  }

  // 2. All other endpoints require valid active (non-revoked) Bearer session
  const session = await verifyActiveSession(req);
  if (!session) {
    return res.status(401).json({ ok: false, error: 'Sesi kamu tidak valid atau sudah berakhir. Silakan masuk kembali.' });
  }

  // POST /api/admin?action=logout
  if (req.method === 'POST' && action === 'logout') {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Permintaan lintas origin tidak diizinkan.' });
    }
    try {
      const revokeRes = await revokeSessionToken(session.jti, session.exp);
      if (!revokeRes.persisted) {
        return res.status(503).json({
          ok: false,
          persisted: false,
          error: 'unconfigured_preview',
          message: 'Sesi di browser bisa dihapus, tapi pencabutan token di server belum aktif karena database pratinjau belum terhubung.'
        });
      }
      await appendAuditLog({
        actor_role: session.role,
        actor_label: session.name,
        action: 'admin_logout',
        entity_type: 'admin_session',
        entity_id: session.jti || session.role,
        after_data: { unit_code: session.unit_code || null }
      });
      return res.status(200).json({
        ok: true,
        persisted: true,
        message: 'Kamu sudah keluar dan sesi token berhasil dicabut.'
      });
    } catch (err) {
      console.error('[api/admin:logout]', err);
      return res.status(500).json({ ok: false, error: 'Gagal mencabut sesi keluar.' });
    }
  }

  // GET /api/admin?resource=session
  if (req.method === 'GET' && resource === 'session') {
    return res.status(200).json({
      ok: true,
      user: {
        name: session.name,
        role: session.role,
        unit_code: session.unit_code || null,
        role_label: RBAC_ROLES[session.role].label,
        permissions: RBAC_ROLES[session.role].permissions
      },
      exp: session.exp
    });
  }

  const canReadAspirasi = hasPermission(session.role, 'aspirasi:read');
  const canReadAudit = hasPermission(session.role, 'audit:read');

  // GET /api/admin?resource=overview
  if (req.method === 'GET' && resource === 'overview') {
    try {
      const targetUnit = session.role === 'kadep' ? session.unit_code : undefined;
      const [cal, proker, org, aspirasi, logs] = await Promise.all([
        loadStaticData('kalender-2027.json'),
        loadStaticData('proker-2027.json'),
        loadStaticData('organisasi-2027.json'),
        canReadAspirasi ? listAspirasiRecords({ targetUnit }) : Promise.resolve(null),
        canReadAudit ? listAuditLogs(20) : Promise.resolve(null)
      ]);

      const enriched = enrichCalendarEvents(cal, getTodayWita());
      const hardConflicts = enriched.filter((e) => e.konflik.some((k) => k.severity === 'hard'));
      const incompleteEvents = enriched.filter((e) => !e.penanggung_jawab || !e.lokasi);

      return res.status(200).json({
        ok: true,
        storage_mode: getStorageMode(),
        user: {
          name: session.name,
          role: session.role,
          unit_code: session.unit_code || null,
          role_label: RBAC_ROLES[session.role].label,
          permissions: RBAC_ROLES[session.role].permissions
        },
        summary: {
          total_agenda_publik: enriched.length,
          agenda_belum_lengkap: incompleteEvents.length,
          bentrok_keras: hardConflicts.length,
          total_proker_terverifikasi: proker.programs.length,
          total_departemen: org.departemen.length,
          total_aspirasi: aspirasi === null ? null : aspirasi.length,
          aspirasi_baru: aspirasi === null ? null : aspirasi.filter((a) => a.status === 'masuk').length
        },
        aspirasi,
        audit_logs: logs,
        sheets_status: SHEETS_STATUS_V3
      });
    } catch (err) {
      console.error('[api/admin:overview]', err);
      return res.status(500).json({ ok: false, error: 'Gagal memuat ringkasan portal pengurus.' });
    }
  }

  // GET /api/admin?resource=aspirasi
  if (req.method === 'GET' && resource === 'aspirasi') {
    if (!canReadAspirasi) {
      return res.status(403).json({ ok: false, error: 'Role kamu tidak memiliki izin membaca daftar aspirasi.' });
    }
    try {
      const targetUnit = session.role === 'kadep' ? session.unit_code : undefined;
      const aspirasi = await listAspirasiRecords({ targetUnit });
      return res.status(200).json({ ok: true, aspirasi });
    } catch (err) {
      console.error('[api/admin:aspirasi:get]', err);
      return res.status(500).json({ ok: false, error: 'Gagal memuat daftar aspirasi.' });
    }
  }

  // PATCH /api/admin?resource=aspirasi
  if (req.method === 'PATCH' && resource === 'aspirasi') {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Permintaan lintas origin tidak diizinkan.' });
    }
    if (!hasPermission(session.role, 'aspirasi:update')) {
      return res.status(403).json({ ok: false, error: 'Role kamu tidak memiliki izin mengubah status aspirasi.' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ ok: false, error: 'Body pembaruan aspirasi harus berupa objek JSON yang valid.' });
    }
    const body = req.body;
    if (!body.id) {
      return res.status(400).json({ ok: false, error: 'ID aspirasi wajib diisi.' });
    }
    const hasStatusField = body.status !== undefined && body.status !== null && String(body.status).trim() !== '';
    const hasNoteField = typeof body.internal_note === 'string';
    if (!hasStatusField && !hasNoteField) {
      return res.status(400).json({ ok: false, error: 'Minimal isi status atau catatan internal yang ingin diperbarui.' });
    }
    try {
      const updated = await updateAspirasiRecord(
        String(body.id),
        {
          status: hasStatusField ? String(body.status) : undefined,
          internal_note: hasNoteField ? body.internal_note : undefined
        },
        session
      );
      if (!updated) {
        return res.status(404).json({ ok: false, error: 'Aspirasi tidak ditemukan atau penyimpanan belum aktif.' });
      }
      return res.status(200).json({ ok: true, record: updated });
    } catch (err) {
      if (err?.statusCode === 400) {
        return res.status(400).json({ ok: false, error: err.message });
      }
      console.error('[api/admin:aspirasi:patch]', err);
      return res.status(500).json({ ok: false, error: 'Gagal memperbarui status aspirasi.' });
    }
  }

  // GET /api/admin?resource=kalender
  if (req.method === 'GET' && resource === 'kalender') {
    if (!hasPermission(session.role, 'kalender:validate')) {
      return res.status(403).json({ ok: false, error: 'Role kamu tidak memiliki izin membaca kalender internal.' });
    }
    try {
      const cal = await loadStaticData('kalender-2027.json');
      const todayWita = getTodayWita();
      const conflictMap = evaluateConflicts(cal.events || []);
      const events = (cal.events || []).map((ev) => ({
        ...ev,
        durasi_hari: computeDurationDays(ev.tanggal_mulai, ev.tanggal_selesai),
        tahap: computeEventStage(ev, todayWita),
        warna: resolveEventColors(ev, cal),
        konflik: conflictMap.get(ev.id) || []
      }));

      return res.status(200).json({
        ok: true,
        timezone: WITA_TIMEZONE,
        today_wita: todayWita,
        sheet_sync_status: 'public_ok',
        sheets_status: SHEETS_STATUS_V3,
        total: events.length,
        events
      });
    } catch (err) {
      console.error('[api/admin:kalender:get]', err);
      return res.status(500).json({ ok: false, error: 'Gagal memuat kalender internal pengurus.' });
    }
  }

  // POST /api/admin?resource=kalender-check
  if (req.method === 'POST' && resource === 'kalender-check') {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Permintaan lintas origin tidak diizinkan.' });
    }
    if (!hasPermission(session.role, 'kalender:validate')) {
      return res.status(403).json({ ok: false, error: 'Role kamu tidak memiliki izin validasi kalender.' });
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ ok: false, error: 'Body pemeriksaan kalender harus berupa objek JSON yang valid.' });
    }
    const body = req.body;
    const validation = validateCalendarDraftInput(body);
    if (!validation.ok) {
      return res.status(400).json({ ok: false, error: validation.error });
    }

    if (validation.status === 'Batal') {
      return res.status(200).json({
        ok: true,
        can_schedule: true,
        findings: [],
        verdict: 'AMAN: Agenda berstatus Batal disembunyikan dari publik dan tidak memicu bentrok jadwal.'
      });
    }

    const draft = {
      id: '__draft__',
      nama_tampil: sanitizePlainText(String(body.nama_tampil || 'Draf Kegiatan'), 40) || 'Draf Kegiatan',
      tanggal_mulai: validation.tanggal_mulai,
      tanggal_selesai: validation.tanggal_selesai,
      kepastian_tanggal: validation.kepastian_tanggal,
      jenis_kegiatan: validation.jenis_kegiatan,
      group_opsi: validation.group_opsi ? sanitizePlainText(validation.group_opsi, 40) : null,
      status: validation.status,
      tampil_publik: true
    };

    try {
      const cal = await loadStaticData('kalender-2027.json');
      const conflictMap = evaluateConflicts([...cal.events, draft]);
      const findings = conflictMap.get('__draft__') || [];
      const hasHard = findings.some((f) => f.severity === 'hard');

      return res.status(200).json({
        ok: true,
        can_schedule: !hasHard,
        findings,
        verdict: hasHard
          ? 'DITOLAK: Bentrok keras dengan kegiatan utama pasti lain.'
          : findings.length
            ? 'CATATAN: Boleh dijadwalkan dengan perhatian khusus.'
            : 'AMAN: Tidak ada irisan jadwal di Kalender 2027.'
      });
    } catch (err) {
      console.error('[api/admin:kalender-check]', err);
      return res.status(500).json({ ok: false, error: 'Gagal memeriksa irisan kalender.' });
    }
  }

  // GET /api/admin?resource=audit
  if (req.method === 'GET' && resource === 'audit') {
    if (!canReadAudit) {
      return res.status(403).json({ ok: false, error: 'Role kamu tidak memiliki izin membaca log audit.' });
    }
    const rawLimit = url.searchParams.get('limit');
    let limit = 30;
    if (rawLimit !== null && rawLimit !== '') {
      if (!/^\d+$/.test(rawLimit)) {
        return res.status(400).json({ ok: false, error: 'Parameter limit harus angka bulat antara 1 sampai 100.' });
      }
      const parsed = Number(rawLimit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        return res.status(400).json({ ok: false, error: 'Parameter limit harus antara 1 sampai 100.' });
      }
      limit = parsed;
    }

    try {
      const logs = await listAuditLogs(limit);
      return res.status(200).json({
        ok: true,
        total: logs.length,
        audit_logs: logs
      });
    } catch (err) {
      console.error('[api/admin:audit]', err);
      return res.status(500).json({ ok: false, error: 'Gagal memuat riwayat audit.' });
    }
  }

  // POST /api/admin?resource=sync-preview
  if (req.method === 'POST' && resource === 'sync-preview') {
    if (!verifySameOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Permintaan lintas origin tidak diizinkan.' });
    }
    if (!hasPermission(session.role, 'sync:preview')) {
      return res.status(403).json({ ok: false, error: 'Role kamu tidak memiliki izin menjalankan pratinjau sinkronisasi data.' });
    }
    try {
      const [profil, org, proker, cal] = await Promise.all([
        loadStaticData('profil-kabinet.json'),
        loadStaticData('organisasi-2027.json'),
        loadStaticData('proker-2027.json'),
        loadStaticData('kalender-2027.json')
      ]);

      const publicEvents = filterPublicEvents(cal.events);
      const conflictMap = evaluateConflicts(publicEvents);
      const hardCount = Array.from(conflictMap.values())
        .flat()
        .filter((item) => item.severity === 'hard').length;

      const invalidDates = (cal.events || []).filter(
        (ev) => !isValidIsoDate(ev.tanggal_mulai) || !isValidIsoDate(ev.tanggal_selesai) || ev.tanggal_selesai < ev.tanggal_mulai
      );

      const prokerNames = new Set((proker.programs || []).map((p) => p.nama));
      const wakil = (org.bph || []).find((b) => b.kode === 'WAKIL');
      const glossaryKeys = new Set((profil.glosarium || []).map((g) => g.singkatan));

      const rawCombined = JSON.stringify({ profil, org, proker, cal });
      const hasEmDash = rawCombined.includes('\u2014');
      const hasPii = /chat\.whatsapp\.com|\b2511016\d{6}\b|\b08\d{8,12}\b/i.test(rawCombined);

      const checks = [
        {
          id: 'timezone_wita',
          label: 'Zona waktu Asia/Makassar (WITA)',
          ok: profil.zona_waktu === 'Asia/Makassar' && cal.timezone === 'Asia/Makassar'
        },
        {
          id: 'departemen_7',
          label: 'Tepat 7 departemen aktif',
          ok: Array.isArray(org.departemen) && org.departemen.length === 7
        },
        {
          id: 'locked_names',
          label: 'Nama terkunci (Imagine Week, Tech Club, ICRC, PDH/KTA)',
          ok:
            prokerNames.has('Imagine Week of HIMAKOM') &&
            prokerNames.has('HIMAKOM Tech Club') &&
            Boolean(wakil && /ICRC/i.test(wakil.mandat) && /Kalender HIMAKOM/i.test(wakil.mandat)) &&
            glossaryKeys.has('PDH') &&
            glossaryKeys.has('KTA')
        },
        {
          id: 'calendar_dates_valid',
          label: 'Semua tanggal kalender valid secara Gregorian',
          ok: invalidDates.length === 0
        },
        {
          id: 'zero_hard_conflicts',
          label: 'Nol bentrok keras pada agenda publik',
          ok: hardCount === 0
        },
        {
          id: 'zero_pii_or_emdash',
          label: 'Nol PII dan nol em dash pada dataset publik',
          ok: !hasEmDash && !hasPii
        }
      ];

      const passed = checks.filter((c) => c.ok).length;
      return res.status(200).json({
        ok: true,
        checks,
        external_sheets: SHEETS_STATUS_V3,
        summary: {
          passed,
          total: checks.length,
          ready_for_publish: passed === checks.length,
          total_proker: (proker.programs || []).length,
          total_agenda_publik: publicEvents.length
        }
      });
    } catch (err) {
      console.error('[api/admin:sync-preview]', err);
      return res.status(500).json({ ok: false, error: 'Gagal menjalankan pratinjau sinkronisasi data.' });
    }
  }

  return res.status(404).json({ ok: false, error: 'Resource admin tidak ditemukan.' });
}
