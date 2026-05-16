const state = {
  apps: [],
  hosts: [],
  hostsById: {},
  filter: 'all',
  listSort: { field: 'name', dir: 'asc' },
  appName: 'Apps Dashboard',
  lang: 'cz',
};

let t = window.I18N.cz;

function applyI18N() {
  document.documentElement.lang = state.lang === 'en' ? 'en' : 'cs';
  document.title = state.appName;
  $('#app-title').textContent = state.appName;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const v = t[el.dataset.i18n];
    if (typeof v === 'string') el.textContent = v;
  });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => {
    const v = t[el.dataset.i18nTitle];
    if (typeof v === 'string') { el.title = v; el.setAttribute('aria-label', v); }
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const v = t[el.dataset.i18nPlaceholder];
    if (typeof v === 'string') el.placeholder = v;
  });
}

async function loadConfig() {
  try {
    const cfg = await api('/api/config');
    state.appName = cfg.appName || 'Apps Dashboard';
    state.lang = cfg.lang === 'en' ? 'en' : 'cz';
    t = window.I18N[state.lang] || window.I18N.cz;
  } catch { /* fall back to defaults */ }
  applyI18N();
}

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

const normalizeUrl = (v) => v ? (/^https?:\/\//i.test(v) ? v : `http://${v}`) : null;
const initials = (n) => (n || '?').trim().slice(0, 2).toUpperCase();
const hostName = (id) => (id && state.hostsById[id] ? state.hostsById[id].name : null);

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (!res.ok && res.status !== 204) {
    let msg = `HTTP ${res.status}`;
    try { const j = await res.json(); msg = j.error || msg; } catch {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

function setHosts(hosts) {
  state.hosts = hosts;
  state.hostsById = Object.fromEntries(hosts.map((h) => [h.id, h]));
}

async function loadApps() {
  state.apps = await api('/api/apps');
  render();
  if (!$('#list-modal').hidden) renderList();
}

async function loadHosts() {
  setHosts(await api('/api/hosts'));
  renderHostSelect();
  if (!$('#hosts-modal').hidden) renderHosts();
  render();
  if (!$('#list-modal').hidden) renderList();
}

async function loadAll() {
  const [apps, hosts] = await Promise.all([api('/api/apps'), api('/api/hosts')]);
  state.apps = apps;
  setHosts(hosts);
  render();
  renderHostSelect();
}

function appsForCurrentFilter() {
  return state.apps.filter((a) => {
    if (!a.show_on_home) return false;
    if (state.filter === 'all') return a.visibility !== 'none';
    if (state.filter === 'public') return a.visibility === 'public' || a.visibility === 'both';
    if (state.filter === 'private') return a.visibility === 'private' || a.visibility === 'both';
    return true;
  });
}

function infoLinesForCard(a) {
  if (state.filter === 'all') return [a.domain, a.internal_ip].filter(Boolean);
  if (state.filter === 'public') return [a.domain || a.internal_ip].filter(Boolean);
  if (state.filter === 'private') return [a.internal_ip || a.domain].filter(Boolean);
  return [];
}

function groupByHost(apps) {
  // Order: known hosts in alphabetic order of host name, then "no host" last.
  const buckets = new Map(); // hostId|null → { host, apps[] }
  for (const a of apps) {
    const key = a.host_id || 0;
    if (!buckets.has(key)) {
      buckets.set(key, { host: state.hostsById[a.host_id] || null, apps: [] });
    }
    buckets.get(key).apps.push(a);
  }
  const groups = Array.from(buckets.values());
  groups.sort((g1, g2) => {
    if (!g1.host && g2.host) return 1;
    if (g1.host && !g2.host) return -1;
    if (!g1.host && !g2.host) return 0;
    const dp = (g1.host.position ?? 0) - (g2.host.position ?? 0);
    if (dp !== 0) return dp;
    return g1.host.name.localeCompare(g2.host.name, 'cs', { sensitivity: 'base' });
  });
  for (const g of groups) {
    g.apps.sort((a, b) => a.name.localeCompare(b.name, 'cs', { sensitivity: 'base' }));
  }
  return groups;
}

function renderCard(a) {
  return `
    <div class="card" data-id="${a.id}">
      <button class="edit-btn" data-edit="${a.id}" title="${escapeHtml(t.btn_edit)}">✎</button>
      <div class="logo">${a.logo ? `<img src="${escapeHtml(a.logo)}" alt="" onerror="this.style.display='none'; this.parentNode.textContent='${initials(a.name)}'" />` : initials(a.name)}</div>
      <div class="name">${escapeHtml(a.name)}</div>
      <div class="info">${infoLinesForCard(a).map((l) => `<span>${escapeHtml(l)}</span>`).join('')}</div>
    </div>
  `;
}

function render() {
  const root = $('#grid-root');
  const items = appsForCurrentFilter();
  if (items.length === 0) {
    root.innerHTML = `<div class="empty">${escapeHtml(t.empty_filter_prefix)} <strong>${escapeHtml(t.btn_add)}</strong>.</div>`;
    return;
  }
  const groups = groupByHost(items);
  root.innerHTML = groups.map((g) => {
    const header = g.host
      ? `<h2 class="section-title"><span class="prompt-sm">›</span> ${escapeHtml(g.host.name)}${g.host.internal_ip ? ` <span class="section-meta">${escapeHtml(g.host.internal_ip)}</span>` : ''}</h2>`
      : `<h2 class="section-title"><span class="prompt-sm">›</span> ${escapeHtml(t.section_no_host)}</h2>`;
    return `
      <section class="host-section">
        ${header}
        <div class="grid">${g.apps.map(renderCard).join('')}</div>
      </section>
    `;
  }).join('');
}

function renderHostSelect() {
  const sel = $('#host-select');
  if (!sel) return;
  const current = sel.value;
  sel.innerHTML = `<option value="">${escapeHtml(t.host_none)}</option>` +
    state.hosts.map((h) => `<option value="${h.id}">${escapeHtml(h.name)}${h.internal_ip ? ` (${escapeHtml(h.internal_ip)})` : ''}</option>`).join('');
  if (current && state.hostsById[Number(current)]) sel.value = current;
}

function openApp(a) {
  const hasInternal = !!a.internal_ip;
  const hasDomain = !!a.domain;
  if (state.filter === 'all' && hasInternal && hasDomain) return showOpenModal(a);
  if (state.filter === 'private') return window.open(normalizeUrl(a.internal_ip || a.domain), '_blank');
  if (state.filter === 'public') return window.open(normalizeUrl(a.domain || a.internal_ip), '_blank');
  const target = a.domain || a.internal_ip;
  if (target) window.open(normalizeUrl(target), '_blank');
}

function showOpenModal(a) {
  $('#open-modal-title').textContent = t.open_modal_title_for(a.name);
  $('#open-choices').innerHTML = `
    <a href="${escapeHtml(normalizeUrl(a.domain))}" target="_blank">
      ${escapeHtml(t.open_public)}<small>${escapeHtml(a.domain)}</small>
    </a>
    <a href="${escapeHtml(normalizeUrl(a.internal_ip))}" target="_blank">
      ${escapeHtml(t.open_private)}<small>${escapeHtml(a.internal_ip)}</small>
    </a>
  `;
  showModal('open-modal');
}

function showModal(id) { $(`#${id}`).hidden = false; }
function hideModal(id) { $(`#${id}`).hidden = true; }

// --- Form host/port logic ---
function syncPortFieldVisibility() {
  const form = $('#edit-form');
  const hostId = form.host_id.value;
  if (hostId) {
    const host = state.hostsById[Number(hostId)];
    $('#host-ip-display').textContent = host?.internal_ip || '—';
    $('#addr-no-host').hidden = true;
    $('#addr-host').hidden = false;
  } else {
    $('#addr-no-host').hidden = false;
    $('#addr-host').hidden = true;
  }
}

function splitHostPort(internalIp, host) {
  // Returns { port, freeIp } — if internalIp matches host's IP prefix → port only; else full as freeIp.
  if (!internalIp) return { port: '', freeIp: '' };
  if (host && host.internal_ip && internalIp.startsWith(host.internal_ip)) {
    const tail = internalIp.slice(host.internal_ip.length);
    if (tail === '') return { port: '', freeIp: '' };
    if (tail.startsWith(':')) return { port: tail.slice(1), freeIp: '' };
  }
  return { port: '', freeIp: internalIp };
}

function combineHostPort(hostId, port, freeIp) {
  if (hostId) {
    const h = state.hostsById[hostId];
    if (!h) return freeIp || null;
    if (!port) return h.internal_ip || null;
    return h.internal_ip ? `${h.internal_ip}:${port}` : `:${port}`;
  }
  return freeIp || null;
}

function openEditModal(app) {
  const form = $('#edit-form');
  form.reset();
  $('#logo-results').innerHTML = '';
  $('#logo-preview').innerHTML = '';
  renderHostSelect();
  if (app) {
    $('#edit-modal-title').textContent = t.edit_app(app.name);
    form.id.value = app.id;
    form.name.value = app.name || '';
    form.host_id.value = app.host_id || '';
    form.logo.value = app.logo || '';
    const host = state.hostsById[app.host_id];
    if (host) {
      const { port } = splitHostPort(app.internal_ip, host);
      form.port.value = port;
      form.internal_ip.value = ''; // empty draft for "no host" mode
    } else {
      form.internal_ip.value = app.internal_ip || '';
      form.port.value = ''; // empty draft for "host" mode
    }
    form.domain.value = app.domain || '';
    form.show_on_home.checked = !!app.show_on_home;
    form.notes.value = app.notes || '';
    $('#btn-delete').hidden = false;
    if (app.logo) $('#logo-preview').innerHTML = `<img src="${escapeHtml(app.logo)}" alt="" />`;
  } else {
    $('#edit-modal-title').textContent = t.new_app;
    form.id.value = '';
    form.host_id.value = '';
    form.show_on_home.checked = true;
    $('#btn-delete').hidden = true;
  }
  syncPortFieldVisibility();
  showModal('edit-modal');
}

async function searchLogo() {
  const name = $('#edit-form').name.value.trim();
  if (!name) { alert(t.fill_name_first); return; }
  const results = $('#logo-results');
  results.innerHTML = `<div style="color:var(--muted);grid-column:1/-1;padding:8px;">${escapeHtml(t.searching)}</div>`;
  try {
    const data = await api(`/api/image-search?q=${encodeURIComponent(name + ' logo')}`);
    if (!data.results.length) {
      results.innerHTML = `<div style="color:var(--muted);grid-column:1/-1;padding:8px;">${escapeHtml(t.no_results)}</div>`;
      return;
    }
    results.innerHTML = data.results.map((r) => `
      <img src="${escapeHtml(r.thumbnail)}" data-full="${escapeHtml(r.image)}" title="${escapeHtml(r.title || '')}" />
    `).join('');
  } catch (err) {
    results.innerHTML = `<div style="color:var(--danger);grid-column:1/-1;padding:8px;">${escapeHtml(t.err_prefix + err.message)}</div>`;
  }
}

async function submitForm(e) {
  e.preventDefault();
  const form = e.target;
  const id = form.id.value;
  const hostId = form.host_id.value ? Number(form.host_id.value) : null;
  const port = form.port.value.trim();
  const freeIp = form.internal_ip.value.trim();
  const body = {
    name: form.name.value,
    host_id: hostId,
    logo: form.logo.value || null,
    internal_ip: combineHostPort(hostId, port, freeIp),
    domain: form.domain.value || null,
    show_on_home: form.show_on_home.checked,
    notes: form.notes.value || null,
  };
  try {
    if (id) await api(`/api/apps/${id}`, { method: 'PUT', body });
    else await api('/api/apps', { method: 'POST', body });
    hideModal('edit-modal');
    await loadApps();
  } catch (err) {
    alert(t.err_prefix + err.message);
  }
}

async function deleteApp(id) {
  if (!confirm(t.confirm_delete)) return;
  await api(`/api/apps/${id}`, { method: 'DELETE' });
  hideModal('edit-modal');
  await loadApps();
}

// --- List modal with sortable columns ---
function sortApps(apps) {
  const { field, dir } = state.listSort;
  const mult = dir === 'asc' ? 1 : -1;
  const get = (a) => a[field] || '';
  return [...apps].sort((a, b) => mult * String(get(a)).localeCompare(String(get(b)), 'cs', { sensitivity: 'base', numeric: true }));
}

function renderList() {
  const root = $('#list-root');
  if (state.apps.length === 0) {
    root.innerHTML = `<div class="empty">${escapeHtml(t.empty_apps)}</div>`;
    return;
  }
  $$('.list-sort-btn').forEach((btn) => {
    btn.classList.toggle('sort-asc', btn.dataset.sort === state.listSort.field && state.listSort.dir === 'asc');
    btn.classList.toggle('sort-desc', btn.dataset.sort === state.listSort.field && state.listSort.dir === 'desc');
  });
  const groups = groupByHost(state.apps);
  for (const g of groups) g.apps = sortApps(g.apps);

  root.innerHTML = groups.map((g) => {
    const header = g.host
      ? `<h3 class="section-title"><span class="prompt-sm">›</span> ${escapeHtml(g.host.name)}${g.host.internal_ip ? ` <span class="section-meta">${escapeHtml(g.host.internal_ip)}</span>` : ''}</h3>`
      : `<h3 class="section-title"><span class="prompt-sm">›</span> ${escapeHtml(t.section_no_host)}</h3>`;
    const rows = g.apps.map((a) => `
      <tr>
        <td>${escapeHtml(a.name)}${a.show_on_home ? '' : ` <span class="muted-tag">${escapeHtml(t.hidden_marker)}</span>`}</td>
        <td>${escapeHtml(a.domain || '—')}</td>
        <td>${escapeHtml(a.internal_ip || '—')}</td>
        <td class="notes" title="${escapeHtml(a.notes || '')}">${escapeHtml(a.notes || '')}</td>
        <td class="actions-cell">
          <button class="row-edit" data-edit="${a.id}">${escapeHtml(t.btn_edit)}</button>
          <button class="row-delete" data-delete-app="${a.id}">${escapeHtml(t.btn_delete)}</button>
        </td>
      </tr>
    `).join('');
    return `
      <section class="list-section">
        ${header}
        <table class="list-table">
          <thead>
            <tr>
              <th>${escapeHtml(t.col_name)}</th>
              <th>${escapeHtml(t.col_domain)}</th>
              <th>${escapeHtml(t.col_ip)}</th>
              <th>${escapeHtml(t.col_notes)}</th>
              <th>${escapeHtml(t.col_actions)}</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </section>
    `;
  }).join('');
}

function toggleListSort(field) {
  if (state.listSort.field === field) {
    state.listSort.dir = state.listSort.dir === 'asc' ? 'desc' : 'asc';
  } else {
    state.listSort.field = field;
    state.listSort.dir = 'asc';
  }
  renderList();
}

// --- Hosts modal ---
function renderHosts() {
  const tbody = $('#hosts-tbody');
  if (state.hosts.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty">${escapeHtml(t.empty_hosts)}</td></tr>`;
    return;
  }
  tbody.innerHTML = state.hosts.map((h, i) => {
    const isFirst = i === 0;
    const isLast = i === state.hosts.length - 1;
    return `
    <tr data-host-id="${h.id}">
      <td class="reorder-cell">
        <button class="reorder-btn" data-move-host="${h.id}" data-direction="up" ${isFirst ? 'disabled' : ''} title="${escapeHtml(t.move_up)}">▲</button>
        <button class="reorder-btn" data-move-host="${h.id}" data-direction="down" ${isLast ? 'disabled' : ''} title="${escapeHtml(t.move_down)}">▼</button>
      </td>
      <td><input class="host-cell" data-field="name" data-id="${h.id}" data-orig="${escapeHtml(h.name)}" value="${escapeHtml(h.name)}" /></td>
      <td><input class="host-cell" data-field="internal_ip" data-id="${h.id}" data-orig="${escapeHtml(h.internal_ip || '')}" value="${escapeHtml(h.internal_ip || '')}" placeholder="—" /></td>
      <td><input class="host-cell" data-field="public_ipv4" data-id="${h.id}" data-orig="${escapeHtml(h.public_ipv4 || '')}" value="${escapeHtml(h.public_ipv4 || '')}" placeholder="—" /></td>
      <td><input class="host-cell" data-field="public_ipv6" data-id="${h.id}" data-orig="${escapeHtml(h.public_ipv6 || '')}" value="${escapeHtml(h.public_ipv6 || '')}" placeholder="—" /></td>
      <td class="actions-cell">
        <button class="row-delete" data-delete-host="${h.id}">${escapeHtml(t.btn_delete)}</button>
      </td>
    </tr>
  `;}).join('');
}

async function moveHost(id, direction) {
  try {
    await api(`/api/hosts/${id}/move`, { method: 'POST', body: { direction } });
    await loadHosts();
  } catch (err) { alert(t.err_prefix + err.message); }
}

async function addHost() {
  const body = {
    name: $('#new-host-name').value.trim(),
    internal_ip: $('#new-host-internal').value.trim() || null,
    public_ipv4: $('#new-host-ipv4').value.trim() || null,
    public_ipv6: $('#new-host-ipv6').value.trim() || null,
  };
  if (!body.name) { alert(t.host_name_required); return; }
  try {
    await api('/api/hosts', { method: 'POST', body });
    ['new-host-name', 'new-host-internal', 'new-host-ipv4', 'new-host-ipv6'].forEach((id) => { $('#' + id).value = ''; });
    await loadHosts();
  } catch (err) { alert(t.err_prefix + err.message); }
}

async function updateHostField(id, field, value, input) {
  try {
    const updated = await api(`/api/hosts/${id}`, { method: 'PUT', body: { [field]: value || null } });
    if (input) input.dataset.orig = value;
    state.hostsById[id] = updated;
    state.hosts = state.hosts.map((h) => (h.id === id ? updated : h));
    renderHostSelect();
    render();
    if (!$('#list-modal').hidden) renderList();
  } catch (err) { alert(t.err_prefix + err.message); }
}

async function deleteHost(id) {
  const host = state.hostsById[id];
  // Linked apps would have lost their host_id via FK ON DELETE SET NULL — warn first.
  const linkedCount = state.apps.filter((a) => a.host_id === id).length;
  if (!confirm(t.confirm_delete_host(host?.name, linkedCount))) return;
  await api(`/api/hosts/${id}`, { method: 'DELETE' });
  // Both apps (host_id cleared) and hosts changed → full reload.
  await loadAll();
  if (!$('#hosts-modal').hidden) renderHosts();
  if (!$('#list-modal').hidden) renderList();
}

// --- Direct listeners on topbar buttons (more robust than delegation) ---
$('#btn-add').addEventListener('click', () => openEditModal(null));
$('#btn-list').addEventListener('click', () => { renderList(); showModal('list-modal'); });
$('#btn-open-hosts').addEventListener('click', () => { renderHosts(); showModal('hosts-modal'); });
$('#btn-add-host').addEventListener('click', addHost);
$('#btn-search-logo').addEventListener('click', searchLogo);
$('#btn-delete').addEventListener('click', () => {
  const id = $('#edit-form').id.value;
  if (id) deleteApp(Number(id));
});

// Filter buttons
$$('.filter-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.filter = btn.dataset.filter;
    $$('.filter-btn').forEach((b) => b.classList.toggle('active', b === btn));
    render();
  });
});

// Host select changes → swap which sub-field is visible. Both keep their own values.
$('#host-select').addEventListener('change', syncPortFieldVisibility);

// List sort buttons
$$('.list-sort-btn').forEach((btn) => {
  btn.addEventListener('click', () => toggleListSort(btn.dataset.sort));
});

// --- Delegated handlers (cards, modals, table rows) ---
document.addEventListener('click', (e) => {
  if (e.target.matches('#logo-results img')) {
    const url = e.target.dataset.full || e.target.src;
    $('#logo-input').value = url;
    $('#logo-preview').innerHTML = `<img src="${escapeHtml(url)}" alt="" />`;
    return;
  }
  const editBtn = e.target.closest('[data-edit]');
  if (editBtn) {
    e.stopPropagation();
    const id = Number(editBtn.dataset.edit);
    const app = state.apps.find((a) => a.id === id);
    if (app) openEditModal(app);
    return;
  }
  const delAppBtn = e.target.closest('[data-delete-app]');
  if (delAppBtn) { deleteApp(Number(delAppBtn.dataset.deleteApp)); return; }
  const delHostBtn = e.target.closest('[data-delete-host]');
  if (delHostBtn) { deleteHost(Number(delHostBtn.dataset.deleteHost)); return; }
  const moveBtn = e.target.closest('[data-move-host]');
  if (moveBtn && !moveBtn.disabled) {
    moveHost(Number(moveBtn.dataset.moveHost), moveBtn.dataset.direction);
    return;
  }

  const card = e.target.closest('.card');
  if (card) {
    const id = Number(card.dataset.id);
    const app = state.apps.find((a) => a.id === id);
    if (app) openApp(app);
    return;
  }
  if (e.target.matches('[data-close]')) { hideModal(e.target.dataset.close); return; }
  if (e.target.matches('.modal-backdrop')) { e.target.hidden = true; }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $$('.modal-backdrop').forEach((m) => m.hidden = true);
});

// Inline host edits: commit on blur only if value changed; Enter blurs.
document.addEventListener('blur', (e) => {
  if (!e.target.matches('.host-cell')) return;
  const val = e.target.value.trim();
  if (val === (e.target.dataset.orig ?? '')) return;
  updateHostField(Number(e.target.dataset.id), e.target.dataset.field, val, e.target);
}, true);
document.addEventListener('keydown', (e) => {
  if (e.target.matches('.host-cell') && e.key === 'Enter') {
    e.preventDefault();
    e.target.blur();
  }
});

$('#edit-form').addEventListener('submit', submitForm);

(async () => {
  await loadConfig();
  try {
    await loadAll();
  } catch (err) {
    $('#grid-root').innerHTML = `<div class="empty" style="color:var(--danger);">${escapeHtml(t.err_load + err.message)}</div>`;
  }
})();
