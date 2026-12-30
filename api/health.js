import { getTodayWita, WITA_TIMEZONE } from '../lib/calendar-logic.mjs';
import { getStorageMode, loadSyncSourcesStatus } from '../lib/storage.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  const sheetsStatus = await loadSyncSourcesStatus();
  return res.status(200).json({
    ok: true,
    service: 'loka-eksplora-2027-api',
    version: 'v4',
    timezone: WITA_TIMEZONE,
    today_wita: getTodayWita(),
    storage_mode: getStorageMode(),
    release_mode: process.env.APP_RELEASE_MODE || 'pratinjau',
    sheets_status: sheetsStatus
  });
}
