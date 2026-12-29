import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const SHOT_DIR = path.resolve('test-results/visual');
mkdirSync(SHOT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'mobile-320', width: 320, height: 640, isMobileNav: true },
  { name: 'mobile-390', width: 390, height: 844, isMobileNav: true },
  { name: 'mobile-desktop-mode-980', width: 980, height: 1100, isMobileNav: false },
  { name: 'desktop-1440', width: 1440, height: 900, isMobileNav: false }
];

async function attachErrorCollectors(page, { ignoreHttpStatuses = [] } = {}) {
  const errors = [];
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      window.__cspViolations.push(`${e.violatedDirective}:${e.blockedURI || 'inline'}`);
    });
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      const ignored = ignoreHttpStatuses.some((code) => text.includes(`status of ${code}`));
      if (!ignored) errors.push(`console:${text}`);
    }
  });
  page.on('pageerror', (err) => errors.push(`pageerror:${err.message}`));
  return errors;
}

async function assertMinTapTargets(page, selector, label) {
  const undersized = await page.locator(selector).evaluateAll((els) =>
    els
      .filter((el) => el.offsetParent !== null)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 32), w: r.width, h: r.height };
      })
      .filter((m) => m.h < 43.5 || m.w < 43.5)
  );
  expect(undersized, `Tap target < 44px pada ${label}: ${JSON.stringify(undersized)}`).toEqual([]);
}

for (const vp of VIEWPORTS) {
  test(`viewport ${vp.name}: tidak ada horizontal overflow, tap target >=44px, gambar utuh, 0 console/CSP error`, async ({ page }) => {
    const errors = await attachErrorCollectors(page);

    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(page.locator('#calendarList .event-row')).toHaveCount(13);
    await expect(page.locator('#prokerEmpty')).toBeHidden();
    await expect(page.locator('#calendarEmpty')).toBeHidden();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `Overflow horizontal terdeteksi pada ${vp.name}`).toBeLessThanOrEqual(0);

    const brokenImages = await page.evaluate(() =>
      Array.from(document.querySelectorAll('img')).filter((img) => !img.complete || img.naturalWidth === 0).map((i) => i.src)
    );
    expect(brokenImages).toEqual([]);

    // Hero emblem stage must use #021446 backdrop with intact logo-loka-mark.webp
    const heroLogoCheck = await page.evaluate(() => {
      const card = document.querySelector('.hero-emblem-card');
      const img = document.querySelector('.hero-emblem-stage img');
      return {
        bg: card ? getComputedStyle(card).backgroundColor : '',
        src: img?.getAttribute('src') || '',
        ok: Boolean(img && img.complete && img.naturalWidth > 0)
      };
    });
    expect(heroLogoCheck.bg).toBe('rgb(2, 20, 70)');
    expect(heroLogoCheck.src).toContain('logo-loka-mark.webp');
    expect(heroLogoCheck.ok).toBe(true);

    // Tap targets >= 44px on key interactive controls
    await assertMinTapTargets(page, '#prokerFilterBar .filter-btn', `${vp.name} proker filter`);
    await assertMinTapTargets(page, '#monthFilterBar .month-btn', `${vp.name} month filter`);
    await assertMinTapTargets(page, '#aspSubmitBtn', `${vp.name} aspSubmitBtn`);
    if (vp.isMobileNav) {
      await assertMinTapTargets(page, '#menuToggle', `${vp.name} menuToggle`);
    } else {
      await assertMinTapTargets(page, '#siteNav .nav-link', `${vp.name} nav-link`);
    }

    const cspViolations = await page.evaluate(() => window.__cspViolations || []);
    expect(cspViolations).toEqual([]);
    expect(errors).toEqual([]);

    // Capture above-the-fold and full-page screenshot for visual audit
    await page.screenshot({ path: path.join(SHOT_DIR, `${vp.name}-top.png`), fullPage: false });
    if (vp.name === 'desktop-1440' || vp.name === 'mobile-390') {
      await page.screenshot({ path: path.join(SHOT_DIR, `${vp.name}-full.png`), fullPage: true });
    }
  });
}

test('navigasi urut 1:1 dengan section, zero dead links, menu mobile bekerja dengan Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'networkidle' });

  const hrefs = await page.locator('#siteNav .nav-link').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
  expect(hrefs).toEqual(['#beranda', '#tentang', '#organisasi', '#proker', '#kalender', '#kontak']);

  for (const href of hrefs) {
    await expect(page.locator(href)).toBeVisible();
  }

  const menuBtn = page.locator('#menuToggle');
  await menuBtn.click();
  await expect(menuBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#siteNav')).toHaveClass(/is-open/);
  await assertMinTapTargets(page, '#siteNav .nav-link', 'mobile drawer nav-link');

  await page.keyboard.press('Escape');
  await expect(menuBtn).toHaveAttribute('aria-expanded', 'false');
});

test('Proker filter counts, pencarian, empty state, dan modal detail terisolasi hanya di Proker', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'networkidle' });

  const totalInitial = await page.locator('#prokerList .proker-row').count();
  expect(totalInitial).toBe(41);

  const filterLabels = await page.locator('#prokerFilterBar .filter-btn').allTextContents();
  expect(filterLabels).toEqual([
    'Semua (41)',
    'BPH (8)',
    'HR (6)',
    'PSDM (7)',
    'ORSE (5)',
    'SOSMA (3)',
    'KOMINFO (6)',
    'HARMONI (2)',
    'PADI (4)'
  ]);

  await page.locator('[data-proker-unit="HARMONI"]').click();
  await expect(page.locator('#prokerList .proker-row')).toHaveCount(2);
  await expect(page.locator('#prokerList')).toContainText('Imagine Week of HIMAKOM');

  // Open first item -> Prev must be disabled (never jump to another section!)
  await page.locator('#prokerList .proker-row').first().click();
  await expect(page.locator('#detailModal')).toBeVisible();
  await assertMinTapTargets(page, '.modal-close', 'modal-close');
  await expect(page.locator('#modalKicker')).toContainText('PROGRAM KERJA');
  await expect(page.locator('#modalPrevBtn')).toBeDisabled();
  await expect(page.locator('#modalNextBtn')).toBeEnabled();
  await page.locator('#modalNextBtn').click();
  await expect(page.locator('#modalPosLabel')).toHaveText('2 / 2');
  await page.keyboard.press('Escape');
  await expect(page.locator('#detailModal')).toBeHidden();

  // Search empty state
  await page.locator('#prokerSearch').fill('xyz-tidak-ada-proker-ini');
  await expect(page.locator('#prokerEmpty')).toBeVisible();
  await page.locator('#prokerResetBtn').click();
  await expect(page.locator('#prokerList .proker-row')).toHaveCount(totalInitial);
});

test('Kalender 2027: 12 bulan, kategori Rekrutmen (5), 3 opsi MUKER, custom color override, empty state Mei, dan modal terisolasi', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/', { waitUntil: 'networkidle' });

  await expect(page.locator('#monthFilterBar .month-btn')).toHaveCount(13); // Semua + 12 bulan
  await expect(page.locator('#calendarList .event-row')).toHaveCount(13);

  // Custom color override check: OPREC Gelombang 1 uses custom Oranye (#C2410C)
  const oprecBorder = await page
    .locator('#calendarList .event-row')
    .filter({ hasText: 'OPREC Gelombang 1' })
    .evaluate((el) => getComputedStyle(el).borderLeftColor);
  expect(oprecBorder).toBe('rgb(194, 65, 12)');

  // Filter Rapat dan Sidang -> 3 MUKER options
  await page.locator('#categoryFilter').selectOption('Rapat dan Sidang');
  await expect(page.locator('#calendarList .event-row')).toHaveCount(3);
  await expect(page.locator('#calendarList')).toContainText('OPSI MUKER 1');
  await expect(page.locator('#calendarList')).toContainText('OPSI MUKER 2');
  await expect(page.locator('#calendarList')).toContainText('OPSI MUKER 3');

  // Filter Mei -> 0 events -> honest empty state
  await page.locator('#categoryFilter').selectOption('all');
  await page.locator('[data-month-key="5"]').click();
  await expect(page.locator('#calendarEmpty')).toBeVisible();
  await expect(page.locator('#calendarEmptyTitle')).toContainText('Mei 2027');

  // Reset & Filter Rekrutmen -> 5 OPREC items
  await page.locator('#calendarResetBtn').click();
  await page.locator('#categoryFilter').selectOption('Rekrutmen');
  await expect(page.locator('#calendarList .event-row')).toHaveCount(5);

  // Open first calendar item -> Prev disabled, custom color label visible, Next stays inside Kalender
  await page.locator('#calendarList .event-row').first().click();
  await expect(page.locator('#modalKicker')).toContainText('KALENDER 2027');
  await expect(page.locator('#modalMeta')).toContainText('Custom (Oranye)');
  await expect(page.locator('#modalPrevBtn')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('#detailModal')).toBeHidden();
});

test('Kalender UI menyembunyikan Batal, menandai [DITUNDA], dan menampilkan pil catatan irisan Utama + Rutin pada .event-row', async ({ page }) => {
  await page.route('**/api/kalender', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        timezone: 'Asia/Makassar',
        kategori_warna: {
          Kaderisasi: { bg: '#15803D', text: '#FFFFFF', border: '#166534' },
          'HIMAKOM Day dan Peringatan': { bg: '#021446', text: '#FFFFFF', border: '#0B2560' }
        },
        warna_custom: {},
        aturan_bentrok: ['Aturan uji'],
        pengingat_belum_terjadwal: [],
        events: [
          {
            id: 'ev-utama',
            tanggal_mulai: '2027-04-24',
            tanggal_selesai: '2027-04-24',
            nama_kegiatan: 'Agenda Utama Uji',
            nama_tampil: 'Agenda Utama Uji',
            kategori: 'Kaderisasi',
            penanggung_jawab: 'BPH',
            lokasi: 'Banjarbaru',
            jam: null,
            tautan_pendaftaran: null,
            status: 'Rencana',
            kepastian_tanggal: 'Pasti',
            jenis_kegiatan: 'Kegiatan Utama',
            group_opsi: null,
            tampil_publik: true,
            warna_kegiatan: 'Ikut Kategori',
            deskripsi: 'Uji utama.'
          },
          {
            id: 'ev-rutin',
            tanggal_mulai: '2027-04-24',
            tanggal_selesai: '2027-04-24',
            nama_kegiatan: 'HIMAKOM Day Uji',
            nama_tampil: 'HIMAKOM Day Uji',
            kategori: 'HIMAKOM Day dan Peringatan',
            penanggung_jawab: 'HR',
            lokasi: 'Kampus',
            jam: null,
            tautan_pendaftaran: null,
            status: 'Rencana',
            kepastian_tanggal: 'Pasti',
            jenis_kegiatan: 'Rutin / Sampingan',
            group_opsi: null,
            tampil_publik: true,
            warna_kegiatan: 'Ikut Kategori',
            deskripsi: 'Uji rutin.'
          },
          {
            id: 'ev-ditunda',
            tanggal_mulai: '2027-06-10',
            tanggal_selesai: '2027-06-10',
            nama_kegiatan: 'Agenda Ditunda Uji',
            nama_tampil: 'Agenda Ditunda Uji',
            kategori: 'Kaderisasi',
            penanggung_jawab: null,
            lokasi: null,
            jam: null,
            tautan_pendaftaran: null,
            status: 'Ditunda',
            kepastian_tanggal: 'Pasti',
            jenis_kegiatan: 'Kegiatan Utama',
            group_opsi: null,
            tampil_publik: true,
            warna_kegiatan: 'Ikut Kategori',
            deskripsi: 'Uji ditunda.'
          },
          {
            id: 'ev-batal',
            tanggal_mulai: '2027-06-12',
            tanggal_selesai: '2027-06-12',
            nama_kegiatan: 'Agenda Batal Tersembunyi',
            nama_tampil: 'Agenda Batal Tersembunyi',
            kategori: 'Kaderisasi',
            penanggung_jawab: null,
            lokasi: null,
            jam: null,
            tautan_pendaftaran: null,
            status: 'Batal',
            kepastian_tanggal: 'Pasti',
            jenis_kegiatan: 'Kegiatan Utama',
            group_opsi: null,
            tampil_publik: true,
            warna_kegiatan: 'Ikut Kategori',
            deskripsi: 'Tidak boleh tampil.'
          }
        ]
      })
    });
  });

  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('#calendarList .event-row')).toHaveCount(3);
  await expect(page.locator('#calendarList')).not.toContainText('Agenda Batal Tersembunyi');
  await expect(page.locator('#calendarList')).toContainText('[DITUNDA]');
  await expect(
    page.locator('#calendarList .event-row').filter({ hasText: 'Agenda Utama Uji' })
  ).toContainText('Utama + Rutin');
});

test('Keamanan API & server: /api/kalender?bulan=13 -> 400, dot-file diblokir 403, validasi payload aspirasi, dan scoping RBAC kadep', async ({ request }) => {
  const badCal = await request.get('/api/kalender?bulan=13');
  expect(badCal.status()).toBe(400);
  const badCalJson = await badCal.json();
  expect(badCalJson.ok).toBe(false);

  const dotEnv = await request.get('/.env.example');
  expect(dotEnv.status()).toBe(403);

  const dotAudit = await request.get('/data/.local-audit-store.json');
  expect(dotAudit.status()).toBe(403);

  // Aspirasi payload validation: >1000 chars or non-string pesan -> 400
  const overlongRes = await request.post('/api/aspirasi', {
    data: { tujuan: 'PADI', pesan: 'A'.repeat(1050) }
  });
  expect(overlongRes.status()).toBe(400);

  const nonStringRes = await request.post('/api/aspirasi', {
    data: { tujuan: 'PADI', pesan: { text: 'hi' } }
  });
  expect(nonStringRes.status()).toBe(400);

  // Seed one HR and one PADI aspiration to prove kadep scoping
  const hrMsg = `Aspirasi HR scoping ${Date.now()}`;
  const padiMsg = `Aspirasi PADI scoping ${Date.now()}`;
  const hrPost = await request.post('/api/aspirasi', { data: { tujuan: 'HR', pesan: hrMsg } });
  expect(hrPost.status()).toBe(201);
  const padiPost = await request.post('/api/aspirasi', { data: { tujuan: 'PADI', pesan: padiMsg } });
  expect(padiPost.status()).toBe(201);

  // kadep login without unit_code -> 400
  const kadepMissingUnit = await request.post('/api/admin?action=login', {
    data: { name: 'Kadep Tanpa Unit', role: 'kadep', unit_code: '', passphrase: 'loka-dev-2027' }
  });
  expect(kadepMissingUnit.status()).toBe(400);

  // kadep login with unit_code='PADI' -> 200, and overview scopes aspirations strictly to PADI
  const kadepLogin = await request.post('/api/admin?action=login', {
    data: { name: 'Kadep PADI', role: 'kadep', unit_code: 'PADI', passphrase: 'loka-dev-2027' }
  });
  expect(kadepLogin.status()).toBe(200);
  const kadepAuth = await kadepLogin.json();
  expect(kadepAuth.ok).toBe(true);
  expect(kadepAuth.user?.unit_code).toBe('PADI');

  const overviewRes = await request.get('/api/admin?resource=overview', {
    headers: { Authorization: `Bearer ${kadepAuth.token}` }
  });
  expect(overviewRes.status()).toBe(200);
  const overviewJson = await overviewRes.json();
  expect(Array.isArray(overviewJson.aspirasi)).toBe(true);
  expect(overviewJson.aspirasi.some((a) => a.message === padiMsg)).toBe(true);
  expect(overviewJson.aspirasi.some((a) => a.message === hrMsg)).toBe(false);
  expect(overviewJson.aspirasi.every((a) => a.target_unit === 'PADI')).toBe(true);
});

test('Full-stack end-to-end: kirim Aspirasi -> Admin superadmin_bph -> internal_note & Audit Log -> Conflict Checker (MUKER & 2027-02-30) -> sync-preview -> staff RBAC terbatas', async ({ page }) => {
  const errors = await attachErrorCollectors(page);
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/#kontak', { waitUntil: 'networkidle' });

  // Validation error check
  await page.locator('#aspSubmitBtn').click();
  await expect(page.locator('#aspTujuanError')).toBeVisible();
  await expect(page.locator('#aspPesanError')).toBeVisible();

  // Valid submission
  const uniqueMsg = `Uji E2E aspirasi fasilitas lab ${Date.now()}`;
  await page.locator('#aspTujuan').selectOption('PADI');
  await page.locator('#aspPesan').fill(uniqueMsg);
  await page.locator('#aspSubmitBtn').click();

  await expect(page.locator('#aspFeedback')).toBeVisible();
  await expect(page.locator('#aspFeedback')).toContainText('ASP-27-');

  // Open Admin Portal & login as superadmin_bph
  await page.goto('/admin', { waitUntil: 'networkidle' });
  await expect(page.locator('#adminLoginSection')).toBeVisible();
  await page.locator('#adminPassphrase').fill('loka-dev-2027');
  await page.locator('#adminLoginSubmit').click();

  await expect(page.locator('#adminAppSection')).toBeVisible();
  await expect(page.locator('#adminLoginSection')).toBeHidden();
  await expect(page.locator('#adminAspirasiList')).toContainText(uniqueMsg);

  // Update status + internal_note of newest aspiration and verify persistence & audit log
  const firstItem = page.locator('#adminAspirasiList .inbox-item').first();
  const noteText = `Ditindaklanjuti PADI ${Date.now()}`;
  await firstItem.locator('.inbox-note-input').fill(noteText);
  await firstItem.locator('select').selectOption('diproses');
  await firstItem.getByRole('button', { name: 'Simpan Perubahan' }).click();
  await expect(page.locator('#adminAspirasiList')).toContainText(`Catatan internal: ${noteText}`);
  await expect(page.locator('#adminAuditList')).toContainText('update_aspirasi');

  // Conflict Checker: 2027-04-24 Utama Pasti => DITOLAK
  await page.locator('#draftStart').fill('2027-04-24');
  await page.locator('#draftEnd').fill('2027-04-24');
  await page.locator('#draftKind').selectOption('Kegiatan Utama');
  await page.locator('#draftCertainty').selectOption('Pasti');
  await page.locator('#draftGroupOpsi').fill('');
  await page.getByRole('button', { name: 'Cek Aturan Bentrok' }).click();
  await expect(page.locator('#conflictCheckResult')).toContainText('DITOLAK');

  // Conflict Checker: 2027-04-24 Rutin / Sampingan => CATATAN
  await page.locator('#draftKind').selectOption('Rutin / Sampingan');
  await page.getByRole('button', { name: 'Cek Aturan Bentrok' }).click();
  await expect(page.locator('#conflictCheckResult')).toContainText('CATATAN');

  // Conflict Checker: Opsi Kemungkinan with same group_opsi ('muker-2027') on 2027-03-27..28 => AMAN
  await page.locator('#draftStart').fill('2027-03-27');
  await page.locator('#draftEnd').fill('2027-03-28');
  await page.locator('#draftKind').selectOption('Kegiatan Utama');
  await page.locator('#draftCertainty').selectOption('Opsi Kemungkinan');
  await page.locator('#draftGroupOpsi').fill('muker-2027');
  await page.getByRole('button', { name: 'Cek Aturan Bentrok' }).click();
  await expect(page.locator('#conflictCheckResult')).toContainText('AMAN');

  // Assert zero errors prior to intentional 400 invalid-date probe
  expect(errors).toEqual([]);

  // Conflict Checker: Invalid calendar date 2027-02-30 rejected cleanly via API/UI
  await page.evaluate(() => {
    document.getElementById('draftStart').type = 'text';
    document.getElementById('draftStart').value = '2027-02-30';
    document.getElementById('draftEnd').type = 'text';
    document.getElementById('draftEnd').value = '2027-02-30';
  });
  const [badDateRes] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/admin?resource=kalender-check') && res.request().method() === 'POST'),
    page.getByRole('button', { name: 'Cek Aturan Bentrok' }).click()
  ]);
  expect(badDateRes.status()).toBe(400);
  await expect(page.locator('#conflictCheckResult')).toContainText('Tanggal tidak valid');
  // Clear only the expected browser 400 log from the intentional invalid-date probe
  while (errors.length > 0 && errors[errors.length - 1].includes('status of 400')) {
    errors.pop();
  }

  // sync-preview button triggers validation and displays passing summary
  await expect(page.locator('#adminSyncPreviewBtn')).toBeVisible();
  const [syncRes] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/admin?resource=sync-preview') && res.request().method() === 'POST'),
    page.locator('#adminSyncPreviewBtn').click()
  ]);
  expect(syncRes.status()).toBe(200);
  const syncJson = await syncRes.json();
  expect(syncJson.ok).toBe(true);
  expect(syncJson.summary?.ready_for_publish).toBe(true);
  await expect(page.locator('#adminSyncPreviewResult')).toBeVisible();
  await expect(page.locator('#adminSyncPreviewResult')).not.toContainText('undefined');
  await expect(page.locator('#adminSyncPreviewResult')).toContainText('Zona waktu Asia/Makassar (WITA): LULUS');

  await page.screenshot({ path: path.join(SHOT_DIR, 'admin-desktop.png'), fullPage: true });

  // Logout & login as staff -> verify restricted RBAC view ("Terbatas", no "null baru", no crash)
  await page.locator('#adminLogoutBtn').click();
  await expect(page.locator('#adminLoginSection')).toBeVisible();
  await page.locator('#adminRole').selectOption('staff');
  await page.locator('#adminPassphrase').fill('loka-dev-2027');
  await page.locator('#adminLoginSubmit').click();

  await expect(page.locator('#adminAppSection')).toBeVisible();
  await expect(page.locator('#adminKpiGrid')).toContainText('Terbatas');
  await expect(page.locator('#adminKpiGrid')).not.toContainText('null baru');
  await expect(page.locator('#inboxCount')).toHaveText('Terbatas');
  await expect(page.locator('#adminAspirasiList')).toContainText('tidak memiliki izin');
  await expect(page.locator('#adminAuditList')).toContainText('terbatas');
  await expect(page.locator('#adminSyncPreviewBtn')).toBeHidden();

  const cspViolations = await page.evaluate(() => window.__cspViolations || []);
  expect(cspViolations).toEqual([]);
  expect(errors).toEqual([]);
});

test('break-ui stress test: judul proker sangat panjang tanpa spasi tidak memicu horizontal overflow di 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/', { waitUntil: 'networkidle' });

  await page.evaluate(() => {
    const firstStrong = document.querySelector('#prokerList .proker-row strong');
    if (firstStrong) {
      firstStrong.textContent = 'ProgramKerjaSangatPanjangTanpaSpasiUntukMengujiBreakUIDiLayarPonselKecil320PikselHIMAKOM2027';
    }
  });

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('halaman 404 tampil rapi dengan logo-loka-mono-navy.svg dan konten inti tetap tampil saat JavaScript dimatikan', async ({ page, browser }) => {
  const errors = await attachErrorCollectors(page, { ignoreHttpStatuses: [404] });
  await page.setViewportSize({ width: 1280, height: 800 });
  const res404Js = await page.goto('/halaman-tidak-ada-2027', { waitUntil: 'networkidle' });
  expect(res404Js.status()).toBe(404);
  await expect(page.locator('h1')).toContainText('tidak tersedia');

  const monoLogo = await page.locator('.not-found-logo').evaluate((img) => ({
    src: img?.getAttribute('src') || '',
    ok: Boolean(img && img.complete && img.naturalWidth > 0)
  }));
  expect(monoLogo.src).toContain('logo-loka-mono-navy.svg');
  expect(monoLogo.ok).toBe(true);
  const cspViolations = await page.evaluate(() => window.__cspViolations || []);
  expect(cspViolations).toEqual([]);
  expect(errors).toEqual([]);

  await page.screenshot({ path: path.join(SHOT_DIR, '404-desktop.png'), fullPage: true });

  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const noJsPage = await ctx.newPage();
  await noJsPage.goto('/');
  await expect(noJsPage.locator('#heroTitle')).toHaveText('Kabinet Loka Eksplora');
  await expect(noJsPage.locator('#visiText')).toBeVisible();
  await expect(noJsPage.locator('a[href="mailto:lokaeksplora@gmail.com"]').first()).toBeVisible();

  const res404 = await noJsPage.goto('/halaman-tidak-ada-2027');
  expect(res404.status()).toBe(404);
  await expect(noJsPage.locator('h1')).toContainText('tidak tersedia');
  await ctx.close();
});
