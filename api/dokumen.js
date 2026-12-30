import { getStorageMode, listPublicDocuments } from '../lib/storage.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  try {
    const mode = getStorageMode();
    const documents = await listPublicDocuments();
    const emptyStateMessage =
      documents.length === 0
        ? mode === 'unconfigured_preview'
          ? 'Database pratinjau belum tersambung. Arsip dokumen resmi periode 2027 akan tampil setelah disahkan pada forum dan terhubung ke database.'
          : 'Belum ada dokumen resmi (AD/ART, GBHO, atau SOP) berstatus sah forum untuk periode 2027. Dokumen akan tampil setelah disahkan pada forum resmi.'
        : null;

    return res.status(200).json({
      ok: true,
      storage_mode: mode,
      total: documents.length,
      documents,
      empty_state_message: emptyStateMessage
    });
  } catch (err) {
    console.error('[api/dokumen]', err);
    return res.status(500).json({ ok: false, error: 'Gagal memuat arsip dokumen resmi.' });
  }
}
