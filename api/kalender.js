import { enrichCalendarEvents, getTodayWita, WITA_TIMEZONE } from '../lib/calendar-logic.mjs';
import { loadEffectiveCalendarEvents, SHEETS_STATUS_V4 } from '../lib/storage.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    const bulan = url.searchParams.get('bulan');
    const kategori = url.searchParams.get('kategori');

    let monthFilter = null;
    if (bulan !== null && bulan !== '' && bulan !== 'all') {
      if (!/^\d+$/.test(bulan)) {
        return res.status(400).json({ ok: false, error: 'Parameter bulan harus angka 1 sampai 12 atau all.' });
      }
      const m = Number(bulan);
      if (!Number.isInteger(m) || m < 1 || m > 12) {
        return res.status(400).json({ ok: false, error: 'Parameter bulan harus antara 1 sampai 12.' });
      }
      monthFilter = m;
    }

    const raw = await loadEffectiveCalendarEvents({
      includePrivate: false,
      includeCancelled: false
    });
    const todayWita = getTodayWita();
    let events = enrichCalendarEvents(raw, todayWita);

    if (monthFilter !== null) {
      events = events.filter((ev) => ev.bulan_mulai <= monthFilter && ev.bulan_selesai >= monthFilter);
    }
    if (kategori && kategori !== 'all') {
      events = events.filter((ev) => ev.kategori.toLowerCase() === kategori.toLowerCase());
    }

    return res.status(200).json({
      ok: true,
      storage_mode: raw.storage_mode,
      data_source: raw.data_source,
      timezone: WITA_TIMEZONE,
      today_wita: todayWita,
      sheet_sync_status: 'public_ok',
      sheets_status_entry: SHEETS_STATUS_V4.kalender_2027,
      total: events.length,
      aturan_bentrok: raw.aturan_bentrok,
      kategori_warna: raw.kategori_warna,
      warna_custom: raw.warna_custom,
      events,
      pengingat_belum_terjadwal: raw.pengingat_belum_terjadwal
    });
  } catch (err) {
    console.error('[api/kalender]', err);
    return res.status(500).json({ ok: false, error: 'Gagal memuat kalender.' });
  }
}
