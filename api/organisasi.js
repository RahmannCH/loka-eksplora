import { loadStaticData } from '../lib/storage.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  try {
    const data = await loadStaticData('organisasi-2027.json');
    return res.status(200).json({
      ok: true,
      mode_publik: 'jabatan_saja',
      sync_status: 'pending_401_unauthorized',
      ...data
    });
  } catch (err) {
    console.error('[api/organisasi]', err);
    return res.status(500).json({ ok: false, error: 'Gagal memuat struktur organisasi.' });
  }
}
