import { verifySameOrigin } from '../lib/auth.mjs';
import {
  ALLOWED_ASPIRASI_UNITS,
  checkRateLimit,
  createAspirasiRecord,
  getAspirasiByTicketPublic,
  getClientIp,
  getStorageMode,
  sanitizePlainText,
  stripUnsafeChars
} from '../lib/storage.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://localhost');
    const ticketParam = url.searchParams.get('ticket');

    if (ticketParam !== null) {
      const ipKey = getClientIp(req);
      const ticketLimit = checkRateLimit(`aspirasi-ticket:${ipKey}`, 30, 10 * 60 * 1000);
      if (!ticketLimit.allowed) {
        return res.status(429).json({
          ok: false,
          error: `Terlalu banyak cek tiket nih. Coba lagi dalam ${ticketLimit.retryAfterSec} detik ya.`
        });
      }

      try {
        const result = await getAspirasiByTicketPublic(ticketParam);
        if (!result) {
          return res.status(404).json({
            ok: false,
            error: 'Kode tiket tidak ditemukan. Pastikan kode yang kamu masukkan sudah benar ya.'
          });
        }
        return res.status(200).json({
          ok: true,
          ticket_code: result.ticket_code,
          target_unit: result.target_unit,
          status: result.status,
          updated_at: result.updated_at
        });
      } catch (err) {
        if (err?.statusCode === 503) {
          return res.status(503).json({
            ok: false,
            storage_mode: 'unconfigured_preview',
            error: err.message
          });
        }
        if (err?.statusCode === 400) {
          return res.status(400).json({
            ok: false,
            field: 'ticket',
            error: err.message
          });
        }
        console.error('[api/aspirasi:ticket]', err);
        return res.status(500).json({ ok: false, error: 'Gagal mengecek status tiket aspirasi.' });
      }
    }

    const mode = getStorageMode();
    return res.status(200).json({
      ok: true,
      storage_mode: mode,
      accepting_submissions: mode !== 'unconfigured_preview',
      allowed_units: Array.from(ALLOWED_ASPIRASI_UNITS),
      message:
        mode === 'supabase' || mode === 'supabase_public'
          ? 'Kanal aspirasi aktif dan langsung terhubung ke database kabinet.'
          : mode === 'local_file'
            ? 'Kanal aspirasi aktif dalam mode penyimpanan lokal (pengembangan).'
            : 'Database produksi belum tersambung nih. Kamu bisa kirim aspirasi lewat email lokaeksplora@gmail.com atau DM @lokaeksplora.'
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }

  if (!verifySameOrigin(req)) {
    return res.status(403).json({
      ok: false,
      error: 'Permintaan lintas origin tidak diizinkan demi keamanan kanal aspirasi.'
    });
  }

  const ipKey = getClientIp(req);
  const limit = checkRateLimit(`aspirasi-post:${ipKey}`, 10, 10 * 60 * 1000);
  if (!limit.allowed) {
    return res.status(429).json({
      ok: false,
      error: `Terlalu banyak pengiriman dalam waktu dekat. Coba lagi dalam ${limit.retryAfterSec} detik ya.`
    });
  }

  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ ok: false, error: 'Body permintaan harus berupa objek JSON yang valid.' });
  }
  const body = req.body;
  if (typeof body.tujuan !== 'string') {
    return res.status(400).json({ ok: false, field: 'tujuan', error: 'Pilih unit atau departemen tujuan yang valid ya.' });
  }
  if (body.nama !== undefined && body.nama !== null && typeof body.nama !== 'string') {
    return res.status(400).json({ ok: false, field: 'nama', error: 'Format nama tidak valid.' });
  }
  if (typeof body.pesan !== 'string') {
    return res.status(400).json({ ok: false, field: 'pesan', error: 'Pesan aspirasi wajib berupa teks.' });
  }

  const rawCleanedPesan = stripUnsafeChars(body.pesan);
  if (rawCleanedPesan.length > 1000) {
    return res.status(400).json({ ok: false, field: 'pesan', error: 'Pesan aspirasi maksimal 1000 karakter ya.' });
  }

  const tujuan = sanitizePlainText(body.tujuan, 24).toUpperCase();
  const nama = body.nama ? sanitizePlainText(body.nama, 80) : '';
  const pesan = rawCleanedPesan;
  const anonim = Boolean(body.anonim) || !nama;

  if (!ALLOWED_ASPIRASI_UNITS.has(tujuan)) {
    return res.status(400).json({ ok: false, field: 'tujuan', error: 'Pilih unit atau departemen tujuan yang valid ya.' });
  }
  if (pesan.length < 10) {
    return res.status(400).json({ ok: false, field: 'pesan', error: 'Tulis aspirasi minimal 10 karakter supaya jelas ditindaklanjuti.' });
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
        result.storage_mode === 'supabase' || result.storage_mode === 'supabase_public'
          ? `Aspirasi kamu sudah tercatat di database kabinet dengan kode ${result.record.ticket_code}.`
          : `Aspirasi kamu sudah tercatat di penyimpanan lokal (mode pengembangan) dengan kode ${result.record.ticket_code}.`
    });
  } catch (err) {
    console.error('[api/aspirasi]', err);
    return res.status(500).json({ ok: false, error: 'Gagal menyimpan aspirasi. Coba beberapa saat lagi.' });
  }
}
