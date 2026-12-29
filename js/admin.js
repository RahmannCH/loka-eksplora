const TOKEN_KEY = 'loka_admin_token_v1';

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
const auditList = document.getElementById('adminAuditList');
const refreshBtn = document.getElementById('adminRefreshBtn');
const syncPreviewBtn = document.getElementById('adminSyncPreviewBtn');
const syncPreviewResult = document.getElementById('adminSyncPreviewResult');
const conflictForm = document.getElementById('conflictCheckForm');
const conflictResult = document.getElementById('conflictCheckResult');

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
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
  if (syncPreviewResult) syncPreviewResult.hidden = true;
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

function renderOverview(payload) {
  if (loadingSection) loadingSection.hidden = true;
  loginSection.hidden = true;
  appSection.hidden = false;
  logoutBtn.hidden = false;
  userBadge.hidden = false;

  const unitSuffix = payload.user.unit_code ? ` · ${payload.user.unit_code}` : '';
  userBadge.textContent = `${payload.user.name} (${payload.user.role_label}${unitSuffix})`;
  storageBadge.textContent = `Mode: ${payload.storage_mode}`;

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
  const canUpdate = perms.includes('aspirasi:update');
  aspirasiList.replaceChildren();

  if (payload.aspirasi === null) {
    inboxCount.textContent = 'Terbatas';
    aspirasiList.appendChild(
      el('p', 'admin-rbac-notice', 'Peran kamu tidak memiliki izin melihat kotak masuk aspirasi.')
    );
  } else {
    inboxCount.textContent = `${payload.aspirasi.length} pesan`;
    if (!payload.aspirasi.length) {
      const emptyMsg =
        payload.user.role === 'kadep' && payload.user.unit_code
          ? `Belum ada aspirasi masuk untuk unit ${payload.user.unit_code}.`
          : 'Belum ada aspirasi masuk pada penyimpanan aktif.';
      aspirasiList.appendChild(el('p', 'empty-inline', emptyMsg));
    } else {
      for (const item of payload.aspirasi) {
        const box = el('article', 'inbox-item');
        const head = el('div', 'inbox-head');
        head.append(
          el('strong', '', `${item.ticket_code} · Tujuan ${item.target_unit}`),
          el('span', `status-pill status-${item.status === 'selesai' ? 'ok' : 'info'}`, item.status)
        );
        const sender = item.is_anonymous ? 'Pengirim: Anonim' : `Pengirim: ${item.sender_name}`;
        box.append(head, el('p', 'inbox-msg', item.message), el('p', 'muted-xs', sender));

        if (item.internal_note) {
          box.appendChild(el('p', 'inbox-existing-note', `Catatan internal: ${item.internal_note}`));
        }

        if (canUpdate) {
          const noteWrap = el('div', 'inbox-note-row');
          const noteId = `note-${String(item.id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
          const noteLabel = el('label', 'sr-only', `Catatan internal ${item.ticket_code}`);
          noteLabel.setAttribute('for', noteId);

          const noteInput = el('input', 'inbox-note-input');
          noteInput.id = noteId;
          noteInput.type = 'text';
          noteInput.maxLength = 500;
          noteInput.placeholder = 'Catatan internal tindak lanjut (opsional)...';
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
  }

  // Audit logs (handle null when RBAC denies audit:read)
  auditList.replaceChildren();
  if (payload.audit_logs === null) {
    auditList.appendChild(
      el('p', 'admin-rbac-notice', 'Catatan audit log terbatas untuk peran BPH Inti dan ICRC.')
    );
  } else if (!payload.audit_logs.length) {
    auditList.appendChild(el('p', 'empty-inline', 'Belum ada catatan audit pada sesi penyimpanan ini.'));
  } else {
    for (const log of payload.audit_logs) {
      const row = el('div', 'audit-row');
      row.append(
        el('strong', '', `${log.action} (${log.entity_type})`),
        el('span', 'muted-xs', `${log.actor_label || log.actor_role} · ${new Date(log.created_at).toLocaleString('id-ID', { timeZone: 'Asia/Makassar' })} WITA`)
      );
      auditList.appendChild(row);
    }
  }
}

async function loadDashboard() {
  try {
    const { status, data } = await apiFetch('/api/admin?resource=overview');
    if (status === 401 || !data.ok) {
      setToken('');
      showLogin(status === 401 ? '' : data.error);
      return;
    }
    renderOverview(data);
  } catch {
    showLogin('Gagal terhubung ke server portal. Coba muat ulang halaman.');
  }
}

roleSelect?.addEventListener('change', syncUnitVisibility);

loginForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginError.hidden = true;
  const submitBtn = document.getElementById('adminLoginSubmit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Memeriksa...';

  const role = roleSelect.value;
  const payload = {
    name: document.getElementById('adminName').value,
    role,
    passphrase: document.getElementById('adminPassphrase').value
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
    loginError.textContent = data.error || 'Gagal masuk.';
    loginError.hidden = false;
    return;
  }

  setToken(data.token);
  document.getElementById('adminPassphrase').value = '';
  showLoading();
  await loadDashboard();
});

logoutBtn?.addEventListener('click', () => {
  setToken('');
  showLogin();
});

refreshBtn?.addEventListener('click', () => loadDashboard());

syncPreviewBtn?.addEventListener('click', async () => {
  if (!syncPreviewResult) return;
  syncPreviewBtn.disabled = true;
  syncPreviewBtn.textContent = 'Memeriksa data...';
  syncPreviewResult.hidden = false;
  syncPreviewResult.replaceChildren(el('p', 'muted-text', 'Menjalankan validasi sinkronisasi data 2027...'));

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
});

conflictForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  conflictResult.hidden = false;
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
