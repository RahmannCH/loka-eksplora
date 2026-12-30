// Shared calendar logic (used by Frontend, Backend API, Validator, and Unit Tests)
// Timezone locked to Asia/Makassar (WITA, UTC+8)

export const WITA_TIMEZONE = 'Asia/Makassar';

export const CALENDAR_EVENT_STATUSES = ['Rencana', 'Ditunda', 'Batal'];
export const CALENDAR_EVENT_KINDS = ['Kegiatan Utama', 'Rutin / Sampingan'];
export const CALENDAR_EVENT_CERTAINTIES = ['Pasti', 'Opsi Kemungkinan'];
export const CALENDAR_CATEGORIES = [
  'Rekrutmen',
  'Rapat dan Sidang',
  'Program Kerja',
  'Kaderisasi',
  'PEMIRA',
  'HIMAKOM Day dan Peringatan',
  'Akademik dan Akreditasi',
  'Sosial dan Pengabdian',
  'BEM dan DPM',
  'Keuangan dan Laporan',
  'Lainnya'
];
export const CALENDAR_CUSTOM_COLORS = [
  'Ikut Kategori',
  'Oranye',
  'Ungu',
  'Biru Navy',
  'Biru Terang',
  'Cokelat',
  'Kuning',
  'Merah',
  'Hijau'
];
export const CALENDAR_YEAR_START = '2027-01-01';
export const CALENDAR_YEAR_END = '2027-12-31';

function normalizeOptionGroup(value) {
  if (typeof value !== 'string') return '';
  return value.trim().toLowerCase();
}

export function hasWednesdayInRange(startDate, endDate) {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || endDate < startDate) {
    return false;
  }
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  const totalDays = Math.round((e - s) / 86400000) + 1;
  if (totalDays >= 7) return true;
  for (let offset = 0; offset < totalDays; offset++) {
    const dt = new Date(s.getTime() + offset * 86400000);
    if (dt.getUTCDay() === 3) return true;
  }
  return false;
}

export function validateCalendarDraftInput(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    return {
      ok: false,
      error: 'Body draf kegiatan harus berupa objek JSON yang valid.'
    };
  }
  const startDate = String(draft.tanggal_mulai || '');
  const endDate = String(draft.tanggal_selesai || '');

  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) {
    return {
      ok: false,
      error: 'Tanggal tidak valid. Gunakan tanggal kalender nyata format YYYY-MM-DD.'
    };
  }
  if (
    startDate < CALENDAR_YEAR_START ||
    startDate > CALENDAR_YEAR_END ||
    endDate < CALENDAR_YEAR_START ||
    endDate > CALENDAR_YEAR_END
  ) {
    return {
      ok: false,
      error: 'Tanggal kegiatan harus berada dalam rentang tahun 2027 (2027-01-01 sampai 2027-12-31).'
    };
  }
  if (endDate < startDate) {
    return {
      ok: false,
      error: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.'
    };
  }

  let status = 'Rencana';
  if (draft.status !== undefined && draft.status !== null && String(draft.status).trim() !== '') {
    const rawStatus = String(draft.status).trim();
    if (!CALENDAR_EVENT_STATUSES.includes(rawStatus)) {
      return {
        ok: false,
        error: 'Status kegiatan harus salah satu dari: Rencana, Ditunda, atau Batal.'
      };
    }
    status = rawStatus;
  }

  let jenisKegiatan = 'Kegiatan Utama';
  if (draft.jenis_kegiatan !== undefined && draft.jenis_kegiatan !== null && String(draft.jenis_kegiatan).trim() !== '') {
    const rawKind = String(draft.jenis_kegiatan).trim();
    if (!CALENDAR_EVENT_KINDS.includes(rawKind)) {
      return {
        ok: false,
        error: 'Jenis kegiatan harus salah satu dari: Kegiatan Utama atau Rutin / Sampingan.'
      };
    }
    jenisKegiatan = rawKind;
  }

  let kepastianTanggal = 'Pasti';
  if (draft.kepastian_tanggal !== undefined && draft.kepastian_tanggal !== null && String(draft.kepastian_tanggal).trim() !== '') {
    const rawCertainty = String(draft.kepastian_tanggal).trim();
    if (!CALENDAR_EVENT_CERTAINTIES.includes(rawCertainty)) {
      return {
        ok: false,
        error: 'Kepastian tanggal harus salah satu dari: Pasti atau Opsi Kemungkinan.'
      };
    }
    kepastianTanggal = rawCertainty;
  }

  let groupOpsi = null;
  if (draft.group_opsi !== undefined && draft.group_opsi !== null) {
    if (typeof draft.group_opsi !== 'string') {
      return {
        ok: false,
        error: 'Format group_opsi harus berupa teks.'
      };
    }
    const trimmedGroup = draft.group_opsi.trim();
    groupOpsi = trimmedGroup ? trimmedGroup : null;
  }

  return {
    ok: true,
    tanggal_mulai: startDate,
    tanggal_selesai: endDate,
    status,
    jenis_kegiatan: jenisKegiatan,
    kepastian_tanggal: kepastianTanggal,
    group_opsi: groupOpsi
  };
}

const FALLBACK_CATEGORY_COLOR = {
  bg: '#475569',
  text: '#FFFFFF',
  border: '#334155'
};

export function getTodayWita(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: WITA_TIMEZONE }).format(now);
}

export function isValidIsoDate(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function computeDurationDays(startDate, endDate) {
  if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate)) return 0;
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  if (e < s) return 0;
  return Math.round((e - s) / 86400000) + 1;
}

export function computeEventStage(event, todayWita = getTodayWita()) {
  if (event.status === 'Batal') return 'Batal';
  if (event.status === 'Ditunda') return 'Ditunda';
  if (todayWita < event.tanggal_mulai) return 'Mendatang';
  if (todayWita <= event.tanggal_selesai) return 'Berlangsung';
  return 'Selesai';
}

export function filterPublicEvents(events) {
  return (events || []).filter((ev) => ev.tampil_publik === true && ev.status !== 'Batal');
}

export function datesOverlap(a, b) {
  return a.tanggal_mulai <= b.tanggal_selesai && a.tanggal_selesai >= b.tanggal_mulai;
}

/**
 * Conflict Rules (locked):
 * 1. Utama (Pasti) vs Utama (Pasti) => 'hard' conflict
 * 2. Utama (Opsi) vs Utama (Pasti) => 'warning' conflict
 * 3. Utama vs Rutin / Sampingan (including weekly Wednesday HIMAKOM Day) => 'note' (allowed with light note)
 * 4. Rutin vs Rutin, or Opsi vs Opsi in same group_opsi => no conflict
 * 5. Opsi vs Opsi in DIFFERENT events/groups => 'info' notice
 * Events with status Batal, Ditunda, or tampil_publik === false are excluded from active conflicts.
 */
export function evaluateConflicts(events, excludeId = null) {
  const scopedEvents = excludeId
    ? (events || []).filter((ev) => ev && ev.id !== excludeId)
    : (events || []);
  const active = scopedEvents.filter(
    (ev) => ev.tampil_publik !== false && ev.status !== 'Batal' && ev.status !== 'Ditunda'
  );

  const byId = new Map();
  for (const ev of scopedEvents) {
    byId.set(ev.id, []);
  }

  for (let i = 0; i < active.length; i++) {
    const a = active[i];
    for (let j = i + 1; j < active.length; j++) {
      const b = active[j];
      if (!datesOverlap(a, b)) continue;

      const aMain = a.jenis_kegiatan === 'Kegiatan Utama';
      const bMain = b.jenis_kegiatan === 'Kegiatan Utama';
      const aFixed = a.kepastian_tanggal === 'Pasti';
      const bFixed = b.kepastian_tanggal === 'Pasti';

      // Both routine: allowed cleanly
      if (!aMain && !bMain) continue;

      // Main vs Routine: allowed with light note
      if (aMain !== bMain) {
        const msgA = { severity: 'note', with_id: b.id, with_name: b.nama_tampil, message: `Bersamaan kegiatan rutin: ${b.nama_tampil}` };
        const msgB = { severity: 'note', with_id: a.id, with_name: a.nama_tampil, message: `Bersamaan kegiatan utama: ${a.nama_tampil}` };
        byId.get(a.id)?.push(msgA);
        byId.get(b.id)?.push(msgB);
        continue;
      }

      // Both Main & Both Fixed: HARD conflict
      if (aFixed && bFixed) {
        byId.get(a.id)?.push({ severity: 'hard', with_id: b.id, with_name: b.nama_tampil, message: `Bentrok keras dengan ${b.nama_tampil}` });
        byId.get(b.id)?.push({ severity: 'hard', with_id: a.id, with_name: a.nama_tampil, message: `Bentrok keras dengan ${a.nama_tampil}` });
        continue;
      }

      // Main Opsi vs Main Fixed: WARNING
      if (aFixed !== bFixed) {
        byId.get(a.id)?.push({ severity: 'warning', with_id: b.id, with_name: b.nama_tampil, message: `Bersamaan jadwal pasti/opsi: ${b.nama_tampil}` });
        byId.get(b.id)?.push({ severity: 'warning', with_id: a.id, with_name: a.nama_tampil, message: `Bersamaan jadwal pasti/opsi: ${a.nama_tampil}` });
        continue;
      }

      // Both Main & Both Opsi:
      // Same normalized option group (e.g. MUKER options) => not a conflict
      const groupA = normalizeOptionGroup(a.group_opsi);
      const groupB = normalizeOptionGroup(b.group_opsi);
      if (groupA && groupB && groupA === groupB) {
        continue;
      }
      // Different option groups (or empty/missing group_opsi) => soft info notice
      byId.get(a.id)?.push({ severity: 'info', with_id: b.id, with_name: b.nama_tampil, message: `Opsi tanggal beririsan dengan opsi lain: ${b.nama_tampil}` });
      byId.get(b.id)?.push({ severity: 'info', with_id: a.id, with_name: a.nama_tampil, message: `Opsi tanggal beririsan dengan opsi lain: ${a.nama_tampil}` });
    }
  }

  // Weekly Wednesday routine check: HIMAKOM Day (Rutinan Rabu)
  for (const ev of active) {
    if (ev.jenis_kegiatan !== 'Kegiatan Utama') continue;
    if (!hasWednesdayInRange(ev.tanggal_mulai, ev.tanggal_selesai)) continue;
    const list = byId.get(ev.id);
    if (!list) continue;
    const alreadyHasWednesdayNote = list.some(
      (c) => c.severity === 'note' && /HIMAKOM Day/i.test(`${c.with_name || ''} ${c.message || ''}`)
    );
    if (!alreadyHasWednesdayNote) {
      list.push({
        severity: 'note',
        with_id: 'himakom-day-rabu',
        with_name: 'HIMAKOM Day (Rutinan Rabu)',
        message: 'Bersamaan kegiatan rutin mingguan: HIMAKOM Day (Rutinan Rabu)'
      });
    }
  }

  return byId;
}

export function resolveEventColors(event, calendarData) {
  const customKey = event?.warna_kegiatan;
  if (customKey && customKey !== 'Ikut Kategori' && calendarData?.warna_custom?.[customKey]) {
    return { ...calendarData.warna_custom[customKey], source: 'custom', label: customKey };
  }
  const catColor =
    calendarData?.kategori_warna?.[event?.kategori] ||
    calendarData?.kategori_warna?.Lainnya ||
    FALLBACK_CATEGORY_COLOR;
  return { ...catColor, source: 'kategori', label: event?.kategori || 'Lainnya' };
}

export function enrichCalendarEvents(calendarData, todayWita = getTodayWita()) {
  const visible = filterPublicEvents(calendarData.events);
  const conflictMap = evaluateConflicts(visible);
  return visible.map((ev) => ({
    ...ev,
    durasi_hari: computeDurationDays(ev.tanggal_mulai, ev.tanggal_selesai),
    tahap: computeEventStage(ev, todayWita),
    warna: resolveEventColors(ev, calendarData),
    konflik: conflictMap.get(ev.id) || [],
    bulan_mulai: Number(ev.tanggal_mulai.slice(5, 7)),
    bulan_selesai: Number(ev.tanggal_selesai.slice(5, 7))
  }));
}
