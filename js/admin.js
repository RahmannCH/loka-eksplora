const TOKEN_KEY = 'loka_admin_token_v1';

const DEPT_OPTIONS = [
  { code: 'HR', label: 'HR (Hubungan dan Relasi)' },
  { code: 'PSDM', label: 'PSDM (Pengembangan SDM)' },
  { code: 'ORSE', label: 'ORSE (Olahraga dan Seni)' },
  { code: 'SOSMA', label: 'SOSMA (Sosial Masyarakat)' },
  { code: 'KOMINFO', label: 'KOMINFO (Komunikasi dan Informasi)' },
  { code: 'HARMONI', label: 'HARMONI (Hari dan Momen Inspiratif)' },
  { code: 'PADI', label: 'PADI (Pengembangan Akademik & Teknologi)' }
];

const ALL_PROKER_UNIT_OPTIONS = [
  { code: 'BPH', label: 'BPH (Badan Pengurus Harian)' },
  ...DEPT_OPTIONS
];

const loadingSection = document.getElementById('adminLoadingSection');
const loginSection = document.getElementById('adminLoginSection');
const appSection = document.getElementById('adminAppSection');
const loginForm = document.getElementById('adminLoginForm');
const roleSelect = document.getElementById('adminRole');
const unitWrap = document.getElementById('adminUnitWrap');
const unitSelect = document.getElementById('adminUnit');
const loginError = document.getElementById('adminLoginError');
const logoutBtn = document.getElementById('adminLogoutBtn');
const userBadge = document.getElementById('adminUserBadge');
const storageBadge = document.getElementById('adminStorageMode');
const kpiGrid = document.getElementById('adminKpiGrid');
const aspirasiList = document.getElementById('adminAspirasiList');
const inboxCount = document.getElementById('inboxCount');
const inboxToolbar = document.getElementById('inboxToolbar');
const inboxStatusBar = document.getElementById('inboxStatusFilterBar');
const inboxUnitWrap = document.getElementById('inboxUnitFilterWrap');
const inboxUnitFilter = document.getElementById('inboxUnitFilter');
const inboxSearch = document.getElementById('inboxSearch');
const passphraseInput = document.getElementById('adminPassphrase');
const auditList = document.getElementById('adminAuditList');
const refreshBtn = document.getElementById('adminRefreshBtn');
const syncPreviewBtn = document.getElementById('adminSyncPreviewBtn');
const syncPreviewResult = document.getElementById('adminSyncPreviewResult');
const conflictForm = document.getElementById('conflictCheckForm');
const conflictResult = document.getElementById('conflictCheckResult');

// Kalender CRUD elements
const kalenderSheetsSummary = document.getElementById('kalenderSheetsSummary');
const kalenderReadOnlyNotice = document.getElementById('kalenderReadOnlyNotice');
const kalenderFormPanel = document.getElementById('kalenderFormPanel');
const kalenderCrudForm = document.getElementById('kalenderCrudForm');
const calFormModeHeading = document.getElementById('calFormModeHeading');
const calCancelEditBtn = document.getElementById('calCancelEditBtn');
const calEditId = document.getElementById('calEditId');
const calNamaKegiatan = document.getElementById('calNamaKegiatan');
const calNamaTampil = document.getElementById('calNamaTampil');
const calKategori = document.getElementById('calKategori');
const calStart = document.getElementById('calStart');
const calEnd = document.getElementById('calEnd');
const calJenis = document.getElementById('calJenis');
const calCertainty = document.getElementById('calCertainty');
const calStatus = document.getElementById('calStatus');
const calWarna = document.getElementById('calWarna');
const calGroupOpsi = document.getElementById('calGroupOpsi');
const calPic = document.getElementById('calPic');
const calLokasi = document.getElementById('calLokasi');
const calJam = document.getElementById('calJam');
const calTautan = document.getElementById('calTautan');
const calDeskripsi = document.getElementById('calDeskripsi');
const calTampilPublik = document.getElementById('calTampilPublik');
const calCheckDraftBtn = document.getElementById('calCheckDraftBtn');
const calSaveBtn = document.getElementById('calSaveBtn');
const kalenderCrudFeedback = document.getElementById('kalenderCrudFeedback');
const kalenderCrudCount = document.getElementById('kalenderCrudCount');
const calSearchInput = document.getElementById('calSearchInput');
const calFilterStatus = document.getElementById('calFilterStatus');
const adminKalenderList = document.getElementById('adminKalenderList');

// Proker Workflow elements
const prokerCountBadge = document.getElementById('prokerCountBadge');
const prokerReadOnlyNotice = document.getElementById('prokerReadOnlyNotice');
const prokerKadepNotice = document.getElementById('prokerKadepNotice');
const prokerFormPanel = document.getElementById('prokerFormPanel');
const prokerCreateForm = document.getElementById('prokerCreateForm');
const prokerUnit = document.getElementById('prokerUnit');
const prokerScheduleStatus = document.getElementById('prokerScheduleStatus');
const prokerNama = document.getElementById('prokerNama');
const prokerTanggalRingkas = document.getElementById('prokerTanggalRingkas');
const prokerInitialPublishStatus = document.getElementById('prokerInitialPublishStatus');
const prokerDeskripsi = document.getElementById('prokerDeskripsi');
const prokerCreateBtn = document.getElementById('prokerCreateBtn');
const prokerCrudFeedback = document.getElementById('prokerCrudFeedback');
const prokerPublishStatusBar = document.getElementById('prokerPublishStatusBar');
const prokerCrudSearch = document.getElementById('prokerCrudSearch');
const prokerUnitFilter = document.getElementById('prokerUnitFilter');
const prokerActionFeedback = document.getElementById('prokerActionFeedback');
const adminProkerList = document.getElementById('adminProkerList');

// Absensi QR elements
const absensiSessionCount = document.getElementById('absensiSessionCount');
const absensiReadOnlyCreateNotice = document.getElementById('absensiReadOnlyCreateNotice');
const absensiCreatePanel = document.getElementById('absensiCreatePanel');
const absensiCreateForm = document.getElementById('absensiCreateForm');
const absensiTitle = document.getElementById('absensiTitle');
const absensiUnit = document.getElementById('absensiUnit');
const absensiStartsAt = document.getElementById('absensiStartsAt');
const absensiExpiresAt = document.getElementById('absensiExpiresAt');
const absensiCreateBtn = document.getElementById('absensiCreateBtn');
const absensiCreateFeedback = document.getElementById('absensiCreateFeedback');
const absensiVerifyForm = document.getElementById('absensiVerifyForm');
const absensiQrPayload = document.getElementById('absensiQrPayload');
const absensiVerifyBtn = document.getElementById('absensiVerifyBtn');
const absensiVerifyFeedback = document.getElementById('absensiVerifyFeedback');
const adminAbsensiList = document.getElementById('adminAbsensiList');
const absensiCheckinCount = document.getElementById('absensiCheckinCount');
const adminAbsensiCheckins = document.getElementById('adminAbsensiCheckins');

const inboxState = {
  items: null,
  canUpdate: false,
  user: null,
  status: 'all',
  unit: 'all',
  query: ''
};

const kalenderState = {
  items: [],
  loading: false,
  error: '',
  canManage: false,
  canRead: false,
  filterStatus: 'all',
  query: '',
  pendingDeleteId: ''
};

const prokerState = {
  items: [],
  loading: false,
  error: '',
  canRead: false,
  canDraft: false,
  canPublish: false,
  user: null,
  publishStatus: 'all',
  unit: 'all',
  query: ''
};

const absensiState = {
  sessions: [],
  checkins: [],
  loading: false,
  error: '',
  canRead: false,
  canCreate: false,
  canVerify: false,
  user: null
};

let activeUser = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function formatWitaDateTime(iso) {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return `${dt.toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })} WITA`;
}

function getToken() {
  try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

function setToken(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

function syncUnitVisibility() {
  if (!unitWrap || !roleSelect) return;
  unitWrap.hidden = roleSelect.value !== 'kadep';
}

function showLoading() {
  if (loadingSection) loadingSection.hidden = false;
  loginSection.hidden = true;
  appSection.hidden = true;
  logoutBtn.hidden = true;
  userBadge.hidden = true;
}

function showLogin(msg = '') {
  if (loadingSection) loadingSection.hidden = true;
  loginSection.hidden = false;
  appSection.hidden = true;
  logoutBtn.hidden = true;
  userBadge.hidden = true;
  activeUser = null;
  if (syncPreviewResult) syncPreviewResult.hidden = true;
  passphraseInput?.removeAttribute('aria-invalid');
  syncUnitVisibility();
  if (msg) {
    loginError.textContent = msg;
    loginError.hidden = false;
  } else {
    loginError.hidden = true;
  }
}

async function apiFetch(url, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({ ok: false, error: 'Respons server tidak valid.' }));
  return { status: res.status, data };
}

function setFeedbackBox(box, kind, headline, details = []) {
  if (!box) return;
  box.hidden = false;
  box.className = `form-status-box form-status-${kind}`;
  box.replaceChildren(el('strong', '', headline));
  if (Array.isArray(details) && details.length > 0) {
    const ul = el('ul', 'admin-conflict-list');
    for (const item of details) {
      ul.appendChild(el('li', '', item));
    }
    box.appendChild(ul);
  }
}

function normalizeExternalSheets(rawSheets) {
  if (!rawSheets) return [];
  const rows = Array.isArray(rawSheets)
    ? rawSheets
    : Object.entries(rawSheets).map(([key, value]) => ({
        key,
        ...(typeof value === 'object' && value ? value : { status: String(value) })
      }));
  return rows.map((entry) => {
    const key = entry.key || entry.id || '';
    const name = entry.name || entry.label || entry.title || entry.sheet_name || (
      key === 'kalender_2027'
        ? 'Kalender HIMAKOM 2027'
        : key === 'organigram'
          ? 'Organigram'
          : key === 'pendataan_proker'
            ? 'Pendataan Proker'
            : key || 'Spreadsheet'
    );
    const statusCode = entry.status || entry.access_status || '';
    const isPending401 = statusCode === 'pending_401_unauthorized' || entry.http_status === 401;
    const isOk = statusCode === 'public_ok' || entry.http_status === 200;
    const badgeText = isPending401
      ? '401 Unauthorized - Tertunda'
      : isOk
        ? '200 OK - Publik Aktif'
        : String(statusCode || 'Menunggu Verifikasi');
    const pillClass = isPending401 ? 'status-warn' : isOk ? 'status-ok' : 'status-neutral';

    let mirrorBadgeText = '';
    let mirrorPillClass = 'status-info';
    if (entry.public_mirror_id || entry.public_mirror_status) {
      const fmt = entry.public_mirror_format ? `.${entry.public_mirror_format}` : '.xlsx';
      const code = entry.public_mirror_http_status || 200;
      const mirrorStatus = entry.public_mirror_status || 'mirror';
      mirrorBadgeText = `${fmt} ${code} OK (${mirrorStatus})`;
      mirrorPillClass = code === 200 ? 'status-info' : 'status-neutral';
    }

    return {
      name,
      badgeText,
      pillClass,
      mirrorBadgeText,
      mirrorPillClass,
      detail: entry.detail || entry.note || entry.catatan || ''
    };
  });
}

function renderSheetsSummaryStrip(rawSheets) {
  if (!kalenderSheetsSummary) return;
  kalenderSheetsSummary.replaceChildren();
  const sheets = normalizeExternalSheets(rawSheets);
  if (!sheets.length) return;

  kalenderSheetsSummary.appendChild(
    el('strong', '', 'Status Sinkronisasi 3 Spreadsheet Terpisah (SHEETS_STATUS_V4)')
  );
  const grid = el('div', 'admin-sheets-grid');
  for (const s of sheets) {
    const card = el('div', 'admin-sheet-card');
    card.appendChild(el('strong', '', s.name));
    const badges = el('div', 'admin-sheet-badges');
    badges.appendChild(el('span', `status-pill ${s.pillClass}`, s.badgeText));
    if (s.mirrorBadgeText) {
      badges.appendChild(el('span', `status-pill ${s.mirrorPillClass}`, s.mirrorBadgeText));
    }
    card.appendChild(badges);
    if (s.detail) {
      card.appendChild(el('span', 'muted-xs', s.detail));
    }
    grid.appendChild(card);
  }
  kalenderSheetsSummary.appendChild(grid);
}

function configureProkerFormRbac(user, canDraft, canPublish) {
  if (prokerFormPanel) prokerFormPanel.hidden = !canDraft;
  if (prokerReadOnlyNotice) prokerReadOnlyNotice.hidden = canDraft || canPublish;
  if (prokerKadepNotice) prokerKadepNotice.hidden = user.role !== 'kadep';

  if (prokerUnit) {
    prokerUnit.replaceChildren();
    if (user.role === 'kadep' && user.unit_code) {
      const found = ALL_PROKER_UNIT_OPTIONS.find((u) => u.code === user.unit_code);
      const opt = el('option', '', found ? found.label : user.unit_code);
      opt.value = user.unit_code;
      opt.selected = true;
      prokerUnit.appendChild(opt);
      prokerUnit.disabled = true;
    } else {
      for (const u of ALL_PROKER_UNIT_OPTIONS) {
        const opt = el('option', '', u.label);
        opt.value = u.code;
        prokerUnit.appendChild(opt);
      }
      prokerUnit.disabled = false;
    }
  }

  if (prokerInitialPublishStatus) {
    const prevVal = prokerInitialPublishStatus.value;
    const allowedOptions =
      user.role === 'kadep' || !canPublish
        ? ['draft', 'pending_review']
        : ['draft', 'pending_review', 'published'];
    prokerInitialPublishStatus.replaceChildren();
    for (const val of allowedOptions) {
      const opt = el('option', '', val);
      opt.value = val;
      if (val === prevVal) opt.selected = true;
      prokerInitialPublishStatus.appendChild(opt);
    }
  }
}

function configureAbsensiFormRbac(user, canCreate) {
  if (absensiCreatePanel) absensiCreatePanel.hidden = !canCreate;
  if (absensiReadOnlyCreateNotice) absensiReadOnlyCreateNotice.hidden = canCreate;

  if (absensiUnit) {
    const prevVal = absensiUnit.value;
    absensiUnit.replaceChildren();
    if (user.role === 'kadep' && user.unit_code) {
      const found = DEPT_OPTIONS.find((d) => d.code === user.unit_code);
      const opt = el('option', '', found ? found.label : user.unit_code);
      opt.value = user.unit_code;
      opt.selected = true;
      absensiUnit.appendChild(opt);
      absensiUnit.disabled = true;
    } else {
      const generalOpt = el('option', '', 'Umum / Lintas Unit');
      generalOpt.value = '';
      absensiUnit.appendChild(generalOpt);
      for (const u of ALL_PROKER_UNIT_OPTIONS) {
        const opt = el('option', '', u.code);
        opt.value = u.code;
        if (u.code === prevVal) opt.selected = true;
        absensiUnit.appendChild(opt);
      }
      absensiUnit.disabled = false;
    }
  }

  if (absensiStartsAt && !absensiStartsAt.value.trim()) {
    absensiStartsAt.value = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  }
  if (absensiExpiresAt && !absensiExpiresAt.value.trim()) {
    absensiExpiresAt.value = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  }
}

function renderOverview(payload) {
  if (loadingSection) loadingSection.hidden = true;
  loginSection.hidden = true;
  appSection.hidden = false;
  logoutBtn.hidden = false;
  userBadge.hidden = false;

  activeUser = payload.user;
  const unitSuffix = payload.user.unit_code ? ` · ${payload.user.unit_code}` : '';
  userBadge.textContent = `${payload.user.name} (${payload.user.role_label}${unitSuffix})`;
  const modeLabels = {
    supabase: 'Supabase Penuh',
    supabase_public: 'Supabase Publik (Admin perlu Service Role Key)',
    local_file: 'Lokal',
    unconfigured_preview: 'Pratinjau Tanpa DB'
  };
  storageBadge.textContent = `Mode: ${modeLabels[payload.storage_mode] || payload.storage_mode}`;

  const perms = payload.user.permissions || [];
  const canSync = perms.includes('sync:preview');
  if (syncPreviewBtn) {
    syncPreviewBtn.hidden = !canSync;
    syncPreviewBtn.disabled = !canSync;
  }
  if (!canSync && syncPreviewResult) {
    syncPreviewResult.hidden = true;
  }

  const s = payload.summary || {};
  const aspirasiKpi =
    s.total_aspirasi === null || s.aspirasi_baru === null || s.total_aspirasi === undefined || s.aspirasi_baru === undefined
      ? 'Terbatas'
      : `${s.aspirasi_baru} baru / ${s.total_aspirasi} total`;

  kpiGrid.replaceChildren();
  const kpis = [
    ['Agenda Publik 2027', s.total_agenda_publik ?? '-'],
    ['Bentrok Keras', s.bentrok_keras ?? '-'],
    ['Agenda Belum Lengkap PJ/Lokasi', s.agenda_belum_lengkap ?? '-'],
    ['Aspirasi Masuk', aspirasiKpi]
  ];
  for (const [label, val] of kpis) {
    const card = el('div', 'panel kpi-card');
    card.append(el('span', 'kpi-label', label), el('strong', 'kpi-value', val));
    kpiGrid.appendChild(card);
  }

  // Aspirasi inbox (handle null when RBAC denies aspirasi:read)
  inboxState.items = payload.aspirasi;
  inboxState.canUpdate = perms.includes('aspirasi:update');
  inboxState.user = payload.user;
  if (payload.user.role === 'kadep') {
    inboxState.unit = 'all';
    if (inboxUnitFilter) inboxUnitFilter.value = 'all';
  }
  renderAspirasiInbox();

  // Audit logs (handle null when RBAC denies audit:read)
  auditList.replaceChildren();
  if (payload.audit_logs === null) {
    auditList.appendChild(
      el('p', 'admin-rbac-notice', 'Catatan audit log terbatas untuk peran BPH Inti dan ICRC.')
    );
  } else if (!payload.audit_logs.length) {
    auditList.appendChild(el('p', 'empty-inline', 'Belum ada catatan audit di sesi penyimpanan ini.'));
  } else {
    for (const log of payload.audit_logs) {
      const row = el('div', 'audit-row');
      row.append(
        el('strong', '', `${log.action} (${log.entity_type})`),
        el('span', 'muted-xs', `${log.actor_label || log.actor_role} · ${formatWitaDateTime(log.created_at)}`)
      );
      auditList.appendChild(row);
    }
  }

  // Configure v4 CRUD panel RBAC states
  renderSheetsSummaryStrip(payload.sheets_status);

  kalenderState.canRead = perms.includes('kalender:validate');
  kalenderState.canManage = perms.includes('kalender:manage');
  if (kalenderFormPanel) kalenderFormPanel.hidden = !kalenderState.canManage;
  if (kalenderReadOnlyNotice) kalenderReadOnlyNotice.hidden = kalenderState.canManage;

  prokerState.user = payload.user;
  prokerState.canRead = perms.includes('proker:read');
  prokerState.canDraft = perms.includes('proker:draft');
  prokerState.canPublish = perms.includes('proker:publish');
  configureProkerFormRbac(payload.user, prokerState.canDraft, prokerState.canPublish);

  absensiState.user = payload.user;
  absensiState.canRead = perms.includes('absensi:read');
  absensiState.canCreate = perms.includes('absensi:create');
  absensiState.canVerify = perms.includes('absensi:verify');
  configureAbsensiFormRbac(payload.user, absensiState.canCreate);
}

// ============================================================================
// ASPIRASI INBOX (v3 Preserved)
// ============================================================================
function getFilteredInboxItems() {
  if (!Array.isArray(inboxState.items)) return [];
  const q = inboxState.query.trim().toLowerCase();
  return inboxState.items.filter((item) => {
    const statusOk = inboxState.status === 'all' || item.status === inboxState.status;
    const unitOk = inboxState.unit === 'all' || item.target_unit === inboxState.unit;
    const queryOk =
      !q ||
      String(item.ticket_code || '').toLowerCase().includes(q) ||
      String(item.message || '').toLowerCase().includes(q) ||
      String(item.internal_note || '').toLowerCase().includes(q) ||
      String(item.sender_name || '').toLowerCase().includes(q) ||
      String(item.target_unit || '').toLowerCase().includes(q);
    return statusOk && unitOk && queryOk;
  });
}

function renderAspirasiInbox() {
  aspirasiList.replaceChildren();

  if (inboxState.items === null) {
    if (inboxToolbar) inboxToolbar.hidden = true;
    inboxCount.textContent = 'Terbatas';
    aspirasiList.appendChild(
      el('p', 'admin-rbac-notice', 'Peran kamu tidak memiliki izin untuk melihat kotak masuk aspirasi.')
    );
    return;
  }

  if (inboxToolbar) inboxToolbar.hidden = false;
  if (inboxUnitWrap) {
    inboxUnitWrap.hidden = inboxState.user?.role === 'kadep';
  }

  const total = inboxState.items.length;
  const filtered = getFilteredInboxItems();
  inboxCount.textContent = filtered.length !== total ? `${filtered.length} dari ${total} pesan` : `${total} pesan`;

  if (total === 0) {
    const emptyMsg =
      inboxState.user?.role === 'kadep' && inboxState.user?.unit_code
        ? `Belum ada aspirasi masuk untuk unit ${inboxState.user.unit_code}.`
        : 'Belum ada aspirasi masuk di penyimpanan aktif.';
    aspirasiList.appendChild(el('p', 'empty-inline', emptyMsg));
    return;
  }

  if (filtered.length === 0) {
    const emptyBox = el('div', 'empty-state');
    emptyBox.append(
      el('strong', '', 'Belum ada aspirasi yang cocok dengan filter ini.'),
      el('p', 'muted-text', 'Coba ubah status, unit tujuan, atau kata kunci pencarian.')
    );
    const resetBtn = el('button', 'btn btn-quiet btn-sm', 'Tampilkan Semua Pesan');
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', () => {
      inboxState.status = 'all';
      inboxState.unit = 'all';
      inboxState.query = '';
      if (inboxSearch) inboxSearch.value = '';
      if (inboxUnitFilter) inboxUnitFilter.value = 'all';
      inboxStatusBar?.querySelectorAll('[data-inbox-status]').forEach((btn) => {
        const active = btn.dataset.inboxStatus === 'all';
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      renderAspirasiInbox();
    });
    emptyBox.appendChild(resetBtn);
    aspirasiList.appendChild(emptyBox);
    return;
  }

  for (const item of filtered) {
    const box = el('article', 'inbox-item');
    const head = el('div', 'inbox-head');
    head.append(
      el('strong', '', `${item.ticket_code} · Tujuan ${item.target_unit}`),
      el('span', `status-pill status-${item.status === 'selesai' ? 'ok' : item.status === 'arsip' ? 'neutral' : 'info'}`, item.status)
    );
    const sender = item.is_anonymous ? 'Pengirim: Anonim' : `Pengirim: ${item.sender_name}`;
    box.append(head, el('p', 'inbox-msg', item.message), el('p', 'muted-xs', sender));

    if (!inboxState.canUpdate && item.internal_note) {
      box.appendChild(el('p', 'inbox-existing-note', `Catatan internal: ${item.internal_note}`));
    }

    if (inboxState.canUpdate) {
      const noteWrap = el('div', 'inbox-note-row');
      const noteId = `note-${String(item.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const noteLabel = el('label', 'sr-only', `Catatan internal ${item.ticket_code}`);
      noteLabel.setAttribute('for', noteId);

      const noteInput = el('input', 'inbox-note-input');
      noteInput.id = noteId;
      noteInput.type = 'text';
      noteInput.maxLength = 500;
      noteInput.placeholder = 'Catatan internal (opsional)...';
      noteInput.value = item.internal_note || '';
      noteWrap.append(noteLabel, noteInput);

      const controls = el('div', 'inbox-controls');
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', `Status ${item.ticket_code}`);
      for (const st of ['masuk', 'diproses', 'selesai', 'arsip']) {
        const opt = document.createElement('option');
        opt.value = st;
        opt.textContent = st;
        if (st === item.status) opt.selected = true;
        sel.appendChild(opt);
      }

      const saveBtn = el('button', 'btn btn-quiet btn-sm', 'Simpan Perubahan');
      saveBtn.type = 'button';

      const itemErr = el('p', 'inbox-item-error');
      itemErr.setAttribute('role', 'alert');
      itemErr.hidden = true;

      saveBtn.addEventListener('click', async () => {
        itemErr.hidden = true;
        saveBtn.disabled = true;
        saveBtn.textContent = 'Menyimpan...';
        const res = await apiFetch('/api/admin?resource=aspirasi', {
          method: 'PATCH',
          body: JSON.stringify({
            id: item.id,
            status: sel.value,
            internal_note: noteInput.value.trim()
          })
        });
        if (res.data.ok) {
          await loadDashboard();
        } else {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Simpan Perubahan';
          itemErr.textContent = res.data.error || 'Gagal menyimpan pembaruan aspirasi.';
          itemErr.hidden = false;
        }
      });

      controls.append(sel, saveBtn);
      box.append(noteWrap, controls, itemErr);
    }
    aspirasiList.appendChild(box);
  }
}

// ============================================================================
// KALENDER 2027 CRUD (v4)
// ============================================================================
function buildKalenderDraftPayload() {
  return {
    nama_kegiatan: calNamaKegiatan?.value.trim() || '',
    nama_tampil: calNamaTampil?.value.trim() || '',
    tanggal_mulai: calStart?.value || '',
    tanggal_selesai: calEnd?.value || '',
    kategori: calKategori?.value || 'Program Kerja',
    jenis_kegiatan: calJenis?.value || 'Kegiatan Utama',
    kepastian_tanggal: calCertainty?.value || 'Pasti',
    status: calStatus?.value || 'Rencana',
    warna_kegiatan: calWarna?.value || 'Ikut Kategori',
    group_opsi: calGroupOpsi?.value.trim() || null,
    penanggung_jawab: calPic?.value.trim() || null,
    lokasi: calLokasi?.value.trim() || null,
    jam: calJam?.value.trim() || null,
    tautan_pendaftaran: calTautan?.value.trim() || null,
    deskripsi: calDeskripsi?.value.trim() || null,
    tampil_publik: calTampilPublik ? calTampilPublik.checked : true
  };
}

function resetKalenderForm() {
  if (!kalenderCrudForm) return;
  if (calEditId) calEditId.value = '';
  if (calFormModeHeading) calFormModeHeading.textContent = 'Tambah Agenda Kalender 2027';
  if (calCancelEditBtn) calCancelEditBtn.hidden = true;
  if (calSaveBtn) calSaveBtn.textContent = 'Simpan Agenda';
  if (calNamaKegiatan) calNamaKegiatan.value = '';
  if (calNamaTampil) calNamaTampil.value = '';
  if (calStart) calStart.value = '2027-05-15';
  if (calEnd) calEnd.value = '2027-05-15';
  if (calKategori) calKategori.value = 'Program Kerja';
  if (calJenis) calJenis.value = 'Kegiatan Utama';
  if (calCertainty) calCertainty.value = 'Pasti';
  if (calStatus) calStatus.value = 'Rencana';
  if (calWarna) calWarna.value = 'Ikut Kategori';
  if (calGroupOpsi) calGroupOpsi.value = '';
  if (calPic) calPic.value = '';
  if (calLokasi) calLokasi.value = '';
  if (calJam) calJam.value = '';
  if (calTautan) calTautan.value = '';
  if (calDeskripsi) calDeskripsi.value = '';
  if (calTampilPublik) calTampilPublik.checked = true;
}

function populateKalenderForm(item) {
  if (!item) return;
  if (calEditId) calEditId.value = item.id || '';
  if (calFormModeHeading) calFormModeHeading.textContent = `Edit Agenda: ${item.nama_tampil}`;
  if (calCancelEditBtn) calCancelEditBtn.hidden = false;
  if (calSaveBtn) calSaveBtn.textContent = 'Simpan Perubahan';
  if (calNamaKegiatan) calNamaKegiatan.value = item.nama_kegiatan || '';
  if (calNamaTampil) calNamaTampil.value = item.nama_tampil || '';
  if (calStart) calStart.value = item.tanggal_mulai || '2027-05-15';
  if (calEnd) calEnd.value = item.tanggal_selesai || item.tanggal_mulai || '2027-05-15';
  if (calKategori) calKategori.value = item.kategori || 'Program Kerja';
  if (calJenis) calJenis.value = item.jenis_kegiatan || 'Kegiatan Utama';
  if (calCertainty) calCertainty.value = item.kepastian_tanggal || 'Pasti';
  if (calStatus) calStatus.value = item.status || 'Rencana';
  if (calWarna) calWarna.value = item.warna_kegiatan || 'Ikut Kategori';
  if (calGroupOpsi) calGroupOpsi.value = item.group_opsi || '';
  if (calPic) calPic.value = item.penanggung_jawab || '';
  if (calLokasi) calLokasi.value = item.lokasi || '';
  if (calJam) calJam.value = item.jam || '';
  if (calTautan) calTautan.value = item.tautan_pendaftaran || '';
  if (calDeskripsi) calDeskripsi.value = item.deskripsi || '';
  if (calTampilPublik) calTampilPublik.checked = item.tampil_publik !== false;
  if (kalenderCrudFeedback) kalenderCrudFeedback.hidden = true;
  kalenderFormPanel?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  calNamaKegiatan?.focus();
}

function renderKalenderAdmin() {
  if (!adminKalenderList) return;
  adminKalenderList.replaceChildren();

  if (!kalenderState.canRead) {
    if (kalenderCrudCount) kalenderCrudCount.textContent = 'Terbatas';
    adminKalenderList.appendChild(
      el('p', 'admin-rbac-notice', 'Peran kamu tidak memiliki akses melihat daftar Kalender 2027.')
    );
    return;
  }

  if (kalenderState.loading) {
    if (kalenderCrudCount) kalenderCrudCount.textContent = 'Memuat...';
    adminKalenderList.appendChild(el('p', 'loading-inline', 'Memuat daftar agenda Kalender 2027...'));
    return;
  }

  if (kalenderState.error) {
    if (kalenderCrudCount) kalenderCrudCount.textContent = 'Gagal memuat';
    const errBox = el('div', 'form-status-box form-status-err');
    errBox.appendChild(el('strong', '', kalenderState.error));
    const retryBtn = el('button', 'btn btn-quiet btn-sm', 'Coba Lagi');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => loadKalenderAdmin());
    errBox.appendChild(retryBtn);
    adminKalenderList.appendChild(errBox);
    return;
  }

  const total = kalenderState.items.length;
  const q = kalenderState.query.trim().toLowerCase();
  const filtered = kalenderState.items.filter((ev) => {
    const statusOk = kalenderState.filterStatus === 'all' || ev.status === kalenderState.filterStatus;
    const queryOk =
      !q ||
      String(ev.nama_tampil || '').toLowerCase().includes(q) ||
      String(ev.nama_kegiatan || '').toLowerCase().includes(q) ||
      String(ev.kategori || '').toLowerCase().includes(q) ||
      String(ev.id || '').toLowerCase().includes(q);
    return statusOk && queryOk;
  });

  if (kalenderCrudCount) {
    kalenderCrudCount.textContent =
      filtered.length !== total ? `${filtered.length} dari ${total} agenda` : `${total} agenda`;
  }

  if (total === 0) {
    adminKalenderList.appendChild(el('p', 'empty-inline', 'Belum ada agenda Kalender 2027 di penyimpanan aktif.'));
    return;
  }

  if (filtered.length === 0) {
    adminKalenderList.appendChild(
      el('p', 'empty-inline', 'Belum ada agenda yang cocok dengan saringan atau kata kunci ini.')
    );
    return;
  }

  for (const item of filtered) {
    const card = el('article', 'admin-list-card');
    const head = el('div', 'admin-list-card-head');

    const titleWrap = el('div', 'admin-list-card-title');
    titleWrap.append(
      el('strong', '', item.nama_tampil || item.nama_kegiatan),
      el('span', 'muted-xs', `${item.nama_kegiatan} · ID: ${item.id}`)
    );

    const pills = el('div', 'admin-pill-row');
    const statusCls = item.status === 'Batal' ? 'status-err' : item.status === 'Ditunda' ? 'status-warn' : 'status-ok';
    pills.appendChild(el('span', `status-pill ${statusCls}`, item.status));
    pills.appendChild(el('span', 'status-pill status-neutral', item.kepastian_tanggal));
    if (item.tampil_publik === false) {
      pills.appendChild(el('span', 'status-pill status-info', 'Internal'));
    }

    head.append(titleWrap, pills);

    const dateRange =
      item.tanggal_mulai === item.tanggal_selesai
        ? item.tanggal_mulai
        : `${item.tanggal_mulai} s.d. ${item.tanggal_selesai}`;
    const metaText = `${dateRange} · ${item.kategori} · ${item.jenis_kegiatan}${item.lokasi ? ` · ${item.lokasi}` : ''}${item.penanggung_jawab ? ` · PJ: ${item.penanggung_jawab}` : ''}`;
    card.append(head, el('p', 'admin-card-meta', metaText));

    if (Array.isArray(item.konflik) && item.konflik.length > 0) {
      const hasHard = item.konflik.some((c) => c.severity === 'hard');
      const hasWarn = item.konflik.some((c) => c.severity === 'warning');
      const noteCls = hasHard ? 'form-status-err' : hasWarn ? 'form-status-warn' : 'notice-box';
      const noteWrap = el('div', noteCls);
      const msgs = item.konflik.map((c) => `[${String(c.severity || '').toUpperCase()}] ${c.message}`).join('; ');
      noteWrap.textContent = msgs;
      card.appendChild(noteWrap);
    }

    if (kalenderState.canManage) {
      const actions = el('div', 'admin-card-actions');
      const rowMsg = el('p', 'inbox-item-error');
      rowMsg.setAttribute('role', 'alert');
      rowMsg.hidden = true;

      const editBtn = el('button', 'btn btn-quiet btn-sm', 'Edit');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => populateKalenderForm(item));

      const statusSel = el('select', 'admin-inline-select');
      statusSel.setAttribute('aria-label', `Status agenda ${item.nama_tampil}`);
      for (const st of ['Rencana', 'Ditunda', 'Batal']) {
        const opt = el('option', '', st);
        opt.value = st;
        if (st === item.status) opt.selected = true;
        statusSel.appendChild(opt);
      }

      const saveStatusBtn = el('button', 'btn btn-quiet btn-sm', 'Ubah Status');
      saveStatusBtn.type = 'button';
      saveStatusBtn.addEventListener('click', async () => {
        rowMsg.hidden = true;
        saveStatusBtn.disabled = true;
        saveStatusBtn.textContent = 'Menyimpan...';
        const { status, data } = await apiFetch('/api/admin?resource=kalender', {
          method: 'PATCH',
          body: JSON.stringify({ id: item.id, status: statusSel.value })
        });
        if (data.ok) {
          await loadDashboard();
        } else {
          saveStatusBtn.disabled = false;
          saveStatusBtn.textContent = 'Ubah Status';
          const prefix = status === 409 ? 'Konflik 409: ' : '';
          rowMsg.textContent = `${prefix}${data.error || 'Gagal memperbarui status agenda.'}`;
          rowMsg.hidden = false;
        }
      });

      actions.append(editBtn, statusSel, saveStatusBtn);

      if (kalenderState.pendingDeleteId === item.id) {
        const confirmDelBtn = el('button', 'btn btn-danger-quiet btn-sm', 'Konfirmasi Hapus');
        confirmDelBtn.type = 'button';
        confirmDelBtn.addEventListener('click', async () => {
          rowMsg.hidden = true;
          confirmDelBtn.disabled = true;
          confirmDelBtn.textContent = 'Menghapus...';
          const { data } = await apiFetch(`/api/admin?resource=kalender&id=${encodeURIComponent(item.id)}`, {
            method: 'DELETE',
            body: JSON.stringify({ id: item.id })
          });
          if (data.ok) {
            kalenderState.pendingDeleteId = '';
            if (calEditId && calEditId.value === item.id) {
              resetKalenderForm();
            }
            await loadDashboard();
          } else {
            confirmDelBtn.disabled = false;
            confirmDelBtn.textContent = 'Konfirmasi Hapus';
            rowMsg.textContent = data.error || 'Gagal menghapus agenda.';
            rowMsg.hidden = false;
          }
        });

        const cancelDelBtn = el('button', 'btn btn-quiet btn-sm', 'Batal');
        cancelDelBtn.type = 'button';
        cancelDelBtn.addEventListener('click', () => {
          kalenderState.pendingDeleteId = '';
          renderKalenderAdmin();
        });

        actions.append(confirmDelBtn, cancelDelBtn);
      } else {
        const deleteBtn = el('button', 'btn btn-danger-quiet btn-sm', 'Hapus');
        deleteBtn.type = 'button';
        deleteBtn.addEventListener('click', () => {
          kalenderState.pendingDeleteId = item.id;
          renderKalenderAdmin();
        });
        actions.appendChild(deleteBtn);
      }

      card.append(actions, rowMsg);
    }

    adminKalenderList.appendChild(card);
  }
}

async function loadKalenderAdmin() {
  if (!kalenderState.canRead) {
    renderKalenderAdmin();
    return;
  }
  kalenderState.loading = true;
  kalenderState.error = '';
  renderKalenderAdmin();
  try {
    const { data } = await apiFetch('/api/admin?resource=kalender');
    kalenderState.loading = false;
    if (!data.ok) {
      kalenderState.error = data.error || 'Gagal memuat kalender internal.';
    } else {
      kalenderState.items = Array.isArray(data.events) ? data.events : [];
      if (data.sheets_status) {
        renderSheetsSummaryStrip(data.sheets_status);
      }
    }
  } catch {
    kalenderState.loading = false;
    kalenderState.error = 'Gagal terhubung ke server saat memuat Kalender 2027.';
  }
  renderKalenderAdmin();
}

// ============================================================================
// PROKER APPROVAL WORKFLOW (v4)
// ============================================================================
function canMutateProgramRow(item) {
  if (prokerState.canPublish) return true;
  if (!prokerState.canDraft) return false;
  if (prokerState.user?.role === 'kadep') {
    return (
      item.unit === prokerState.user.unit_code &&
      (item.publish_status === 'draft' || item.publish_status === 'pending_review')
    );
  }
  return true;
}

function renderProkerAdmin() {
  if (!adminProkerList) return;
  adminProkerList.replaceChildren();

  if (!prokerState.canRead) {
    if (prokerCountBadge) prokerCountBadge.textContent = 'Terbatas';
    adminProkerList.appendChild(
      el('p', 'admin-rbac-notice', 'Peran kamu tidak memiliki izin membaca program kerja.')
    );
    return;
  }

  if (prokerState.loading) {
    if (prokerCountBadge) prokerCountBadge.textContent = 'Memuat...';
    adminProkerList.appendChild(el('p', 'loading-inline', 'Memuat daftar program kerja dan status persetujuan...'));
    return;
  }

  if (prokerState.error) {
    if (prokerCountBadge) prokerCountBadge.textContent = 'Gagal memuat';
    const errBox = el('div', 'form-status-box form-status-err');
    errBox.appendChild(el('strong', '', prokerState.error));
    const retryBtn = el('button', 'btn btn-quiet btn-sm', 'Coba Lagi');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => loadProkerAdmin());
    errBox.appendChild(retryBtn);
    adminProkerList.appendChild(errBox);
    return;
  }

  const total = prokerState.items.length;
  const q = prokerState.query.trim().toLowerCase();
  const filtered = prokerState.items.filter((p) => {
    const pubOk = prokerState.publishStatus === 'all' || p.publish_status === prokerState.publishStatus;
    const unitOk = prokerState.unit === 'all' || p.unit === prokerState.unit;
    const queryOk =
      !q ||
      String(p.nama || '').toLowerCase().includes(q) ||
      String(p.deskripsi || '').toLowerCase().includes(q) ||
      String(p.unit || '').toLowerCase().includes(q) ||
      String(p.unit_label || '').toLowerCase().includes(q);
    return pubOk && unitOk && queryOk;
  });

  if (prokerCountBadge) {
    prokerCountBadge.textContent =
      filtered.length !== total ? `${filtered.length} dari ${total} proker` : `${total} proker`;
  }

  if (total === 0) {
    adminProkerList.appendChild(el('p', 'empty-inline', 'Belum ada data program kerja di penyimpanan aktif.'));
    return;
  }

  if (filtered.length === 0) {
    adminProkerList.appendChild(
      el('p', 'empty-inline', 'Belum ada program kerja yang cocok dengan saringan status atau unit ini.')
    );
    return;
  }

  for (const item of filtered) {
    const card = el('article', 'admin-list-card');
    const head = el('div', 'admin-list-card-head');

    const titleWrap = el('div', 'admin-list-card-title');
    titleWrap.append(
      el('strong', '', `${item.unit} · ${item.nama}`),
      el('span', 'muted-xs', `${item.unit_label || item.unit} · ${item.status_jadwal}${item.tanggal_ringkas ? ` (${item.tanggal_ringkas})` : ''}`)
    );

    const pills = el('div', 'admin-pill-row');
    const pub = item.publish_status || 'published';
    const pubCls =
      pub === 'published'
        ? 'status-ok'
        : pub === 'pending_review'
          ? 'status-warn'
          : pub === 'draft'
            ? 'status-info'
            : 'status-neutral';
    pills.appendChild(el('span', `status-pill ${pubCls}`, pub));
    head.append(titleWrap, pills);

    card.append(head, el('p', 'admin-card-desc', item.deskripsi));
    if (item.approved_at) {
      card.appendChild(el('p', 'muted-xs', `Disetujui terbit: ${formatWitaDateTime(item.approved_at)}`));
    }

    const rowAllowed = canMutateProgramRow(item);
    const buttons = [];

    if (rowAllowed) {
      if (pub === 'draft') {
        buttons.push({ label: 'Ajukan Review', nextStatus: 'pending_review', cls: 'btn btn-quiet btn-sm' });
      }
      if (pub === 'pending_review' || (prokerState.canPublish && (pub === 'published' || pub === 'archived'))) {
        buttons.push({ label: 'Kembalikan ke Draft', nextStatus: 'draft', cls: 'btn btn-quiet btn-sm' });
      }
    }
    if (prokerState.canPublish) {
      if (pub !== 'published') {
        buttons.push({ label: 'Terbitkan', nextStatus: 'published', cls: 'btn btn-primary btn-sm' });
      }
      if (pub !== 'archived') {
        buttons.push({ label: 'Arsipkan', nextStatus: 'archived', cls: 'btn btn-quiet btn-sm' });
      }
    }

    if (buttons.length > 0) {
      const actions = el('div', 'admin-card-actions');
      const rowErr = el('p', 'inbox-item-error');
      rowErr.setAttribute('role', 'alert');
      rowErr.hidden = true;

      for (const spec of buttons) {
        const btn = el('button', spec.cls, spec.label);
        btn.type = 'button';
        btn.addEventListener('click', async () => {
          rowErr.hidden = true;
          if (prokerActionFeedback) prokerActionFeedback.hidden = true;
          btn.disabled = true;
          const prevLabel = btn.textContent;
          btn.textContent = 'Memproses...';
          const { data } = await apiFetch('/api/admin?resource=proker', {
            method: 'PATCH',
            body: JSON.stringify({ id: item.id, publish_status: spec.nextStatus })
          });
          if (data.ok) {
            setFeedbackBox(
              prokerActionFeedback,
              'ok',
              `Status "${item.nama}" berhasil diubah ke ${spec.nextStatus}.`
            );
            await loadDashboard();
          } else {
            btn.disabled = false;
            btn.textContent = prevLabel;
            rowErr.textContent = data.error || 'Gagal memperbarui status program kerja.';
            rowErr.hidden = false;
          }
        });
        actions.appendChild(btn);
      }

      card.append(actions, rowErr);
    }

    adminProkerList.appendChild(card);
  }
}

async function loadProkerAdmin() {
  if (!prokerState.canRead) {
    renderProkerAdmin();
    return;
  }
  prokerState.loading = true;
  prokerState.error = '';
  renderProkerAdmin();
  try {
    const { data } = await apiFetch('/api/admin?resource=proker');
    prokerState.loading = false;
    if (!data.ok) {
      prokerState.error = data.error || 'Gagal memuat daftar program kerja.';
    } else {
      prokerState.items = Array.isArray(data.programs) ? data.programs : [];
    }
  } catch {
    prokerState.loading = false;
    prokerState.error = 'Gagal terhubung ke server saat memuat program kerja.';
  }
  renderProkerAdmin();
}

// ============================================================================
// ATTENDANCE QR SESSIONS & VERIFIER (v4)
// ============================================================================
function renderAbsensiAdmin() {
  if (!adminAbsensiList || !adminAbsensiCheckins) return;
  adminAbsensiList.replaceChildren();
  adminAbsensiCheckins.replaceChildren();

  if (!absensiState.canRead) {
    if (absensiSessionCount) absensiSessionCount.textContent = 'Terbatas';
    adminAbsensiList.appendChild(
      el('p', 'admin-rbac-notice', 'Peran kamu tidak memiliki akses melihat sesi absensi QR.')
    );
    return;
  }

  if (absensiState.loading) {
    if (absensiSessionCount) absensiSessionCount.textContent = 'Memuat...';
    adminAbsensiList.appendChild(el('p', 'loading-inline', 'Memuat sesi absensi QR...'));
    return;
  }

  if (absensiState.error) {
    if (absensiSessionCount) absensiSessionCount.textContent = 'Gagal memuat';
    const errBox = el('div', 'form-status-box form-status-err');
    errBox.appendChild(el('strong', '', absensiState.error));
    const retryBtn = el('button', 'btn btn-quiet btn-sm', 'Coba Lagi');
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => loadAbsensiAdmin());
    errBox.appendChild(retryBtn);
    adminAbsensiList.appendChild(errBox);
    return;
  }

  const sessions = absensiState.sessions;
  const checkins = absensiState.checkins;
  if (absensiSessionCount) absensiSessionCount.textContent = `${sessions.length} sesi`;
  if (absensiCheckinCount) absensiCheckinCount.textContent = `${checkins.length} catatan`;

  if (!sessions.length) {
    adminAbsensiList.appendChild(
      el('p', 'empty-inline', 'Belum ada sesi absensi QR. Buat sesi baru di panel atas kalau perlu presensi rapat.')
    );
  } else {
    for (const s of sessions) {
      const card = el('article', 'admin-list-card');
      const head = el('div', 'admin-list-card-head');
      const titleWrap = el('div', 'admin-list-card-title');
      titleWrap.append(
        el('strong', '', s.title),
        el('span', 'muted-xs', `ID Sesi: ${s.id}`)
      );
      const pills = el('div', 'admin-pill-row');
      pills.appendChild(el('span', 'status-pill status-neutral', s.unit_code || 'Lintas Unit'));
      pills.appendChild(el('span', 'status-pill status-info', `${s.checkin_count ?? 0} hadir`));
      head.append(titleWrap, pills);

      card.append(
        head,
        el('p', 'admin-card-meta', `Mulai: ${formatWitaDateTime(s.starts_at)} · Berakhir: ${formatWitaDateTime(s.expires_at)}`)
      );

      if (s.qr_payload && (s.qr_data_uri || s.qr_svg)) {
        const qrBlock = el('div', 'absensi-qr-block');
        const qrFrame = el('div', 'absensi-qr-frame');
        const img = el('img', 'absensi-qr-img');
        img.alt = `QR Absensi ${s.title}`;
        img.width = 168;
        img.height = 168;
        img.decoding = 'async';
        img.src = s.qr_data_uri || `data:image/svg+xml;utf8,${encodeURIComponent(s.qr_svg)}`;
        qrFrame.appendChild(img);

        const qrInfo = el('div', 'absensi-qr-info');
        const payloadCode = el('code', 'absensi-payload-code', s.qr_payload);
        const btnRow = el('div', 'admin-card-actions');
        const copyStatus = el('span', 'muted-xs');
        copyStatus.setAttribute('aria-live', 'polite');

        const copyBtn = el('button', 'btn btn-quiet btn-sm', 'Salin Payload QR');
        copyBtn.type = 'button';
        copyBtn.addEventListener('click', async () => {
          try {
            if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(s.qr_payload);
              copyStatus.textContent = 'Payload QR disalin.';
            } else {
              copyStatus.textContent = 'Salin manual dari kotak payload di atas.';
            }
          } catch {
            copyStatus.textContent = 'Salin manual dari kotak payload di atas.';
          }
        });

        const fillVerifyBtn = el('button', 'btn btn-primary btn-sm', 'Isi ke Verifikator');
        fillVerifyBtn.type = 'button';
        fillVerifyBtn.addEventListener('click', () => {
          if (absensiQrPayload) {
            absensiQrPayload.value = s.qr_payload;
            absensiQrPayload.focus();
          }
          if (absensiVerifyFeedback) absensiVerifyFeedback.hidden = true;
        });

        btnRow.append(copyBtn, fillVerifyBtn);
        qrInfo.append(payloadCode, btnRow, copyStatus);
        qrBlock.append(qrFrame, qrInfo);
        card.appendChild(qrBlock);
      } else {
        card.appendChild(
          el(
            'p',
            'admin-rbac-notice',
            'Kode QR dan payload sesi hanya ditampilkan untuk BPH Inti, ICRC, Sekretaris Umum, atau Kepala Departemen terkait. Minta payload QR ke panitia untuk verifikasi hadir.'
          )
        );
      }

      adminAbsensiList.appendChild(card);
    }
  }

  if (!checkins.length) {
    adminAbsensiCheckins.appendChild(
      el('p', 'empty-inline', 'Belum ada catatan check-in absensi QR di sesi aktif.')
    );
  } else {
    for (const c of checkins) {
      const row = el('div', 'absensi-checkin-row');
      const left = el('div', 'stack-xs');
      left.append(
        el('strong', '', c.session_title || c.session_id),
        el('span', 'muted-xs', `${c.actor_label || 'Pengurus'} (${c.actor_role || '-'})${c.unit_code ? ` · ${c.unit_code}` : ''}`)
      );
      row.append(left, el('span', 'muted-xs', formatWitaDateTime(c.checked_in_at)));
      adminAbsensiCheckins.appendChild(row);
    }
  }
}

async function loadAbsensiAdmin() {
  if (!absensiState.canRead) {
    renderAbsensiAdmin();
    return;
  }
  absensiState.loading = true;
  absensiState.error = '';
  renderAbsensiAdmin();
  try {
    const { data } = await apiFetch('/api/admin?resource=absensi');
    absensiState.loading = false;
    if (!data.ok) {
      absensiState.error = data.error || 'Gagal memuat daftar sesi absensi QR.';
    } else {
      absensiState.sessions = Array.isArray(data.sessions) ? data.sessions : [];
      absensiState.checkins = Array.isArray(data.checkins) ? data.checkins : [];
    }
  } catch {
    absensiState.loading = false;
    absensiState.error = 'Gagal terhubung ke server saat memuat sesi absensi QR.';
  }
  renderAbsensiAdmin();
}

// ============================================================================
// EVENT LISTENERS & BOOTSTRAP
// ============================================================================
inboxStatusBar?.querySelectorAll('[data-inbox-status]').forEach((btn) => {
  btn.addEventListener('click', () => {
    inboxState.status = btn.dataset.inboxStatus || 'all';
    inboxStatusBar.querySelectorAll('[data-inbox-status]').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    renderAspirasiInbox();
  });
});

inboxUnitFilter?.addEventListener('change', (e) => {
  inboxState.unit = e.target.value || 'all';
  renderAspirasiInbox();
});

inboxSearch?.addEventListener('input', (e) => {
  inboxState.query = e.target.value || '';
  renderAspirasiInbox();
});

calSearchInput?.addEventListener('input', (e) => {
  kalenderState.query = e.target.value || '';
  renderKalenderAdmin();
});

calFilterStatus?.addEventListener('change', (e) => {
  kalenderState.filterStatus = e.target.value || 'all';
  renderKalenderAdmin();
});

calCancelEditBtn?.addEventListener('click', () => {
  resetKalenderForm();
  if (kalenderCrudFeedback) kalenderCrudFeedback.hidden = true;
});

calCheckDraftBtn?.addEventListener('click', async () => {
  if (!kalenderCrudFeedback) return;
  calCheckDraftBtn.disabled = true;
  calCheckDraftBtn.textContent = 'Memeriksa...';
  const payload = buildKalenderDraftPayload();
  if (calEditId?.value) {
    payload.exclude_id = calEditId.value;
  }

  try {
    const { data } = await apiFetch('/api/admin?resource=kalender-check', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (!data.ok || !data.can_schedule) {
      const lines = (data.findings || []).map((f) => `[${String(f.severity || '').toUpperCase()}] ${f.message}`);
      setFeedbackBox(kalenderCrudFeedback, 'err', data.verdict || data.error || 'Draf ditolak.', lines);
    } else if (String(data.verdict || '').startsWith('CATATAN')) {
      const lines = (data.findings || []).map((f) => `[${String(f.severity || '').toUpperCase()}] ${f.message}`);
      setFeedbackBox(kalenderCrudFeedback, 'warn', data.verdict, lines);
    } else {
      const lines = (data.findings || []).map((f) => `[${String(f.severity || '').toUpperCase()}] ${f.message}`);
      setFeedbackBox(kalenderCrudFeedback, 'ok', data.verdict, lines);
    }
  } catch {
    setFeedbackBox(kalenderCrudFeedback, 'err', 'Gagal memeriksa bentrok draf kalender.');
  } finally {
    calCheckDraftBtn.disabled = false;
    calCheckDraftBtn.textContent = 'Cek Bentrok 4 Aturan';
  }
});

kalenderCrudForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!calSaveBtn) return;
  const isEdit = Boolean(calEditId && calEditId.value.trim());
  const payload = buildKalenderDraftPayload();
  if (isEdit) {
    payload.id = calEditId.value.trim();
  }

  calSaveBtn.disabled = true;
  calSaveBtn.textContent = 'Menyimpan...';
  if (kalenderCrudFeedback) {
    kalenderCrudFeedback.hidden = false;
    kalenderCrudFeedback.className = 'notice-box';
    kalenderCrudFeedback.textContent = 'Menyimpan agenda ke Kalender 2027...';
  }

  try {
    const { status, data } = await apiFetch('/api/admin?resource=kalender', {
      method: isEdit ? 'PATCH' : 'POST',
      body: JSON.stringify(payload)
    });

    if (!data.ok) {
      const lines = (data.findings || []).map((f) => `[${String(f.severity || '').toUpperCase()}] ${f.message}`);
      const headline = status === 409 ? `Konflik 409: ${data.error}` : (data.error || 'Gagal menyimpan agenda.');
      setFeedbackBox(kalenderCrudFeedback, 'err', headline, lines);
      return;
    }

    const lines = (data.findings || []).map((f) => `[${String(f.severity || '').toUpperCase()}] ${f.message}`);
    const hasWarn = (data.findings || []).some((f) => f.severity === 'warning' || f.severity === 'note');
    const savedName = data.record?.nama_tampil || payload.nama_tampil;
    setFeedbackBox(
      kalenderCrudFeedback,
      hasWarn ? 'warn' : 'ok',
      isEdit ? `Agenda "${savedName}" berhasil diperbarui.` : `Agenda "${savedName}" berhasil ditambahkan ke Kalender 2027.`,
      lines
    );
    resetKalenderForm();
    await loadDashboard();
  } catch {
    setFeedbackBox(kalenderCrudFeedback, 'err', 'Gagal terhubung ke server saat menyimpan agenda.');
  } finally {
    calSaveBtn.disabled = false;
    calSaveBtn.textContent = calEditId?.value ? 'Simpan Perubahan' : 'Simpan Agenda';
  }
});

prokerPublishStatusBar?.querySelectorAll('[data-proker-pub-status]').forEach((btn) => {
  btn.addEventListener('click', () => {
    prokerState.publishStatus = btn.dataset.prokerPubStatus || 'all';
    prokerPublishStatusBar.querySelectorAll('[data-proker-pub-status]').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    renderProkerAdmin();
  });
});

prokerUnitFilter?.addEventListener('change', (e) => {
  prokerState.unit = e.target.value || 'all';
  renderProkerAdmin();
});

prokerCrudSearch?.addEventListener('input', (e) => {
  prokerState.query = e.target.value || '';
  renderProkerAdmin();
});

prokerCreateForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!prokerCreateBtn) return;
  prokerCreateBtn.disabled = true;
  prokerCreateBtn.textContent = 'Menyimpan...';
  if (prokerCrudFeedback) {
    prokerCrudFeedback.hidden = false;
    prokerCrudFeedback.className = 'notice-box';
    prokerCrudFeedback.textContent = 'Menyimpan draf program kerja...';
  }

  const effectiveUnit =
    activeUser?.role === 'kadep' && activeUser?.unit_code ? activeUser.unit_code : prokerUnit?.value || 'BPH';
  const payload = {
    unit: effectiveUnit,
    nama: prokerNama?.value.trim() || '',
    status_jadwal: prokerScheduleStatus?.value || 'Belum Dijadwalkan',
    tanggal_ringkas: prokerTanggalRingkas?.value.trim() || null,
    deskripsi: prokerDeskripsi?.value.trim() || '',
    publish_status: prokerInitialPublishStatus?.value || 'draft'
  };

  try {
    const { data } = await apiFetch('/api/admin?resource=proker', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (!data.ok) {
      setFeedbackBox(prokerCrudFeedback, 'err', data.error || 'Gagal menyimpan draf program kerja.');
      return;
    }
    setFeedbackBox(
      prokerCrudFeedback,
      'ok',
      `Program kerja "${data.record?.nama || payload.nama}" tersimpan dengan status ${data.record?.publish_status || payload.publish_status}.`
    );
    if (prokerNama) prokerNama.value = '';
    if (prokerTanggalRingkas) prokerTanggalRingkas.value = '';
    if (prokerDeskripsi) prokerDeskripsi.value = '';
    await loadDashboard();
  } catch {
    setFeedbackBox(prokerCrudFeedback, 'err', 'Gagal terhubung ke server saat membuat program kerja.');
  } finally {
    prokerCreateBtn.disabled = false;
    prokerCreateBtn.textContent = 'Simpan Draf Proker';
  }
});

absensiCreateForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!absensiCreateBtn) return;
  absensiCreateBtn.disabled = true;
  absensiCreateBtn.textContent = 'Membuat sesi...';
  if (absensiCreateFeedback) {
    absensiCreateFeedback.hidden = false;
    absensiCreateFeedback.className = 'notice-box';
    absensiCreateFeedback.textContent = 'Membuat sesi absensi QR...';
  }

  const effectiveUnit =
    activeUser?.role === 'kadep' && activeUser?.unit_code
      ? activeUser.unit_code
      : (absensiUnit?.value || null);
  const payload = {
    title: absensiTitle?.value.trim() || '',
    unit_code: effectiveUnit,
    starts_at: absensiStartsAt?.value.trim() || '',
    expires_at: absensiExpiresAt?.value.trim() || ''
  };

  try {
    const { data } = await apiFetch('/api/admin?resource=absensi', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (!data.ok) {
      setFeedbackBox(absensiCreateFeedback, 'err', data.error || 'Gagal membuat sesi absensi QR.');
      return;
    }
    setFeedbackBox(
      absensiCreateFeedback,
      'ok',
      `Sesi "${data.session?.title || payload.title}" berhasil dibuat. QR siap dipindai.`,
      data.session?.qr_payload ? [`Payload QR: ${data.session.qr_payload}`] : []
    );
    if (absensiTitle) absensiTitle.value = '';
    await loadDashboard();
  } catch {
    setFeedbackBox(absensiCreateFeedback, 'err', 'Gagal terhubung ke server saat membuat sesi absensi QR.');
  } finally {
    absensiCreateBtn.disabled = false;
    absensiCreateBtn.textContent = 'Buat Sesi QR';
  }
});

absensiVerifyForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!absensiVerifyBtn) return;
  absensiVerifyBtn.disabled = true;
  absensiVerifyBtn.textContent = 'Memverifikasi...';
  if (absensiVerifyFeedback) {
    absensiVerifyFeedback.hidden = false;
    absensiVerifyFeedback.className = 'notice-box';
    absensiVerifyFeedback.textContent = 'Memverifikasi token QR absensi...';
  }

  const qrPayload = absensiQrPayload?.value.trim() || '';
  try {
    const { data } = await apiFetch('/api/admin?resource=absensi-verify', {
      method: 'POST',
      body: JSON.stringify({ qr_payload: qrPayload })
    });
    if (!data.ok) {
      setFeedbackBox(absensiVerifyFeedback, 'err', data.error || 'Token QR absensi tidak valid.');
      return;
    }
    if (data.already_checked_in) {
      setFeedbackBox(
        absensiVerifyFeedback,
        'warn',
        `Sudah tercatat hadir pada sesi "${data.session_title}".`,
        [
          `Waktu check-in: ${formatWitaDateTime(data.checked_in_at)}`,
          data.persistence_note || ''
        ].filter(Boolean)
      );
    } else {
      setFeedbackBox(
        absensiVerifyFeedback,
        'ok',
        `Kehadiran terverifikasi untuk sesi "${data.session_title}".`,
        [
          `Waktu check-in: ${formatWitaDateTime(data.checked_in_at)}`,
          data.persistence_note || ''
        ].filter(Boolean)
      );
    }
    await loadDashboard();
  } catch {
    setFeedbackBox(absensiVerifyFeedback, 'err', 'Gagal terhubung ke server saat memverifikasi QR.');
  } finally {
    absensiVerifyBtn.disabled = false;
    absensiVerifyBtn.textContent = 'Verifikasi & Catat Kehadiran';
  }
});

async function loadDashboard() {
  try {
    const { status, data } = await apiFetch('/api/admin?resource=overview');
    if (status === 401 || !data.ok) {
      setToken('');
      showLogin(status === 401 ? '' : data.error);
      return;
    }
    renderOverview(data);
    await Promise.allSettled([
      loadKalenderAdmin(),
      loadProkerAdmin(),
      loadAbsensiAdmin()
    ]);
  } catch {
    showLogin('Gagal terhubung ke server portal. Coba muat ulang halaman ya.');
  }
}

roleSelect?.addEventListener('change', syncUnitVisibility);

passphraseInput?.addEventListener('input', () => {
  passphraseInput.removeAttribute('aria-invalid');
  loginError.hidden = true;
});

loginForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.hidden = true;
  passphraseInput?.removeAttribute('aria-invalid');
  const submitBtn = document.getElementById('adminLoginSubmit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Memeriksa...';

  const role = roleSelect.value;
  const payload = {
    name: document.getElementById('adminName').value,
    role,
    passphrase: passphraseInput ? passphraseInput.value : ''
  };
  if (role === 'kadep' && unitSelect?.value) {
    payload.unit_code = unitSelect.value;
  }

  const { data } = await apiFetch('/api/admin?action=login', {
    method: 'POST',
    body: JSON.stringify(payload)
  });

  submitBtn.disabled = false;
  submitBtn.textContent = 'Masuk Portal';

  if (!data.ok) {
    loginError.textContent = data.error || 'Gagal masuk. Cek lagi kata sandinya ya.';
    loginError.hidden = false;
    passphraseInput?.setAttribute('aria-invalid', 'true');
    passphraseInput?.focus();
    return;
  }

  setToken(data.token);
  if (passphraseInput) {
    passphraseInput.value = '';
    passphraseInput.removeAttribute('aria-invalid');
  }
  showLoading();
  await loadDashboard();
});

logoutBtn?.addEventListener('click', async () => {
  const token = getToken();
  logoutBtn.disabled = true;
  try {
    if (token) {
      await fetch('/api/admin?action=logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({})
      }).catch(() => {});
    }
  } finally {
    setToken('');
    showLogin();
    logoutBtn.disabled = false;
  }
});

refreshBtn?.addEventListener('click', async () => {
  refreshBtn.disabled = true;
  refreshBtn.textContent = 'Memuat ulang...';
  try {
    await loadDashboard();
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = 'Muat Ulang';
  }
});

syncPreviewBtn?.addEventListener('click', async () => {
  if (!syncPreviewResult) return;
  syncPreviewBtn.disabled = true;
  syncPreviewBtn.textContent = 'Memeriksa data...';
  syncPreviewResult.hidden = false;
  syncPreviewResult.replaceChildren(el('p', 'muted-text', 'Lagi menjalankan validasi sinkronisasi data 2027...'));

  const { data } = await apiFetch('/api/admin?resource=sync-preview', {
    method: 'POST',
    body: JSON.stringify({})
  });

  syncPreviewBtn.disabled = false;
  syncPreviewBtn.textContent = 'Pratinjau Sinkronisasi Data';
  syncPreviewResult.replaceChildren();

  if (!data.ok) {
    syncPreviewResult.appendChild(el('p', 'field-error', data.error || 'Gagal menjalankan pratinjau sinkronisasi.'));
    return;
  }

  const summaryText =
    data.summary?.headline ||
    (typeof data.summary?.passed === 'number' && typeof data.summary?.total === 'number'
      ? `Pratinjau Sinkronisasi Data 2027: ${data.summary.passed}/${data.summary.total} pemeriksaan lulus (${data.summary.total_proker ?? '-'} proker, ${data.summary.total_agenda_publik ?? '-'} agenda publik)`
      : 'Hasil Pratinjau Sinkronisasi Data 2027');
  const title = el('strong', '', summaryText);
  syncPreviewResult.appendChild(title);

  if (Array.isArray(data.checks)) {
    const ul = el('ul', 'plain-list');
    for (const c of data.checks) {
      const checkTitle = typeof c === 'string' ? c : (c.label || c.name || c.check || c.id || 'Pemeriksaan');
      const label = typeof c === 'string' ? c : `${checkTitle}: ${c.ok === false ? 'GAGAL' : 'LULUS'}${c.detail ? ` (${c.detail})` : ''}`;
      ul.appendChild(el('li', '', label));
    }
    syncPreviewResult.appendChild(ul);
  } else if (data.checks && typeof data.checks === 'object') {
    const ul = el('ul', 'plain-list');
    for (const [k, v] of Object.entries(data.checks)) {
      ul.appendChild(el('li', '', `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`));
    }
    syncPreviewResult.appendChild(ul);
  }

  const sheets = normalizeExternalSheets(data.external_sheets || data.sheets_status);
  if (sheets.length) {
    const sheetWrap = el('div', 'sync-sheet-group');
    sheetWrap.appendChild(el('strong', '', 'Status 3 Spreadsheet Terpisah'));
    const sheetList = el('ul', 'sync-sheet-list');
    for (const s of sheets) {
      const li = el('li', 'sync-sheet-item');
      const left = el('div', 'stack-xs');
      left.appendChild(el('strong', '', s.name));
      if (s.detail) left.appendChild(el('span', 'muted-xs', s.detail));
      const badgeCol = el('div', 'admin-sheet-badges');
      badgeCol.appendChild(el('span', `status-pill ${s.pillClass}`, s.badgeText));
      if (s.mirrorBadgeText) {
        badgeCol.appendChild(el('span', `status-pill ${s.mirrorPillClass}`, s.mirrorBadgeText));
      }
      li.append(left, badgeCol);
      sheetList.appendChild(li);
    }
    sheetWrap.appendChild(sheetList);
    syncPreviewResult.appendChild(sheetWrap);
  }
});

conflictForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  conflictResult.hidden = false;
  conflictResult.className = 'notice-box';
  conflictResult.textContent = 'Memeriksa irisan jadwal...';
  const { data } = await apiFetch('/api/admin?resource=kalender-check', {
    method: 'POST',
    body: JSON.stringify({
      nama_tampil: document.getElementById('draftName').value,
      tanggal_mulai: document.getElementById('draftStart').value,
      tanggal_selesai: document.getElementById('draftEnd').value,
      jenis_kegiatan: document.getElementById('draftKind').value,
      kepastian_tanggal: document.getElementById('draftCertainty').value,
      group_opsi: document.getElementById('draftGroupOpsi')?.value.trim() || null,
      status: document.getElementById('draftStatus')?.value || 'Rencana'
    })
  });

  conflictResult.replaceChildren();
  if (!data.ok || !data.can_schedule) {
    conflictResult.className = 'form-status-box form-status-err';
  } else if (String(data.verdict || '').startsWith('CATATAN')) {
    conflictResult.className = 'form-status-box form-status-warn';
  } else {
    conflictResult.className = 'form-status-box form-status-ok';
  }

  if (!data.ok) {
    conflictResult.appendChild(el('strong', '', data.error || 'Gagal memeriksa.'));
    return;
  }
  conflictResult.appendChild(el('strong', '', data.verdict));
  if (data.findings?.length) {
    const ul = el('ul', 'plain-list');
    for (const f of data.findings) {
      ul.appendChild(el('li', '', `[${f.severity.toUpperCase()}] ${f.message}`));
    }
    conflictResult.appendChild(ul);
  }
});

if (getToken()) {
  showLoading();
  loadDashboard();
} else {
  showLogin();
}
