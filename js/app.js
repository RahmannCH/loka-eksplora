import { enrichCalendarEvents, getTodayWita } from '/lib/calendar-logic.mjs';
import { animateSpring, prefersReducedMotion, project, rubberband } from '/js/spring.mjs';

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

const OPREC_TARGET_MS = Date.parse('2027-01-05T00:00:00+08:00');
const OPREC_STAGES = [
  { id: 'oprec-gel-1', title: 'Gelombang 1', dates: '5-15 Jan 2027' },
  { id: 'oprec-gel-2', title: 'Gelombang 2', dates: '16-29 Jan 2027' },
  { id: 'oprec-wawancara-1', title: 'Wawancara', dates: '30 Jan-1 Feb 2027' },
  { id: 'oprec-pengumuman', title: 'Pengumuman', dates: '5 Feb 2027' }
];

const IDR_FORMAT = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0
});

const state = {
  profil: null,
  organisasi: null,
  prokerRaw: null,
  kalenderRaw: null,
  eventsEnriched: [],
  orgFilter: 'all',
  expandedDepts: new Set(),
  prokerUnit: 'all',
  prokerQuery: '',
  monthFilter: 'all',
  categoryFilter: 'all',
  calView: 'timeline', // 'timeline' | 'grid'
  gridMonth: 1,
  selectedGridDate: null,
  oprecDeptCode: 'HR',
  oprecTimerId: null,
  modalScope: null, // 'proker' | 'kalender'
  modalItems: [],
  modalIndex: -1,
  lastFocus: null,
  segSpring: null,
  segIndicatorX: 0,
  sheetSpring: null,
  sheetOffset: 0,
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

function formatFullDateId(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const mon = MONTHS[m - 1]?.full || '';
  return `${d} ${mon} ${y}`;
}

function safeHttpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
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
// KEYBOARD SHORTCUT ('/' -> Focus #prokerSearch)
// ============================================================================
function initShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const modal = document.getElementById('detailModal');
    if (modal && !modal.hidden) return;

    const target = e.target;
    if (
      target instanceof HTMLElement &&
      (target.closest('input, textarea, select, [contenteditable]') || target.isContentEditable)
    ) {
      return;
    }

    const search = document.getElementById('prokerSearch');
    if (!search) return;
    e.preventDefault();
    const rect = search.getBoundingClientRect();
    const outOfView = rect.top < 72 || rect.bottom > window.innerHeight - 24;
    if (outOfView) {
      const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
      search.scrollIntoView({ behavior, block: 'center' });
    }
    search.focus({ preventScroll: true });
    search.select?.();
  });
}

// ============================================================================
// SCOPED DETAIL MODAL & INTERRUPTIBLE MOBILE BOTTOM SHEET
// ============================================================================
function applySheetTransform(offsetY, dialogHeight) {
  const dialog = document.getElementById('modalDialog');
  const backdrop = document.getElementById('modalBackdrop');
  if (!dialog) return;

  state.sheetOffset = offsetY;
  dialog.style.transform = offsetY === 0 ? '' : `translateY(${offsetY.toFixed(2)}px)`;
  if (backdrop) {
    if (offsetY <= 0) {
      backdrop.style.opacity = '';
    } else {
      const h = Math.max(240, dialogHeight || dialog.getBoundingClientRect().height || 360);
      const ratio = Math.max(0, Math.min(1, 1 - offsetY / h));
      backdrop.style.opacity = ratio.toFixed(3);
    }
  }
}

function resetSheetStyles() {
  state.sheetSpring?.cancel();
  state.sheetSpring = null;
  state.sheetOffset = 0;
  const dialog = document.getElementById('modalDialog');
  const backdrop = document.getElementById('modalBackdrop');
  if (dialog) dialog.style.transform = '';
  if (backdrop) backdrop.style.opacity = '';
}

function closeModal() {
  const modal = document.getElementById('detailModal');
  if (!modal || modal.hidden) return;
  resetSheetStyles();
  modal.hidden = true;
  setBackgroundInert(false);
  document.body.style.overflow = '';
  const lastFocus = state.lastFocus;
  state.modalScope = null;
  state.modalItems = [];
  state.modalIndex = -1;
  state.lastFocus = null;
  lastFocus?.focus();
}

function initModal() {
  const modal = document.getElementById('detailModal');
  const dialog = document.getElementById('modalDialog');
  const handle = document.getElementById('modalSheetHandle');
  const prevBtn = document.getElementById('modalPrevBtn');
  const nextBtn = document.getElementById('modalNextBtn');
  const sheetMq = window.matchMedia('(max-width: 640px)');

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

  // Interruptible Pointer Events drag-to-dismiss for mobile bottom sheet (<= 640px)
  if (dialog) {
    let activePointerId = null;
    let startY = 0;
    let startOffset = 0;
    let dialogHeight = 360;
    let samples = [];

    const onPointerDown = (e) => {
      if (!sheetMq.matches || modal.hidden) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest('button, a, input, select, textarea')) return;

      const onHandle = handle && e.target instanceof Node && handle.contains(e.target);
      const onHeadTop = e.target instanceof Element && e.target.closest('.modal-head') && dialog.scrollTop <= 0;
      if (!onHandle && !onHeadTop) return;

      state.sheetSpring?.cancel();
      state.sheetSpring = null;
      activePointerId = e.pointerId;
      startY = e.clientY;
      startOffset = state.sheetOffset;
      dialogHeight = Math.max(240, dialog.getBoundingClientRect().height || 360);
      samples = [{ y: e.clientY, t: performance.now() }];
      try {
        dialog.setPointerCapture(e.pointerId);
      } catch {}
    };

    const onPointerMove = (e) => {
      if (activePointerId === null || e.pointerId !== activePointerId) return;
      const deltaY = e.clientY - startY;
      const rawOffset = startOffset + deltaY;
      const nextOffset = rawOffset < 0 ? rubberband(rawOffset, 180, 0.55) : rawOffset;
      applySheetTransform(nextOffset, dialogHeight);

      const now = performance.now();
      samples.push({ y: e.clientY, t: now });
      while (samples.length > 2 && now - samples[0].t > 120) {
        samples.shift();
      }
    };

    const finishDrag = (e) => {
      if (activePointerId === null || e.pointerId !== activePointerId) return;
      activePointerId = null;
      try {
        if (dialog.hasPointerCapture?.(e.pointerId)) {
          dialog.releasePointerCapture(e.pointerId);
        }
      } catch {}

      let velocity = 0;
      if (samples.length >= 2) {
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dt = (last.t - first.t) / 1000;
        if (dt > 0.005) {
          velocity = (last.y - first.y) / dt;
        }
      }

      const projected = state.sheetOffset + project(velocity, 0.99);
      const dismissThreshold = Math.min(160, dialogHeight * 0.34);
      const shouldDismiss =
        projected > dismissThreshold || (state.sheetOffset > 96 && velocity >= -20);

      if (shouldDismiss) {
        if (prefersReducedMotion()) {
          closeModal();
          return;
        }
        state.sheetSpring = animateSpring({
          from: state.sheetOffset,
          to: dialogHeight + 24,
          velocity: Math.max(velocity, 180),
          damping: 0.95,
          response: 0.25,
          onUpdate: (val) => applySheetTransform(val, dialogHeight),
          onComplete: () => {
            if (!modal.hidden) closeModal();
          }
        });
      } else {
        state.sheetSpring = animateSpring({
          from: state.sheetOffset,
          to: 0,
          velocity,
          damping: 0.82,
          response: 0.32,
          onUpdate: (val) => applySheetTransform(val, dialogHeight),
          onComplete: () => {
            applySheetTransform(0, dialogHeight);
          }
        });
      }
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointermove', onPointerMove);
    dialog.addEventListener('pointerup', finishDrag);
    dialog.addEventListener('pointercancel', finishDrag);
  }
}

function openScopedModal(scope, items, index) {
  state.closeMobileNav?.();
  state.lastFocus = document.activeElement;
  state.modalScope = scope;
  state.modalItems = items;
  state.modalIndex = index;
  renderModalContent();

  const modal = document.getElementById('detailModal');
  const dialog = document.getElementById('modalDialog');
  resetSheetStyles();
  modal.hidden = false;
  setBackgroundInert(true);
  document.body.style.overflow = 'hidden';

  if (window.matchMedia('(max-width: 640px)').matches && !prefersReducedMotion() && dialog) {
    const startH = Math.min(460, Math.max(260, dialog.getBoundingClientRect().height || 360));
    state.sheetSpring = animateSpring({
      from: startH,
      to: 0,
      velocity: 0,
      damping: 0.86,
      response: 0.34,
      onUpdate: (val) => applySheetTransform(val, startH),
      onComplete: () => applySheetTransform(0, startH)
    });
  }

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
// RENDER ORGANISASI (Architectural Interactive Organigram, Jabatan Saja)
// ============================================================================
function jumpToProkerUnit(unitCode) {
  state.prokerUnit = unitCode;
  document.querySelectorAll('[data-proker-unit]').forEach((b) => {
    const active = b.dataset.prokerUnit === unitCode;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  renderProker();
  const prokerSec = document.getElementById('proker');
  if (prokerSec) {
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    prokerSec.scrollIntoView({ behavior });
  }
  document.getElementById('prokerSearch')?.focus({ preventScroll: true });
}

function getDeptProgramCounts() {
  const counts = new Map();
  for (const p of state.prokerRaw?.programs || []) {
    counts.set(p.unit, (counts.get(p.unit) || 0) + 1);
  }
  return counts;
}

function renderOrganisasi() {
  const container = document.getElementById('orgContainer');
  const data = state.organisasi;
  if (!container || !data) return;

  document.getElementById('orgPublicNote').textContent = data.catatan_publik;
  container.replaceChildren();
  container.classList.toggle('org-stack-arch', state.orgFilter === 'all');

  const showDpo = state.orgFilter === 'all' || state.orgFilter === 'dpo';
  const showBph = state.orgFilter === 'all' || state.orgFilter === 'bph';
  const showDept = state.orgFilter === 'all' || state.orgFilter === 'departemen';
  const progCounts = getDeptProgramCounts();

  if (showDpo) {
    const tier = el('section', 'org-tier org-tier-dpo');
    const head = el('div', 'org-tier-head');
    head.append(
      el('span', 'unit-code', data.dpo.kode),
      el('h3', '', data.dpo.nama),
      el('span', 'status-pill status-info', 'Bukan Lembaga Legislatif')
    );
    tier.append(head, el('p', 'muted-text', data.dpo.mandat));
    container.appendChild(tier);
  }

  if (showBph) {
    const tier = el('section', 'org-tier org-tier-bph');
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

        if (item.kode === 'WAKIL') {
          const subBadges = el('div', 'role-sub-badges');
          subBadges.append(
            el('span', 'status-pill status-info', 'ICRC'),
            el('span', 'status-pill status-info', 'Kalender HIMAKOM')
          );
          box.appendChild(subBadges);
        }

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
    const tier = el('section', 'org-tier org-tier-depts');
    const head = el('div', 'org-tier-head');
    head.append(el('span', 'unit-code unit-code-soft', `${data.departemen.length} UNIT`), el('h3', '', 'Departemen Operasional'));
    const list = el('div', 'dept-arch-grid');

    for (const dept of data.departemen) {
      const count = progCounts.get(dept.kode) || 0;
      const isExpanded = state.expandedDepts.has(dept.kode);
      const panelId = `dept-panel-${dept.kode}`;

      const card = el('article', `dept-row${isExpanded ? ' is-expanded' : ''}`);
      card.dataset.deptCode = dept.kode;

      const headBar = el('div', 'dept-head-bar');
      const titleGroup = el('div', 'dept-title-group');
      // Keep <h4> strictly outside <button> for valid HTML5 and sequential heading hierarchy
      titleGroup.append(
        el('span', 'unit-code', dept.kode),
        el('h4', '', dept.nama),
        el('span', 'status-pill status-neutral tabular', `${count} Proker`)
      );

      const expandBtn = el('button', 'btn btn-quiet btn-sm dept-expand-btn', isExpanded ? 'Tutup Bidang' : 'Lihat Bidang');
      expandBtn.type = 'button';
      expandBtn.setAttribute('aria-expanded', String(isExpanded));
      expandBtn.setAttribute('aria-controls', panelId);

      headBar.append(titleGroup, expandBtn);

      const summary = el('p', 'muted-text dept-summary', dept.ringkasan);

      const detailPanel = el('div', 'dept-detail-panel');
      detailPanel.id = panelId;
      detailPanel.hidden = !isExpanded;

      const ul = el('ul', 'dept-sublist');
      for (const b of dept.bidang) {
        const li = document.createElement('li');
        li.append(el('strong', '', `${b.nama}: `), document.createTextNode(b.fokus));
        ul.appendChild(li);
      }

      const actions = el('div', 'dept-panel-actions');
      const filterBtn = el('button', 'btn btn-quiet btn-sm dept-filter-proker-btn', `Lihat ${count} Proker ${dept.kode}`);
      filterBtn.type = 'button';
      filterBtn.addEventListener('click', () => jumpToProkerUnit(dept.kode));
      actions.appendChild(filterBtn);

      detailPanel.append(ul, actions);

      expandBtn.addEventListener('click', () => {
        const nextOpen = !state.expandedDepts.has(dept.kode);
        if (nextOpen) {
          state.expandedDepts.add(dept.kode);
        } else {
          state.expandedDepts.delete(dept.kode);
        }
        expandBtn.setAttribute('aria-expanded', String(nextOpen));
        expandBtn.textContent = nextOpen ? 'Tutup Bidang' : 'Lihat Bidang';
        detailPanel.hidden = !nextOpen;
        card.classList.toggle('is-expanded', nextOpen);
      });

      card.append(headBar, summary, detailPanel);
      list.appendChild(card);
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
// OPREC 2027 SPOTLIGHT (WITA Countdown, 4-Stage Timeline, 7-Dept Explorer)
// ============================================================================
function updateOprecCountdown() {
  const daysEl = document.getElementById('oprecCdDays');
  const hoursEl = document.getElementById('oprecCdHours');
  const minsEl = document.getElementById('oprecCdMinutes');
  const secsEl = document.getElementById('oprecCdSeconds');
  const phaseEl = document.getElementById('oprecPhaseNote');
  if (!daysEl || !hoursEl || !minsEl || !secsEl || !phaseEl) return;

  const diffMs = OPREC_TARGET_MS - Date.now();
  if (diffMs > 0) {
    const totalSec = Math.floor(diffMs / 1000);
    const days = Math.floor(totalSec / 86400);
    const hours = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    daysEl.textContent = String(days).padStart(2, '0');
    hoursEl.textContent = String(hours).padStart(2, '0');
    minsEl.textContent = String(mins).padStart(2, '0');
    secsEl.textContent = String(secs).padStart(2, '0');
    phaseEl.textContent = 'Hitung mundur menuju pembukaan Gelombang 1 pada 5 Januari 2027 (00:00 WITA).';
    return;
  }

  daysEl.textContent = '00';
  hoursEl.textContent = '00';
  minsEl.textContent = '00';
  secsEl.textContent = '00';

  const todayWita = getTodayWita();
  if (todayWita <= '2027-01-15') {
    phaseEl.textContent = 'Pendaftaran OPREC Gelombang 1 sedang berlangsung (5-15 Januari 2027 WITA).';
  } else if (todayWita <= '2027-01-29') {
    phaseEl.textContent = 'Pendaftaran OPREC Gelombang 2 sedang berlangsung (16-29 Januari 2027 WITA).';
  } else if (todayWita <= '2027-02-01') {
    phaseEl.textContent = 'Tahap Wawancara OPREC sedang berlangsung (30 Januari-1 Februari 2027 WITA).';
  } else if (todayWita <= '2027-02-05') {
    phaseEl.textContent = 'Tahap akhir menuju Pengumuman Kelulusan OPREC (5 Februari 2027 WITA).';
  } else {
    phaseEl.textContent = 'Rangkaian OPREC 2027 telah selesai dilaksanakan sesuai Kalender HIMAKOM 2027.';
  }
}

function renderOprecStages() {
  const container = document.getElementById('oprecStageTimeline');
  if (!container) return;
  container.replaceChildren();

  const rekrutmenEvents = state.eventsEnriched.filter((ev) => ev.kategori === 'Rekrutmen');

  OPREC_STAGES.forEach((stage, idx) => {
    const matched = rekrutmenEvents.find((ev) => ev.id === stage.id);
    const btn = el('button', 'oprec-stage-btn');
    btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'dialog');

    const badge = el('span', 'oprec-stage-num tabular', `0${idx + 1}`);
    const body = el('span', 'oprec-stage-copy');
    body.append(
      el('strong', '', stage.title),
      el('span', 'muted-xs tabular', stage.dates)
    );
    btn.append(badge, body);

    if (matched) {
      btn.style.borderLeftColor = matched.warna.bg;
    }

    btn.addEventListener('click', () => {
      if (!rekrutmenEvents.length) return;
      const targetIndex = Math.max(0, rekrutmenEvents.findIndex((ev) => ev.id === stage.id));
      openScopedModal('kalender', rekrutmenEvents, targetIndex);
    });

    container.appendChild(btn);
  });
}

function renderOprecDeptExplorer() {
  const tabsEl = document.getElementById('oprecDeptTabs');
  const cardEl = document.getElementById('oprecDeptCard');
  const depts = state.organisasi?.departemen || [];
  if (!tabsEl || !cardEl || !depts.length) return;

  if (!depts.some((d) => d.kode === state.oprecDeptCode)) {
    state.oprecDeptCode = depts[0].kode;
  }

  tabsEl.replaceChildren();
  for (const dept of depts) {
    const active = dept.kode === state.oprecDeptCode;
    const btn = el('button', `filter-btn oprec-dept-tab${active ? ' is-active' : ''}`, dept.kode);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(active));
    btn.addEventListener('click', () => {
      state.oprecDeptCode = dept.kode;
      renderOprecDeptExplorer();
    });
    tabsEl.appendChild(btn);
  }

  const activeDept = depts.find((d) => d.kode === state.oprecDeptCode) || depts[0];
  const deptPrograms = (state.prokerRaw?.programs || []).filter((p) => p.unit === activeDept.kode);

  cardEl.replaceChildren();
  const cardHead = el('div', 'oprec-dept-card-head');
  cardHead.append(
    el('strong', '', `${activeDept.kode} - ${activeDept.nama}`),
    el('span', 'status-pill status-info tabular', `${deptPrograms.length} Program`)
  );
  cardEl.append(cardHead, el('p', 'muted-text', activeDept.ringkasan));

  if (deptPrograms.length) {
    const ul = el('ul', 'oprec-dept-proker-list');
    for (const p of deptPrograms.slice(0, 4)) {
      ul.appendChild(el('li', '', p.nama));
    }
    cardEl.appendChild(ul);
  }

  const cta = el('button', 'btn btn-quiet btn-sm', `Jelajahi semua proker ${activeDept.kode}`);
  cta.type = 'button';
  cta.addEventListener('click', () => jumpToProkerUnit(activeDept.kode));
  cardEl.appendChild(cta);
}

function hydrateOprecAction() {
  const statusEl = document.getElementById('oprecSpotlightLinkStatus');
  const wrapEl = document.getElementById('oprecSpotlightAction');
  if (!statusEl || !wrapEl) return;

  const url = safeHttpsUrl(state.profil?.kontak_resmi?.tautan_oprec);
  wrapEl.replaceChildren();
  if (url) {
    const p = el('p', 'muted-text', 'Formulir pendaftaran resmi OPREC Pengurus 2027 sudah aktif.');
    const link = el('a', 'btn btn-primary btn-sm', 'Buka Formulir OPREC 2027 (Tab Baru)');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    wrapEl.append(p, link);
  } else {
    const msg =
      state.profil?.kontak_resmi?.catatan_oprec ||
      'Tautan formulir pendaftaran OPREC 2027 belum ditautkan. Pantau info pembukaan lewat @lokaeksplora.';
    const p = el('p', 'muted-text', msg);
    const infoLink = el('a', 'btn btn-quiet btn-sm', 'Pantau @lokaeksplora (Tab Baru)');
    infoLink.href = 'https://instagram.com/lokaeksplora';
    infoLink.target = '_blank';
    infoLink.rel = 'noopener noreferrer';
    wrapEl.append(p, infoLink);
  }
}

function initOprecSpotlight() {
  updateOprecCountdown();
  if (state.oprecTimerId) clearInterval(state.oprecTimerId);
  state.oprecTimerId = setInterval(updateOprecCountdown, 1000);
  renderOprecStages();
  renderOprecDeptExplorer();
  hydrateOprecAction();
}

// ============================================================================
// RENDER KALENDER 2027 (WITA: Timeline + Monthly Grid)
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

function buildEventRowButton(ev, collection, index) {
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
  btn.addEventListener('click', () => openScopedModal('kalender', collection, index));
  return btn;
}

function updateSegIndicator(animate = true) {
  const toggle = document.getElementById('calViewToggle');
  const indicator = document.getElementById('calSegIndicator');
  const activeBtn = toggle?.querySelector(`.cal-seg-btn[data-cal-view="${state.calView}"]`);
  if (!toggle || !indicator || !activeBtn) return;

  const targetX = activeBtn.offsetLeft - 4;
  const targetW = activeBtn.offsetWidth;
  if (targetW <= 0) return;

  indicator.style.width = `${targetW}px`;
  state.segSpring?.cancel();

  if (!animate || prefersReducedMotion()) {
    state.segIndicatorX = targetX;
    indicator.style.transform = `translateX(${targetX}px)`;
    return;
  }

  state.segSpring = animateSpring({
    from: state.segIndicatorX,
    to: targetX,
    velocity: 0,
    damping: 0.9,
    response: 0.24,
    onUpdate: (val) => {
      state.segIndicatorX = val;
      indicator.style.transform = `translateX(${val.toFixed(2)}px)`;
    },
    onComplete: () => {
      state.segIndicatorX = targetX;
      indicator.style.transform = `translateX(${targetX}px)`;
    }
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
      if (key !== 'all') {
        state.gridMonth = Number(key);
      }
      state.selectedGridDate = null;
      renderMonthButtons();
      renderActiveCalendarView();
    });
    return btn;
  };

  bar.appendChild(makeBtn('all', 'Semua', state.eventsEnriched.length));
  for (const m of MONTHS) {
    const count = state.eventsEnriched.filter((ev) => ev.bulan_mulai <= m.num && ev.bulan_selesai >= m.num).length;
    bar.appendChild(makeBtn(String(m.num), m.short, count));
  }
}

function renderGridDayDetail(isoDate, dayEvents, monthEvents) {
  const detailEl = document.getElementById('calendarGridDayDetail');
  if (!detailEl) return;

  if (!isoDate || !dayEvents.length) {
    detailEl.hidden = true;
    detailEl.replaceChildren();
    return;
  }

  detailEl.hidden = false;
  detailEl.replaceChildren();

  const head = el('div', 'cal-day-detail-head');
  head.append(
    el('strong', '', `Agenda ${formatFullDateId(isoDate)} (WITA)`),
    el('span', 'muted-xs tabular', `${dayEvents.length} kegiatan`)
  );
  detailEl.appendChild(head);

  const stack = el('div', 'stack-xs');
  dayEvents.forEach((ev) => {
    const idx = Math.max(0, monthEvents.indexOf(ev));
    stack.appendChild(buildEventRowButton(ev, monthEvents, idx));
  });
  detailEl.appendChild(stack);
}

function renderCalendarGrid() {
  const gridView = document.getElementById('calendarGridView');
  const cellsEl = document.getElementById('calendarGridCells');
  const titleEl = document.getElementById('calGridMonthTitle');
  const subtitleEl = document.getElementById('calGridSubtitle');
  const prevBtn = document.getElementById('calGridPrevMonth');
  const nextBtn = document.getElementById('calGridNextMonth');
  const emptyNotice = document.getElementById('calendarGridEmptyNotice');
  const emptyTitle = document.getElementById('calendarGridEmptyTitle');
  const counterEl = document.getElementById('kalenderCounter');

  if (!gridView || !cellsEl) return;

  const m = state.gridMonth;
  const monthMeta = MONTHS[m - 1];
  titleEl.textContent = `${monthMeta.full} 2027`;
  subtitleEl.textContent =
    state.monthFilter === 'all'
      ? `Menampilkan bulan ${monthMeta.full} 2027 (mode Semua Bulan, WITA) · Rabu ditandai rutin HIMAKOM Day`
      : `Menampilkan bulan ${monthMeta.full} 2027 · Zona waktu WITA (Asia/Makassar) · Rabu ditandai rutin HIMAKOM Day`;

  prevBtn.disabled = m <= 1;
  nextBtn.disabled = m >= 12;

  const monthEvents = state.eventsEnriched.filter((ev) => {
    const inMonth = ev.bulan_mulai <= m && ev.bulan_selesai >= m;
    const catOk = state.categoryFilter === 'all' || ev.kategori === state.categoryFilter;
    return inMonth && catOk;
  });

  counterEl.textContent = `${monthEvents.length} agenda di ${monthMeta.short} 2027`;

  const daysInMonth = new Date(Date.UTC(2027, m, 0)).getUTCDate();
  const startOffset = (new Date(Date.UTC(2027, m - 1, 1)).getUTCDay() + 6) % 7;
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  cellsEl.replaceChildren();
  const mm = String(m).padStart(2, '0');
  const showWednesdayRoutine =
    state.categoryFilter === 'all' || state.categoryFilter === 'HIMAKOM Day dan Peringatan';

  let selectedEvents = [];

  for (let i = 0; i < totalCells; i++) {
    const dayNum = i - startOffset + 1;
    if (dayNum < 1 || dayNum > daysInMonth) {
      const padCell = el('div', 'cal-cell cal-cell-pad');
      padCell.setAttribute('aria-hidden', 'true');
      cellsEl.appendChild(padCell);
      continue;
    }

    const dd = String(dayNum).padStart(2, '0');
    const iso = `2027-${mm}-${dd}`;
    const isWednesday = new Date(Date.UTC(2027, m - 1, dayNum)).getUTCDay() === 3;
    const dayEvents = monthEvents.filter((ev) => ev.tanggal_mulai <= iso && ev.tanggal_selesai >= iso);
    const hasWed = isWednesday && showWednesdayRoutine;

    if (dayEvents.length === 0) {
      // Non-event days stay non-interactive <div> (never dead <button>s!)
      const cell = el('div', `cal-cell cal-cell-empty${hasWed ? ' is-wednesday' : ''}`);
      const head = el('div', 'cal-cell-top');
      head.appendChild(el('span', 'cal-day-num tabular', String(dayNum)));
      if (hasWed) {
        head.appendChild(el('span', 'cal-wed-dot', ''));
      }
      cell.appendChild(head);
      if (hasWed) {
        cell.appendChild(el('span', 'cal-wed-marker', 'HIMAKOM Day'));
      }
      cellsEl.appendChild(cell);
      continue;
    }

    const isSelected = state.selectedGridDate === iso;
    if (isSelected) selectedEvents = dayEvents;

    const cell = el('div', `cal-cell cal-cell-has-events${isSelected ? ' is-selected' : ''}${hasWed ? ' is-wednesday' : ''}`);

    const trigger = el('button', 'cal-day-trigger');
    trigger.type = 'button';
    trigger.setAttribute('aria-pressed', String(isSelected));
    trigger.setAttribute('aria-label', `${dayNum} ${monthMeta.full} 2027, ${dayEvents.length} agenda`);

    const numSpan = el('span', 'cal-day-num tabular', String(dayNum));
    const dotsWrap = el('span', 'cal-day-dots');
    dotsWrap.setAttribute('aria-hidden', 'true');
    for (const ev of dayEvents.slice(0, 4)) {
      const dot = el('span', 'cal-dot');
      dot.style.backgroundColor = ev.warna.bg;
      dotsWrap.appendChild(dot);
    }
    trigger.append(numSpan, dotsWrap);

    trigger.addEventListener('click', () => {
      state.selectedGridDate = iso;
      if (window.matchMedia('(min-width: 768px)').matches && dayEvents.length === 1) {
        const idx = Math.max(0, monthEvents.indexOf(dayEvents[0]));
        openScopedModal('kalender', monthEvents, idx);
        return;
      }
      renderCalendarGrid();
    });

    const chipsWrap = el('div', 'cal-cell-chips');
    for (const ev of dayEvents) {
      const chip = el('button', 'cal-chip');
      chip.type = 'button';
      chip.setAttribute('aria-haspopup', 'dialog');
      chip.style.backgroundColor = ev.warna.bg;
      chip.style.color = ev.warna.text;
      chip.style.borderColor = ev.warna.border;

      const marker = ev.status === 'Ditunda' ? '[DITUNDA] ' : '';
      const certainty = ev.kepastian_tanggal === 'Opsi Kemungkinan' ? ' · Opsi' : '';
      chip.textContent = `${marker}${ev.nama_tampil}${certainty}`;
      chip.title = `${ev.nama_tampil} (${ev.kepastian_tanggal}, ${ev.status})`;
      chip.addEventListener('click', () => {
        const idx = Math.max(0, monthEvents.indexOf(ev));
        openScopedModal('kalender', monthEvents, idx);
      });
      chipsWrap.appendChild(chip);
    }

    cell.append(trigger, chipsWrap);
    if (hasWed) {
      cell.appendChild(el('span', 'cal-wed-marker', 'Rabu: HIMAKOM Day'));
    }
    cellsEl.appendChild(cell);
  }

  if (!monthEvents.length) {
    emptyNotice.hidden = false;
    emptyTitle.textContent = `Belum ada agenda publik pada bulan ${monthMeta.full} 2027.`;
    renderGridDayDetail(null, [], monthEvents);
  } else {
    emptyNotice.hidden = true;
    renderGridDayDetail(state.selectedGridDate, selectedEvents, monthEvents);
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
    listEl.appendChild(buildEventRowButton(ev, items, idx));
  });
}

function renderActiveCalendarView() {
  const listEl = document.getElementById('calendarList');
  const emptyEl = document.getElementById('calendarEmpty');
  const gridView = document.getElementById('calendarGridView');

  if (state.calView === 'grid') {
    listEl.hidden = true;
    emptyEl.hidden = true;
    gridView.hidden = false;
    renderCalendarGrid();
  } else {
    gridView.hidden = true;
    renderCalendar();
  }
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
  const segBtns = document.querySelectorAll('[data-cal-view]');
  const prevMonthBtn = document.getElementById('calGridPrevMonth');
  const nextMonthBtn = document.getElementById('calGridNextMonth');

  segBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextView = btn.dataset.calView;
      if (!nextView || nextView === state.calView) return;
      state.calView = nextView;
      segBtns.forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      updateSegIndicator(true);
      renderActiveCalendarView();
    });
  });

  const toggleEl = document.getElementById('calViewToggle');
  if (toggleEl && 'ResizeObserver' in window) {
    const ro = new ResizeObserver(() => updateSegIndicator(false));
    ro.observe(toggleEl);
  }
  requestAnimationFrame(() => updateSegIndicator(false));

  prevMonthBtn?.addEventListener('click', () => {
    if (state.gridMonth <= 1) return;
    state.gridMonth -= 1;
    state.monthFilter = String(state.gridMonth);
    state.selectedGridDate = null;
    renderMonthButtons();
    renderActiveCalendarView();
  });

  nextMonthBtn?.addEventListener('click', () => {
    if (state.gridMonth >= 12) return;
    state.gridMonth += 1;
    state.monthFilter = String(state.gridMonth);
    state.selectedGridDate = null;
    renderMonthButtons();
    renderActiveCalendarView();
  });

  catSelect.addEventListener('change', (e) => {
    state.categoryFilter = e.target.value;
    state.selectedGridDate = null;
    renderActiveCalendarView();
  });

  const resetAll = () => {
    state.monthFilter = 'all';
    state.categoryFilter = 'all';
    state.gridMonth = 1;
    state.selectedGridDate = null;
    catSelect.value = 'all';
    renderMonthButtons();
    renderActiveCalendarView();
  };

  document.getElementById('calendarResetBtn')?.addEventListener('click', resetAll);
  document.getElementById('calendarGridResetBtn')?.addEventListener('click', resetAll);

  document.getElementById('jumpOprecBtn').addEventListener('click', () => {
    state.monthFilter = 'all';
    state.categoryFilter = 'Rekrutmen';
    state.gridMonth = 1;
    state.selectedGridDate = null;
    catSelect.value = 'Rekrutmen';
    renderMonthButtons();
    renderActiveCalendarView();
    const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
    document.getElementById('kalender').scrollIntoView({ behavior });
    document.getElementById('kalenderTitle')?.focus({ preventScroll: true });
  });
}

// ============================================================================
// TRANSPARANSI PUBLIK (/api/dokumen & /api/kas)
// ============================================================================
async function loadTransparansi() {
  const dokBadge = document.getElementById('dokumenCountBadge');
  const dokList = document.getElementById('dokumenPublicList');
  const kasBadge = document.getElementById('kasCountBadge');
  const kasList = document.getElementById('kasPublicList');
  if (!dokList || !kasList) return;

  const [dokRes, kasRes] = await Promise.allSettled([
    fetch('/api/dokumen').then((r) => r.json()),
    fetch('/api/kas').then((r) => r.json())
  ]);

  if (dokRes.status === 'fulfilled' && dokRes.value?.ok) {
    const docs = dokRes.value.documents || [];
    dokBadge.className = `status-pill ${docs.length ? 'status-ok' : 'status-neutral'}`;
    dokBadge.textContent = `${docs.length} dokumen`;
    dokList.replaceChildren();

    if (!docs.length) {
      dokList.appendChild(
        el(
          'p',
          'empty-inline',
          dokRes.value.empty_state_message ||
            'Belum ada dokumen resmi (AD/ART, GBHO, atau SOP) berstatus sah forum untuk periode 2027.'
        )
      );
    } else {
      for (const doc of docs) {
        const card = el('article', 'transparansi-item');
        const head = el('div', 'transparansi-item-head');
        head.append(
          el('strong', '', doc.title),
          el('span', 'status-pill status-ok', 'Sah Forum')
        );
        const metaText = [doc.hierarchy_level, doc.version_label, doc.ratified_at ? formatFullDateId(String(doc.ratified_at).slice(0, 10)) : null]
          .filter(Boolean)
          .join(' · ');
        card.append(head);
        if (metaText) card.appendChild(el('span', 'muted-xs', metaText));
        if (doc.summary) card.appendChild(el('p', 'muted-text', doc.summary));
        const safeUrl = safeHttpsUrl(doc.public_url);
        if (safeUrl) {
          const link = el('a', 'btn btn-quiet btn-sm', 'Buka Dokumen (Tab Baru)');
          link.href = safeUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          card.appendChild(link);
        }
        dokList.appendChild(card);
      }
    }
  } else {
    dokBadge.className = 'status-pill status-warn';
    dokBadge.textContent = 'Belum tersedia';
    dokList.replaceChildren(el('p', 'empty-inline', 'Arsip dokumen resmi belum dapat dimuat saat ini.'));
  }

  if (kasRes.status === 'fulfilled' && kasRes.value?.ok) {
    const summaries = kasRes.value.summaries || [];
    kasBadge.className = `status-pill ${summaries.length ? 'status-info' : 'status-neutral'}`;
    kasBadge.textContent = `${summaries.length} periode`;
    kasList.replaceChildren();

    if (!summaries.length) {
      kasList.appendChild(
        el(
          'p',
          'empty-inline',
          kasRes.value.empty_state_message ||
            'Belum ada ringkasan kas publik periode 2027 yang diterbitkan oleh Bendahara Umum.'
        )
      );
    } else {
      for (const s of summaries) {
        const card = el('article', 'transparansi-item');
        const head = el('div', 'transparansi-item-head');
        head.append(
          el('strong', '', s.period_label),
          el('span', 'status-pill status-info tabular', IDR_FORMAT.format(Number(s.closing_balance_idr || 0)))
        );
        const dl = el('dl', 'kas-metrics');
        const addMetric = (label, amount) => {
          const wrap = document.createElement('div');
          wrap.append(
            el('dt', '', label),
            el('dd', 'tabular', IDR_FORMAT.format(Number(amount || 0)))
          );
          dl.appendChild(wrap);
        };
        addMetric('Saldo Awal', s.opening_balance_idr);
        addMetric('Pemasukan', s.total_income_idr);
        addMetric('Pengeluaran', s.total_expense_idr);
        addMetric('Saldo Akhir', s.closing_balance_idr);
        card.append(head, dl);
        if (s.notes) card.appendChild(el('p', 'muted-xs', s.notes));
        kasList.appendChild(card);
      }
    }
  } else {
    kasBadge.className = 'status-pill status-warn';
    kasBadge.textContent = 'Belum tersedia';
    kasList.replaceChildren(el('p', 'empty-inline', 'Ringkasan kas publik belum dapat dimuat saat ini.'));
  }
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
    if (info.storage_mode === 'supabase' || info.storage_mode === 'supabase_public') {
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
            const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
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
    const safeUrl = safeHttpsUrl(profil.kontak_resmi.tautan_oprec);
    oprecEl.replaceChildren();
    if (safeUrl) {
      const link = el('a', '', 'Buka formulir pendaftaran resmi OPREC 2027 (buka di tab baru)');
      link.href = safeUrl;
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
  initOprecSpotlight();
  renderActiveCalendarView();

  await Promise.all([initAspirasi(), loadTransparansi()]);
}

async function boot() {
  if (!state.controlsBound) {
    state.controlsBound = true;
    initNavigation();
    initModal();
    initShortcuts();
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
