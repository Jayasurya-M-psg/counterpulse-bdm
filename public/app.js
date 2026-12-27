'use strict';

const OFFLINE_QUEUE_KEY = 'counterpulse_offline_visits_v1';
const WEEK_PLAN_KEY = 'counterpulse_week_plan_v1';
const BDM_SESSION_KEY = 'counterpulse_bdm_session_v1';
const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SUPPORT_OPTIONS = [
  'None needed',
  'Margin/scheme push',
  'Priority stock allocation',
  'EMI/finance tie-up',
  'Display/demo fix',
  'Manager follow-up call',
];

const state = {
  mode: 'bdm',
  meta: null,
  selectedBdm: 'BDM002', // Default to Madurai (Prakash M) — showcases wall-sharing & drop stories
  beatView: 'list', // list | week
  beatFilter: 'all',
  beatSearch: '',
  beatDedup: false,
  beatData: null,
  selectedOutletCode: null,
  outletDetail: null,
  outletTab: 'visit', // visit | history | raw
  nearbyCandidates: null,
  checkInSession: null, // { outletCode, checkInAt, verificationMethod, gpsDistanceM, liveGpsStatus, liveGpsMessage, wallConfirmed, disambiguationNote, supportAgreed, answers, notes }
  signedInBdm: null,
  lastSavedVisit: null,
  mgrData: null,
  mgrTab: 'overview', // overview | team | evidence
  mgrFlag: 'all',
  mgrBdm: 'all',
  mgrTown: 'Madurai',
  mgrDedupChart: false,
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function haversineMetersClient(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function getSavedBdmSession() {
  try {
    const raw = localStorage.getItem(BDM_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function setSavedBdmSession(bdmCode) {
  state.signedInBdm = bdmCode || null;
  try {
    if (bdmCode) localStorage.setItem(BDM_SESSION_KEY, JSON.stringify({ bdmCode, signedInAt: new Date().toISOString() }));
    else localStorage.removeItem(BDM_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
  updateAuthButton();
}

function updateAuthButton() {
  const btn = document.getElementById('auth-btn');
  if (!btn) return;
  if (state.signedInBdm) {
    btn.textContent = `Account · ${state.signedInBdm}`;
    btn.classList.remove('btn-outline');
    btn.classList.add('btn-primary');
  } else {
    btn.textContent = 'Sign in';
    btn.classList.add('btn-outline');
    btn.classList.remove('btn-primary');
  }
}

function openLoginModal() {
  const modal = document.getElementById('login-modal');
  const errEl = document.getElementById('login-error');
  const sessBar = document.getElementById('login-signed-in-bar');
  const sessTxt = document.getElementById('login-session-text');
  const grid = document.getElementById('login-bdm-grid');
  errEl.classList.add('hidden');
  document.getElementById('login-code-input').value = '';

  if (state.signedInBdm && state.meta) {
    const b = state.meta.bdms.find((x) => x.code === state.signedInBdm);
    sessTxt.textContent = b ? `Signed in as ${b.name} (${b.code} · ${b.territory})` : `Signed in as ${state.signedInBdm}`;
    sessBar.classList.remove('hidden');
  } else {
    sessBar.classList.add('hidden');
  }

  if (state.meta) {
    grid.innerHTML = state.meta.bdms
      .map(
        (b) => `<button type="button" class="login-bdm-card${state.selectedBdm === b.code ? ' active' : ''}" data-login-code="${esc(b.code)}">
          <strong>${esc(b.name)}</strong>
          <span>${esc(b.code)} · ${esc(b.territory)}</span>
          <span class="muted">${b.uniqueOutletsAssigned} outlets${!b.phoneValid ? ' · Phone missing' : ''}</span>
        </button>`
      )
      .join('');
    grid.querySelectorAll('.login-bdm-card').forEach((card) => {
      card.addEventListener('click', () => signInAsBdm(card.dataset.loginCode));
    });
  }

  modal.classList.remove('hidden');
  document.getElementById('login-code-input').focus();
}

function closeLoginModal() {
  document.getElementById('login-modal').classList.add('hidden');
}

async function signInAsBdm(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  const errEl = document.getElementById('login-error');
  const bdm = state.meta && state.meta.bdms.find((b) => b.code.toUpperCase() === code);
  if (!bdm) {
    errEl.textContent = `Unknown BDM code "${code}". Try BDM001 through BDM012.`;
    errEl.classList.remove('hidden');
    return;
  }
  setSavedBdmSession(bdm.code);
  state.selectedBdm = bdm.code;
  document.getElementById('bdm-select').value = bdm.code;
  state.selectedOutletCode = null;
  state.outletDetail = null;
  state.lastSavedVisit = null;
  state.checkInSession = null;
  closeLoginModal();
  setMode('bdm');
  renderEmptyCounter();
  await loadBeat();
  showToast(`Signed in as ${bdm.name} (${bdm.territory})`);
}

function fmtINR(num) {
  const n = Number(num) || 0;
  if (n === 0) return '₹0';
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)} L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

function fmtMonth(m) {
  const names = { '02': 'Feb', '03': 'Mar', '04': 'Apr', '05': 'May', '06': 'Jun', '07': 'Jul' };
  const parts = (m || '').split('-');
  return parts.length === 2 ? `${names[parts[1]] || parts[1]} '${parts[0].slice(2)}` : m;
}

function segmentBadgeClass(seg) {
  if (seg === 'At Risk') return 'badge-danger';
  if (seg === 'Dormant Bleeder') return 'badge-warn';
  if (seg === 'Cooling') return 'badge-blue';
  if (seg === 'Healthy') return 'badge-success';
  return 'badge-slate';
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

function sparklineHtml(series) {
  const max = Math.max(...series.map((s) => s.units), 1);
  return `<div class="sparkline" title="${series.map((s) => `${fmtMonth(s.month)}: ${s.units}u`).join(' · ')}">${series
    .map((s, idx) => {
      const h = s.units === 0 ? 2 : Math.max(3, Math.round((s.units / max) * 18));
      const cls = `spark-bar${s.units === 0 ? ' zero' : ''}${idx === series.length - 1 ? ' last' : ''}`;
      return `<div class="${cls}" style="height:${h}px"></div>`;
    })
    .join('')}</div>`;
}

function billingBarSvg(series, height = 130) {
  const w = 520;
  const h = height;
  const padL = 42;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const maxVal = Math.max(...series.map((s) => s.units), 1);
  const bw = (w - padL - padR) / series.length;
  const bars = series
    .map((s, i) => {
      const bh = ((s.units / maxVal) * (h - padT - padB)) || 0;
      const x = padL + i * bw + bw * 0.2;
      const y = h - padB - bh;
      const barW = bw * 0.6;
      const fill = i === series.length - 1 ? (s.units === 0 ? '#dc2626' : '#2563eb') : '#94a3b8';
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, bh).toFixed(1)}" rx="4" fill="${fill}"></rect>
        <text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(12, y - 4).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0f172a">${s.units}u</text>
        <text x="${(x + barW / 2).toFixed(1)}" y="${(h - 8).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#64748b">${esc(fmtMonth(s.month))}</text>
      `;
    })
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Monthly billing units chart">
    <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="#cbd5e1" stroke-width="1"/>
    ${bars}
  </svg>`;
}

// Offline queue helpers
function getOfflineQueue() {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

function setOfflineQueue(items) {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
  updateOfflineBanner();
}

function updateOfflineBanner() {
  const q = getOfflineQueue();
  const banner = document.getElementById('offline-banner');
  const txt = document.getElementById('offline-banner-text');
  if (q.length > 0) {
    banner.classList.remove('hidden');
    txt.textContent = `${q.length} visit${q.length > 1 ? 's' : ''} saved offline — will sync automatically when online.`;
  } else {
    banner.classList.add('hidden');
  }
}

async function flushOfflineQueue() {
  const q = getOfflineQueue();
  if (q.length === 0) return;
  const remaining = [];
  let synced = 0;
  for (const item of q) {
    try {
      const res = await fetch('/api/visits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(item),
      });
      if (res.ok) synced++;
      else remaining.push(item);
    } catch {
      remaining.push(item);
    }
  }
  setOfflineQueue(remaining);
  if (synced > 0) {
    showToast(`Synced ${synced} offline visit${synced > 1 ? 's' : ''}`);
    await loadBeat();
    if (state.mode === 'manager') await loadManager();
  }
}

async function apiGet(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Request failed (${res.status})`);
  }
  return res.json();
}

// ===== MODE SWITCHING =====
function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll('.mode-btn').forEach((b) => {
    const active = b.dataset.mode === mode;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  document.getElementById('view-bdm').classList.toggle('active', mode === 'bdm');
  document.getElementById('view-manager').classList.toggle('active', mode === 'manager');
  document.getElementById('view-raw').classList.toggle('active', mode === 'raw');

  if (mode === 'manager') loadManager();
  if (mode === 'raw') {
    const code = document.getElementById('inspector-code').value.trim() || 'OA0812';
    loadInspector(code);
  }
}

// ===== INIT =====
async function init() {
  state.meta = await apiGet('/api/meta');
  const savedSession = getSavedBdmSession();
  if (savedSession && savedSession.bdmCode && state.meta.bdms.some((b) => b.code === savedSession.bdmCode)) {
    state.signedInBdm = savedSession.bdmCode;
    state.selectedBdm = savedSession.bdmCode;
  }
  updateAuthButton();
  const syncLabel = document.getElementById('sync-label');
  syncLabel.textContent = state.meta.storeEngine.includes('sqlite') ? 'SQLite DB' : 'Local Store';

  const bdmSelect = document.getElementById('bdm-select');
  bdmSelect.innerHTML = state.meta.bdms
    .map((b) => `<option value="${esc(b.code)}">${esc(b.code)} · ${esc(b.name)} (${esc(b.territory)})</option>`)
    .join('');
  bdmSelect.value = state.selectedBdm;

  const mapTownSelect = document.getElementById('map-town-select');
  mapTownSelect.innerHTML = state.meta.bdms
    .map((b) => `<option value="${esc(b.territory)}">${esc(b.territory)}</option>`)
    .join('');
  mapTownSelect.value = state.mgrTown;

  // Bind global controls
  document.querySelectorAll('.mode-btn').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  bdmSelect.addEventListener('change', async (e) => {
    state.selectedBdm = e.target.value;
    if (state.signedInBdm) setSavedBdmSession(e.target.value);
    state.selectedOutletCode = null;
    state.outletDetail = null;
    state.lastSavedVisit = null;
    state.checkInSession = null;
    renderEmptyCounter();
    await loadBeat();
  });

  // Login modal controls
  document.getElementById('auth-btn').addEventListener('click', openLoginModal);
  document.getElementById('login-close-btn').addEventListener('click', closeLoginModal);
  document.getElementById('login-modal').addEventListener('click', (e) => {
    if (e.target.id === 'login-modal') closeLoginModal();
  });
  document.getElementById('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    signInAsBdm(document.getElementById('login-code-input').value);
  });
  document.getElementById('login-signout-btn').addEventListener('click', () => {
    setSavedBdmSession(null);
    showToast('Signed out of BDM session');
    openLoginModal();
  });

  document.getElementById('dedup-toggle').addEventListener('change', (e) => {
    state.beatDedup = e.target.checked;
    loadBeat();
  });

  document.getElementById('beat-view-list').addEventListener('click', () => {
    state.beatView = 'list';
    document.getElementById('beat-view-list').classList.add('active');
    document.getElementById('beat-view-week').classList.remove('active');
    renderBeatList();
  });
  document.getElementById('beat-view-week').addEventListener('click', () => {
    state.beatView = 'week';
    document.getElementById('beat-view-week').classList.add('active');
    document.getElementById('beat-view-list').classList.remove('active');
    renderBeatList();
  });

  let searchTimer;
  document.getElementById('beat-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.beatSearch = e.target.value;
      loadBeat();
    }, 150);
  });

  document.querySelectorAll('#beat-filters .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#beat-filters .chip').forEach((x) => x.classList.remove('active'));
      btn.classList.add('active');
      state.beatFilter = btn.dataset.filter;
      loadBeat();
    });
  });

  document.getElementById('retry-sync-btn').addEventListener('click', flushOfflineQueue);

  document.querySelectorAll('.quick-open').forEach((btn) => {
    btn.addEventListener('click', () => openOutlet(btn.dataset.code));
  });

  // Manager controls
  document.querySelectorAll('.mgr-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mgrTab = btn.dataset.mtab;
      document.querySelectorAll('.mgr-tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.getElementById('mtab-overview').classList.toggle('active', state.mgrTab === 'overview');
      document.getElementById('mtab-team').classList.toggle('active', state.mgrTab === 'team');
      document.getElementById('mtab-evidence').classList.toggle('active', state.mgrTab === 'evidence');
    });
  });

  document.getElementById('mgr-dedup-chart').addEventListener('change', (e) => {
    state.mgrDedupChart = e.target.checked;
    if (state.mgrData) renderBillingBleedChart(state.mgrData);
  });

  document.getElementById('map-town-select').addEventListener('change', (e) => {
    state.mgrTown = e.target.value;
    loadManager();
  });

  document.getElementById('reset-bdm-filter').addEventListener('click', () => {
    state.mgrBdm = 'all';
    loadManager();
  });

  document.querySelectorAll('#flag-filters .chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#flag-filters .chip').forEach((x) => x.classList.remove('active'));
      btn.classList.add('active');
      state.mgrFlag = btn.dataset.flag;
      loadManager();
    });
  });

  // Inspector controls
  document.getElementById('inspector-load-btn').addEventListener('click', () => {
    const code = document.getElementById('inspector-code').value.trim().toUpperCase();
    if (code) loadInspector(code);
  });
  document.getElementById('inspector-code').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const code = e.target.value.trim().toUpperCase();
      if (code) loadInspector(code);
    }
  });
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('inspector-code').value = btn.dataset.code;
      loadInspector(btn.dataset.code);
    });
  });

  updateOfflineBanner();
  await loadBeat();
  // Auto-open a rich Madurai story outlet on desktop so the first glance is compelling
  if (window.innerWidth > 1040) {
    await openOutlet('OA0215');
  }
}

function renderEmptyCounter() {
  document.getElementById('counter-pane').innerHTML = `
    <div class="empty-counter">
      <div class="empty-icon" aria-hidden="true">↗</div>
      <h3>Pick a counter from Today's Beat</h3>
      <p class="muted">
        See real 6-month billing vs last month, spot shared-wall neighbors, verify the exact shop, and complete the
        type-specific <strong>5-item checklist</strong> in under 60 seconds.
      </p>
      <div class="story-shortcuts">
        <span class="story-label">Quick demo rows:</span>
        <button class="btn btn-sm btn-outline quick-open" data-code="OA0215">OA0215 (Mdu drop)</button>
        <button class="btn btn-sm btn-outline quick-open" data-code="OA0169">OA0169 (dup + ghost loop)</button>
        <button class="btn btn-sm btn-outline quick-open" data-code="OA0812">OA0812 (Branch ₹45L)</button>
        <button class="btn btn-sm btn-outline quick-open" data-code="OA0011">OA0011 (Inactive? ₹53L)</button>
      </div>
    </div>`;
  document.querySelectorAll('#counter-pane .quick-open').forEach((btn) => {
    btn.addEventListener('click', () => openOutlet(btn.dataset.code));
  });
}

// ===== BDM BEAT =====
async function loadBeat() {
  const qs = new URLSearchParams({
    filter: state.beatFilter,
    dedup: state.beatDedup ? '1' : '0',
    search: state.beatSearch,
  });
  const data = await apiGet(`/api/bdm/${encodeURIComponent(state.selectedBdm)}/beat?${qs}`);
  state.beatData = data;
  const b = data.bdm;

  document.getElementById('bdm-hero-name').textContent = `${b.name} · ${b.territory}`;
  document.getElementById('bdm-hero-meta').textContent = `${b.uniqueOutletsAssigned} outlets · ${b.code}`;
  document.getElementById('bdm-stat-active').textContent = `${b.activeBillingJul} / ${b.outletsAssigned}`;
  document.getElementById('bdm-stat-value').textContent = `${fmtINR(b.julValue)} in Jul`;
  document.getElementById('bdm-stat-bleeders').textContent = String(b.atRiskOrBleederCount);
  document.getElementById('bdm-stat-verified').textContent = String(b.newVerifiedVisits);
  const openFUs = data.followUps.filter((f) => f.status === 'open').length;
  document.getElementById('bdm-stat-followups').textContent = `${openFUs} follow-up${openFUs === 1 ? '' : 's'}`;

  const c = data.counts;
  document.getElementById('cnt-all').textContent = c.all;
  document.getElementById('cnt-atrisk').textContent = c.atRisk;
  document.getElementById('cnt-bleeders').textContent = c.bleeders;
  document.getElementById('cnt-wallsharers').textContent = c.wallSharers;

  renderBeatList();

  // Follow-ups
  document.getElementById('fu-count-badge').textContent = openFUs;
  const fuEl = document.getElementById('followups-list');
  if (data.followUps.length === 0) {
    fuEl.innerHTML = `<div class="muted">No follow-ups logged yet. Complete a visit checklist to create one automatically.</div>`;
  } else {
    fuEl.innerHTML = data.followUps
      .slice(0, 12)
      .map(
        (f) => `<div class="fu-item${f.status === 'done' ? ' done' : ''}">
          <div>
            <strong>${esc(f.outletCode)} · ${esc(f.outletName)}</strong><br/>
            <span>${esc(f.title)}${f.dueDate ? ` · Due ${esc(f.dueDate)}` : ''}</span>
          </div>
          <button class="btn btn-sm btn-outline fu-toggle" data-id="${esc(f.id)}" data-next="${f.status === 'done' ? 'open' : 'done'}">
            ${f.status === 'done' ? 'Reopen' : 'Done'}
          </button>
        </div>`
      )
      .join('');
    fuEl.querySelectorAll('.fu-toggle').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await fetch(`/api/followups/${encodeURIComponent(btn.dataset.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: btn.dataset.next }),
        });
        await loadBeat();
      });
    });
  }
}

function getWeekPlanOverrides() {
  try {
    return JSON.parse(localStorage.getItem(WEEK_PLAN_KEY) || '{}');
  } catch {
    return {};
  }
}

function setWeekPlanDay(bdmCode, outletCode, day) {
  const all = getWeekPlanOverrides();
  if (!all[bdmCode]) all[bdmCode] = {};
  all[bdmCode][outletCode] = day;
  try {
    localStorage.setItem(WEEK_PLAN_KEY, JSON.stringify(all));
  } catch {
    // ignore storage errors
  }
}

function renderBeatList() {
  const data = state.beatData;
  const listEl = document.getElementById('beat-list');
  if (!data || data.outlets.length === 0) {
    listEl.innerHTML = `<div class="loading-box">No outlets match this filter.</div>`;
    return;
  }

  if (state.beatView === 'week') {
    const overrides = getWeekPlanOverrides()[state.selectedBdm] || {};
    const buckets = Object.fromEntries(WEEK_DAYS.map((d) => [d, []]));
    // Auto-distribute up to 8 stops per day (top 48 priority outlets, plus manual overrides)
    data.outlets.forEach((o, idx) => {
      const assigned = overrides[o.code] && buckets[overrides[o.code]] ? overrides[o.code] : WEEK_DAYS[idx % WEEK_DAYS.length];
      if (buckets[assigned].length < 8 || overrides[o.code]) {
        buckets[assigned].push(o);
      }
    });
    listEl.innerHTML = `<div class="week-plan">
      <div class="muted" style="font-size:11.5px;">Top priority counters auto-planned across Mon–Sat (saved locally). Change any shop's day below.</div>
      ${WEEK_DAYS.map((day) => {
        const items = buckets[day];
        return `<div class="week-day">
          <div class="week-day-head">
            <strong>${day}</strong>
            <span class="badge ${items.length > 6 ? 'badge-warn' : 'badge-slate'}">${items.length} stop${items.length === 1 ? '' : 's'}</span>
          </div>
          ${items.length === 0
            ? '<div class="muted">No stops assigned.</div>'
            : items.map((o) => `<div class="week-slot">
                <button type="button" class="week-slot-main" data-code="${esc(o.code)}">
                  <strong>${esc(o.name)}</strong>
                  <span class="muted">${esc(o.code)} · ${esc(o.segment)} · ${fmtINR(o.metrics.julValue)}</span>
                </button>
                <select class="day-select" data-code="${esc(o.code)}" aria-label="Move ${esc(o.code)} to day">
                  ${WEEK_DAYS.map((dOpt) => `<option value="${dOpt}"${dOpt === day ? ' selected' : ''}>${dOpt}</option>`).join('')}
                </select>
              </div>`).join('')}
        </div>`;
      }).join('')}
    </div>`;

    listEl.querySelectorAll('.week-slot-main').forEach((btn) => {
      btn.addEventListener('click', () => openOutlet(btn.dataset.code));
    });
    listEl.querySelectorAll('.day-select').forEach((sel) => {
      sel.addEventListener('change', () => {
        setWeekPlanDay(state.selectedBdm, sel.dataset.code, sel.value);
        showToast(`Moved ${sel.dataset.code} to ${sel.value}`);
        renderBeatList();
      });
    });
    return;
  }

  listEl.innerHTML = data.outlets
    .map((o) => {
      const sel = o.code === state.selectedOutletCode ? ' selected' : '';
      const flags = [];
      if (o.wallSharer) flags.push(`<span class="badge badge-warn">Shared wall</span>`);
      if (o.duplicateGroup.length > 1) flags.push(`<span class="badge badge-danger">${o.isBranchLabel ? 'Branch' : 'Dup'}</span>`);
      if (o.verifiedVisitCount > 0) flags.push(`<span class="badge badge-success">✓ Visited</span>`);

      const deltaStr =
        o.metrics.momUnitPct !== null
          ? `<span class="${o.metrics.momUnitPct < 0 ? 'text-danger' : 'text-success'} tabular"><strong>${o.metrics.momUnitPct > 0 ? '+' : ''}${o.metrics.momUnitPct}%</strong></span>`
          : `<span class="muted">${o.metrics.lastBilledMonth ? fmtMonth(o.metrics.lastBilledMonth) : 'No billing'}</span>`;

      return `<button class="outlet-card-clean${sel}" data-code="${esc(o.code)}">
        <div class="oc-top">
          <div style="min-width:0;">
            <div class="oc-name">${esc(o.name)}</div>
            <div class="oc-code">${esc(o.code)} · ${esc(o.type)}</div>
          </div>
          ${sparklineHtml(o.billingSeries)}
        </div>
        <div class="oc-metrics" style="margin-top:6px;">
          <span class="tabular"><strong>${fmtINR(o.metrics.julValue)}</strong> <span class="muted">(${o.metrics.julUnits}u)</span></span>
          ${deltaStr}
        </div>
        <div class="oc-badges" style="margin-top:6px;">
          <span class="badge ${segmentBadgeClass(o.segment)}">${esc(o.segment)}</span>
          ${flags.join('')}
        </div>
      </button>`;
    })
    .join('');
  listEl.querySelectorAll('.outlet-card-clean').forEach((card) => {
    card.addEventListener('click', () => openOutlet(card.dataset.code));
  });
}

function renderTimeAllocation(d) {
  const wrap = document.getElementById('time-alloc-wrap');
  if (!wrap || !Array.isArray(d.timeAllocation)) return;
  const colorMap = {
    'At Risk': '#dc2626',
    'Dormant Bleeder': '#d97706',
    Cooling: '#2563eb',
    Healthy: '#059669',
    'Never Billed': '#64748b',
  };
  wrap.innerHTML = d.timeAllocation
    .map(
      (row) => `<div class="alloc-row">
        <div><strong>${esc(row.segment)}</strong><div class="muted">${row.outlets} outlets</div></div>
        <div class="alloc-track" title="${row.visits} visits (${row.pctVisits}%)">
          <div class="alloc-fill" style="width:${Math.max(2, row.pctVisits)}%;background:${colorMap[row.segment] || '#64748b'}"></div>
        </div>
        <div class="tabular" style="text-align:right;">
          <strong>${row.visits.toLocaleString('en-IN')} visits (${row.pctVisits}%)</strong>
          <span class="muted"> · ${row.hours} hrs</span>
        </div>
      </div>`
    )
    .join('');
}

// ===== OPEN OUTLET COUNTER WORKSPACE =====
async function openOutlet(code) {
  state.selectedOutletCode = code;
  state.lastSavedVisit = null;
  state.outletTab = 'visit';

  // Highlight in beat list
  document.querySelectorAll('.outlet-card-clean').forEach((el) => {
    el.classList.toggle('selected', el.dataset.code === code);
  });

  const pane = document.getElementById('counter-pane');
  pane.innerHTML = `<div class="loading-box">Loading ${esc(code)} briefing…</div>`;

  const [detail, nearby] = await Promise.all([
    apiGet(`/api/outlet/${encodeURIComponent(code)}`),
    apiGet(`/api/nearby?outlet=${encodeURIComponent(code)}&radius=500`),
  ]);
  state.outletDetail = detail;
  state.nearbyCandidates = nearby;

  // Initialize a fresh check-in session with honest PENDING items (BDM explicitly confirms each step)
  const answers = {};
  for (const item of detail.checklist.items) {
    answers[item.id] = { id: item.id, status: 'pending', value: '', amount: '', units: '', date: '' };
  }
  state.checkInSession = {
    outletCode: code,
    checkInAt: new Date().toISOString(),
    verificationMethod: nearby.hasGps
      ? nearby.candidates.length > 1
        ? 'cluster_pending'
        : 'desktop_confirmed'
      : 'manual_no_gps',
    gpsDistanceM: null,
    liveGpsStatus: 'idle', // idle | checking | verified | far | unavailable
    liveGpsMessage: '',
    wallConfirmed: nearby.candidates.length <= 1,
    disambiguationNote: '',
    ownerPresent: true,
    supportAgreed: 'None needed',
    answers,
    notes: '',
  };

  renderCounterWorkspace();
  if (window.innerWidth <= 1040) {
    pane.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function renderCounterWorkspace() {
  const pane = document.getElementById('counter-pane');
  const d = state.outletDetail;
  if (!d) return renderEmptyCounter();
  const o = d.outlet;
  const cl = d.checklist;
  const session = state.checkInSession;

  const alerts = [];
  if (o.statusMismatch) {
    alerts.push(`<div class="alert-box alert-danger"><strong>Status mismatch:</strong> ${esc(o.statusMismatchNote)}</div>`);
  }
  if (d.duplicatePeers.length > 0) {
    const links = d.duplicatePeers
      .map((p) => `<button class="btn btn-sm btn-outline jump-outlet" data-code="${esc(p.code)}">Open ${esc(p.code)} (${fmtINR(p.julValue)})</button>`)
      .join(' ');
    alerts.push(`<div class="alert-box alert-warn"><strong>Linked duplicate / branch:</strong> ${d.duplicatePeers.map((p) => `<code>${esc(p.code)}</code> ${esc(p.name)}`).join(', ')} &nbsp; ${links}</div>`);
  }
  if (o.visitStats.loopCount >= 5) {
    alerts.push(`<div class="alert-box alert-danger"><strong>Trust alert:</strong> ${o.visitStats.loopCount} prior visits match an exact-hour <code>:00</code> template loop.</div>`);
  }

  let tabBody = '';
  if (state.outletTab === 'visit') {
    const savedBlock = state.lastSavedVisit
      ? `<div class="wa-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <strong>✓ Visit ${esc(state.lastSavedVisit.id)} saved &amp; synced to Manager View</strong>
            <span class="badge badge-success">${esc(state.lastSavedVisit.verificationMethod)}</span>
          </div>
          <p class="muted" style="margin-top:4px;">Ready-to-send WhatsApp summary for the shop owner:</p>
          <pre id="wa-preview">${esc(state.lastSavedVisit.whatsappSummary)}</pre>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="copy-wa-btn" class="btn btn-sm btn-success">Copy WhatsApp Summary</button>
            <button id="view-in-mgr-btn" class="btn btn-sm btn-outline">See it in Manager View</button>
          </div>
        </div>`
      : '';

    const clusterHtml = state.nearbyCandidates.hasGps && state.nearbyCandidates.candidates.length > 1
      ? `<div class="step-card" id="shared-wall-card" style="margin-bottom:12px;">
          <div class="step-title">
            <h4>Confirm exact shop (&le;500m)</h4>
            <span class="badge badge-warn">${state.nearbyCandidates.candidates.length} nearby</span>
          </div>
          <div class="cluster-list">
            ${state.nearbyCandidates.candidates
              .slice(0, 6)
              .map(
                (c) => `<div class="cluster-item${c.code === o.code ? ' active' : ''}" data-pick-code="${esc(c.code)}">
                  <div>
                    <strong>${esc(c.code)} · ${esc(c.name)}</strong>
                    <div class="muted">${esc(c.ownerName)} · ${esc(c.creditLabel)}</div>
                  </div>
                  <div style="text-align:right">
                    <span class="badge ${c.samePin ? 'badge-danger' : 'badge-slate'}">${c.distanceM === 0 ? '0m (Same Pin)' : `${c.distanceM}m`}</span>
                    <div class="muted tabular" style="margin-top:2px;">${fmtINR(c.julValue)}</div>
                  </div>
                </div>`
              )
              .join('')}
          </div>
          <div class="wall-confirm-box">
            <label class="wall-confirm-label">
              <input type="checkbox" id="wall-confirm-chk"${session.wallConfirmed ? ' checked' : ''} />
              <span>I confirmed this is <strong>${esc(o.code)} · ${esc(o.name)}</strong> (owner / board / billing match).</span>
            </label>
            <input type="text" id="disambiguation-note" placeholder="Optional proof (e.g., signboard says Branch, talked to Rajesh)" value="${esc(session.disambiguationNote)}" />
          </div>
        </div>`
      : '';

    const checklistHtml = `<div class="clean-checklist">${cl.items
      .map((item, idx) => {
        const ans = session.answers[item.id];
        const statusCls = ans.status === 'done' ? 'is-done' : ans.status === 'blocker' ? 'is-blocker' : '';
        let inputHtml = '';
        if (item.inputType === 'choice' && item.options) {
          inputHtml = `<div class="clean-cl-inputs"><div class="option-chips">
            ${item.options
              .map(
                (opt) =>
                  `<button type="button" class="opt-chip${ans.value === opt ? ' active' : ''}" data-item="${esc(item.id)}" data-opt="${esc(opt)}">${esc(opt)}</button>`
              )
              .join('')}
          </div></div>`;
        } else if (item.inputType === 'amount_date') {
          inputHtml = `<div class="clean-cl-inputs">
            <input type="number" min="0" step="1000" placeholder="₹ Promised" data-field="amount" data-item="${esc(item.id)}" value="${esc(ans.amount)}" />
            <input type="date" data-field="date" data-item="${esc(item.id)}" value="${esc(ans.date)}" />
          </div>`;
        } else if (item.inputType === 'units_value') {
          inputHtml = `<div class="clean-cl-inputs">
            <input type="number" min="0" step="1" placeholder="Units" data-field="units" data-item="${esc(item.id)}" value="${esc(ans.units)}" />
            <input type="number" min="0" step="1000" placeholder="₹ Value" data-field="amount" data-item="${esc(item.id)}" value="${esc(ans.amount)}" />
          </div>`;
        }
        return `<div class="clean-cl-item ${statusCls}">
          <div class="clean-cl-head">
            <div class="clean-cl-title"><span class="cl-index">${idx + 1}</span><span>${esc(item.title)}</span></div>
            <div class="cl-status-group">
              <button type="button" class="cl-pill done${ans.status === 'done' ? ' active' : ''}" data-item="${esc(item.id)}" data-status="done">Done</button>
              <button type="button" class="cl-pill blocker${ans.status === 'blocker' ? ' active' : ''}" data-item="${esc(item.id)}" data-status="blocker">Issue</button>
              <button type="button" class="cl-pill skipped${ans.status === 'skipped' ? ' active' : ''}" data-item="${esc(item.id)}" data-status="skipped">Skip</button>
            </div>
          </div>
          ${inputHtml}
        </div>`;
      })
      .join('')}</div>`;

    const startedTime = new Date(session.checkInAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const completedSteps = cl.items.filter((i) => session.answers[i.id].status === 'done' || session.answers[i.id].status === 'blocker').length;
    let pinBadge;
    if (session.liveGpsStatus === 'verified') {
      pinBadge = `<span class="badge badge-success">✓ Live GPS: ${session.gpsDistanceM}m away</span>`;
    } else if (session.liveGpsStatus === 'far') {
      const distLabel = session.gpsDistanceM >= 1000 ? `${(session.gpsDistanceM / 1000).toFixed(1)} km` : `${session.gpsDistanceM}m`;
      pinBadge = `<span class="badge badge-warn">Live GPS: ${distLabel} away (demo)</span>`;
    } else if (session.liveGpsStatus === 'unavailable') {
      pinBadge = `<span class="badge badge-slate">GPS unavailable · Manual confirm</span>`;
    } else if (!o.hasGps) {
      pinBadge = `<span class="badge badge-blue">No GPS in CSV · Owner confirm</span>`;
    } else if (state.nearbyCandidates.candidates.length > 1) {
      pinBadge = `<span class="badge badge-warn">Shared-wall zone (${state.nearbyCandidates.candidates.length})</span>`;
    } else {
      pinBadge = `<span class="badge badge-blue">Pin available · Unverified</span>`;
    }

    const promisedTotalOutlet = d.verifiedVisits.reduce((s, v) => s + (Number(v.collectionPromised) || 0), 0);
    const openCollOutlet = d.followUps.filter((f) => f.status === 'open' && String(f.title || '').startsWith('Collect ₹'));
    const collectionNoteHtml = promisedTotalOutlet > 0
      ? `<div class="collection-alert"><strong>BDM-logged collections:</strong> ${fmtINR(promisedTotalOutlet)} promised across recent verified visits (${openCollOutlet.length} open follow-up${openCollOutlet.length === 1 ? '' : 's'}). <span class="muted">ERP invoice aging is not in the CSV.</span></div>`
      : '';

    tabBody = `
      ${savedBlock}
      <div class="brief-grid-3">
        <div class="brief-stat-clean"><span>Jul Billing</span><strong>${fmtINR(o.metrics.julValue)}</strong><small>${o.metrics.julUnits}u (Jun: ${o.metrics.junUnits}u)</small></div>
        <div class="brief-stat-clean"><span>vs Last Month</span><strong class="${(o.metrics.momUnitPct ?? 0) < 0 ? 'text-danger' : 'text-success'}">${o.metrics.momUnitPct !== null ? `${o.metrics.momUnitPct > 0 ? '+' : ''}${o.metrics.momUnitPct}%` : '—'}</strong><small>Avg ${o.metrics.avgUnits}u/mo</small></div>
        <div class="brief-stat-clean"><span>Credit Terms</span><strong>${esc(o.creditLabel)}</strong><small>${o.visitStats.flaggedCount ? `${o.visitStats.flaggedCount} flagged legacy` : 'Clean log'}</small></div>
      </div>

      ${collectionNoteHtml}
      <div class="counter-chart-wrap">${billingBarSvg(o.billingSeries, 112)}</div>
      <div class="pin-status-row gps-verify-row">
        <span style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${pinBadge}
          ${o.hasGps ? `<button type="button" id="verify-gps-btn" class="btn btn-sm btn-outline">${session.liveGpsStatus === 'checking' ? 'Checking GPS…' : 'Verify Live GPS'}</button>` : ''}
        </span>
        <span>Started ${esc(startedTime)} · <strong id="cl-progress-count">${completedSteps}/${cl.items.length}</strong> done</span>
      </div>
      ${session.liveGpsMessage ? `<div class="muted" style="margin:-4px 0 8px;">${esc(session.liveGpsMessage)}</div>` : ''}
      ${alerts.join('')}
      ${clusterHtml}

      <div class="step-title" style="margin-bottom:8px;">
        <h4>${esc(cl.label)} Checklist</h4>
        <span class="badge badge-slate">Max 5 items</span>
      </div>
      ${checklistHtml}

      <div class="support-strip">
        <span class="support-strip-label">How we'll help:</span>
        ${SUPPORT_OPTIONS.map(
          (opt) =>
            `<button type="button" class="opt-chip support-chip${session.supportAgreed === opt ? ' active' : ''}" data-support="${esc(opt)}">${esc(opt)}</button>`
        ).join('')}
      </div>

      <textarea id="visit-notes" class="notes-area" style="min-height:54px;margin-top:10px;" placeholder="Optional note…">${esc(session.notes)}</textarea>

      <div class="quick-exit-bar">
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button id="quick-closed-btn" class="btn btn-sm btn-ghost-danger">Shop Closed (0m)</button>
          <button id="quick-owner-na-btn" class="btn btn-sm btn-outline">Owner N/A (0m)</button>
        </div>
        <button id="submit-visit-btn" class="btn btn-primary">Complete Visit</button>
      </div>
    `;
  } else if (state.outletTab === 'history') {
    const newList = d.verifiedVisits.length
      ? d.verifiedVisits
          .map(
            (v) => `<div class="vf-card" style="margin-bottom:8px;">
              <strong>${esc(v.id)} · ${esc(v.visitMode === 'quick_exit' ? v.shopStatus : 'Verified Checklist')}</strong>
              <span class="badge badge-success" style="margin-left:6px;">${esc(v.verificationMethod)}</span>
              <div class="muted" style="margin-top:3px;">${esc(new Date(v.submittedAt).toLocaleString('en-IN'))} · ${v.durationMins}m · ${v.checklistDoneCount}/${v.checklistTotalCount} items${v.gpsDistanceM != null ? ` · GPS ${v.gpsDistanceM >= 1000 ? `${(v.gpsDistanceM / 1000).toFixed(1)}km` : `${v.gpsDistanceM}m`}` : ''}${v.orderUnits ? ` · Order ${v.orderUnits}u` : ''}${v.collectionPromised ? ` · Promised ${fmtINR(v.collectionPromised)}` : ''}</div>
              ${v.disambiguationNote ? `<div class="muted" style="margin-top:2px;">Proof note: ${esc(v.disambiguationNote)}</div>` : ''}
              ${v.notes ? `<div style="margin-top:4px;">${esc(v.notes)}</div>` : ''}
            </div>`
          )
          .join('')
      : `<div class="muted" style="margin-bottom:12px;">No new verified visits logged for ${esc(o.code)} yet.</div>`;

    const legacyRows = d.legacyVisits
      .map((v) => {
        const flags = v.flags.length
          ? v.flags
              .map(
                (f) =>
                  `<span class="badge ${['ODD_HOUR', 'WEEKLY_LOOP', 'CLOSED_LONG', 'CROSS_TERRITORY'].includes(f.code) ? 'badge-danger' : 'badge-warn'}">${esc(f.label)}</span>`
              )
              .join(' ')
          : `<span class="badge badge-success">Clean</span>`;
        return `<tr>
          <td><strong>${esc(v.id)}</strong></td>
          <td>${esc(v.bdmCode)} · ${esc(v.bdmName)}</td>
          <td class="tabular">${esc(v.visitDate)} ${esc(v.checkIn || '—')}</td>
          <td class="num">${v.durationMins ?? '—'}m</td>
          <td>${esc(v.purpose)}<div class="muted">${esc(v.remarks || '—')}</div></td>
          <td>${flags}</td>
        </tr>`;
      })
      .join('');

    tabBody = `
      <h4 style="margin:0 0 8px;">New Verified Visits (${d.verifiedVisits.length})</h4>
      ${newList}
      <h4 style="margin:14px 0 8px;">Legacy visit-log.csv History (${d.legacyVisits.length})</h4>
      <div class="table-scroll max-380">
        <table class="data-table">
          <thead><tr><th>ID</th><th>BDM</th><th>Date / Time</th><th class="num">Dur</th><th>Purpose / Remark</th><th>Audit Flags</th></tr></thead>
          <tbody>${legacyRows || '<tr><td colspan="6" class="muted">Never visited in legacy log.</td></tr>'}</tbody>
        </table>
      </div>`;
  } else if (state.outletTab === 'raw') {
    tabBody = renderRawTraceHtml(d);
  }

  pane.innerHTML = `
    <div class="cw-header">
      <div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <h2 class="cw-title">${esc(o.name)}</h2>
          <span class="badge ${segmentBadgeClass(o.segment)}">${esc(o.segment)}</span>
          <span class="badge badge-slate">${esc(o.type)}</span>
        </div>
        <div class="cw-sub">
          ${esc(o.code)} · ${esc(o.town)} (raw: <code>${esc(o.rawTown)}</code>) · Owner: <strong>${esc(o.ownerName)}</strong> · Phone: ${o.phoneValid ? `<a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>` : '<span class="text-danger">Missing/Invalid</span>'}
        </div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn btn-sm btn-outline" id="open-in-inspector">Inspect Raw CSV</button>
      </div>
    </div>

    <div class="cw-tabs">
      <button class="cw-tab${state.outletTab === 'visit' ? ' active' : ''}" data-tab="visit">Briefing &amp; Checklist</button>
      <button class="cw-tab${state.outletTab === 'history' ? ' active' : ''}" data-tab="history">Visits (${d.verifiedVisits.length} new / ${d.legacyVisits.length} legacy)</button>
      <button class="cw-tab${state.outletTab === 'raw' ? ' active' : ''}" data-tab="raw">Raw CSV &harr; Clean</button>
    </div>

    ${tabBody}
  `;

  // Bind workspace events
  pane.querySelectorAll('.cw-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.outletTab = btn.dataset.tab;
      renderCounterWorkspace();
    });
  });

  pane.querySelector('#open-in-inspector').addEventListener('click', () => {
    document.getElementById('inspector-code').value = o.code;
    setMode('raw');
  });

  pane.querySelectorAll('.jump-outlet').forEach((btn) => {
    btn.addEventListener('click', () => openOutlet(btn.dataset.code));
  });

  pane.querySelectorAll('.cluster-item').forEach((el) => {
    el.addEventListener('click', () => {
      const picked = el.dataset.pickCode;
      if (picked !== o.code) {
        showToast(`Switched check-in target to exact shop ${picked}`);
        openOutlet(picked);
      } else {
        session.wallConfirmed = true;
        session.verificationMethod = session.liveGpsStatus === 'verified' ? 'live_gps_verified' : 'cluster_confirmed';
        renderCounterWorkspace();
      }
    });
  });

  const wallChk = pane.querySelector('#wall-confirm-chk');
  if (wallChk) {
    wallChk.addEventListener('change', (e) => {
      session.wallConfirmed = e.target.checked;
      if (session.liveGpsStatus !== 'verified') {
        session.verificationMethod = e.target.checked ? 'cluster_confirmed' : 'cluster_pending';
      }
    });
  }

  const disNoteEl = pane.querySelector('#disambiguation-note');
  if (disNoteEl) {
    disNoteEl.addEventListener('input', (e) => {
      session.disambiguationNote = e.target.value;
    });
  }

  const gpsBtn = pane.querySelector('#verify-gps-btn');
  if (gpsBtn) {
    gpsBtn.addEventListener('click', () => {
      if (!navigator.geolocation) {
        session.liveGpsStatus = 'unavailable';
        session.gpsDistanceM = null;
        session.liveGpsMessage = 'Browser does not support Geolocation. Confirm the exact shop using owner + billing signals.';
        renderCounterWorkspace();
        return;
      }
      session.liveGpsStatus = 'checking';
      renderCounterWorkspace();
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const dist = Math.round(haversineMetersClient(pos.coords.latitude, pos.coords.longitude, o.lat, o.lon));
          session.gpsDistanceM = dist;
          if (dist <= 500) {
            session.liveGpsStatus = 'verified';
            session.verificationMethod = 'live_gps_verified';
            session.liveGpsMessage = `Verified within 500m (${dist}m from outlet pin; accuracy ±${Math.round(pos.coords.accuracy)}m).`;
            showToast(`Live GPS verified: ${dist}m from shop`);
          } else {
            session.liveGpsStatus = 'far';
            session.verificationMethod = state.nearbyCandidates.candidates.length > 1 ? (session.wallConfirmed ? 'cluster_confirmed' : 'cluster_pending') : 'desktop_confirmed';
            session.liveGpsMessage = `Device is ${(dist / 1000).toFixed(1)} km from ${o.town} pin (normal when testing remotely). Confirm shop details below.`;
            showToast(`Device is ${(dist / 1000).toFixed(1)} km away (logged honestly)`);
          }
          renderCounterWorkspace();
        },
        (err) => {
          session.liveGpsStatus = 'unavailable';
          session.gpsDistanceM = null;
          session.liveGpsMessage = `Location permission declined or unavailable (${err.message}). Use manual shop confirmation instead.`;
          renderCounterWorkspace();
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
    });
  }

  pane.querySelectorAll('.cl-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      session.answers[btn.dataset.item].status = btn.dataset.status;
      renderCounterWorkspace();
    });
  });

  pane.querySelectorAll('.opt-chip:not(.support-chip)').forEach((btn) => {
    btn.addEventListener('click', () => {
      const a = session.answers[btn.dataset.item];
      if (!a) return;
      a.value = btn.dataset.opt;
      if (/margin|issue|delay|stockout|undercut|dispute|complaint|gap|limit/i.test(btn.dataset.opt)) {
        a.status = 'blocker';
      } else {
        a.status = 'done';
      }
      renderCounterWorkspace();
    });
  });

  pane.querySelectorAll('[data-field]').forEach((input) => {
    input.addEventListener('input', (e) => {
      const a = session.answers[e.target.dataset.item];
      if (!a) return;
      a[e.target.dataset.field] = e.target.value;
      const hasValue = String(a.amount || '').trim() !== '' || String(a.units || '').trim() !== '' || String(a.date || '').trim() !== '';
      if (hasValue && a.status === 'pending') {
        a.status = 'done';
        const card = e.target.closest('.clean-cl-item');
        if (card) {
          card.classList.add('is-done');
          const doneBtn = card.querySelector('.cl-pill.done');
          if (doneBtn) doneBtn.classList.add('active');
        }
        const prog = pane.querySelector('#cl-progress-count');
        if (prog) {
          const cnt = cl.items.filter((i) => session.answers[i.id].status === 'done' || session.answers[i.id].status === 'blocker').length;
          prog.textContent = `${cnt}/${cl.items.length}`;
        }
      }
    });
  });

  pane.querySelectorAll('.support-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      session.supportAgreed = btn.dataset.support;
      renderCounterWorkspace();
    });
  });

  const notesEl = pane.querySelector('#visit-notes');
  if (notesEl) notesEl.addEventListener('input', (e) => (session.notes = e.target.value));

  const submitBtn = pane.querySelector('#submit-visit-btn');
  if (submitBtn) submitBtn.addEventListener('click', () => submitVisit('open'));

  const closedBtn = pane.querySelector('#quick-closed-btn');
  if (closedBtn) closedBtn.addEventListener('click', () => submitVisit('closed'));

  const ownerNaBtn = pane.querySelector('#quick-owner-na-btn');
  if (ownerNaBtn) ownerNaBtn.addEventListener('click', () => submitVisit('owner_unavailable'));

  const copyWa = pane.querySelector('#copy-wa-btn');
  if (copyWa) {
    copyWa.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(state.lastSavedVisit.whatsappSummary);
        showToast('WhatsApp summary copied!');
      } catch {
        showToast('Select text above to copy.');
      }
    });
  }
  const viewMgr = pane.querySelector('#view-in-mgr-btn');
  if (viewMgr) viewMgr.addEventListener('click', () => setMode('manager'));
}

async function submitVisit(shopStatus) {
  const d = state.outletDetail;
  const o = d.outlet;
  const session = state.checkInSession;
  if (shopStatus === 'open' && state.nearbyCandidates && state.nearbyCandidates.candidates.length > 1 && !session.wallConfirmed) {
    showToast('Please confirm the exact shop in the shared-wall picker first.');
    const card = document.getElementById('shared-wall-card');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const clientOfflineId = `cli-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const payload = {
    bdmCode: state.selectedBdm,
    outletCode: o.code,
    shopStatus,
    ownerPresent: shopStatus === 'open',
    verificationMethod:
      shopStatus !== 'open'
        ? 'quick_exit_0m'
        : session.verificationMethod,
    gpsDistanceM: session.gpsDistanceM,
    disambiguationNote: session.disambiguationNote,
    checkInAt: session.checkInAt,
    checklist:
      shopStatus === 'open'
        ? Object.values(session.answers).map((a) => ({
            id: a.id,
            status: a.status,
            value: a.value,
            amount: a.amount !== '' ? Number(a.amount) : null,
            units: a.units !== '' ? Number(a.units) : null,
            date: a.date || '',
          }))
        : [],
    notes: session.notes,
    supportAgreed: shopStatus === 'open' ? session.supportAgreed : '',
    clientOfflineId,
  };

  try {
    const res = await fetch('/api/visits', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Save failed' }));
      showToast(`Error: ${err.error}`);
      return;
    }
    const saved = await res.json();
    state.lastSavedVisit = saved.visit;
    showToast(
      shopStatus === 'open'
        ? `Verified visit saved (${saved.visit.checklistDoneCount}/${saved.visit.checklistTotalCount} items)`
        : `Honest quick-exit logged (0 mins)`
    );
    await loadBeat();
    const updatedDetail = await apiGet(`/api/outlet/${encodeURIComponent(o.code)}`);
    state.outletDetail = updatedDetail;
    renderCounterWorkspace();
  } catch {
    const q = getOfflineQueue();
    q.push(payload);
    setOfflineQueue(q);
    showToast('Offline: Visit queued locally and will sync when back online.');
  }
}

// ===== RAW CSV <-> CLEAN TRACE HTML =====
function renderRawTraceHtml(d) {
  const o = d.outlet;
  const sortedBilling = [...d.outlet.rawBillingRows].sort((a, b) => a.month.localeCompare(b.month));
  const rawBilling = sortedBilling
    .map(
      (b) => `<div class="raw-row">
        <span class="raw-row-num">:${b._rowNumber}</span>
        <span class="raw-row-text">${esc(b._rawLine)}</span>
      </div>`
    )
    .join('');
  const rawVisits = d.legacyVisits
    .slice(0, 6)
    .map((v) => {
      const sevCls = v.severity === 'high' ? ' is-high' : v.severity === 'warn' ? ' is-warn' : '';
      const tip = v.flags && v.flags.length ? v.flags.map((f) => f.label).join(' · ') : 'Clean visit row';
      return `<div class="raw-row${sevCls}" title="${esc(tip)}">
        <span class="raw-row-num">:${v._rowNumber}</span>
        <span class="raw-row-text">${esc(v._rawLine)}</span>
      </div>`;
    })
    .join('');

  return `
    <div class="inspector-grid">
      <div>
        <h4 class="trace-col-title">
          <span>Raw CSV Input (Unmodified)</span>
          <span class="badge badge-slate">Line-numbered</span>
        </h4>

        <div class="raw-group raw-group-outlet">
          <div class="raw-group-head">
            <span>outlets.csv</span>
            <span class="muted">1 row · master record</span>
          </div>
          <div class="raw-group-rows">
            <div class="raw-row">
              <span class="raw-row-num">:${o._rowNumber}</span>
              <span class="raw-row-text">${esc(o._rawLine)}</span>
            </div>
          </div>
        </div>

        <div class="raw-group raw-group-billing">
          <div class="raw-group-head">
            <span>billing-monthly.csv</span>
            <span class="muted">${sortedBilling.length} row${sortedBilling.length === 1 ? '' : 's'}</span>
          </div>
          <div class="raw-group-rows">
            ${rawBilling || '<div class="raw-empty">No billing rows exist for this outlet across Feb–Jul 2026.</div>'}
          </div>
        </div>

        <div class="raw-group raw-group-visit">
          <div class="raw-group-head">
            <span>visit-log.csv</span>
            <span class="muted">${d.legacyVisits.length ? `showing first ${Math.min(6, d.legacyVisits.length)} of ${d.legacyVisits.length}` : '0 rows'}</span>
          </div>
          <div class="raw-group-rows">
            ${rawVisits || '<div class="raw-empty">No legacy visit rows exist.</div>'}
          </div>
        </div>

        <div class="raw-legend">
          <span><i class="raw-legend-dot" style="background:#3b82f6"></i>Outlet</span>
          <span><i class="raw-legend-dot" style="background:#10b981"></i>Billing</span>
          <span><i class="raw-legend-dot" style="background:#94a3b8"></i>Visit (clean)</span>
          <span><i class="raw-legend-dot" style="background:#d97706"></i>Visit (warning)</span>
          <span><i class="raw-legend-dot" style="background:#dc2626"></i>Visit (high risk)</span>
        </div>
      </div>

      <div>
        <h4 class="trace-col-title">
          <span>What CounterPulse Derived &amp; Flagged</span>
          <span class="badge ${segmentBadgeClass(o.segment)}">${esc(o.segment)}</span>
        </h4>

        <div class="alert-box ${o.statusMismatch ? 'alert-danger' : 'alert-success'}">
          <strong>Master Status:</strong> <code>${esc(o.masterStatus)}</code> &rarr;
          <strong>Derived Segment:</strong> <span class="badge ${segmentBadgeClass(o.segment)}">${esc(o.segment)}</span><br/>
          <span class="muted">${esc(o.priorityReason)}</span>
        </div>

        <div class="derived-card">
          <div class="derived-card-head">
            <strong>Cleaning Rules Applied</strong>
            <span class="badge badge-blue">${o.cleaningNotes.length}</span>
          </div>
          ${o.cleaningNotes.length ? `<ul class="diff-list">${o.cleaningNotes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p class="muted" style="margin-top:4px;">Clean row — no transformations needed.</p>'}
        </div>

        <div class="derived-card">
          <div class="derived-card-head">
            <strong>Shared-Wall Proximity (&le;300m)</strong>
            <span class="badge ${o.nearbyOutlets.length ? 'badge-warn' : 'badge-slate'}">${o.nearbyOutlets.length}</span>
          </div>
          ${o.nearbyOutlets.length
            ? `<ul class="diff-list">${o.nearbyOutlets.slice(0, 5).map((n) => `<li><code>${esc(n.code)}</code> ${esc(n.name)} — <strong>${n.distanceM === 0 ? '0m (EXACT SAME GPS PIN)' : `${n.distanceM}m away`}</strong></li>`).join('')}</ul>`
            : `<p class="muted" style="margin-top:4px;">${o.hasGps ? 'No other outlet within 300m.' : 'No GPS coordinates available.'}</p>`}
        </div>

        <div class="derived-card">
          <div class="derived-card-head">
            <strong>Assigned Checklist (${esc(d.checklist.label)})</strong>
            <span class="badge badge-slate">Max 5 items</span>
          </div>
          <ul class="diff-list">${d.checklist.items.map((i) => `<li><strong>${esc(i.title)}</strong> <span class="muted">(${esc(i.category)})</span></li>`).join('')}</ul>
        </div>
      </div>
    </div>
  `;
}

// ===== MANAGER VIEW =====
async function loadManager() {
  const qs = new URLSearchParams({
    flag: state.mgrFlag,
    bdm: state.mgrBdm,
    town: state.mgrTown,
  });
  const d = await apiGet(`/api/manager/overview?${qs}`);
  state.mgrData = d;
  document.getElementById('store-engine-pill').textContent = d.storeEngine.includes('sqlite') ? 'SQLite Persisted' : 'JSON Store';
  document.getElementById('reset-bdm-filter').classList.toggle('hidden', state.mgrBdm === 'all');

  const h = d.hygiene;
  const totalNew = d.bdms.reduce((s, b) => s + b.newVerifiedVisits, 0);

  document.getElementById('mgr-kpis').innerHTML = `
    <div class="kpi-card"><span>Billing Outlets</span><strong class="text-danger">${d.monthlyTotals[0].billingOutlets} &rarr; ${d.monthlyTotals[5].billingOutlets}</strong><small>${h.atRiskCount} at risk · ${h.wentSilentBleedersCount} silent</small></div>
    <div class="kpi-card"><span>High-Risk Legacy Logs</span><strong class="text-danger">${h.highFlagLegacyVisits.toLocaleString('en-IN')}</strong><small>${h.loopPairCount} weekly :00 loops</small></div>
    <div class="kpi-card"><span>Data Issues</span><strong>${h.statusMismatchCount}</strong><small>status mismatches · ${h.duplicatePairsCount} dups</small></div>
    <div class="kpi-card"><span>New Verified</span><strong class="text-success">${totalNew}</strong><small>from BDM Field App</small></div>
  `;

  renderBillingBleedChart(d);
  renderClusterMap(d);
  renderTimeAllocation(d);

  const crossLoops = d.loopDetails.filter((l) => !l.sameTerritory).length;
  const loopsSub = document.getElementById('loops-subtitle');
  if (loopsSub) {
    loopsSub.textContent = `${h.loopPairCount} (BDM, outlet) pairs hitting 13× at exact :00 — ${crossLoops} cross-territory`;
  }

  // BDM Leaderboard
  document.getElementById('bdm-tbody').innerHTML = d.bdms
    .map((b) => {
      const scoreCls = b.legacyTrustScore >= 85 ? 'badge-success' : b.legacyTrustScore >= 72 ? 'badge-warn' : 'badge-danger';
      return `<tr class="clickable${state.mgrBdm === b.code ? ' active-row' : ''}" data-bdm="${esc(b.code)}">
        <td><strong>${esc(b.name)}</strong><div class="muted">${esc(b.code)}</div></td>
        <td>${esc(b.territory)}</td>
        <td class="num">${b.outletsAssigned}<div class="muted">${b.uniqueOutletsAssigned} uniq</div></td>
        <td class="num">${b.activeBillingJul}</td>
        <td class="num text-danger">${b.atRiskOrBleederCount}</td>
        <td class="num">${b.legacyVisits}</td>
        <td class="num ${b.loopVisits ? 'text-danger' : 'muted'}"><strong>${b.loopVisits}</strong></td>
        <td class="num">${b.closedLongVisits}</td>
        <td class="num ${b.crossTerritoryVisits ? 'text-danger' : 'muted'}"><strong>${b.crossTerritoryVisits}</strong></td>
        <td class="num"><span class="badge ${scoreCls}">${b.legacyTrustScore}</span></td>
        <td class="num"><span class="badge ${b.newVerifiedVisits ? 'badge-success' : 'badge-slate'}">${b.newVerifiedVisits}</span></td>
      </tr>`;
    })
    .join('');

  document.querySelectorAll('#bdm-tbody tr').forEach((tr) => {
    tr.addEventListener('click', () => {
      state.mgrBdm = state.mgrBdm === tr.dataset.bdm ? 'all' : tr.dataset.bdm;
      if (state.mgrBdm !== 'all') {
        state.mgrTab = 'evidence';
        document.querySelectorAll('.mgr-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.mtab === 'evidence'));
        document.getElementById('mtab-overview').classList.remove('active');
        document.getElementById('mtab-team').classList.remove('active');
        document.getElementById('mtab-evidence').classList.add('active');
      }
      loadManager();
    });
  });

  // Loops Table
  document.getElementById('loops-tbody').innerHTML = d.loopDetails
    .map(
      (l) => `<tr class="clickable" data-inspect="${esc(l.outletCode)}">
        <td><strong>${esc(l.bdmName)}</strong><div class="muted">${esc(l.bdmTerritory)}</div></td>
        <td><strong>${esc(l.outletCode)}</strong> ${esc(l.outletName)}<div class="muted">${esc(l.outletTown)}</div></td>
        <td class="num"><strong>${l.count}×</strong></td>
        <td class="num">${fmtINR(l.outletJulValue)}</td>
        <td>${l.sameTerritory ? '<span class="badge badge-warn">Same town :00</span>' : '<span class="badge badge-danger">Cross-territory</span>'}</td>
      </tr>`
    )
    .join('');

  // Collections & Orders Summary Strip
  const cs = d.collectionSummary || { promisedTotal: 0, openCount: 0, doneCount: 0, orderUnitsTotal: 0, orderValueTotal: 0 };
  const collEl = document.getElementById('collections-summary-strip');
  if (collEl) {
    collEl.innerHTML = `
      <div class="coll-stat"><span>Promised Collections</span><strong>${fmtINR(cs.promisedTotal)}</strong></div>
      <div class="coll-stat"><span>Collection Follow-Ups</span><strong>${cs.openCount} open · ${cs.doneCount} done</strong></div>
      <div class="coll-stat"><span>Orders Booked</span><strong>${cs.orderUnitsTotal}u · ${fmtINR(cs.orderValueTotal)}</strong></div>
    `;
  }

  // Verified Visits Feed
  const vfEl = document.getElementById('verified-feed');
  if (d.verifiedVisits.length === 0) {
    vfEl.innerHTML = `<div class="muted">No new verified visits submitted yet. Switch to <strong>BDM Field App</strong>, open any outlet, and click <strong>Complete Visit</strong> to see it appear here live.</div>`;
  } else {
    vfEl.innerHTML = d.verifiedVisits
      .map(
        (v) => `<div class="vf-card">
          <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
            <strong>${esc(v.outletCode)} · ${esc(v.outletName)}</strong>
            <span class="badge badge-success">${esc(v.verificationMethod)}</span>
          </div>
          <div class="muted" style="margin-top:2px;">${esc(v.bdmName)} (${esc(v.outletTown)}) · ${esc(new Date(v.submittedAt).toLocaleString('en-IN'))} · ${v.durationMins}m · ${v.visitMode === 'quick_exit' ? esc(v.shopStatus) : `${v.checklistDoneCount}/${v.checklistTotalCount} checklist`}${v.gpsDistanceM != null ? ` · GPS ${v.gpsDistanceM >= 1000 ? `${(v.gpsDistanceM / 1000).toFixed(1)}km` : `${v.gpsDistanceM}m`}` : ''}</div>
          ${v.disambiguationNote ? `<div class="muted" style="margin-top:2px;">Proof: ${esc(v.disambiguationNote)}</div>` : ''}
          ${v.orderUnits || v.collectionPromised || v.primaryBlocker || v.supportAgreed ? `<div style="margin-top:4px;font-size:12px;">${v.primaryBlocker ? `Blocker: <strong>${esc(v.primaryBlocker)}</strong> ` : ''}${v.supportAgreed && v.supportAgreed !== 'None needed' ? `· Help: <strong>${esc(v.supportAgreed)}</strong> ` : ''}${v.orderUnits ? `· Order: <strong>${v.orderUnits}u</strong> ` : ''}${v.collectionPromised ? `· Promised: <strong>${fmtINR(v.collectionPromised)}</strong>` : ''}</div>` : ''}
        </div>`
      )
      .join('');
  }

  // Anomalies Table
  document.getElementById('anomalies-tbody').innerHTML = d.flaggedVisits
    .map(
      (v) => `<tr class="clickable" data-inspect="${esc(v.outletCode)}">
        <td><strong>${esc(v.id)}</strong></td>
        <td>${esc(v.bdmName)}<div class="muted">${esc(v.bdmTerritory)}</div></td>
        <td>${esc(v.outletCode)} ${esc(v.outletName)}<div class="muted">${esc(v.outletTown)}</div></td>
        <td class="tabular">${esc(v.visitDate)}<div class="muted">${esc(v.checkIn || 'blank')}</div></td>
        <td class="num">${v.durationMins ?? '—'}m</td>
        <td>${esc(v.purpose)}<div class="muted">${esc(v.remarks || '—')}</div></td>
        <td>${v.flags
          .map(
            (f) =>
              `<span class="badge ${['ODD_HOUR', 'WEEKLY_LOOP', 'CLOSED_LONG', 'CROSS_TERRITORY'].includes(f.code) ? 'badge-danger' : 'badge-warn'}">${esc(f.label)}</span>`
          )
          .join(' ')}</td>
      </tr>`
    )
    .join('');
  document.getElementById('anomalies-meta').textContent = `Showing ${d.flaggedVisits.length} of ${d.flaggedVisitsTotal.toLocaleString('en-IN')} flagged visits${state.mgrBdm !== 'all' ? ` for ${state.mgrBdm}` : ''}. Click any row to open in Row Inspector.`;

  // Duplicates Table
  document.getElementById('dups-tbody').innerHTML = d.duplicatePairs
    .map(
      (p) => `<tr class="clickable" data-inspect="${esc(p.duplicateCode)}">
        <td><strong>${esc(p.canonicalCode)}</strong> ${esc(p.canonicalName)}<div class="muted">${fmtINR(p.canonicalJulValue)} Jul</div></td>
        <td><strong>${esc(p.duplicateCode)}</strong> ${esc(p.duplicateName)}<div class="muted">${fmtINR(p.duplicateJulValue)} Jul</div></td>
        <td>${esc(p.town)}</td>
        <td class="num">${fmtINR(p.canonicalJulValue + p.duplicateJulValue)}</td>
        <td>${p.hasSharedGps ? '<span class="badge badge-danger">0m GPS</span> ' : ''}${p.isBranchLabel ? '<span class="badge badge-warn">- Branch</span>' : '<span class="badge badge-slate">Name+Owner</span>'}</td>
      </tr>`
    )
    .join('');

  // Status Mismatch Table
  document.getElementById('mismatch-tbody').innerHTML = d.statusMismatches
    .map(
      (m) => `<tr class="clickable" data-inspect="${esc(m.code)}">
        <td><strong>${esc(m.code)}</strong> ${esc(m.name)}<div class="muted">${esc(m.town)} · ${esc(m.type)}</div></td>
        <td><span class="badge badge-slate">${esc(m.masterStatus)}</span></td>
        <td class="num">${m.julUnits}</td>
        <td class="num">${fmtINR(m.julValue)}</td>
        <td><span class="badge ${segmentBadgeClass(m.segment)}">${esc(m.segment)}</span></td>
      </tr>`
    )
    .join('');

  document.querySelectorAll('#view-manager [data-inspect]').forEach((row) => {
    row.addEventListener('click', () => {
      document.getElementById('inspector-code').value = row.dataset.inspect;
      setMode('raw');
    });
  });
}

function renderBillingBleedChart(d) {
  const series = state.mgrDedupChart ? d.billingMonthlyDedup : d.monthlyTotals;
  const w = 520;
  const h = 190;
  const padL = 44;
  const padR = 46;
  const padT = 22;
  const padB = 30;
  const maxOut = Math.max(...series.map((s) => s.billingOutlets), 1) * 1.12;
  const maxVal = Math.max(...series.map((s) => s.value), 1) * 1.15;
  const step = (w - padL - padR) / series.length;

  const bars = series
    .map((s, i) => {
      const bh = (s.billingOutlets / maxOut) * (h - padT - padB);
      const x = padL + i * step + step * 0.18;
      const bw = step * 0.64;
      const y = h - padB - bh;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="5" fill="${i === series.length - 1 ? '#dc2626' : '#cbd5e1'}"></rect>
        <text x="${(x + bw / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${s.billingOutlets}</text>
        <text x="${(x + bw / 2).toFixed(1)}" y="${(h - 10).toFixed(1)}" text-anchor="middle" font-size="11" fill="#475569">${esc(fmtMonth(s.month))}</text>`;
    })
    .join('');

  const pts = series
    .map((s, i) => {
      const cx = padL + i * step + step / 2;
      const cy = h - padB - (s.value / maxVal) * (h - padT - padB);
      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
    })
    .join(' ');
  const dots = series
    .map((s, i) => {
      const cx = padL + i * step + step / 2;
      const cy = h - padB - (s.value / maxVal) * (h - padT - padB);
      return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="#2563eb" stroke="#fff" stroke-width="1.5"></circle>`;
    })
    .join('');

  document.getElementById('billing-chart').innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="6-month billing outlets and revenue trend">
      <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="#94a3b8" stroke-width="1"/>
      ${bars}
      <polyline fill="none" stroke="#2563eb" stroke-width="2.5" points="${pts}"/>
      ${dots}
      <text x="${padL}" y="12" font-size="10.5" fill="#475569" font-weight="700">Bars: Active billing outlets (${state.mgrDedupChart ? 'deduped' : 'raw'})</text>
      <text x="${w - padR}" y="12" text-anchor="end" font-size="10.5" fill="#2563eb" font-weight="700">Line: Monthly Value (₹ Cr)</text>
    </svg>`;

  document.getElementById('billing-table-wrap').innerHTML = `
    <table class="data-table">
      <thead><tr><th>Month</th><th class="num">Billing Outlets</th><th class="num">Units</th><th class="num">Value</th></tr></thead>
      <tbody>${series
        .map(
          (s) =>
            `<tr><td>${esc(fmtMonth(s.month))}</td><td class="num"><strong>${s.billingOutlets}</strong></td><td class="num">${s.units.toLocaleString('en-IN')}</td><td class="num">${fmtINR(s.value)}</td></tr>`
        )
        .join('')}</tbody>
    </table>`;
}

function renderClusterMap(d) {
  const pts = d.townOutlets;
  const w = 520;
  const h = 230;
  const pad = 28;
  if (pts.length === 0) {
    document.getElementById('cluster-map').innerHTML = `<div class="loading-box">No GPS coordinates for ${esc(d.mapTown)}</div>`;
    return;
  }
  const lats = pts.map((p) => p.lat);
  const lons = pts.map((p) => p.lon);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const spanLat = maxLat - minLat || 0.01;
  const spanLon = maxLon - minLon || 0.01;

  const xy = (p) => [
    pad + ((p.lon - minLon) / spanLon) * (w - pad * 2),
    h - pad - ((p.lat - minLat) / spanLat) * (h - pad * 2),
  ];

  // Draw dashed lines between nearby pairs <=300m
  const byCode = new Map(pts.map((p) => [p.code, p]));
  const lines = d.townPairs
    .map((pair) => {
      const a = byCode.get(pair.aCode);
      const b = byCode.get(pair.bCode);
      if (!a || !b) return '';
      const [x1, y1] = xy(a);
      const [x2, y2] = xy(b);
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${pair.samePin ? '#dc2626' : '#f59e0b'}" stroke-width="${pair.samePin ? 2.5 : 1.5}" stroke-dasharray="${pair.samePin ? '' : '3 2'}"/>`;
    })
    .join('');

  const dots = pts
    .map((p) => {
      const [cx, cy] = xy(p);
      const color = p.hasDuplicatePin ? '#dc2626' : p.wallSharer ? '#f59e0b' : '#2563eb';
      const r = p.hasDuplicatePin ? 6.5 : p.wallSharer ? 5.2 : 3.8;
      return `<circle class="map-dot" data-inspect="${esc(p.code)}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${color}" fill-opacity="0.86" stroke="#fff" stroke-width="1.2" style="cursor:pointer;">
        <title>${esc(p.code)} ${esc(p.name)} (${esc(p.segment)}) · Jul ${fmtINR(p.julValue)}</title>
      </circle>`;
    })
    .join('');

  document.getElementById('cluster-map').innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;" role="img" aria-label="${esc(d.mapTown)} outlet GPS scatter plot">
      ${lines}
      ${dots}
      <text x="12" y="16" font-size="10.5" fill="#475569" font-weight="700">${esc(d.mapTown)} · ${pts.length} GPS pins · ${d.townPairs.length} pairs &le;300m</text>
      <circle cx="16" cy="${h - 10}" r="4" fill="#dc2626"/><text x="24" y="${h - 7}" font-size="10" fill="#475569">0m dup pin</text>
      <circle cx="96" cy="${h - 10}" r="4" fill="#f59e0b"/><text x="104" y="${h - 7}" font-size="10" fill="#475569">&le;300m wall-sharer</text>
      <circle cx="210" cy="${h - 10}" r="4" fill="#2563eb"/><text x="218" y="${h - 7}" font-size="10" fill="#475569">Isolated</text>
    </svg>`;

  document.querySelectorAll('#cluster-map .map-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      document.getElementById('inspector-code').value = dot.dataset.inspect;
      setMode('raw');
    });
  });

  const pairsEl = document.getElementById('cluster-pairs');
  if (d.townPairs.length === 0) {
    pairsEl.innerHTML = `<div class="muted">No outlet pairs within 300m in ${esc(d.mapTown)}.</div>`;
  } else {
    pairsEl.innerHTML = d.townPairs
      .map(
        (p) => `<div class="pair-row">
          <span><strong>${esc(p.aCode)}</strong> ${esc(p.aName)} &harr; <strong>${esc(p.bCode)}</strong> ${esc(p.bName)}</span>
          <span class="badge ${p.samePin ? 'badge-danger' : 'badge-warn'}">${p.samePin ? '0m (Same GPS)' : `${p.distanceM}m`}</span>
        </div>`
      )
      .join('');
  }
}

// ===== ROW INSPECTOR =====
async function loadInspector(code) {
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.code === code.toUpperCase());
  });
  const body = document.getElementById('inspector-body');
  body.innerHTML = `<div class="loading-box">Loading raw trace for ${esc(code)}…</div>`;
  try {
    const d = await apiGet(`/api/outlet/${encodeURIComponent(code)}`);
    const o = d.outlet;
    body.innerHTML = `
      <div class="inspector-outlet-bar">
        <div>
          <h3 style="margin:0;font-size:18px;letter-spacing:-0.01em;">${esc(o.code)} · ${esc(o.name)}</h3>
          <div class="inspector-outlet-meta">
            <span class="badge badge-blue">${esc(o.town)} (raw: ${esc(o.rawTown)})</span>
            <span class="badge badge-slate">${esc(o.type)}</span>
            <span class="badge badge-slate">BDM: ${esc(o.assignedBdmCode)} ${esc(o.assignedBdmName)}</span>
            <span class="badge ${segmentBadgeClass(o.segment)}">${esc(o.segment)}</span>
          </div>
        </div>
        <button class="btn btn-sm btn-primary" id="inspect-open-bdm">Open in BDM Field App</button>
      </div>
      ${renderRawTraceHtml(d)}
    `;
    document.getElementById('inspect-open-bdm').addEventListener('click', async () => {
      if (o.assignedBdmCode) {
        state.selectedBdm = o.assignedBdmCode;
        document.getElementById('bdm-select').value = o.assignedBdmCode;
      }
      setMode('bdm');
      await loadBeat();
      await openOutlet(o.code);
    });
  } catch (err) {
    body.innerHTML = `<div class="alert-box alert-danger">${esc(err.message)}</div>`;
  }
}

init().catch((err) => {
  console.error(err);
  document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif;"><h2>Failed to initialize CounterPulse</h2><p>${esc(err.message)}</p></div>`;
});
