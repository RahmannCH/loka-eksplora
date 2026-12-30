import { loadEffectivePrograms, SHEETS_STATUS_V4 } from '../lib/storage.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    const unit = url.searchParams.get('unit');
    const status = url.searchParams.get('status');
    const q = url.searchParams.get('q') || '';

    const data = await loadEffectivePrograms({
      unit,
      status,
      q,
      includeNonPublished: false
    });

    return res.status(200).json({
      ok: true,
      storage_mode: data.storage_mode,
      data_source: data.data_source,
      data_sync_status: data.data_sync_status,
      sheet_sync_status: 'pending_401_unauthorized',
      sheets_status_entry: SHEETS_STATUS_V4.pendataan_proker,
      catatan_sinkronisasi: data.catatan_sinkronisasi,
      total: data.programs.length,
      programs: data.programs
    });
  } catch (err) {
    console.error('[api/proker]', err);
    return res.status(500).json({ ok: false, error: 'Gagal memuat daftar proker.' });
  }
}
