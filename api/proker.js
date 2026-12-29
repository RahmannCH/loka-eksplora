import { loadStaticData } from '../lib/storage.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  try {
    const data = await loadStaticData('proker-2027.json');
    const url = new URL(req.url, 'http://localhost');
    const unit = url.searchParams.get('unit');
    const status = url.searchParams.get('status');
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();

    let list = data.programs || [];
    if (unit && unit !== 'all') {
      list = list.filter((p) => p.unit.toLowerCase() === unit.toLowerCase());
    }
    if (status && status !== 'all') {
      list = list.filter((p) => String(p.status_jadwal || '').toLowerCase() === status.toLowerCase());
    }
    if (q) {
      list = list.filter(
        (p) =>
          p.nama.toLowerCase().includes(q) ||
          p.deskripsi.toLowerCase().includes(q) ||
          p.unit_label.toLowerCase().includes(q)
      );
    }

    return res.status(200).json({
      ok: true,
      data_sync_status: data.data_sync_status,
      sheet_sync_status: 'pending_401_unauthorized',
      catatan_sinkronisasi: data.catatan_sinkronisasi,
      total: list.length,
      programs: list
    });
  } catch (err) {
    console.error('[api/proker]', err);
    return res.status(500).json({ ok: false, error: 'Gagal memuat daftar proker.' });
  }
}
