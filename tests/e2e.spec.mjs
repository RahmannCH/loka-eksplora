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
  const [patchRes] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/admin?resource=aspirasi') && res.request().method() === 'PATCH'),
    firstItem.getByRole('button', { name: 'Simpan Perubahan' }).click()
  ]);
  expect(patchRes.status()).toBe(200);
  await expect(firstItem.locator('.inbox-note-input')).toHaveValue(noteText);
  await expect(firstItem.locator('.inbox-existing-note')).toHaveCount(0);
  await expect(page.locator('#adminAuditList')).toContainText('update_aspirasi');

  // Refresh dashboard and confirm internal_note persists in .inbox-note-input
  await page.locator('#adminRefreshBtn').click();
  await expect(page.locator('#adminAspirasiList .inbox-item').first().locator('.inbox-note-input')).toHaveValue(noteText);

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

  // Restore Conflict Checker to clean Wednesday HIMAKOM Day check before capturing admin-desktop.png
  await page.evaluate(() => {
    document.getElementById('draftStart').type = 'date';
    document.getElementById('draftEnd').type = 'date';
  });
  await page.locator('#draftStart').fill('2027-05-12');
  await page.locator('#draftEnd').fill('2027-05-12');
  await page.locator('#draftKind').selectOption('Kegiatan Utama');
  await page.locator('#draftCertainty').selectOption('Pasti');
  await page.locator('#draftGroupOpsi').fill('');
  await page.getByRole('button', { name: 'Cek Aturan Bentrok' }).click();
  await expect(page.locator('#conflictCheckResult')).toContainText('CATATAN');

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: path.join(SHOT_DIR, 'admin-desktop.png'), fullPage: true });

  // Logout & login as read-only kadep PADI -> verify .inbox-existing-note renders without editable .inbox-note-input
  await page.locator('#adminLogoutBtn').click();
  await expect(page.locator('#adminLoginSection')).toBeVisible();
  await page.locator('#adminRole').selectOption('kadep');
  await expect(page.locator('#adminUnitWrap')).toBeVisible();
  await page.locator('#adminUnit').selectOption('PADI');
  await page.locator('#adminPassphrase').fill('loka-dev-2027');
  await page.locator('#adminLoginSubmit').click();

  await expect(page.locator('#adminAppSection')).toBeVisible();
  await expect(page.locator('#adminAspirasiList')).toContainText(uniqueMsg);
  await expect(page.locator('#adminAspirasiList .inbox-existing-note').first()).toContainText(`Catatan internal: ${noteText}`);
  await expect(page.locator('#adminAspirasiList .inbox-note-input')).toHaveCount(0);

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

async function assertHeadingHierarchy(page, routeLabel) {
  const headings = await page.evaluate(() =>
    Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
      .filter((el) => {
        if (el.closest('[hidden]')) return false;
        const style = getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      })
      .map((el) => ({
        level: Number(el.tagName.slice(1)),
        text: (el.textContent || '').trim().slice(0, 48)
      }))
  );
  expect(headings.length, `Harus ada minimal 1 heading terlihat di ${routeLabel}`).toBeGreaterThan(0);
  expect(headings[0].level, `Heading pertama di ${routeLabel} wajib H1`).toBe(1);
  for (let i = 1; i < headings.length; i++) {
    const prev = headings[i - 1].level;
    const curr = headings[i].level;
    expect(
      curr <= prev + 1,
      `Heading lompat level di ${routeLabel}: H${prev} ("${headings[i - 1].text}") -> H${curr} ("${headings[i].text}")`
    ).toBe(true);
  }
}

async function assertMinInputFontSize(page, routeLabel) {
  const smallInputs = await page.evaluate(() =>
    Array.from(document.querySelectorAll('input, select, textarea'))
      .filter((el) => {
        if (el.type === 'hidden' || el.closest('[hidden]')) return false;
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      })
      .map((el) => ({
        id: el.id || el.name || el.tagName,
        fontSize: parseFloat(getComputedStyle(el).fontSize)
      }))
      .filter((item) => item.fontSize < 15.9)
  );
  expect(
    smallInputs,
    `Input/select/textarea < 16px berisiko auto-zoom iOS di ${routeLabel}: ${JSON.stringify(smallInputs)}`
  ).toEqual([]);
}

test('Kontrak API v3: /api/health, /api/organisasi, /api/proker, /api/kalender, 405, 400 JSON, 413 >64KB, dan 403 same-origin', async ({ request }) => {
  // GET /api/health
  const healthRes = await request.get('/api/health');
  expect(healthRes.status()).toBe(200);
  expect(healthRes.headers()['x-content-type-options']).toBe('nosniff');
  expect(healthRes.headers()['x-frame-options']).toBe('DENY');
  const healthJson = await healthRes.json();
  expect(healthJson.ok).toBe(true);
  expect(healthJson.version).toBe('v5');
  expect(typeof healthJson.public_db_connected).toBe('boolean');
  expect(typeof healthJson.admin_db_connected).toBe('boolean');
  expect(healthJson.timezone).toBe('Asia/Makassar');
  expect(healthJson.sheets_status && typeof healthJson.sheets_status).toBe('object');
  expect(healthJson.sheets_status.kalender_2027?.access_status).toBe('public_ok');
  expect(healthJson.sheets_status.kalender_2027?.http_status).toBe(200);
  expect(healthJson.sheets_status.organigram?.access_status).toBe('pending_401_unauthorized');
  expect(healthJson.sheets_status.organigram?.public_mirror_id).toBe('1IUpL8LNb6GH2TpMBUhS3Iy_x7zhME770');
  expect(healthJson.sheets_status.organigram?.public_mirror_status).toBe('template_2026_empty');
  expect(healthJson.sheets_status.pendataan_proker?.access_status).toBe('pending_401_unauthorized');
  expect(healthJson.sheets_status.pendataan_proker?.public_mirror_id).toBe('1L7cdJcngTkp5eFtFbIOFWpagc9-_qv4w');
  expect(healthJson.sheets_status.pendataan_proker?.public_mirror_status).toBe('partial_23_programs');

  // GET /api/organisasi
  const orgRes = await request.get('/api/organisasi');
  expect(orgRes.status()).toBe(200);
  const orgJson = await orgRes.json();
  expect(orgJson.ok).toBe(true);
  expect(orgJson.mode_publik).toBe('jabatan_saja');
  expect(Array.isArray(orgJson.departemen) && orgJson.departemen.length).toBe(7);

  // GET /api/proker?unit=PSDM&status=...
  const psdmRes = await request.get('/api/proker?unit=PSDM');
  expect(psdmRes.status()).toBe(200);
  const psdmJson = await psdmRes.json();
  expect(psdmJson.ok).toBe(true);
  expect(psdmJson.programs.length).toBe(7);
  expect(psdmJson.programs.every((p) => p.unit === 'PSDM')).toBe(true);

  const sampleStatus = psdmJson.programs[0]?.status_jadwal;
  if (sampleStatus) {
    const statusRes = await request.get(`/api/proker?unit=PSDM&status=${encodeURIComponent(sampleStatus)}`);
    expect(statusRes.status()).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.ok).toBe(true);
    expect(statusJson.programs.length).toBeGreaterThan(0);
    expect(statusJson.programs.every((p) => p.unit === 'PSDM' && p.status_jadwal === sampleStatus)).toBe(true);
  }

  // GET /api/kalender?bulan=2
  const calFebRes = await request.get('/api/kalender?bulan=2');
  expect(calFebRes.status()).toBe(200);
  const calFebJson = await calFebRes.json();
  expect(calFebJson.ok).toBe(true);
  expect(calFebJson.timezone).toBe('Asia/Makassar');
  expect(calFebJson.events.length).toBeGreaterThan(0);
  expect(calFebJson.events.every((ev) => ev.bulan_mulai <= 2 && ev.bulan_selesai >= 2)).toBe(true);

  // 405 Method Not Allowed
  expect((await request.post('/api/health')).status()).toBe(405);
  expect((await request.post('/api/organisasi')).status()).toBe(405);
  expect((await request.post('/api/proker')).status()).toBe(405);
  expect((await request.delete('/api/kalender')).status()).toBe(405);
  expect((await request.delete('/api/aspirasi')).status()).toBe(405);

  // 400 malformed JSON & 413 payload > 64KB
  const badJsonRes = await request.post('/api/aspirasi', {
    headers: { 'Content-Type': 'application/json' },
    data: '{malformed-json'
  });
  expect(badJsonRes.status()).toBe(400);

  const oversizedRes = await request.post('/api/aspirasi', {
    headers: { 'Content-Type': 'application/json' },
    data: JSON.stringify({ tujuan: 'PADI', pesan: 'A'.repeat(70_000) })
  });
  expect(oversizedRes.status()).toBe(413);

  // 403 cross-origin & Origin: null on POST
  const evilOriginRes = await request.post('/api/aspirasi', {
    headers: { Origin: 'https://evil.example' },
    data: { tujuan: 'PADI', pesan: 'Uji cross origin ditolak 403.' }
  });
  expect(evilOriginRes.status()).toBe(403);

  const nullOriginRes = await request.post('/api/admin?action=login', {
    headers: { Origin: 'null' },
    data: { name: 'Tester', role: 'staff', passphrase: 'loka-dev-2027' }
  });
  expect(nullOriginRes.status()).toBe(403);
});

test('Pelacakan tiket publik /api/aspirasi?ticket= (zero PII, 400/404) & alur UI #ticketCheckForm', async ({ page, request }) => {
  const secretName = `Pelapor Rahasia ${Date.now()}`;
  const secretMsg = `Aspirasi uji tiket rahasia ${Date.now()} mohon tidak bocor di endpoint publik.`;
  const createRes = await request.post('/api/aspirasi', {
    data: { nama: secretName, tujuan: 'KOMINFO', pesan: secretMsg }
  });
  expect(createRes.status()).toBe(201);
  const created = await createRes.json();
  expect(created.ticket_code).toMatch(/^ASP-27-[0-9A-F]{6}$/);

  // Public ticket lookup returns status & unit only (zero PII / message / internal_note)
  const lookupRes = await request.get(`/api/aspirasi?ticket=${created.ticket_code}`);
  expect(lookupRes.status()).toBe(200);
  expect(lookupRes.headers()['cache-control']).toContain('no-store');
  const lookupJson = await lookupRes.json();
  expect(lookupJson.ok).toBe(true);
  expect(lookupJson.ticket_code).toBe(created.ticket_code);
  expect(lookupJson.target_unit).toBe('KOMINFO');
  expect(lookupJson.status).toBe('masuk');
  expect(typeof lookupJson.updated_at).toBe('string');
  expect(lookupJson.sender_name).toBeUndefined();
  expect(lookupJson.message).toBeUndefined();
  expect(lookupJson.internal_note).toBeUndefined();

  expect((await request.get('/api/aspirasi?ticket=INVALID-123')).status()).toBe(400);
  expect((await request.get('/api/aspirasi?ticket=ASP-27-000000')).status()).toBe(404);

  // UI #ticketCheckForm flow on /
  const errors = await attachErrorCollectors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#kontak', { waitUntil: 'networkidle' });
  await expect(page.locator('#ticketCheckForm')).toBeVisible();
  await page.locator('#ticketCodeInput').fill(created.ticket_code);
  await page.locator('#ticketCheckBtn').click();

  await expect(page.locator('#ticketCheckResult')).toBeVisible();
  await expect(page.locator('#ticketCheckResult')).toContainText(created.ticket_code);
  await expect(page.locator('#ticketCheckResult')).toContainText('KOMINFO');
  await expect(page.locator('#ticketCheckResult')).toContainText('masuk');
  await expect(page.locator('#ticketCheckResult')).not.toContainText(secretName);
  await expect(page.locator('#ticketCheckResult')).not.toContainText(secretMsg);
  expect(errors).toEqual([]);
});

test('Admin API v3: logout revokasi jti -> 401, resource=session/kalender/audit, kadep 403 PATCH, dan validasi kalender-check 2027/status', async ({ request }) => {
  // Unauthenticated access rejected
  expect((await request.get('/api/admin?resource=overview')).status()).toBe(401);
  expect((await request.get('/api/admin?resource=session')).status()).toBe(401);

  const loginRes = await request.post('/api/admin?action=login', {
    data: { name: 'Ketua Uji v3', role: 'superadmin_bph', passphrase: 'loka-dev-2027' }
  });
  expect(loginRes.status()).toBe(200);
  expect(loginRes.headers()['cache-control']).toContain('no-store');
  const { token } = await loginRes.json();
  const authHeaders = { Authorization: `Bearer ${token}` };

  // Session check
  const sessionRes = await request.get('/api/admin?resource=session', { headers: authHeaders });
  expect(sessionRes.status()).toBe(200);
  const sessionJson = await sessionRes.json();
  expect(sessionJson.ok).toBe(true);
  expect(sessionJson.user?.role).toBe('superadmin_bph');

  // Internal calendar resource
  const adminCalRes = await request.get('/api/admin?resource=kalender', { headers: authHeaders });
  expect(adminCalRes.status()).toBe(200);
  const adminCalJson = await adminCalRes.json();
  expect(adminCalJson.ok).toBe(true);
  expect(adminCalJson.total).toBeGreaterThanOrEqual(13);

  // Audit resource with valid & invalid limit
  const auditRes = await request.get('/api/admin?resource=audit&limit=10', { headers: authHeaders });
  expect(auditRes.status()).toBe(200);
  const auditJson = await auditRes.json();
  expect(auditJson.ok).toBe(true);
  expect(Array.isArray(auditJson.audit_logs)).toBe(true);
  expect(auditJson.audit_logs.length).toBeLessThanOrEqual(10);

  expect((await request.get('/api/admin?resource=audit&limit=999', { headers: authHeaders })).status()).toBe(400);

  // kalender-check rejects out-of-2027 date and invalid status outside Rencana|Ditunda|Batal
  const badYearRes = await request.post('/api/admin?resource=kalender-check', {
    headers: authHeaders,
    data: {
      nama_tampil: 'Agenda 2026',
      tanggal_mulai: '2026-12-31',
      tanggal_selesai: '2026-12-31',
      jenis_kegiatan: 'Kegiatan Utama',
      kepastian_tanggal: 'Pasti',
      status: 'Rencana'
    }
  });
  expect(badYearRes.status()).toBe(400);

  const badStatusRes = await request.post('/api/admin?resource=kalender-check', {
    headers: authHeaders,
    data: {
      nama_tampil: 'Status Invalid',
      tanggal_mulai: '2027-05-10',
      tanggal_selesai: '2027-05-10',
      jenis_kegiatan: 'Kegiatan Utama',
      kepastian_tanggal: 'Pasti',
      status: 'Berjalan'
    }
  });
  expect(badStatusRes.status()).toBe(400);

  const batalCheckRes = await request.post('/api/admin?resource=kalender-check', {
    headers: authHeaders,
    data: {
      nama_tampil: 'Agenda Batal',
      tanggal_mulai: '2027-04-24',
      tanggal_selesai: '2027-04-24',
      jenis_kegiatan: 'Kegiatan Utama',
      kepastian_tanggal: 'Pasti',
      status: 'Batal'
    }
  });
  expect(batalCheckRes.status()).toBe(200);
  expect((await batalCheckRes.json()).can_schedule).toBe(true);

  // Logout revokes jti -> old Bearer token immediately returns 401
  const logoutRes = await request.post('/api/admin?action=logout', {
    headers: authHeaders,
    data: {}
  });
  expect(logoutRes.status()).toBe(200);

  expect((await request.get('/api/admin?resource=session', { headers: authHeaders })).status()).toBe(401);
  expect((await request.get('/api/admin?resource=overview', { headers: authHeaders })).status()).toBe(401);

  // kadep role cannot PATCH aspirasi -> 403
  const kadepLogin = await request.post('/api/admin?action=login', {
    data: { name: 'Kadep HR', role: 'kadep', unit_code: 'HR', passphrase: 'loka-dev-2027' }
  });
  expect(kadepLogin.status()).toBe(200);
  const kadepAuth = await kadepLogin.json();
  const patchForbidden = await request.patch('/api/admin?resource=aspirasi', {
    headers: { Authorization: `Bearer ${kadepAuth.token}` },
    data: { id: '00000000-0000-4000-8000-000000000000', status: 'diproses' }
  });
  expect(patchForbidden.status()).toBe(403);
});

test('Aksesibilitas, SEO, Monogram L-E terang/gelap, modal inert + focus restore, dan Mobile-Native /admin (320px/390px, >=16px inputs)', async ({ page, request }) => {
  const errors = await attachErrorCollectors(page);

  // 1. Public page /: SEO metadata, heading hierarchy, >=16px inputs on 390px, modal inert & focus restoration
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'networkidle' });

  await assertHeadingHierarchy(page, '/');
  await assertMinInputFontSize(page, '/ (390px)');

  const seo = await page.evaluate(() => ({
    title: document.title.trim(),
    description: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
    robots: document.querySelector('meta[name="robots"]')?.getAttribute('content') || '',
    ogLocale: document.querySelector('meta[property="og:locale"]')?.getAttribute('content') || '',
    ogSiteName: document.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || '',
    manifestHref: document.querySelector('link[rel="manifest"]')?.getAttribute('href') || '',
    iconHrefs: Array.from(document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')).map((l) =>
      l.getAttribute('href')
    )
  }));
  expect(seo.title).toContain('Kabinet Loka Eksplora');
  expect(seo.description.length).toBeGreaterThan(30);
  expect(seo.robots).toBe('noindex, nofollow');
  expect(seo.ogLocale).toBe('id_ID');
  expect(seo.ogSiteName.length).toBeGreaterThan(5);
  expect(seo.manifestHref).toBe('/manifest.json');
  expect((await request.get('/manifest.json')).status()).toBe(200);
  for (const iconHref of seo.iconHrefs) {
    expect((await request.get(iconHref)).status()).toBe(200);
  }

  // Modal opens with inert on background landmarks, closes synchronously on Escape, and restores focus
  const triggerBtn = page.locator('#prokerList .proker-row').first();
  await triggerBtn.focus();
  await triggerBtn.click();
  await expect(page.locator('#detailModal')).toBeVisible();

  const inertWhenOpen = await page.evaluate(() => ({
    header: document.getElementById('siteHeader')?.hasAttribute('inert') || false,
    main: document.getElementById('main')?.hasAttribute('inert') || false,
    footer: document.querySelector('.site-footer')?.hasAttribute('inert') || false
  }));
  expect(inertWhenOpen).toEqual({ header: true, main: true, footer: true });

  await page.keyboard.press('Escape');
  await expect(page.locator('#detailModal')).toBeHidden();

  const afterClose = await page.evaluate(() => ({
    header: document.getElementById('siteHeader')?.hasAttribute('inert') || false,
    main: document.getElementById('main')?.hasAttribute('inert') || false,
    footer: document.querySelector('.site-footer')?.hasAttribute('inert') || false,
    restoredToProkerRow: document.activeElement?.classList?.contains('proker-row') || false
  }));
  expect(afterClose).toEqual({ header: false, main: false, footer: false, restoredToProkerRow: true });

  // 2. /404 heading hierarchy
  await page.goto('/halaman-tidak-ada-2027', { waitUntil: 'networkidle' });
  await assertHeadingHierarchy(page, '/404');

  // 3. /admin at 320px and 390px: monogram on light bg, heading hierarchy, zero overflow, >=16px inputs, #draftStatus enum
  for (const vp of [
    { name: 'admin-320', width: 320, height: 640 },
    { name: 'admin-390', width: 390, height: 844 }
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await expect(page.locator('#adminLoginSection')).toBeVisible();
    await assertHeadingHierarchy(page, `/admin login (${vp.name})`);
    await assertMinInputFontSize(page, `/admin login (${vp.name})`);

    const loginLogo = await page.locator('.admin-login-logo').evaluate((img) => ({
      src: img?.getAttribute('src') || '',
      ok: Boolean(img && img.complete && img.naturalWidth > 0)
    }));
    expect(loginLogo.src).toContain('logo-loka-mono-navy.svg');
    expect(loginLogo.ok).toBe(true);

    const loginOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(loginOverflow, `Overflow horizontal di /admin login ${vp.name}`).toBeLessThanOrEqual(0);

    if (vp.width === 390) {
      await page.screenshot({ path: path.join(SHOT_DIR, 'admin-login-mobile-390.png'), fullPage: true });
    }
  }

  // Login to /admin on mobile 390px and verify authenticated workspace overflow, inputs, heading hierarchy & #draftStatus options
  await page.locator('#adminPassphrase').fill('loka-dev-2027');
  await page.locator('#adminLoginSubmit').click();
  await expect(page.locator('#adminAppSection')).toBeVisible();

  await assertHeadingHierarchy(page, '/admin app (390px)');
  await assertMinInputFontSize(page, '/admin app (390px)');

  const draftStatusValues = await page.locator('#draftStatus option').evaluateAll((opts) => opts.map((o) => o.value));
  expect(draftStatusValues).toEqual(['Rencana', 'Ditunda', 'Batal']);

  const appOverflow390 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(appOverflow390, 'Overflow horizontal di /admin app 390px').toBeLessThanOrEqual(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: path.join(SHOT_DIR, 'admin-mobile-390.png'), fullPage: true });

  await page.setViewportSize({ width: 320, height: 640 });
  const appOverflow320 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(appOverflow320, 'Overflow horizontal di /admin app 320px').toBeLessThanOrEqual(0);

  // Logout cleanly via UI button and confirm session invalidated
  await page.locator('#adminLogoutBtn').click();
  await expect(page.locator('#adminLoginSection')).toBeVisible();

  const cspViolations = await page.evaluate(() => window.__cspViolations || []);
  expect(cspViolations).toEqual([]);
  // Ignore only expected 404 console log from /halaman-tidak-ada-2027
  const non404Errors = errors.filter((e) => !e.includes('status of 404'));
  expect(non404Errors).toEqual([]);
});

test('Regresi Cycle 2 API: prototype role keys -> 400, kalender-check invalid jenis/kepastian -> 400, dan Rabu 2027-05-12 -> CATATAN HIMAKOM Day', async ({ request }) => {
  for (const protoRole of ['toString', 'constructor']) {
    const res = await request.post('/api/admin?action=login', {
      data: { name: 'Tester', role: protoRole, passphrase: 'loka-dev-2027' }
    });
    expect(res.status()).toBe(400);
  }
  const protoJsonRes = await request.post('/api/admin?action=login', {
    headers: { 'Content-Type': 'application/json' },
    data: '{"name":"Tester","role":"__proto__","passphrase":"loka-dev-2027"}'
  });
  expect(protoJsonRes.status()).toBe(400);

  const loginRes = await request.post('/api/admin?action=login', {
    data: { name: 'Ketua Cycle 2', role: 'superadmin_bph', passphrase: 'loka-dev-2027' }
  });
  expect(loginRes.status()).toBe(200);
  const { token } = await loginRes.json();
  const headers = { Authorization: `Bearer ${token}` };

  const badKindRes = await request.post('/api/admin?resource=kalender-check', {
    headers,
    data: {
      nama_tampil: 'Jenis Invalid',
      tanggal_mulai: '2027-05-11',
      tanggal_selesai: '2027-05-11',
      jenis_kegiatan: 'Rutin',
      kepastian_tanggal: 'Pasti',
      status: 'Rencana'
    }
  });
  expect(badKindRes.status()).toBe(400);

  const badCertaintyRes = await request.post('/api/admin?resource=kalender-check', {
    headers,
    data: {
      nama_tampil: 'Kepastian Invalid',
      tanggal_mulai: '2027-05-11',
      tanggal_selesai: '2027-05-11',
      jenis_kegiatan: 'Kegiatan Utama',
      kepastian_tanggal: 'Tentatif',
      status: 'Rencana'
    }
  });
  expect(badCertaintyRes.status()).toBe(400);

  const wedRes = await request.post('/api/admin?resource=kalender-check', {
    headers,
    data: {
      nama_tampil: 'Seminar Rabu',
      tanggal_mulai: '2027-05-12',
      tanggal_selesai: '2027-05-12',
      jenis_kegiatan: 'Kegiatan Utama',
      kepastian_tanggal: 'Pasti',
      status: 'Rencana'
    }
  });
  expect(wedRes.status()).toBe(200);
  const wedJson = await wedRes.json();
  expect(wedJson.can_schedule).toBe(true);
  expect(wedJson.verdict).toContain('CATATAN');
  expect(wedJson.findings.some((f) => /HIMAKOM Day/i.test(f.message))).toBe(true);
});

test('Regresi Cycle 2 UI Publik: Salin Kode & Cek Status Tiket >=44px, #jumpOprecBtn fokus, landscape 640x360 drawer, tap target link >=44px, dan :focus-visible kontras di #021446', async ({ page }) => {
  const errors = await attachErrorCollectors(page);
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/', { waitUntil: 'networkidle' });

  // 1. #jumpOprecBtn transfers focus into #kalender (#kalenderTitle)
  await page.locator('#jumpOprecBtn').click();
  await expect(page.locator('#kalenderTitle')).toBeFocused();

  // 2. Interactive links >= 44px height
  for (const selector of ['.brand', '.channel-item a', '.footer-col a', '.footer-bottom a']) {
    await assertMinTapTargets(page, selector, `desktop ${selector}`);
  }

  // 3. :focus-visible outline on #021446 footer surface does NOT use #134192
  await page.locator('.footer-brand .brand').focus();
  await page.keyboard.press('Tab');
  const footerOutlineColor = await page.evaluate(() => {
    const active = document.activeElement;
    return active ? getComputedStyle(active).outlineColor : '';
  });
  expect(footerOutlineColor).not.toBe('rgb(19, 65, 146)');

  // 4. Post-submit #aspFeedback Salin Kode & Cek Status Tiket buttons (>=44px) + quick check flow
  await page.locator('#aspTujuan').selectOption('PSDM');
  await page.locator('#aspPesan').fill(`Uji tombol Salin Kode dan Cek Status Tiket Cycle 2 ${Date.now()}`);
  await page.locator('#aspSubmitBtn').click();

  await expect(page.locator('#aspFeedback')).toBeVisible();
  const copyBtn = page.locator('#aspFeedback button', { hasText: 'Salin Kode' });
  const quickBtn = page.locator('#aspFeedback button', { hasText: 'Cek Status Tiket' });
  await expect(copyBtn).toBeVisible();
  await expect(quickBtn).toBeVisible();
  await assertMinTapTargets(page, '#aspFeedback .btn', 'aspFeedback ticket actions');

  await quickBtn.click();
  await expect(page.locator('#ticketCodeInput')).toHaveValue(/^ASP-27-[0-9A-F]{6}$/);
  await expect(page.locator('#ticketCheckResult')).toBeVisible();
  await expect(page.locator('#ticketCheckResult')).toContainText('PSDM');

  // 5. Mobile landscape 640x360: #siteNav.is-open stays within viewport (bottom <= 360) and sets inert on #main
  await page.setViewportSize({ width: 640, height: 360 });
  await page.locator('#menuToggle').click();
  await expect(page.locator('#siteNav')).toHaveClass(/is-open/);
  const navBox = await page.locator('#siteNav').boundingBox();
  expect(navBox).not.toBeNull();
  expect(navBox.y + navBox.height).toBeLessThanOrEqual(360);
  expect(await page.locator('#main').evaluate((el) => el.hasAttribute('inert'))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.locator('#siteNav')).not.toHaveClass(/is-open/);
  expect(await page.locator('#main').evaluate((el) => el.hasAttribute('inert'))).toBe(false);

  const cspViolations = await page.evaluate(() => window.__cspViolations || []);
  expect(cspViolations).toEqual([]);
  expect(errors).toEqual([]);
});

test('Regresi Cycle 2 /admin: inbox toolbar filter (#inboxStatusFilterBar, #inboxUnitFilter, #inboxSearch) & form-status-err pada DITOLAK', async ({ page }) => {
  const errors = await attachErrorCollectors(page);
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/admin', { waitUntil: 'networkidle' });

  await page.locator('#adminPassphrase').fill('loka-dev-2027');
  await page.locator('#adminLoginSubmit').click();
  await expect(page.locator('#adminAppSection')).toBeVisible();

  await expect(page.locator('#inboxToolbar')).toBeVisible();
  const totalItems = await page.locator('#adminAspirasiList .inbox-item').count();
  expect(totalItems).toBeGreaterThanOrEqual(2);

  // Filter by unit PSDM
  await page.locator('#inboxUnitFilter').selectOption('PSDM');
  const psdmCount = await page.locator('#adminAspirasiList .inbox-item').count();
  expect(psdmCount).toBeGreaterThanOrEqual(1);
  expect(psdmCount).toBeLessThan(totalItems);

  // Filter by status diproses (while unit is all)
  await page.locator('#inboxUnitFilter').selectOption('all');
  await page.locator('#inboxStatusFilterBar [data-inbox-status="diproses"]').click();
  const diprosesItems = page.locator('#adminAspirasiList .inbox-item');
  const diprosesCount = await diprosesItems.count();
  expect(diprosesCount).toBeGreaterThanOrEqual(1);

  // Reset status to all & search by text
  await page.locator('#inboxStatusFilterBar [data-inbox-status="all"]').click();
  await page.locator('#inboxSearch').fill('Salin Kode dan Cek Status Tiket Cycle 2');
  await expect(page.locator('#adminAspirasiList .inbox-item')).toHaveCount(1);

  // Clear search
  await page.locator('#inboxSearch').fill('');
  await expect(page.locator('#adminAspirasiList .inbox-item')).toHaveCount(totalItems);

  // Conflict Checker DITOLAK uses form-status-err
  await page.locator('#draftStart').fill('2027-04-24');
  await page.locator('#draftEnd').fill('2027-04-24');
  await page.locator('#draftKind').selectOption('Kegiatan Utama');
  await page.locator('#draftCertainty').selectOption('Pasti');
  await page.getByRole('button', { name: 'Cek Aturan Bentrok' }).click();
  await expect(page.locator('#conflictCheckResult')).toContainText('DITOLAK');
  await expect(page.locator('#conflictCheckResult')).toHaveClass(/form-status-err/);

  const cspViolations = await page.evaluate(() => window.__cspViolations || []);
  expect(cspViolations).toEqual([]);
  expect(errors).toEqual([]);
});

test('Publik v4: JSON-LD Organization, Organigram Arsitektural (#organisasi), Sorotan OPREC 2027, Transparansi (/api/dokumen & /api/kas), dan shortcut /', async ({ page, request }) => {
  const errors = await attachErrorCollectors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'networkidle' });

  // 1. JSON-LD Organization schema
  const jsonLd = await page.evaluate(() => {
    const raw = document.querySelector('script[type="application/ld+json"]')?.textContent || '';
    return raw ? JSON.parse(raw) : null;
  });
  expect(jsonLd?.['@type']).toBe('Organization');
  expect(jsonLd?.name).toBe('Kabinet Loka Eksplora');
  expect(jsonLd?.alternateName).toBe('HIMAKOM FMIPA ULM');
  expect(jsonLd?.email).toBe('mailto:lokaeksplora@gmail.com');
  expect(jsonLd?.sameAs).toContain('https://instagram.com/lokaeksplora');

  // Strictly 6 navigation links
  const navHrefs = await page.locator('#siteNav .nav-link').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
  expect(navHrefs).toEqual(['#beranda', '#tentang', '#organisasi', '#proker', '#kalender', '#kontak']);

  // 2. Architectural Organigram (#organisasi): DPO -> BPH -> 7 Departemen, zero PII/photos
  const orgCheck = await page.evaluate(() => {
    const dpo = document.querySelector('#orgContainer .org-tier-dpo');
    const bph = document.querySelector('#orgContainer .org-tier-bph');
    const depts = document.querySelector('#orgContainer .org-tier-depts');
    const h4InsideButton = Array.from(document.querySelectorAll('#orgContainer h4')).some((h) => Boolean(h.closest('button')));
    const imgCount = document.querySelectorAll('#organisasi img').length;
    const text = document.getElementById('organisasi')?.textContent || '';
    return {
      orderOk: Boolean(
        dpo &&
        bph &&
        depts &&
        (dpo.compareDocumentPosition(bph) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        (bph.compareDocumentPosition(depts) & Node.DOCUMENT_POSITION_FOLLOWING)
      ),
      h4InsideButton,
      imgCount,
      hasPiiPattern: new RegExp('2511016\\d{6}|chat\\.whatsapp\\.com|rahman' + '\\s*25', 'i').test(text)
    };
  });
  expect(orgCheck).toEqual({
    orderOk: true,
    h4InsideButton: false,
    imgCount: 0,
    hasPiiPattern: false
  });
  await expect(page.locator('#orgContainer .org-tier-dpo')).toContainText('Bukan Lembaga Legislatif');
  await expect(page.locator('#orgContainer .org-tier-bph')).toContainText('ICRC');
  await expect(page.locator('#orgContainer .org-tier-bph')).toContainText('Kalender HIMAKOM');
  await expect(page.locator('#orgContainer .dept-row')).toHaveCount(7);

  // Expand first department node -> aria-expanded & heading hierarchy stay valid
  const firstExpandBtn = page.locator('#orgContainer .dept-row').first().locator('.dept-expand-btn');
  await expect(firstExpandBtn).toHaveAttribute('aria-expanded', 'false');
  await firstExpandBtn.click();
  await expect(firstExpandBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#orgContainer .dept-row').first().locator('.dept-detail-panel')).toBeVisible();
  await assertHeadingHierarchy(page, '/ (expanded organigram)');

  // Filter-to-proker button jumps & filters #proker to HR (6)
  await page.locator('#orgContainer .dept-row').first().locator('.dept-filter-proker-btn').click();
  await expect(page.locator('#prokerList .proker-row')).toHaveCount(6);
  await page.locator('[data-proker-unit="all"]').click();
  await expect(page.locator('#prokerList .proker-row')).toHaveCount(41);

  // 3. OPREC 2027 Spotlight (#oprecSpotlight)
  await expect(page.locator('#oprecSpotlight')).toBeVisible();
  await expect(page.locator('#oprecCountdown .countdown-num.tabular')).toHaveCount(4);
  const cdText = await page.locator('#oprecCountdown').textContent();
  expect(cdText).not.toContain('--');

  const stages = page.locator('#oprecStageTimeline .oprec-stage-btn');
  await expect(stages).toHaveCount(4);
  for (const label of ['Gelombang 1', 'Gelombang 2', 'Wawancara', 'Pengumuman']) {
    await expect(page.locator('#oprecStageTimeline')).toContainText(label);
  }
  await stages.first().click();
  await expect(page.locator('#detailModal')).toBeVisible();
  await expect(page.locator('#modalTitle')).toContainText('Open Recruitment');
  await page.keyboard.press('Escape');
  await expect(page.locator('#detailModal')).toBeHidden();

  await expect(page.locator('#oprecDeptTabs .oprec-dept-tab')).toHaveCount(7);
  await page.locator('#oprecDeptTabs .oprec-dept-tab', { hasText: 'PADI' }).click();
  await expect(page.locator('#oprecDeptTabs .oprec-dept-tab', { hasText: 'PADI' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#oprecDeptCard')).toContainText('PADI');
  await expect(page.locator('#oprecSpotlightAction')).toContainText('@lokaeksplora');

  // 4. Transparansi Publik (#transparansi) + /api/dokumen & /api/kas contracts
  const dokRes = await request.get('/api/dokumen');
  expect(dokRes.status()).toBe(200);
  const dokJson = await dokRes.json();
  expect(dokJson.ok).toBe(true);
  expect(dokJson.total).toBe(0);
  expect(dokJson.documents).toEqual([]);
  expect(typeof dokJson.empty_state_message).toBe('string');
  expect((await request.post('/api/dokumen')).status()).toBe(405);

  const kasRes = await request.get('/api/kas');
  expect(kasRes.status()).toBe(200);
  const kasJson = await kasRes.json();
  expect(kasJson.ok).toBe(true);
  expect(kasJson.total).toBe(0);
  expect(kasJson.summaries).toEqual([]);
  expect(typeof kasJson.empty_state_message).toBe('string');
  expect((await request.post('/api/kas')).status()).toBe(405);

  await expect(page.locator('#transparansi')).toBeVisible();
  await expect(page.locator('#dokumenCountBadge')).toHaveText('0 dokumen');
  await expect(page.locator('#kasCountBadge')).toHaveText('0 periode');
  await expect(page.locator('#dokumenPublicList')).toContainText('Belum ada dokumen resmi');
  await expect(page.locator('#kasPublicList')).toContainText('Belum ada ringkasan kas publik');

  // 5. Keyboard '/' shortcut focuses #prokerSearch, ignores inside input & when modal open
  await page.locator('#jumpOprecBtn').focus();
  await page.keyboard.press('/');
  await expect(page.locator('#prokerSearch')).toBeFocused();
  await page.keyboard.type('Tech');
  await page.keyboard.press('/');
  await expect(page.locator('#prokerSearch')).toHaveValue('Tech/');
  await page.locator('#prokerSearch').fill('');

  await page.locator('#prokerList .proker-row').first().click();
  await expect(page.locator('#detailModal')).toBeVisible();
  await page.keyboard.press('/');
  await expect(page.locator('#detailModal')).toBeVisible();
  await expect(page.locator('#prokerSearch')).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#detailModal')).toBeHidden();

  const cspViolations = await page.evaluate(() => window.__cspViolations || []);
  expect(cspViolations).toEqual([]);
  expect(errors).toEqual([]);
});

test('Publik v4 Kalender Grid Bulanan (#calViewToggle), Mei empty state, Mobile 320px/390px Bottom Sheet, dan visual screenshots', async ({ page }) => {
  const errors = await attachErrorCollectors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/', { waitUntil: 'networkidle' });

  // Default timeline view shows 13 items
  await expect(page.locator('[data-cal-view="timeline"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#calendarList .event-row')).toHaveCount(13);

  // Switch to Grid Bulanan -> renders Sen..Min with custom-colored OPREC Gelombang 1 chip
  await page.locator('[data-cal-view="grid"]').click();
  await expect(page.locator('[data-cal-view="grid"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#calendarGridView')).toBeVisible();
  await expect(page.locator('.cal-weekdays span')).toHaveText(['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']);
  await expect(page.locator('#calGridMonthTitle')).toHaveText('Januari 2027');

  const oprecChipBg = await page
    .locator('#calendarGridCells .cal-chip', { hasText: 'OPREC Gelombang 1' })
    .first()
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(oprecChipBg).toBe('rgb(194, 65, 12)');
  await assertHeadingHierarchy(page, '/ (calendar grid desktop)');

  // Capture calendar grid desktop screenshot in Januari 2027
  await page.locator('#kalender').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-1440-calendar-grid.png'), fullPage: false });

  // Navigate to March 2027 -> verify Opsi marker on OPSI MUKER
  await page.locator('[data-month-key="3"]').click();
  await expect(page.locator('#calGridMonthTitle')).toHaveText('Maret 2027');
  await expect(page.locator('#calendarGridCells')).toContainText('Opsi');

  // Filter Mei 2027 -> grid remains visible with honest empty-month notice
  await page.locator('[data-month-key="5"]').click();
  await expect(page.locator('#calGridMonthTitle')).toHaveText('Mei 2027');
  await expect(page.locator('#calendarGridCells')).toBeVisible();
  await expect(page.locator('#calendarGridEmptyNotice')).toBeVisible();
  await expect(page.locator('#calendarGridEmptyTitle')).toContainText('Mei 2027');

  await page.locator('#calendarGridResetBtn').click();
  await expect(page.locator('#calGridMonthTitle')).toHaveText('Januari 2027');

  // Clicking a chip opens #detailModal
  await page.locator('#calendarGridCells .cal-chip').first().click();
  await expect(page.locator('#detailModal')).toBeVisible();
  await expect(page.locator('#modalKicker')).toContainText('KALENDER 2027');
  await page.keyboard.press('Escape');
  await expect(page.locator('#detailModal')).toBeHidden();

  // Mobile 390x844: OPREC + Organigram screenshot, Grid tap targets & zero dead buttons, Bottom Sheet screenshot
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#orgContainer .dept-row').first().locator('.dept-expand-btn').click();
  await page.locator('#organisasi').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOT_DIR, 'mobile-390-oprec-organigram.png'), fullPage: false });

  await page.locator('#kalender').scrollIntoViewIfNeeded();
  const emptyCellButtons = await page.locator('#calendarGridCells .cal-cell-empty button').count();
  expect(emptyCellButtons).toBe(0);
  await assertMinTapTargets(page, '#calendarGridCells .cal-day-trigger', 'mobile-390 calendar day triggers');
  const overflow390 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow390).toBeLessThanOrEqual(0);

  // Select day 5 Jan 2027 -> #calendarGridDayDetail shows >= 44px .event-row -> click opens Bottom Sheet
  await page.locator('#calendarGridCells .cal-day-trigger', { hasText: /^5$/ }).click();
  await expect(page.locator('#calendarGridDayDetail')).toBeVisible();
  await assertMinTapTargets(page, '#calendarGridDayDetail .event-row', 'mobile-390 grid day detail rows');

  await page.locator('#calendarGridDayDetail .event-row').first().click();
  await expect(page.locator('#detailModal')).toBeVisible();
  await expect(page.locator('#modalSheetHandle')).toBeVisible();
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOT_DIR, 'mobile-390-bottom-sheet.png'), fullPage: false });

  await page.keyboard.press('Escape');
  await expect(page.locator('#detailModal')).toBeHidden();
  const inertRestored = await page.evaluate(() => ({
    header: document.getElementById('siteHeader')?.hasAttribute('inert') || false,
    main: document.getElementById('main')?.hasAttribute('inert') || false,
    footer: document.querySelector('.site-footer')?.hasAttribute('inert') || false
  }));
  expect(inertRestored).toEqual({ header: false, main: false, footer: false });

  // Mobile 320x640: zero horizontal overflow in Grid mode + tap targets >= 44px
  await page.setViewportSize({ width: 320, height: 640 });
  await assertMinTapTargets(page, '#calendarGridCells .cal-day-trigger', 'mobile-320 calendar day triggers');
  await assertMinTapTargets(page, '#calendarGridDayDetail .event-row', 'mobile-320 grid day detail rows');
  const overflow320 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow320).toBeLessThanOrEqual(0);

  const cspViolations = await page.evaluate(() => window.__cspViolations || []);
  expect(cspViolations).toEqual([]);
  expect(errors).toEqual([]);
});

test('Admin v4 CRUD E2E: Kalender CRUD + 409 + cleanup, Proker Workflow, Absensi QR + RBAC isolation, SHEETS_STATUS_V4, dan 320px/390px Mobile-Native', async ({ page }) => {
  const errors = await attachErrorCollectors(page);
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/admin', { waitUntil: 'networkidle' });

  // Login as superadmin_bph
  await page.locator('#adminPassphrase').fill('loka-dev-2027');
  await page.locator('#adminLoginSubmit').click();
  await expect(page.locator('#adminAppSection')).toBeVisible();

  // v3 panels remain immediately visible
  for (const sel of [
    '#adminKpiGrid',
    '#inboxToolbar',
    '#adminAspirasiList',
    '#conflictCheckForm',
    '#adminAuditList',
    '#adminSyncPreviewBtn'
  ]) {
    await expect(page.locator(sel)).toBeVisible();
  }

  // SHEETS_STATUS_V4 metadata visible in #kalenderSheetsSummary & #adminSyncPreviewResult
  await expect(page.locator('#kalenderSheetsSummary')).toContainText('Kalender HIMAKOM 2027');
  await expect(page.locator('#kalenderSheetsSummary')).toContainText('template_2026_empty');
  await expect(page.locator('#kalenderSheetsSummary')).toContainText('partial_23_programs');
  await expect(page.locator('#kalenderSheetsSummary')).toContainText('401 Unauthorized');

  await page.locator('#adminSyncPreviewBtn').click();
  await expect(page.locator('#adminSyncPreviewResult')).toContainText('Status 3 Spreadsheet Terpisah');
  await expect(page.locator('#adminSyncPreviewResult')).toContainText('template_2026_empty');
  await expect(page.locator('#adminSyncPreviewResult')).toContainText('partial_23_programs');

  // --- 1. Kalender 2027 CRUD + 409 conflict + cleanup ---
  await page.locator('#calNamaKegiatan').fill('Workshop Uji E2E v4 2027');
  await page.locator('#calNamaTampil').fill('Workshop E2E v4');
  await page.locator('#calStart').fill('2027-07-05');
  await page.locator('#calEnd').fill('2027-07-05');
  await page.locator('#calKategori').selectOption('Program Kerja');
  await page.locator('#calSaveBtn').click();

  await expect(page.locator('#kalenderCrudFeedback')).toContainText('Workshop E2E v4');
  await expect(page.locator('#kalenderCrudFeedback')).toContainText('berhasil ditambahkan');
  await expect(page.locator('#adminKalenderList')).toContainText('Workshop E2E v4');

  // Assert zero errors before intentional 409 hard conflict check
  expect(errors).toEqual([]);

  // Hard conflict 409 feedback on same date
  await page.locator('#calNamaKegiatan').fill('Agenda Bentrok E2E v4');
  await page.locator('#calNamaTampil').fill('Bentrok E2E v4');
  await page.locator('#calStart').fill('2027-07-05');
  await page.locator('#calEnd').fill('2027-07-05');
  const [conflictRes] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/admin?resource=kalender') && r.request().method() === 'POST'),
    page.locator('#calSaveBtn').click()
  ]);
  expect(conflictRes.status()).toBe(409);
  await expect(page.locator('#kalenderCrudFeedback')).toContainText('Konflik 409');
  await expect(page.locator('#kalenderCrudFeedback')).toHaveClass(/form-status-err/);
  while (errors.length > 0 && errors[errors.length - 1].includes('status of 409')) {
    errors.pop();
  }

  // Delete created event to keep PW_STORE_DIR clean at 13 events
  const createdCard = page.locator('#adminKalenderList .admin-list-card', { hasText: 'Workshop E2E v4' }).first();
  await createdCard.getByRole('button', { name: 'Hapus', exact: true }).click();
  await createdCard.getByRole('button', { name: 'Konfirmasi Hapus', exact: true }).click();
  await expect(page.locator('#adminKalenderList')).not.toContainText('Workshop E2E v4');

  // --- 2. Attendance QR Creation, CSP-safe SVG <img>, Verify & Duplicate Check-In ---
  await page.locator('#absensiTitle').fill('Rapat Pleno E2E QR');
  await page.locator('#absensiCreateBtn').click();
  await expect(page.locator('#absensiCreateFeedback')).toContainText('berhasil dibuat');

  const qrCard = page.locator('#adminAbsensiList .admin-list-card', { hasText: 'Rapat Pleno E2E QR' }).first();
  const qrImg = qrCard.locator('img.absensi-qr-img');
  await expect(qrImg).toBeVisible();
  const qrImgCheck = await qrImg.evaluate((img) => {
    const src = img.getAttribute('src') || '';
    const decoded = src.startsWith('data:image/svg+xml;utf8,')
      ? decodeURIComponent(src.slice('data:image/svg+xml;utf8,'.length))
      : src.startsWith('data:image/svg+xml;base64,')
        ? atob(src.slice('data:image/svg+xml;base64,'.length))
        : '';
    return {
      isDataSvg: src.startsWith('data:image/svg+xml'),
      ok: Boolean(img.complete && img.naturalWidth > 0),
      hasInlineStyleAttr: /\bstyle\s*=/i.test(decoded),
      hasScript: /<script/i.test(decoded)
    };
  });
  expect(qrImgCheck).toEqual({
    isDataSvg: true,
    ok: true,
    hasInlineStyleAttr: false,
    hasScript: false
  });

  await qrCard.getByRole('button', { name: 'Isi ke Verifikator' }).click();
  await expect(page.locator('#absensiQrPayload')).toHaveValue(/^LOKA27-ABS:/);
  await page.locator('#absensiVerifyBtn').click();
  await expect(page.locator('#absensiVerifyFeedback')).toContainText('Kehadiran terverifikasi');

  // Duplicate check-in
  await page.locator('#absensiVerifyBtn').click();
  await expect(page.locator('#absensiVerifyFeedback')).toContainText('Sudah tercatat hadir');

  // --- 3. Proker Approval Workflow: kadep (PADI) -> sekum publish -> archive cleanup ---
  await page.locator('#adminLogoutBtn').click();
  await expect(page.locator('#adminLoginSection')).toBeVisible();
  await page.locator('#adminRole').selectOption('kadep');
  await page.locator('#adminUnit').selectOption('PADI');
  await page.locator('#adminPassphrase').fill('loka-dev-2027');
  await page.locator('#adminLoginSubmit').click();
  await expect(page.locator('#adminAppSection')).toBeVisible();

  await expect(page.locator('#prokerUnit')).toBeDisabled();
  await expect(page.locator('#prokerUnit')).toHaveValue('PADI');
  const kadepPubOptions = await page.locator('#prokerInitialPublishStatus option').evaluateAll((opts) => opts.map((o) => o.value));
  expect(kadepPubOptions).toEqual(['draft', 'pending_review']);

  const prokerName = `Riset E2E PADI ${Date.now()}`;
  await page.locator('#prokerNama').fill(prokerName);
  await page.locator('#prokerDeskripsi').fill('Deskripsi proker riset terapan PADI untuk uji alur persetujuan E2E.');
  await page.locator('#prokerCreateBtn').click();
  await expect(page.locator('#prokerCrudFeedback')).toContainText('draft');

  const kadepProkerCard = page.locator('#adminProkerList .admin-list-card', { hasText: prokerName }).first();
  await expect(kadepProkerCard).toBeVisible();
  await expect(kadepProkerCard.getByRole('button', { name: 'Terbitkan' })).toHaveCount(0);
  await kadepProkerCard.getByRole('button', { name: 'Ajukan Review' }).click();
  await expect(page.locator('#prokerActionFeedback')).toContainText('pending_review');

  // Staff role must NOT see qr_payload or absensi-qr-img
  await page.locator('#adminLogoutBtn').click();
  await page.locator('#adminRole').selectOption('staff');
  await page.locator('#adminPassphrase').fill('loka-dev-2027');
  await page.locator('#adminLoginSubmit').click();
  await expect(page.locator('#adminAppSection')).toBeVisible();
  await expect(page.locator('#adminAbsensiList .absensi-qr-img')).toHaveCount(0);
  await expect(page.locator('#adminAbsensiList .absensi-payload-code')).toHaveCount(0);

  // Sekum publishes pending_review -> published, then archives to keep 41 public proker count clean
  await page.locator('#adminLogoutBtn').click();
  await page.locator('#adminRole').selectOption('sekum');
  await page.locator('#adminPassphrase').fill('loka-dev-2027');
  await page.locator('#adminLoginSubmit').click();
  await expect(page.locator('#adminAppSection')).toBeVisible();

  const sekumProkerCard = page.locator('#adminProkerList .admin-list-card', { hasText: prokerName }).first();
  await sekumProkerCard.getByRole('button', { name: 'Terbitkan' }).click();
  await expect(page.locator('#prokerActionFeedback')).toContainText('published');

  await page.locator('#adminProkerList .admin-list-card', { hasText: prokerName }).first().getByRole('button', { name: 'Arsipkan' }).click();
  await expect(page.locator('#prokerActionFeedback')).toContainText('archived');

  // --- 4. Mobile-Native /admin v4 checks at 390px and 320px ---
  for (const vp of [
    { name: '/admin v4 390px', width: 390, height: 844 },
    { name: '/admin v4 320px', width: 320, height: 640 }
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const overflowInfo = await page.evaluate(() => {
      const cw = document.documentElement.clientWidth;
      const offenders = Array.from(document.querySelectorAll('body *'))
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.right > cw + 0.5;
        })
        .slice(0, 6)
        .map((el) => ({
          tag: el.tagName.toLowerCase(),
          id: el.id || '',
          cls: typeof el.className === 'string' ? el.className.slice(0, 48) : '',
          right: Math.round(el.getBoundingClientRect().right)
        }));
      return { overflow: document.documentElement.scrollWidth - cw, offenders };
    });
    expect(
      overflowInfo.overflow,
      `Overflow horizontal pada ${vp.name}: ${JSON.stringify(overflowInfo.offenders)}`
    ).toBeLessThanOrEqual(0);
    await assertMinInputFontSize(page, vp.name);
    await assertMinTapTargets(page, '#prokerCreateBtn, #absensiVerifyBtn', `${vp.name} buttons`);
  }

  const cspViolations = await page.evaluate(() => window.__cspViolations || []);
  expect(cspViolations).toEqual([]);
  expect(errors).toEqual([]);
});
