import { enrichCalendarEvents, getTodayWita } from '/lib/calendar-logic.mjs';

const MONTHS = [
  { num: 1, short: 'Jan', full: 'Januari' },
  { num: 2, short: 'Feb', full: 'Februari' },
  { num: 3, short: 'Mar', full: 'Maret' },
  { num: 4, short: 'Apr', full: 'April' },
  { num: 5, short: 'Mei', full: 'Mei' },
  { num: 6, short: 'Jun', full: 'Juni' },
  { num: 7, short: 'Jul', full: 'Juli' },
  { num: 8, short: 'Agu', full: 'Agustus' },
  { num: 9, short: 'Sep', full: 'September' },
  { num: 10, short: 'Okt', full: 'Oktober' },
  { num: 11, short: 'Nov', full: 'November' },
  { num: 12, short: 'Des', full: 'Desember' }
];

const state = {
  profil: null,
  organisasi: null,
  prokerRaw: null,
  kalenderRaw: null,
  eventsEnriched: [],
  orgFilter: 'all',
  prokerUnit: 'all',
  prokerQuery: '',
  monthFilter: 'all',
  categoryFilter: 'all',
  modalScope: null, // 'proker' | 'kalender'
  modalItems: [],
  modalIndex: -1,
  lastFocus: null,
  controlsBound: false,
  aspirasiBound: false
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function formatDateRange(startStr, endStr) {
  const formatOne = (iso) => {
    const [, m, d] = iso.split('-').map(Number);
    const mon = MONTHS[m - 1]?.short || '';
    return `${d} ${mon}`;
  };
  if (startStr === endStr) return `${formatOne(startStr)} 2027`;
  return `${formatOne(startStr)} - ${formatOne(endStr)} 2027`;
}

async function fetchJsonWithFallback(apiPath, staticPath) {
  try {
    const res = await fetch(apiPath);
    if (res.ok) return await res.json();
  } catch {}
  const fallback = await fetch(staticPath);
  if (!fallback.ok) throw new Error(`Gagal memuat ${staticPath}`);
  return await fallback.json();
}

function isAlreadyEnrichedCalendar(calData) {
  const first = calData?.events?.[0];
  return Boolean(first && first.warna && typeof first.durasi_hari === 'number' && Array.isArray(first.konflik));
}

function setNodeInert(node, isInert) {
  if (!node) return;
  if ('inert' in node) {
    node.inert = isInert;
  } else if (isInert) {
    node.setAttribute('aria-hidden', 'true');
  } else {
    node.removeAttribute('aria-hidden');
  }
}

function setNavBackgroundInert(isInert) {
  setNodeInert(document.getElementById('main'), isInert);
  setNodeInert(document.querySelector('.site-footer'), isInert);
}

// ============================================================================
// NAVIGATION & SCROLLSPY (Exact DOM order)
// ============================================================================
function initNavigation() {
  const menuBtn = document.getElementById('menuToggle');
  const nav = document.getElementById('siteNav');
  const header = document.getElementById('siteHeader');
  const links = Array.from(nav.querySelectorAll('.nav-link'));
  const mobileMq = window.matchMedia('(max-width: 960px)');

  const setOpen = (open) => {
    const next = Boolean(open);
    menuBtn.setAttribute('aria-expanded', String(next));
    menuBtn.setAttribute('aria-label', next ? 'Tutup menu navigasi' : 'Buka menu navigasi');
    nav.classList.toggle('is-open', next);
    setNavBackgroundInert(next && mobileMq.matches);
  };

  state.closeMobileNav = () => setOpen(false);

  menuBtn.addEventListener('click', () => {
    setOpen(menuBtn.getAttribute('aria-expanded') !== 'true');
  });

  nav.addEventListener('click', (e) => {
    if (e.target.closest('a')) setOpen(false);
  });

  document.addEventListener('click', (e) => {
    if (menuBtn.getAttribute('aria-expanded') === 'true' && !header.contains(e.target)) {
      setOpen(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (menuBtn.getAttribute('aria-expanded') !== 'true') return;
    if (e.key === 'Escape') {
      setOpen(false);
      menuBtn.focus();
      return;
    }
    if (e.key === 'Tab' && mobileMq.matches) {
      const focusables = Array.from(
        header.querySelectorAll('a[href], button:not([disabled])')
      ).filter((node) => node.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  window.matchMedia('(min-width: 961px)').addEventListener('change', (e) => {
    if (e.matches) setOpen(false);
  });

  const sections = links
    .map((a) => document.getElementById(a.getAttribute('href').slice(1)))
    .filter(Boolean);

  if ('IntersectionObserver' in window && sections.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting);
        if (!visible.length) return;
        visible.sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        const activeId = visible[0].target.id;
        links.forEach((a) => {
          const match = a.getAttribute('href') === `#${activeId}`;
          a.classList.toggle('is-active', match);
          if (match) a.setAttribute('aria-current', 'location');
          else a.removeAttribute('aria-current');
        });
      },
      { rootMargin: '-20% 0px -55% 0px', threshold: [0.1, 0.35, 0.6] }
    );
    sections.forEach((sec) => observer.observe(sec));
  }
}

function setBackgroundInert(isInert) {
  const targets = [
    document.querySelector('.status-bar'),
    document.getElementById('siteHeader'),
    document.getElementById('main'),
    document.querySelector('.site-footer')
  ];
  for (const node of targets) {
    setNodeInert(node, isInert);
  }
}

// ============================================================================
// SCOPED DETAIL MODAL (Never crosses between Proker & Kalender!)
// ============================================================================
function initModal() {
  const modal = document.getElementById('detailModal');
  const prevBtn = document.getElementById('modalPrevBtn');
  const nextBtn = document.getElementById('modalNextBtn');

  const closeModal = () => {
    if (modal.hidden) return;
    modal.hidden = true;
    setBackgroundInert(false);
    document.body.style.overflow = '';
    const lastFocus = state.lastFocus;
    state.modalScope = null;
    state.modalItems = [];
    state.modalIndex = -1;
    state.lastFocus = null;
    lastFocus?.focus();
  };

  modal.querySelectorAll('[data-modal-close]').forEach((node) => {
    node.addEventListener('click', closeModal);
  });

  prevBtn.addEventListener('click', () => {
    if (state.modalIndex > 0) {
      state.modalIndex -= 1;
      renderModalContent();
    }
  });

  nextBtn.addEventListener('click', () => {
    if (state.modalIndex < state.modalItems.length - 1) {
      state.modalIndex += 1;
      renderModalContent();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (modal.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = Array.from(
        modal.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')
      ).filter((node) => !node.closest('[hidden]'));
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}

function openScopedModal(scope, items, index) {
  state.closeMobileNav?.();
  state.lastFocus = document.activeElement;
  state.modalScope = scope;
  state.modalItems = items;
  state.modalIndex = index;
  renderModalContent();

  const modal = document.getElementById('detailModal');
  modal.hidden = false;
  setBackgroundInert(true);
  document.body.style.overflow = 'hidden';
  modal.querySelector('.modal-close')?.focus();
}

function renderModalContent() {
  const item = state.modalItems[state.modalIndex];
  if (!item) return;

  const kicker = document.getElementById('modalKicker');
  const title = document.getElementById('modalTitle');
  const meta = document.getElementById('modalMeta');
  const desc = document.getElementById('modalDescription');
  const extra = document.getElementById('modalExtra');
  const prevBtn = document.getElementById('modalPrevBtn');
  const nextBtn = document.getElementById('modalNextBtn');
  const posLabel = document.getElementById('modalPosLabel');

  meta.replaceChildren();
  extra.replaceChildren();
  extra.hidden = true;

  const addMeta = (label, value) => {
    const wrap = document.createElement('div');
    wrap.append(el('dt', '', label), el('dd', '', value));
    meta.appendChild(wrap);
  };

  if (state.modalScope === 'proker') {
    kicker.textContent = `PROGRAM KERJA / ${item.unit}`;
    title.textContent = item.nama;
    addMeta('Unit / Departemen', `${item.unit} (${item.unit_label})`);
    addMeta('Status Jadwal', item.status_jadwal);
    if (item.tanggal_ringkas) {
      addMeta('Keterangan Waktu', item.tanggal_ringkas);
    }
    desc.textContent = item.deskripsi;
  } else if (state.modalScope === 'kalender') {
    kicker.textContent = `KALENDER 2027 / ${item.kategori.toUpperCase()}`;
    title.textContent = item.nama_kegiatan;
    addMeta('Tanggal (WITA)', `${formatDateRange(item.tanggal_mulai, item.tanggal_selesai)} (${item.durasi_hari} hari)`);
    addMeta('Kepastian & Jenis', `${item.kepastian_tanggal} · ${item.jenis_kegiatan}`);
    addMeta('Penanggung Jawab', item.penanggung_jawab || 'Menyusul');
    addMeta('Lokasi & Jam', `${item.lokasi || 'Menyusul'}${item.jam ? ` · ${item.jam}` : ' · Jam menyusul'}`);
    addMeta('Tahap Saat Ini', item.tahap);
    addMeta('Penanda Warna', item.warna?.source === 'custom' ? `Custom (${item.warna.label})` : `Kategori (${item.kategori})`);
    addMeta('Tautan Pendaftaran', item.tautan_pendaftaran || 'Menyusul');
    desc.textContent = item.deskripsi;

    if (item.konflik?.length) {
      extra.hidden = false;
      extra.className = 'notice-strip';
      extra.textContent = item.konflik.map((k) => k.message).join(' | ');
    }
  }

  prevBtn.disabled = state.modalIndex <= 0;
  nextBtn.disabled = state.modalIndex >= state.modalItems.length - 1;
  posLabel.textContent = `${state.modalIndex + 1} / ${state.modalItems.length}`;
}

// ============================================================================
// RENDER ORGANISASI (Jabatan Saja)
// ============================================================================
function renderOrganisasi() {
  const container = document.getElementById('orgContainer');
  const data = state.organisasi;
  if (!container || !data) return;

  document.getElementById('orgPublicNote').textContent = data.catatan_publik;
  container.replaceChildren();

  const showDpo = state.orgFilter === 'all' || state.orgFilter === 'dpo';
  const showBph = state.orgFilter === 'all' || state.orgFilter === 'bph';
  const showDept = state.orgFilter === 'all' || state.orgFilter === 'departemen';

  if (showDpo) {
    const tier = el('section', 'org-tier');
    const head = el('div', 'org-tier-head');
    head.append(el('span', 'unit-code', data.dpo.kode), el('h3', '', data.dpo.nama));
    tier.append(head, el('p', 'muted-text', data.dpo.mandat));
    container.appendChild(tier);
  }

  if (showBph) {
    const tier = el('section', 'org-tier');
    const head = el('div', 'org-tier-head');
    head.append(el('span', 'unit-code', 'BPH'), el('h3', '', 'Badan Pengurus Harian'));

    const leadItems = data.bph.filter((item) => item.kode === 'KETUA' || item.kode === 'WAKIL');
    const supportItems = data.bph.filter((item) => item.kode !== 'KETUA' && item.kode !== 'WAKIL');

    const tiersWrap = el('div', 'bph-tiers');

    const renderBphGroup = (items, label, groupClass) => {
      if (!items.length) return;
      const group = el('div', `bph-tier-group ${groupClass}`);
      group.appendChild(el('p', 'bph-tier-label', label));
      const grid = el('div', 'bph-grid');
      for (const item of items) {
        const box = el('article', 'role-box');
        const boxHead = el('div', 'role-box-head');
        boxHead.append(el('h4', '', item.jabatan), el('span', 'unit-code unit-code-soft', item.kode || 'BPH'));
        box.append(boxHead, el('p', 'muted-text', item.mandat));
        grid.appendChild(box);
      }
      group.appendChild(grid);
      tiersWrap.appendChild(group);
    };

    renderBphGroup(leadItems, 'Pimpinan Eksekutif, ICRC & Kalender HIMAKOM', 'bph-tier-lead');
    renderBphGroup(supportItems, 'Administrasi & Pengelolaan Keuangan', 'bph-tier-support');

    tier.append(head, tiersWrap);
    container.appendChild(tier);
  }

  if (showDept) {
    const tier = el('section', 'org-tier');
    const head = el('div', 'org-tier-head');
    head.append(el('span', 'unit-code unit-code-soft', `${data.departemen.length} UNIT`), el('h3', '', 'Departemen Operasional'));
    const list = el('div', 'dept-list');
    for (const dept of data.departemen) {
      const row = el('article', 'dept-row');
      const left = el('div', 'dept-identity');
      left.append(el('span', 'unit-code', dept.kode), el('h4', '', dept.nama), el('p', 'muted-text', dept.ringkasan));

      const ul = el('ul', 'dept-sublist');
      for (const b of dept.bidang) {
        const li = document.createElement('li');
        li.append(el('strong', '', `${b.nama}: `), document.createTextNode(b.fokus));
        ul.appendChild(li);
      }
      row.append(left, ul);
      list.appendChild(row);
    }
    tier.append(head, list);
    container.appendChild(tier);
  }
}

function initOrgFilters() {
  const btns = document.querySelectorAll('[data-org-filter]');
  btns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.orgFilter = btn.dataset.orgFilter;
      btns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderOrganisasi();
    });
  });
}

// ============================================================================
// RENDER PROGRAM KERJA
// ============================================================================
function getFilteredProker() {
  const all = state.prokerRaw?.programs || [];
  const q = state.prokerQuery.trim().toLowerCase();
  return all.filter((item) => {
    const unitOk = state.prokerUnit === 'all' || item.unit === state.prokerUnit;
    const queryOk =
      !q ||
      item.nama.toLowerCase().includes(q) ||
      item.deskripsi.toLowerCase().includes(q) ||
      item.unit.toLowerCase().includes(q) ||
      item.unit_label.toLowerCase().includes(q);
    return unitOk && queryOk;
  });
}

function renderProker() {
  const listEl = document.getElementById('prokerList');
  const emptyEl = document.getElementById('prokerEmpty');
  const counterEl = document.getElementById('prokerCounter');
  const items = getFilteredProker();

  counterEl.textContent = `${items.length} dari ${state.prokerRaw.programs.length} program`;
  listEl.replaceChildren();

  if (!items.length) {
    listEl.hidden = true;
    emptyEl.hidden = false;
    return;
  }

  listEl.hidden = false;
  emptyEl.hidden = true;

  items.forEach((item, idx) => {
    const btn = el('button', 'proker-row');
    btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'dialog');

    const unitTag = el('span', 'unit-code unit-code-soft', item.unit);
    const main = el('div', 'proker-row-main');
    main.append(el('strong', '', item.nama), el('span', '', item.deskripsi));

    const meta = el('div', 'proker-row-meta');
    const pillClass =
      item.status_jadwal === 'Terjadwal'
        ? 'status-ok'
        : item.status_jadwal === 'Opsi Tanggal'
          ? 'status-warn'
          : item.status_jadwal === 'Sepanjang 2027'
            ? 'status-info'
            : 'status-neutral';
    meta.append(el('span', `status-pill ${pillClass}`, item.status_jadwal));

    btn.append(unitTag, main, meta);
    btn.addEventListener('click', () => openScopedModal('proker', items, idx));
    listEl.appendChild(btn);
  });
}

function updateProkerFilterCounts(programs) {
  const counts = new Map();
  for (const item of programs) {
    counts.set(item.unit, (counts.get(item.unit) || 0) + 1);
  }
  document.querySelectorAll('[data-proker-unit]').forEach((btn) => {
    const unit = btn.dataset.prokerUnit;
    const count = unit === 'all' ? programs.length : (counts.get(unit) || 0);
    btn.textContent = unit === 'all' ? `Semua (${count})` : `${unit} (${count})`;
  });
}

function initProkerControls() {
  const btns = document.querySelectorAll('[data-proker-unit]');
  const search = document.getElementById('prokerSearch');
  const resetBtn = document.getElementById('prokerResetBtn');

  const setUnit = (unit) => {
    state.prokerUnit = unit;
    btns.forEach((b) => {
      const active = b.dataset.prokerUnit === unit;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    renderProker();
  };

  btns.forEach((btn) => btn.addEventListener('click', () => setUnit(btn.dataset.prokerUnit)));
  search.addEventListener('input', (e) => {
    state.prokerQuery = e.target.value;
    renderProker();
  });
  resetBtn.addEventListener('click', () => {
    state.prokerQuery = '';
    search.value = '';
    setUnit('all');
  });
}

// ============================================================================
// RENDER KALENDER 2027 (WITA)
// ============================================================================
function getFilteredEvents() {
  return state.eventsEnriched.filter((ev) => {
    const monthOk =
      state.monthFilter === 'all' ||
      (ev.bulan_mulai <= Number(state.monthFilter) && ev.bulan_selesai >= Number(state.monthFilter));
    const catOk = state.categoryFilter === 'all' || ev.kategori === state.categoryFilter;
    return monthOk && catOk;
  });
}

function renderMonthButtons() {
  const bar = document.getElementById('monthFilterBar');
  bar.replaceChildren();

  const makeBtn = (key, label, count) => {
    const btn = el('button', `month-btn${state.monthFilter === key ? ' is-active' : ''}`);
    btn.type = 'button';
    btn.dataset.monthKey = key;
    btn.setAttribute('aria-pressed', String(state.monthFilter === key));
    btn.append(document.createTextNode(label));
    if (count !== null) {
      btn.append(el('span', 'month-count', `(${count})`));
    }
    btn.addEventListener('click', () => {
      state.monthFilter = key;
      renderMonthButtons();
      renderCalendar();
    });
    return btn;
  };

  bar.appendChild(makeBtn('all', 'Semua', state.eventsEnriched.length));
  for (const m of MONTHS) {
    const count = state.eventsEnriched.filter((ev) => ev.bulan_mulai <= m.num && ev.bulan_selesai >= m.num).length;
    bar.appendChild(makeBtn(String(m.num), m.short, count));
  }
}

function renderCalendar() {
  const listEl = document.getElementById('calendarList');
  const emptyEl = document.getElementById('calendarEmpty');
  const emptyTitle = document.getElementById('calendarEmptyTitle');
  const counterEl = document.getElementById('kalenderCounter');

  const items = getFilteredEvents();
  counterEl.textContent = `${items.length} agenda tampil`;
  listEl.replaceChildren();

  if (!items.length) {
    listEl.hidden = true;
    emptyEl.hidden = false;
    const mName = state.monthFilter === 'all'
      ? 'filter yang dipilih'
      : `bulan ${MONTHS[Number(state.monthFilter) - 1]?.full || ''} 2027`;
    emptyTitle.textContent = `Belum ada agenda publik pada ${mName}.`;
    return;
  }

  listEl.hidden = false;
  emptyEl.hidden = true;

  items.forEach((ev, idx) => {
    const btn = el('button', 'event-row');
    btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.style.borderLeftColor = ev.warna.bg;

    const dateCol = el('div', 'event-date-col');
    dateCol.append(
      el('strong', '', formatDateRange(ev.tanggal_mulai, ev.tanggal_selesai)),
      el('span', '', `${ev.durasi_hari} hari · ${ev.tahap}`)
    );

    const bodyCol = el('div', 'event-body-col');
    const titleLine = el('div', 'event-title-line');
    titleLine.append(el('strong', '', ev.nama_tampil));
    if (ev.status === 'Ditunda') {
      titleLine.append(el('span', 'status-pill status-err', '[DITUNDA]'));
    }
    const loc = ev.lokasi || 'Lokasi menyusul';
    const pj = ev.penanggung_jawab || 'PJ menyusul';
    bodyCol.append(titleLine, el('span', 'event-meta-line', `${ev.kategori} · ${loc} · ${pj}`));

    const badges = el('div', 'event-badges');
    const catPill = el('span', 'status-pill', ev.kategori);
    catPill.style.backgroundColor = ev.warna.bg;
    catPill.style.color = ev.warna.text;
    badges.appendChild(catPill);

    if (ev.kepastian_tanggal === 'Opsi Kemungkinan') {
      badges.appendChild(el('span', 'status-pill status-warn', 'Opsi Tanggal'));
    } else {
      badges.appendChild(el('span', 'status-pill status-ok', 'Pasti'));
    }

    if (ev.jenis_kegiatan === 'Rutin / Sampingan') {
      badges.appendChild(el('span', 'status-pill status-neutral', 'Rutin'));
    }

    if (ev.konflik?.length) {
      const severities = new Set(ev.konflik.map((k) => k.severity));
      if (severities.has('hard')) {
        badges.appendChild(el('span', 'status-pill status-err', 'Bentrok Keras'));
      } else if (severities.has('warning')) {
        badges.appendChild(el('span', 'status-pill status-warn', 'Cek Irisan Jadwal'));
      } else if (severities.has('note')) {
        badges.appendChild(el('span', 'status-pill status-info', 'Utama + Rutin'));
      } else if (severities.has('info')) {
        badges.appendChild(el('span', 'status-pill status-neutral', 'Opsi Beririsan'));
      }
    }

    btn.append(dateCol, bodyCol, badges);
    btn.addEventListener('click', () => openScopedModal('kalender', items, idx));
    listEl.appendChild(btn);
  });
}

function populateCalendarMeta() {
  const catSelect = document.getElementById('categoryFilter');
  catSelect.length = 1;
  const categories = Object.keys(state.kalenderRaw.kategori_warna || {});
  for (const cat of categories) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat;
    catSelect.appendChild(opt);
  }

  const rulesList = document.getElementById('conflictRulesList');
  rulesList.replaceChildren();
  for (const rule of state.kalenderRaw.aturan_bentrok || []) {
    rulesList.appendChild(el('li', '', rule));
  }

  const unschedList = document.getElementById('unscheduledList');
  unschedList.replaceChildren();
  for (const rem of state.kalenderRaw.pengingat_belum_terjadwal || []) {
    unschedList.appendChild(el('li', '', `${rem.nama} (${rem.kategori}): ${rem.catatan}`));
  }
}

function initCalendarControls() {
  const catSelect = document.getElementById('categoryFilter');

  catSelect.addEventListener('change', (e) => {
    state.categoryFilter = e.target.value;
    renderCalendar();
  });

  document.getElementById('calendarResetBtn').addEventListener('click', () => {
    state.monthFilter = 'all';
    state.categoryFilter = 'all';
    catSelect.value = 'all';
    renderMonthButtons();
    renderCalendar();
  });

  document.getElementById('jumpOprecBtn').addEventListener('click', () => {
    state.monthFilter = 'all';
    state.categoryFilter = 'Rekrutmen';
    catSelect.value = 'Rekrutmen';
    renderMonthButtons();
    renderCalendar();
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    document.getElementById('kalender').scrollIntoView({ behavior });
    document.getElementById('kalenderTitle')?.focus({ preventScroll: true });
  });
}

// ============================================================================
// REAL FULL-STACK ASPIRASI FORM (/api/aspirasi)
// ============================================================================
async function initAspirasi() {
  const badge = document.getElementById('aspirasiModeBadge');
  const form = document.getElementById('aspirasiForm');
  const tujuanEl = document.getElementById('aspTujuan');
  const namaEl = document.getElementById('aspNama');
  const pesanEl = document.getElementById('aspPesan');
  const counterEl = document.getElementById('aspCounter');
  const tujuanErr = document.getElementById('aspTujuanError');
  const pesanErr = document.getElementById('aspPesanError');
  const feedback = document.getElementById('aspFeedback');
  const submitBtn = document.getElementById('aspSubmitBtn');

  try {
    const res = await fetch('/api/aspirasi');
    const info = await res.json();
    if (info.storage_mode === 'supabase') {
      badge.className = 'status-pill status-ok';
      badge.textContent = 'Database Aktif';
    } else if (info.storage_mode === 'local_file') {
      badge.className = 'status-pill status-info';
      badge.textContent = 'Mode Lokal Aktif';
    } else {
      badge.className = 'status-pill status-warn';
      badge.textContent = 'Menunggu Database';
    }
  } catch {
    badge.className = 'status-pill status-warn';
    badge.textContent = 'Mode Statis';
  }

  if (state.aspirasiBound) return;
  state.aspirasiBound = true;

  pesanEl.addEventListener('input', () => {
    counterEl.textContent = `${pesanEl.value.length} / 1000`;
    pesanErr.hidden = true;
    pesanEl.removeAttribute('aria-invalid');
  });

  tujuanEl.addEventListener('change', () => {
    tujuanErr.hidden = true;
    tujuanEl.removeAttribute('aria-invalid');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    feedback.hidden = true;
    tujuanErr.hidden = true;
    pesanErr.hidden = true;

    let ok = true;
    if (!tujuanEl.value) {
      tujuanErr.textContent = 'Pilih unit atau departemen tujuan dulu ya.';
      tujuanErr.hidden = false;
      tujuanEl.setAttribute('aria-invalid', 'true');
      ok = false;
    }
    const pesan = pesanEl.value.trim();
    if (pesan.length < 10) {
      pesanErr.textContent = 'Tulis pesan minimal 10 karakter supaya maksud kamu jelas ya.';
      pesanErr.hidden = false;
      pesanEl.setAttribute('aria-invalid', 'true');
      ok = false;
    }
    if (!ok) {
      form.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Mengirim...';

    try {
      const res = await fetch('/api/aspirasi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nama: namaEl.value.trim(),
          tujuan: tujuanEl.value,
          pesan,
          anonim: !namaEl.value.trim()
        })
      });
      const data = await res.json();
      feedback.hidden = false;
      feedback.replaceChildren();
      if (res.ok && data.ok) {
        feedback.className = 'form-status-box form-status-ok';
        feedback.appendChild(el('p', '', data.message));

        if (data.ticket_code) {
          const actions = el('div', 'feedback-ticket-actions');
          const codeEl = el('code', 'ticket-code-badge', data.ticket_code);
          const copyBtn = el('button', 'btn btn-quiet btn-sm', 'Salin Kode');
          copyBtn.type = 'button';
          copyBtn.id = 'copyTicketBtn';

          const quickBtn = el('button', 'btn btn-quiet btn-sm', 'Cek Status Tiket');
          quickBtn.type = 'button';
          quickBtn.id = 'quickCheckTicketBtn';

          const copyStatus = el('span', 'muted-xs', '');
          copyStatus.id = 'copyTicketStatus';
          copyStatus.setAttribute('aria-live', 'polite');

          copyBtn.addEventListener('click', async () => {
            try {
              if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(data.ticket_code);
                copyStatus.textContent = 'Kode tiket berhasil disalin.';
                copyBtn.textContent = 'Tersalin';
                setTimeout(() => {
                  if (copyBtn.isConnected) copyBtn.textContent = 'Salin Kode';
                }, 1800);
              } else {
                copyStatus.textContent = `Salin manual kode ${data.ticket_code} ya.`;
              }
            } catch {
              copyStatus.textContent = `Salin manual kode ${data.ticket_code} ya.`;
            }
          });

          quickBtn.addEventListener('click', async () => {
            const ticketInput = document.getElementById('ticketCodeInput');
            const ticketForm = document.getElementById('ticketCheckForm');
            if (ticketInput) {
              ticketInput.value = data.ticket_code;
            }
            const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
            ticketForm?.scrollIntoView({ behavior, block: 'center' });
            await runTicketCheck(data.ticket_code);
          });

          actions.append(codeEl, copyBtn, quickBtn);
          feedback.append(actions, copyStatus);
        }

        form.reset();
        counterEl.textContent = '0 / 1000';
      } else {
        feedback.className = 'form-status-box form-status-err';
        feedback.textContent = data.error || 'Pengiriman belum berhasil. Kamu bisa coba kirim lewat email lokaeksplora@gmail.com ya.';
      }
    } catch {
      feedback.hidden = false;
      feedback.className = 'form-status-box form-status-err';
      feedback.textContent = 'Server aspirasi lagi belum terhubung. Kamu bisa kirim langsung ke lokaeksplora@gmail.com atau @lokaeksplora.';
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Kirim Aspirasi';
    }
  });
}

async function runTicketCheck(rawTicket) {
  const input = document.getElementById('ticketCodeInput');
  const btn = document.getElementById('ticketCheckBtn');
  const result = document.getElementById('ticketCheckResult');
  if (!input || !btn || !result) return;

  const ticket = String(rawTicket || '').trim().toUpperCase();
  input.value = ticket;
  result.hidden = true;

  if (!ticket) {
    input.setAttribute('aria-invalid', 'true');
    result.hidden = false;
    result.className = 'form-status-box form-status-err';
    result.textContent = 'Masukkan kode tiket aspirasi dulu ya (contoh: ASP-27-1A2B3C).';
    input.focus();
    return;
  }

  if (!/^ASP-27-[0-9A-F]{6}$/.test(ticket)) {
    input.setAttribute('aria-invalid', 'true');
    result.hidden = false;
    result.className = 'form-status-box form-status-err';
    result.textContent = 'Format kode tiket belum sesuai. Contoh yang benar: ASP-27-1A2B3C.';
    input.focus();
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Memeriksa...';

  try {
    const res = await fetch(`/api/aspirasi?ticket=${encodeURIComponent(ticket)}`);
    const data = await res.json().catch(() => ({ ok: false, error: 'Respons server belum valid.' }));
    result.hidden = false;

    if (res.ok && data.ok) {
      const updatedLabel = data.updated_at
        ? `${new Date(data.updated_at).toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })} WITA`
        : 'Baru saja';
      result.className = 'form-status-box form-status-ok';
      result.textContent = `Tiket ${data.ticket_code} (Tujuan ${data.target_unit}): status saat ini "${data.status}". Diperbarui ${updatedLabel}.`;
    } else {
      result.className = 'form-status-box form-status-err';
      if (res.status === 503) {
        result.textContent = data.error || 'Layanan cek tiket lagi menunggu database aktif. Kalau butuh kabar cepat, DM @lokaeksplora ya.';
      } else if (res.status === 404) {
        result.textContent = data.error || 'Kode tiket tidak ditemukan di penyimpanan aktif. Cek lagi huruf dan angkanya ya.';
      } else {
        result.textContent = data.error || 'Belum bisa memeriksa status tiket saat ini.';
      }
    }
  } catch {
    result.hidden = false;
    result.className = 'form-status-box form-status-err';
    result.textContent = 'Gagal terhubung ke server cek tiket. Coba sebentar lagi atau hubungi @lokaeksplora.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Cek Status';
  }
}

function initTicketCheck() {
  const form = document.getElementById('ticketCheckForm');
  const input = document.getElementById('ticketCodeInput');
  if (!form || !input) return;

  input.addEventListener('input', () => {
    input.removeAttribute('aria-invalid');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    await runTicketCheck(input.value);
  });
}

// ============================================================================
// BOOTSTRAP & ERROR RECOVERY
// ============================================================================
function showDataLoadError() {
  const banner = document.getElementById('dataErrorBanner');
  if (banner) banner.hidden = false;

  const orgEl = document.getElementById('orgContainer');
  if (orgEl && orgEl.querySelector('.loading-inline')) {
    orgEl.replaceChildren(el('p', 'empty-inline', 'Struktur organisasi belum dapat dimuat saat ini.'));
  }

  const prokerEl = document.getElementById('prokerList');
  if (prokerEl && prokerEl.querySelector('.loading-inline')) {
    prokerEl.replaceChildren(el('p', 'empty-inline', 'Daftar program kerja belum dapat dimuat saat ini.'));
  }

  const calEl = document.getElementById('calendarList');
  if (calEl && calEl.querySelector('.loading-inline')) {
    calEl.replaceChildren(el('p', 'empty-inline', 'Agenda kalender belum dapat dimuat saat ini.'));
  }

  const prokerCounter = document.getElementById('prokerCounter');
  if (prokerCounter && prokerCounter.textContent.includes('Memuat')) {
    prokerCounter.textContent = 'Gagal memuat';
  }
  const calCounter = document.getElementById('kalenderCounter');
  if (calCounter && calCounter.textContent.includes('Memuat')) {
    calCounter.textContent = 'Gagal memuat';
  }
}

function hydrateProfil(profil) {
  if (!profil) return;

  const statusText = document.getElementById('statusBannerText');
  if (statusText && (profil.banner_status_ringkas || profil.banner_status)) {
    statusText.textContent = profil.banner_status_ringkas || profil.banner_status;
  }

  const visiEl = document.getElementById('visiText');
  if (visiEl && profil.visi) {
    visiEl.textContent = profil.visi;
  }

  const misiList = document.getElementById('misiList');
  if (misiList && Array.isArray(profil.misi) && profil.misi.length) {
    misiList.replaceChildren();
    profil.misi.forEach((teks, idx) => {
      const li = document.createElement('li');
      const num = el('span', 'misi-num', String(idx + 1).padStart(2, '0'));
      const body = el('span', '', teks);
      li.append(num, body);
      misiList.appendChild(li);
    });
  }

  const landasanRows = document.getElementById('landasanRows');
  if (landasanRows && Array.isArray(profil.landasan_gerak) && profil.landasan_gerak.length) {
    landasanRows.replaceChildren();
    for (const item of profil.landasan_gerak) {
      const row = el('div', 'landasan-row');
      const head = el('div', 'landasan-row-head');
      head.append(
        el('strong', '', item.istilah),
        el('span', 'landasan-tag', item.padanan)
      );
      row.append(head, el('p', 'muted-text', item.makna));
      landasanRows.appendChild(row);
    }
  }

  const oprecEl = document.getElementById('oprecLinkStatus');
  if (oprecEl && profil.kontak_resmi) {
    const rawUrl = profil.kontak_resmi.tautan_oprec;
    let safeHttpsUrl = null;
    if (typeof rawUrl === 'string' && rawUrl.trim()) {
      try {
        const parsed = new URL(rawUrl.trim());
        if (parsed.protocol === 'https:') safeHttpsUrl = parsed.href;
      } catch {}
    }

    oprecEl.replaceChildren();
    if (safeHttpsUrl) {
      const link = el('a', '', 'Buka formulir pendaftaran resmi OPREC 2027 (buka di tab baru)');
      link.href = safeHttpsUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      oprecEl.appendChild(link);
    } else if (profil.kontak_resmi.catatan_oprec) {
      oprecEl.textContent = profil.kontak_resmi.catatan_oprec;
    }
  }
}

async function loadPublicData() {
  const banner = document.getElementById('dataErrorBanner');
  if (banner) banner.hidden = true;

  const todayWita = getTodayWita();
  const witaLabel = document.getElementById('witaClockLabel');
  if (witaLabel) witaLabel.textContent = `WITA (Asia/Makassar) · ${todayWita}`;

  const [profil, organisasi, prokerRaw, kalenderRaw] = await Promise.all([
    fetchJsonWithFallback('/data/profil-kabinet.json', '/data/profil-kabinet.json'),
    fetchJsonWithFallback('/api/organisasi', '/data/organisasi-2027.json'),
    fetchJsonWithFallback('/api/proker', '/data/proker-2027.json'),
    fetchJsonWithFallback('/api/kalender', '/data/kalender-2027.json')
  ]);

  state.profil = profil;
  state.organisasi = organisasi;
  state.prokerRaw = prokerRaw;
  state.kalenderRaw = kalenderRaw;
  state.eventsEnriched = isAlreadyEnrichedCalendar(kalenderRaw)
    ? kalenderRaw.events
    : enrichCalendarEvents(kalenderRaw, todayWita);

  hydrateProfil(profil);

  // Sync dynamic counts directly from verified data
  document.getElementById('factDeptCount').textContent = String(organisasi.departemen.length);
  document.getElementById('factAgendaCount').textContent = String(state.eventsEnriched.length);
  document.getElementById('factProkerCount').textContent = String(prokerRaw.programs.length);

  const rawSyncNote = prokerRaw.catatan_sinkronisasi || '';
  document.getElementById('prokerSyncNote').textContent =
    !/Drive|spreadsheet/i.test(rawSyncNote) && rawSyncNote
      ? rawSyncNote
      : `${prokerRaw.programs.length} program kerja terdata dari dokumen resmi kabinet. Penyelarasan jadwal tiap departemen diperbarui bertahap setelah MUKER 2027.`;

  // Glossary & Archive
  const glossaryList = document.getElementById('glossaryList');
  glossaryList.replaceChildren();
  for (const g of profil.glosarium || []) {
    const li = document.createElement('li');
    li.append(el('strong', '', `${g.singkatan}: `), document.createTextNode(g.kepanjangan));
    glossaryList.appendChild(li);
  }

  const archiveGrid = document.getElementById('archiveGrid');
  archiveGrid.replaceChildren();
  for (const a of profil.arsip_kabinet || []) {
    const card = el('article', 'panel stack-xs');
    const head = el('div', 'landasan-row-head');
    head.append(el('strong', '', `${a.nama} (${a.periode})`), el('span', `status-pill ${a.periode === '2027' ? 'status-info' : 'status-neutral'}`, a.status));
    card.append(head, el('p', 'muted-text', a.catatan));
    archiveGrid.appendChild(card);
  }

  renderOrganisasi();
  updateProkerFilterCounts(prokerRaw.programs);
  renderProker();
  populateCalendarMeta();
  renderMonthButtons();
  renderCalendar();

  await initAspirasi();
}

async function boot() {
  if (!state.controlsBound) {
    state.controlsBound = true;
    initNavigation();
    initModal();
    initOrgFilters();
    initProkerControls();
    initCalendarControls();
    initTicketCheck();
    document.getElementById('dataRetryBtn')?.addEventListener('click', () => {
      loadPublicData().catch((err) => {
        console.error('[LokaEksplora] gagal memuat ulang:', err);
        showDataLoadError();
      });
    });
  }

  await loadPublicData();
}

boot().catch((err) => {
  console.error('[LokaEksplora] gagal inisialisasi:', err);
  showDataLoadError();
});
