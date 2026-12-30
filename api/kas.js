import { getStorageMode, listPublicFinanceSummaries } from '../lib/storage.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  try {
    const mode = getStorageMode();
    const summaries = await listPublicFinanceSummaries();
    const emptyStateMessage =
      summaries.length === 0
        ? mode === 'unconfigured_preview'
          ? 'Database pratinjau belum tersambung. Ringkasan kas publik periode 2027 akan tampil setelah Bendahara Umum menerbitkan laporan berkala.'
          : 'Belum ada ringkasan kas publik periode 2027 yang diterbitkan oleh Bendahara Umum.'
        : null;

    return res.status(200).json({
      ok: true,
      storage_mode: mode,
      total: summaries.length,
      summaries,
      empty_state_message: emptyStateMessage
    });
  } catch (err) {
    console.error('[api/kas]', err);
    return res.status(500).json({ ok: false, error: 'Gagal memuat ringkasan kas publik.' });
  }
}
