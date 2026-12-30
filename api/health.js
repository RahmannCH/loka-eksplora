import { getTodayWita, WITA_TIMEZONE } from '../lib/calendar-logic.mjs';
import { getStorageMode, isSupabasePublicMode, loadSyncSourcesStatus } from '../lib/storage.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  const mode = getStorageMode();
  const sheetsStatus = await loadSyncSourcesStatus();
  return res.status(200).json({
    ok: true,
    service: 'loka-eksplora-2027-api',
    version: 'v5',
    timezone: WITA_TIMEZONE,
    today_wita: getTodayWita(),
    storage_mode: mode,
    public_db_connected: isSupabasePublicMode(mode),
    admin_db_connected: mode === 'supabase',
    release_mode: process.env.APP_RELEASE_MODE || 'pratinjau',
    sheets_status: sheetsStatus
  });
}
