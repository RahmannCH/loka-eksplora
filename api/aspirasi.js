import {
  ALLOWED_ASPIRASI_UNITS,
  checkRateLimit,
  createAspirasiRecord,
  getClientIp,
  getStorageMode,
  sanitizePlainText
} from '../lib/storage.mjs';

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const mode = getStorageMode();
    return res.status(200).json({
      ok: true,
      storage_mode: mode,
      accepting_submissions: mode !== 'unconfigured_preview',
      allowed_units: Array.from(ALLOWED_ASPIRASI_UNITS),
      message:
        mode === 'supabase'
          ? 'Kanal aspirasi terhubung ke database produksi.'
          : mode === 'local_file'
            ? 'Kanal aspirasi aktif dalam mode penyimpanan lokal (pengembangan).'
            : 'Backend database produksi belum dikonfigurasi. Silakan kirim aspirasi lewat email lokaeksplora@gmail.com atau DM @lokaeksplora.'
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }

  const ipKey = getClientIp(req);
  const limit = checkRateLimit(ipKey, 10, 10 * 60 * 1000);
  if (!limit.allowed) {
    return res.status(429).json({
      ok: false,
      error: `Terlalu banyak pengiriman. Coba lagi dalam ${limit.retryAfterSec} detik.`
    });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.tujuan !== 'string') {
    return res.status(400).json({ ok: false, field: 'tujuan', error: 'Pilih unit atau departemen tujuan yang valid.' });
  }
  if (body.nama !== undefined && body.nama !== null && typeof body.nama !== 'string') {
    return res.status(400).json({ ok: false, field: 'nama', error: 'Format nama tidak valid.' });
  }
  if (typeof body.pesan !== 'string') {
    return res.status(400).json({ ok: false, field: 'pesan', error: 'Pesan aspirasi wajib berupa teks.' });
  }

  const rawCleanedPesan = body.pesan
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim();
  if (rawCleanedPesan.length > 1000) {
    return res.status(400).json({ ok: false, field: 'pesan', error: 'Pesan aspirasi maksimal 1000 karakter.' });
  }

  const tujuan = sanitizePlainText(body.tujuan, 24).toUpperCase();
  const nama = body.nama ? sanitizePlainText(body.nama, 80) : '';
  const pesan = rawCleanedPesan;
  const anonim = Boolean(body.anonim) || !nama;

  if (!ALLOWED_ASPIRASI_UNITS.has(tujuan)) {
    return res.status(400).json({ ok: false, field: 'tujuan', error: 'Pilih unit atau departemen tujuan yang valid.' });
  }
  if (pesan.length < 10) {
    return res.status(400).json({ ok: false, field: 'pesan', error: 'Pesan aspirasi minimal 10 karakter agar jelas ditindaklanjuti.' });
  }

  try {
    const result = await createAspirasiRecord({ nama, tujuan, pesan, anonim });
    if (!result.persisted) {
      return res.status(503).json({
        ok: false,
        storage_mode: result.storage_mode,
        error: 'Database produksi belum tersambung sehingga pesan belum tersimpan. Hubungi @lokaeksplora atau lokaeksplora@gmail.com.'
      });
    }

    return res.status(201).json({
      ok: true,
      persisted: true,
      storage_mode: result.storage_mode,
      id: result.record.id,
      ticket_code: result.record.ticket_code,
      created_at: result.record.created_at,
      message:
        result.storage_mode === 'supabase'
          ? `Aspirasi tercatat di database dengan kode ${result.record.ticket_code}.`
          : `Aspirasi tercatat di penyimpanan lokal (mode pengembangan) dengan kode ${result.record.ticket_code}.`
    });
  } catch (err) {
    console.error('[api/aspirasi]', err);
    return res.status(500).json({ ok: false, error: 'Gagal menyimpan aspirasi.' });
  }
}
