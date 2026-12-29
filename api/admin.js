import {
  DEPT_UNIT_CODES,
  extractBearerToken,
  getExpectedAdminPassphrase,
  getSigningSecret,
  hasPermission,
  RBAC_ROLES,
  signSessionToken,
  verifyPassphraseTimingSafe,
  verifySessionToken
} from '../lib/auth.mjs';
import {
  enrichCalendarEvents,
  evaluateConflicts,
  filterPublicEvents,
  getTodayWita,
  isValidIsoDate
} from '../lib/calendar-logic.mjs';
import {
  checkRateLimit,
  getClientIp,
  getStorageMode,
  listAspirasiRecords,
  listAuditLogs,
  loadStaticData,
  sanitizePlainText,
  updateAspirasiRecord
} from '../lib/storage.mjs';

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const action = url.searchParams.get('action') || '';
  const resource = url.searchParams.get('resource') || 'overview';

  // 1. Login endpoint (POST /api/admin?action=login)
  if (req.method === 'POST' && action === 'login') {
    const ipKey = getClientIp(req);
    const limit = checkRateLimit(`admin-login:${ipKey}`, 8, 10 * 60 * 1000);
    if (!limit.allowed) {
      return res.status(429).json({
        ok: false,
        error: `Terlalu banyak percobaan masuk. Coba lagi dalam ${limit.retryAfterSec} detik.`
      });
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const role = String(body.role || 'superadmin_bph');
    if (!RBAC_ROLES[role]) {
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
      return res.status(401).json({ ok: false, error: 'Kata sandi akses tidak sesuai.' });
    }

    const token = signSessionToken({ role, name, unit_code: unitCode });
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

  // 2. All other endpoints require valid Bearer session
  const token = extractBearerToken(req);
  const session = verifySessionToken(token);
  if (!session) {
    return res.status(401).json({ ok: false, error: 'Sesi tidak valid atau sudah berakhir. Silakan masuk kembali.' });
  }

  const canReadAspirasi = hasPermission(session.role, 'aspirasi:read');
  const canReadAudit = hasPermission(session.role, 'audit:read');

  // GET /api/admin?resource=overview
  if (req.method === 'GET' && resource === 'overview') {
    try {
      const [cal, proker, org, rawAspirasi, logs] = await Promise.all([
        loadStaticData('kalender-2027.json'),
        loadStaticData('proker-2027.json'),
        loadStaticData('organisasi-2027.json'),
        canReadAspirasi ? listAspirasiRecords() : Promise.resolve(null),
        canReadAudit ? listAuditLogs(20) : Promise.resolve(null)
      ]);

      let aspirasi = rawAspirasi;
      if (aspirasi !== null && session.role === 'kadep') {
        aspirasi = session.unit_code
          ? aspirasi.filter((item) => item.target_unit === session.unit_code)
          : [];
      }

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
        audit_logs: logs
      });
    } catch (err) {
      console.error('[api/admin:overview]', err);
      return res.status(500).json({ ok: false, error: 'Gagal memuat ringkasan portal pengurus.' });
    }
  }

  // GET /api/admin?resource=aspirasi
  if (req.method === 'GET' && resource === 'aspirasi') {
    if (!canReadAspirasi) {
      return res.status(403).json({ ok: false, error: 'Role kamu tidak punya izin membaca daftar aspirasi.' });
    }
    try {
      let aspirasi = await listAspirasiRecords();
      if (session.role === 'kadep') {
        aspirasi = session.unit_code
          ? aspirasi.filter((item) => item.target_unit === session.unit_code)
          : [];
      }
      return res.status(200).json({ ok: true, aspirasi });
    } catch (err) {
      console.error('[api/admin:aspirasi:get]', err);
      return res.status(500).json({ ok: false, error: 'Gagal memuat daftar aspirasi.' });
    }
  }

  // PATCH /api/admin?resource=aspirasi
  if (req.method === 'PATCH' && resource === 'aspirasi') {
    if (!hasPermission(session.role, 'aspirasi:update')) {
      return res.status(403).json({ ok: false, error: 'Role kamu tidak punya izin mengubah status aspirasi.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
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

  // POST /api/admin?resource=kalender-check
  if (req.method === 'POST' && resource === 'kalender-check') {
    if (!hasPermission(session.role, 'kalender:validate')) {
      return res.status(403).json({ ok: false, error: 'Tidak punya izin validasi kalender.' });
    }
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const draft = {
      id: '__draft__',
      nama_tampil: sanitizePlainText(String(body.nama_tampil || 'Draf Kegiatan'), 40) || 'Draf Kegiatan',
      tanggal_mulai: String(body.tanggal_mulai || ''),
      tanggal_selesai: String(body.tanggal_selesai || ''),
      kepastian_tanggal: body.kepastian_tanggal === 'Opsi Kemungkinan' ? 'Opsi Kemungkinan' : 'Pasti',
      jenis_kegiatan: body.jenis_kegiatan === 'Rutin / Sampingan' ? 'Rutin / Sampingan' : 'Kegiatan Utama',
      group_opsi: body.group_opsi ? sanitizePlainText(String(body.group_opsi), 40) : null,
      status: body.status === 'Ditunda' ? 'Ditunda' : 'Rencana',
      tampil_publik: true
    };
    if (!isValidIsoDate(draft.tanggal_mulai) || !isValidIsoDate(draft.tanggal_selesai)) {
      return res.status(400).json({ ok: false, error: 'Tanggal tidak valid. Gunakan tanggal kalender nyata format YYYY-MM-DD.' });
    }
    if (draft.tanggal_selesai < draft.tanggal_mulai) {
      return res.status(400).json({ ok: false, error: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' });
    }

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

  // POST /api/admin?resource=sync-preview
  if (req.method === 'POST' && resource === 'sync-preview') {
    if (!hasPermission(session.role, 'sync:preview')) {
      return res.status(403).json({ ok: false, error: 'Role kamu tidak punya izin menjalankan pratinjau sinkronisasi data.' });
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
