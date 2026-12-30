import {
  getStorageMode,
  isSupabasePublicMode,
  loadStaticData,
  SHEETS_STATUS_V4,
  supabasePublicRequest
} from '../lib/storage.mjs';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Metode tidak diizinkan.' });
  }
  try {
    const base = await loadStaticData('organisasi-2027.json');
    const mode = getStorageMode();
    let dataSource = 'local_json';
    let dpo = base.dpo;
    let bph = base.bph;
    let departemen = base.departemen;

    if (isSupabasePublicMode(mode)) {
      const [units, positions] = await Promise.all([
        supabasePublicRequest('org_units?select=code,name,tier,mandate,sort_order&order=sort_order.asc'),
        supabasePublicRequest(
          'org_positions_public?select=id,unit_code,title,sub_division,responsibilities,public_holder_name,show_person_public,sort_order&order=sort_order.asc'
        ).catch(() => [])
      ]);

      if (Array.isArray(units) && units.length > 0) {
        dataSource = 'supabase';
        const unitByCode = new Map(units.map((u) => [u.code, u]));

        const dpoUnit = unitByCode.get('DPO');
        if (dpoUnit) {
          dpo = {
            kode: dpoUnit.code,
            nama: dpoUnit.name,
            mandat: dpoUnit.mandate
          };
        }

        const posByUnit = new Map();
        for (const pos of positions || []) {
          if (!pos?.unit_code) continue;
          const arr = posByUnit.get(pos.unit_code) || [];
          arr.push(pos);
          posByUnit.set(pos.unit_code, arr);
        }

        const bphPositions = posByUnit.get('BPH') || [];
        if (bphPositions.length > 0) {
          bph = bphPositions.map((pos, idx) => ({
            kode: pos.sub_division || `BPH-${idx + 1}`,
            jabatan: pos.title,
            unit: 'BPH',
            mandat: pos.responsibilities || ''
          }));
        }

        const deptUnits = units.filter((u) => u.tier === 'departemen');
        if (deptUnits.length > 0) {
          const baseDeptByCode = new Map((base.departemen || []).map((d) => [d.kode, d]));
          departemen = deptUnits.map((u) => {
            const baseDept = baseDeptByCode.get(u.code);
            const deptPositions = posByUnit.get(u.code) || [];
            const bidang =
              deptPositions.length > 0
                ? deptPositions.map((pos) => ({
                    nama: pos.sub_division || pos.title,
                    fokus: pos.responsibilities || ''
                  }))
                : (baseDept?.bidang || []);
            return {
              kode: u.code,
              nama: u.name,
              ringkasan: u.mandate,
              bidang
            };
          });
        }
      }
    }

    return res.status(200).json({
      ok: true,
      storage_mode: mode,
      data_source: dataSource,
      mode_publik: 'jabatan_saja',
      sync_status: 'pending_401_unauthorized',
      sheets_status_entry: SHEETS_STATUS_V4.organigram,
      schema_version: base.schema_version,
      catatan_publik: base.catatan_publik,
      dpo,
      bph,
      departemen
    });
  } catch (err) {
    console.error('[api/organisasi]', err);
    return res.status(500).json({ ok: false, error: 'Gagal memuat struktur organisasi.' });
  }
}
