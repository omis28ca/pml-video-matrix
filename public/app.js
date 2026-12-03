import { sourcesView, mountSources } from './source-previews.js';

let stopSourcePreviews = () => {};
const app = document.querySelector('#app'), dialog = document.querySelector('#dialog');
let state, page = 'screens', adminTab = 'devices', selected = new Set(), filter = 'all', selectedSource = '', setupRequired = false, recoveryUsername = null, toastTimer;
const glyphs = {
 screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
 source: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>',
 scenes: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
 settings: '<path d="m9 3 6 0 1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z"/><circle cx="12" cy="12" r="3"/>',
 spark: '<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',
 refresh: '<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1"/>',
 history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 plus: '<path d="M12 5v14M5 12h14"/>',
 info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
 audio: '<path d="m11 4-6 5H2v6h3l6 5zM15 8a5 5 0 0 1 0 8m3-11a9 9 0 0 1 0 14"/>',
 logout: '<path d="M9 4H4v16h5m5-12 4 4-4 4m-5-4h13"/>'
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${glyphs[name] || glyphs.screen}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const screens = () => state.devices.filter(d => d.kind === 'screen');
const sources = () => state.devices.filter(d => d.kind === 'source');
const device = id => state.devices.find(d => d.id === id);
const isAdmin = () => state.user.role === 'admin';
const modeLabel = () => state.controller.mode === 'simulation' ? 'Simulation mode' : 'Live controller';
const dateLabel = value => value ? new Date(value).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'Not synced';
async function api(path, body) {
  const response = await fetch(`/api/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) { if (response.status === 401 && state) { state = null; renderAuth(); } throw new Error(data.error || 'Request failed.'); }
  return data;
}
function toast(message) { clearTimeout(toastTimer); const el = document.querySelector('#toast'); el.textContent = message; el.classList.add('visible'); toastTimer = setTimeout(() => el.classList.remove('visible'), 5500); }
async function refresh(render = true) { state = await api('state'); selected = new Set([...selected].filter(id => screens().some(d => d.id === id))); if (render) renderApp(); }
function options(items, current = '') { return items.map(d => `<option value="${esc(d.id)}" ${d.id === current ? 'selected' : ''}>${esc(d.name)}</option>`).join(''); }
function modal(title, content, footer = '') {
  dialog.innerHTML = `<div class="dialog-head row between"><h2>${esc(title)}</h2><button class="ghost" data-action="close" aria-label="Close dialog">✕</button></div><div class="dialog-body">${content}<div id="dialog-error" role="alert"></div></div>${footer ? `<div class="dialog-footer">${footer}</div>` : ''}`;
  if (!dialog.open) dialog.showModal();
}
function checkboxes(ids = [], name = 'targets') { return `<div class="target-list">${screens().map(d => `<label class="check-row"><input type="checkbox" name="${name}" value="${esc(d.id)}" ${ids.includes(d.id) ? 'checked' : ''}>${esc(d.name)}<small>#${d.index}</small></label>`).join('')}</div>`; }
function formFooter(label, form) { return `<button data-action="close" class="ghost">Cancel</button><button type="submit" form="${form}" class="primary">${esc(label)}</button>`; }
function renderAuth() {
  stopSourcePreviews();
  const recovering = Boolean(recoveryUsername);
  const title = recovering ? 'Choose your new PIN.' : setupRequired ? 'Make yourself at home.' : 'Welcome back.';
  const description = recovering ? `Reset app access for ${recoveryUsername}. This one-time recovery expires after 15 minutes and does not change the Binary controller login.` : setupRequired ? 'Create the first administrator with a six-digit PIN. You can add staff accounts afterward.' : 'Sign in to choose what’s showing in the lounge.';
  const pinRules = recovering || setupRequired ? 'inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6"' : 'inputmode="numeric" maxlength="200"';
  app.innerHTML = `<div class="auth-page"><section class="auth-story"><div class="brand"><div class="brand-mark">${icon('screen')}</div><div><strong>PM Lounge</strong><small>Video control</small></div></div><div class="eyebrow">A better view</div><h1>The right content.<br>The right screens.</h1><p>A little less setup.<br>A lot more lounge.</p></section><main class="auth-content"><div class="eyebrow">PM Lounge · Video control</div><h2>${title}</h2><p class="muted">${esc(description)}</p><form id="auth-form" class="stack">
    <label class="field"><span>Username</span><input name="username" autocomplete="username" maxlength="50" value="${esc(recoveryUsername || '')}" ${recovering ? 'readonly' : ''} required autofocus></label>
    <label class="field"><span>${recovering ? 'New six-digit PIN' : setupRequired ? 'Six-digit PIN' : 'PIN or existing password'}</span><input name="password" type="password" autocomplete="${recovering || setupRequired ? 'new-password' : 'current-password'}" ${pinRules} required><small>${recovering || setupRequired ? 'Exactly six numbers, including any leading zeros.' : 'Use your six-digit app PIN. Existing app passwords still work until replaced.'}</small></label>
    ${recovering ? '<label class="field"><span>Confirm six-digit PIN</span><input name="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="new-password" required></label>' : ''}
    <div id="auth-error" role="alert"></div><button class="primary" type="submit">${recovering ? 'Save PIN & sign in' : setupRequired ? 'Create administrator' : 'Sign in'}</button></form><p class="footer-note">Your app PIN is stored as a salted hash. Access is limited to authorized lounge staff.</p></main></div>`;
}
function renderApp() {
  stopSourcePreviews();
  const admin = isAdmin();
  app.innerHTML = `<aside class="sidebar"><div class="brand"><div class="brand-mark">${icon('screen')}</div><div><strong>PM Lounge</strong><small>Video control</small></div></div><nav class="nav" aria-label="Main navigation"><button data-page="screens" class="${page === 'screens' ? 'active' : ''}">${icon('screen')}Screens</button><button data-page="sources" class="${page === 'sources' ? 'active' : ''}">${icon('source')}Sources</button><button data-page="presets" class="${page === 'presets' ? 'active' : ''}">${icon('scenes')}Presets</button>${admin ? `<button data-page="admin" class="${page === 'admin' ? 'active' : ''}">${icon('settings')}Administration</button>` : ''}</nav><div class="sidebar-bottom"><div class="row"><div class="avatar">${esc(state.user.username[0].toUpperCase())}</div><div><strong class="small">${esc(state.user.username)}</strong><div class="muted small">${admin ? 'Administrator' : 'Lounge staff'}</div></div></div><button class="ghost row" data-action="logout">${icon('logout')}Sign out</button></div></aside><main class="main"><header class="topbar row between"><div class="breadcrumb">Lounge / ${page === 'screens' ? 'Screens' : page === 'presets' ? 'Presets' : page === 'sources' ? 'Sources' : 'Administration'}</div><div class="row"><span class="badge ${state.controller.mode === 'simulation' ? 'demo' : ''}">${modeLabel()}</span><button class="ghost" data-action="logout" aria-label="Sign out">${icon('logout')}</button></div></header>${page === 'screens' ? screensPage() : page === 'presets' ? presetsPage() : page === 'sources' ? sourcesView(state, esc, icon) : adminPage()}</main>${page === 'screens' ? '<aside class="touch-review-bar" aria-label="Selected screens" hidden><div><strong class="review-count"></strong><div class="review-source"></div></div><button class="primary" type="submit" form="quick-form">Review selection</button></aside>' : ''}`;
  if (page === 'sources') stopSourcePreviews = mountSources(app.querySelector('.sources-view'), state, () => { state = null; renderAuth(); });
  app.querySelectorAll('[data-page]').forEach(button => button.setAttribute('aria-current', button.dataset.page === page ? 'page' : 'false'));
  updateSelection();
}
function visibleScreens() {
  return filter === 'all' ? screens() : screens().filter(d => state.groups.find(g => g.id === filter)?.deviceIds.includes(d.id));
}
function updateSelection() {
  const hasSelection = page === 'screens' && selected.size > 0;
  app.classList.toggle('has-screen-selection', hasSelection);
  if (page !== 'screens') return;
  const label = selected.size ? `${selected.size} screen${selected.size !== 1 ? 's' : ''} selected` : 'Tap screens to select';
  const count = app.querySelector('#selection-count'); if (count) { count.textContent = label; count.setAttribute('aria-live', 'polite'); }
  app.querySelectorAll('[data-screen]').forEach(button => {
    const checked = selected.has(button.dataset.screen);
    button.classList.toggle('selected', checked); button.setAttribute('aria-pressed', String(checked));
    button.querySelector('.selected-check').textContent = checked ? '✓' : '';
  });
  const targets = visibleScreens(), clear = targets.length > 0 && targets.every(d => selected.has(d.id));
  const all = app.querySelector('[data-action="select-all"]'); if (all) all.textContent = clear ? 'Clear' : 'Select all';
  const dock = app.querySelector('.touch-review-bar');
  if (dock) { dock.hidden = !hasSelection; dock.querySelector('.review-count').textContent = label; dock.querySelector('.review-source').textContent = device(selectedSource)?.name || 'Choose content above'; }
  const canReview = selected.size > 0 && Boolean(device(selectedSource));
  app.querySelectorAll('#quick-form > button[type="submit"],button[form="quick-form"]').forEach(button => { button.disabled = !canReview; });
}
function screensPage() {
  const visible = filter === 'all' ? screens() : screens().filter(d => state.groups.find(g => g.id === filter)?.deviceIds.includes(d.id));
  const firstSource = sources()[0], firstScreen = screens()[0];
  return `<section class="page-title row between wrap"><div><div class="eyebrow">Make it your space</div><h1>What’s on in the lounge?</h1><p>Choose a screen, pick your content, and settle in.</p></div><button class="ghost" data-action="refresh">${icon('refresh')} Refresh status</button></section>${state.controller.mode === 'simulation' ? '<div class="notice">You’re in simulation mode. Explore the controls freely; changes here do not affect the lounge screens.</div>' : `<div class="notice info">Controller ${esc(state.controller.url)} · Last synced ${esc(dateLabel(state.lastSync))}. Refresh status to check for changes made outside this app.</div>`}<section class="hero"><div class="eyebrow">Just say what you need</div><h2>Your screens. One simple request.</h2><form id="command-form" class="command-form">${icon('spark')}<input id="command" name="command" aria-label="Video control request" placeholder="Show ${esc(firstSource?.name || 'a source')} on all screens" maxlength="500" required autocomplete="off"><button class="accent" type="submit">Review request</button></form><div class="suggestions"><span>Try asking</span><button data-command="Show ${esc(firstSource?.name)} on all screens">${esc(firstSource?.name)} on all screens</button><button data-command="Show ${esc(firstSource?.name)} on ${esc(firstScreen?.name)}">Only ${esc(firstScreen?.name)}</button>${state.groups[0] ? `<button data-command="Show ${esc(firstSource?.name)} on ${esc(state.groups[0].name)}">${esc(state.groups[0].name)}</button>` : ''}</div><div id="command-error" class="inline-error" role="alert"></div></section><div class="workspace"><section><div class="section-top row between"><h2>Your screens <span class="count">${screens().length}</span></h2><div class="filter-pills"><button data-filter="all" class="${filter === 'all' ? 'active' : ''}">All screens</button>${state.groups.map(g => `<button data-filter="${g.id}" class="${filter === g.id ? 'active' : ''}">${esc(g.name)}</button>`).join('')}</div></div><div class="screens">${visible.map((d, i) => { const source = device(d.sourceId); return `<button class="screen-card ${selected.has(d.id) ? 'selected' : ''}" data-screen="${d.id}" aria-pressed="${selected.has(d.id)}"><div class="screen-art ${source ? 'tone' + (sources().findIndex(s => s.id === source.id) % 3) : 'empty'}"><span class="art-tag">${state.controller.mode === 'simulation' ? 'Simulated' : esc(d.controllerState || 'Status unknown')}</span><span class="monitor">${icon(source ? 'source' : 'screen')}</span><span class="selected-check">${selected.has(d.id) ? '✓' : ''}</span></div><div class="screen-info"><div class="screen-name">${esc(d.name)}</div><div class="source-label">${icon('source')}${source ? esc(source.name) : 'No source assigned'}</div></div></button>`; }).join('')}</div><div class="footer-note">${state.controller.mode === 'simulation' ? 'Routing starts from the supplied configuration export. Screen illustrations are placeholders, not live previews.' : 'Status reflects the latest controller readback. Screen illustrations are placeholders.'}</div></section><aside class="side-panel"><h2>Point. Pick. Play.</h2><p>Prefer a few taps? You’re in control.</p><div class="divider"></div><form id="quick-form"><label class="field"><span>1. Choose content</span><select name="sourceId" id="quick-source"><option value="">Select a source</option>${options(sources(), selectedSource)}</select></label><div class="row between selection-label"><span id="selection-count">${selected.size ? `${selected.size} screen${selected.size !== 1 ? 's' : ''} selected` : '2. Tap screens to select'}</span><button type="button" class="ghost" data-action="select-all">${selected.size === screens().length ? 'Clear' : 'All'}</button></div><button class="primary full" type="submit">Review selection</button></form><div class="help-note">${icon('info')}<span>Names like “Lobby TV” and “Cable Box 1” can be added in Administration, along with aliases and screen groups.</span></div></aside></div>`;
}
function presetsPage() {
  return `<section class="page-title row between wrap"><div><div class="eyebrow">The usual, in one tap</div><h1>A setting for every occasion.</h1><p>Save a favorite setup and bring it back whenever you need it.</p></div>${isAdmin() ? '<button class="primary" data-action="new-scene">Save a preset</button>' : ''}</section>${state.scenes.length ? `<div class="preset-grid">${state.scenes.map(s => `<article class="preset-card"><div class="row between"><div class="preset-art">${icon('scenes')}</div>${isAdmin() ? `<button class="ghost" data-delete="${s.id}" data-collection="scenes" aria-label="Delete ${esc(s.name)}">✕</button>` : ''}</div><h2>${esc(s.name)}</h2><p class="muted small">${s.routes.length} screen${s.routes.length !== 1 ? 's' : ''} · saved routing</p><button class="primary" data-scene="${s.id}">Review preset</button></article>`).join('')}</div>` : `<div class="empty-state">${icon('scenes')}<h2>Your favorites belong here.</h2><p>${isAdmin() ? 'Set up your screens, then capture their current routing—or create a preset that puts one source on a group of screens.' : 'An administrator can save your lounge’s favorite screen arrangements here.'}</p>${isAdmin() ? '<button class="primary" data-action="new-scene">Create your first preset</button>' : ''}</div>`}`;
}
function adminPage() {
  const tabs = ['devices','groups','controller','access','activity'];
  return `<section class="page-title"><div class="eyebrow">Behind the scenes</div><h1>Set up your lounge.</h1><p>Friendly names for the team. Detailed controls for you.</p></section><nav class="admin-tabs" aria-label="Administration sections">${tabs.map(t => `<button data-admin-tab="${t}" class="${adminTab === t ? 'active' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</nav>${adminTab === 'devices' ? devicesAdmin() : adminTab === 'groups' ? groupsAdmin() : adminTab === 'controller' ? controllerAdmin() : adminTab === 'access' ? accessAdmin() : activityAdmin()}`;
}
function devicesAdmin() {
  return `<div class="notice info">Names and indexes can change. The app keeps presets and groups linked using stable controller IDs. Audio receivers are listed separately and excluded from “all screens”. ${state.controller.mode === 'live' ? 'Saving a name or index here also updates the controller.' : 'Edits are local while in simulation; live discovery replaces names and indexes with controller settings.'}</div><div class="panel"><div class="row between section-top"><h2>Device directory <span class="count">${state.devices.length}</span></h2><span class="muted small">${sources().length} sources · ${screens().length} screens · ${state.devices.filter(d => d.kind === 'audio').length} audio</span></div><div class="table-wrap"><table><thead><tr><th>Device</th><th>Type</th><th>Index</th><th>Stable ID</th><th>Aliases</th><th></th></tr></thead><tbody>${state.devices.map(d => `<tr><td><span class="type-icon">${icon(d.kind)}<strong>${esc(d.name)}</strong></span></td><td data-label="Type">${d.kind}</td><td data-label="Index">${d.index}</td><td data-label="Stable ID"><code>${d.id}</code></td><td data-label="Aliases" class="muted">${esc(d.aliases.join(', ') || 'None yet')}</td><td><button class="ghost" data-edit-device="${d.id}">Edit</button></td></tr>`).join('')}</tbody></table></div></div>`;
}
function groupsAdmin() {
  return `<div class="row between section-top"><h2>Screen groups</h2><button class="primary" data-action="new-group">${icon('plus')} New group</button></div>${state.groups.length ? `<div class="preset-grid">${state.groups.map(g => `<article class="preset-card"><h2>${esc(g.name)}</h2><p class="muted small">${g.deviceIds.map(id => esc(device(id)?.name || 'Missing device')).join(' · ')}</p><div class="row"><button data-edit-group="${g.id}">Edit group</button><button class="ghost" data-delete="${g.id}" data-collection="groups">Delete</button></div></article>`).join('')}</div>` : '<div class="empty-state"><h2>A whole area, one request.</h2><p>Create groups like “Lobby”, “Bar”, or “Main Lounge”. Staff can then ask to show a source on that group.</p><button class="primary" data-action="new-group">Create a group</button></div>'}`;
}
function controllerAdmin() {
  return `${connectionForm()}${controllerDetails()}`;
}
function connectionForm() {
  return `<section class="panel stack"><div><h2>Connect to the lounge controller</h2><p class="muted small">Use the Binary controller’s existing web login. This is separate from your PM Lounge app account.</p></div><form id="connect-form" class="stack"><label class="field"><span>Controller address</span><input name="url" type="url" value="${esc(state.controller.url)}" required></label><div class="two-col"><label class="field"><span>Controller username</span><input name="username" value="admin" autocomplete="off" maxlength="100" required></label><label class="field"><span>Controller password</span><input name="password" type="password" autocomplete="off" maxlength="200" required></label></div><div class="notice info remove-margin">The connection check only reads device information. Credentials stay in server memory until the app restarts; they are never saved in the configuration or activity log. After connecting, choose one screen to test.</div><div id="connect-error" role="alert"></div><button class="primary" type="submit">Connect & discover devices</button></form></section><div class="divider"></div>`;
}
function controllerDetails() {
  return `<div class="two-col"><section class="panel"><h2>Controller connection</h2><p class="muted small">Binary B-900-MOIP-4K-CTRL</p><form id="controller-form" class="stack"><label class="field"><span>Controller URL</span><input name="url" type="url" value="${esc(state.controller.url)}" required><small>The app server must be able to reach this address on the lounge network.</small></label><label class="field"><span>Operating mode</span><select name="mode"><option value="simulation" ${state.controller.mode === 'simulation' ? 'selected' : ''}>Simulation — app only</option><option value="live" ${state.controller.mode === 'live' ? 'selected' : ''}>Live — control the lounge</option></select></label><div class="notice info remove-margin">${state.credentialsConfigured ? 'Server credentials are configured.' : 'Live mode needs MOIP_USERNAME and MOIP_PASSWORD, or MOIP_TOKEN, set on the server. Credentials are never sent to the staff browser.'}</div><div id="controller-error" role="alert"></div><button class="primary" type="submit">Save connection</button></form></section><section class="panel"><h2>System details</h2><div class="stat-line"><span>Mode</span><strong>${modeLabel()}</strong></div><div class="stat-line"><span>Firmware ${state.lastSync ? '' : '(from screenshot)'}</span><strong>${esc(state.controller.firmware)}</strong></div><div class="stat-line"><span>Last live discovery</span><strong>${esc(dateLabel(state.lastSync))}</strong></div><p class="muted small">Live discovery replaces the imported inventory with controller IDs, names, indexes, and routing. App aliases are retained for matching IDs. Existing groups and presets flag missing devices when used.</p><button class="primary full" data-action="sync" ${state.controller.mode !== 'live' ? 'disabled' : ''}>Discover & sync devices</button><p class="footer-note">The adapter uses the published REST API. Firmware 4.7.0 still needs on-site compatibility verification. Existing IR, serial, EDID and video-wall setup remains in the Binary interface for this first version.</p></section></div>`;
}
function accessAdmin() {
  return `<div class="two-col"><section class="panel"><h2>Authorized team</h2><p class="muted small">Staff can route screens and recall presets. Administrators also manage configuration and access.</p>${state.users.map(u => `<div class="stat-line"><div><strong>${esc(u.username)}</strong> <span class="badge">${u.role}</span></div>${u.username !== state.user.username ? `<button class="ghost" data-delete="${u.id}" data-collection="users">Remove</button>` : '<span class="muted small">You</span>'}</div>`).join('')}</section><section class="panel"><h2>Add a team member or update your PIN</h2><form id="user-form" class="stack"><label class="field"><span>Username</span><input name="username" autocomplete="off" maxlength="50" required></label><label class="field"><span>Six-digit PIN</span><input name="password" type="password" inputmode="numeric" pattern="[0-9]{6}" autocomplete="new-password" minlength="6" maxlength="6" required></label><label class="field"><span>Access level</span><select name="role"><option value="staff">Staff — daily controls</option><option value="admin">Administrator — full configuration</option></select></label><div id="user-error" role="alert"></div><button class="primary">Save account</button><small class="muted">Enter your own username and choose Administrator to change your PIN.</small></form></section></div>`;
}
function activityAdmin() {
  return `<section class="panel"><div class="row between section-top"><h2>Activity log</h2><span class="muted small">Most recent 500 events</span></div>${state.audit.length ? state.audit.map(a => `<article class="audit-row"><div class="muted">${esc(dateLabel(a.at))}</div><div><strong>${esc(a.user)}</strong><div class="badge ${a.mode === 'simulation' ? 'demo' : ''}">${a.mode}</div></div><div><strong>${esc(a.action)}</strong>${typeof a.detail === 'string' ? `<p class="muted small">${esc(a.detail)}</p>` : `<details><summary class="muted small">View results</summary><pre>${esc(JSON.stringify(a.detail, null, 2))}</pre></details>`}</div></article>`).join('') : '<p class="muted">Activity will appear here as your team uses the app.</p>'}</section>`;
}
function editDevice(id) {
  const d = device(id);
  modal(`Edit ${d.name}`, `<form id="device-form" class="stack"><input type="hidden" name="id" value="${d.id}"><label class="field"><span>Display name</span><input name="name" value="${esc(d.name)}" maxlength="80" required></label><label class="field"><span>Matrix index</span><input name="index" type="number" min="1" max="999" value="${d.index}" required><small>Must be unique among ${d.kind === 'source' ? 'sources' : 'receivers'}. Saved routes continue to use stable ID ${d.id}.</small></label><label class="field"><span>Also known as</span><input name="aliases" value="${esc(d.aliases.join(', '))}" placeholder="Lobby TV, Front TV"><small>Separate aliases with commas. Use these names in plain-text requests.</small></label>${state.controller.mode === 'live' ? '<div class="notice remove-margin">Saving writes the name and index to the live controller.</div>' : '<div class="notice info remove-margin">Simulation: these changes apply only to the app.</div>'}</form>`, formFooter('Save device', 'device-form'));
}
function editGroup(id) {
  const group = state.groups.find(g => g.id === id);
  modal(group ? 'Edit screen group' : 'Create a screen group', `<form id="group-form" class="stack"><input type="hidden" name="id" value="${group?.id || ''}"><label class="field"><span>Group name</span><input name="name" value="${esc(group?.name || '')}" placeholder="Main Lounge" maxlength="80" required></label><span class="small">Include these screens</span>${checkboxes(group?.deviceIds || [])}</form>`, formFooter('Save group', 'group-form'));
}
function newScene() {
  modal('Save a preset', `<form id="scene-form" class="stack"><label class="field"><span>Preset name</span><input name="name" placeholder="Opening setup" maxlength="80" required></label><label class="field"><span>What should it remember?</span><select name="capture" id="scene-mode"><option value="true">Capture current screen routing</option><option value="false">Show one source on selected screens</option></select><small>Only assigned screens are included when capturing current routing. Unpaired screens are left alone when recalled.</small></label><div id="scene-route-fields" hidden><label class="field"><span>Source</span><select name="sourceId">${options(sources())}</select></label>${checkboxes(screens().map(d => d.id))}</div></form>`, formFooter('Save preset', 'scene-form'));
}
async function preview(body) {
  const plan = await api('preview', body);
  modal('Ready to show?', `<div><span class="badge ${plan.mode === 'simulation' ? 'demo' : ''}">${plan.mode === 'simulation' ? 'Simulation — no physical changes' : 'Live — changes lounge screens'}</span><h2>${esc(plan.title)}</h2><p class="muted small">${plan.routes.length} screen${plan.routes.length !== 1 ? 's' : ''}. Review your selection below.</p></div><div>${plan.routes.map(r => `<div class="route-row"><strong>${esc(r.targetName)}</strong><span>${esc(r.sourceName)}</span></div>`).join('')}</div><form id="execute-form"><input type="hidden" name="token" value="${plan.token}"></form>`, formFooter(plan.mode === 'simulation' ? 'Apply simulation' : 'Show on screens', 'execute-form'));
}
document.addEventListener('click', async event => {
  const el = event.target.closest('button'); if (!el || el.disabled) return;
  try {
    if (el.dataset.page) { page = el.dataset.page; renderApp(); window.scrollTo({top:0,behavior:'auto'}); }
    else if (el.dataset.adminTab) { adminTab = el.dataset.adminTab; renderApp(); window.scrollTo({top:0,behavior:'auto'}); }
    else if (el.dataset.screen) { const id = el.dataset.screen; selected.has(id) ? selected.delete(id) : selected.add(id); updateSelection(); }
    else if (el.dataset.filter) { filter = el.dataset.filter; renderApp(); }
    else if (el.dataset.command) { document.querySelector('#command').value = el.dataset.command; document.querySelector('#command').focus(); }
    else if (el.dataset.editDevice) editDevice(el.dataset.editDevice);
    else if (el.dataset.editGroup) editGroup(el.dataset.editGroup);
    else if (el.dataset.scene) { el.disabled = true; await preview({ sceneId: el.dataset.scene }); }
    else if (el.dataset.delete) modal('Remove this item?', `<p>Remove this ${el.dataset.collection === 'users' ? 'account and its access' : 'saved item'}? Device routing will stay as it is.</p><form id="delete-form"><input type="hidden" name="id" value="${el.dataset.delete}"><input type="hidden" name="collection" value="${el.dataset.collection}"></form>`, formFooter('Remove', 'delete-form'));
    else switch (el.dataset.action) {
      case 'close': dialog.close(); break;
      case 'logout': await api('logout', {}); state = null; renderAuth(); break;
      case 'select-all': { const targets = visibleScreens(); const clear = targets.every(d => selected.has(d.id)); targets.forEach(d => clear ? selected.delete(d.id) : selected.add(d.id)); updateSelection(); break; }
      case 'new-group': editGroup(); break;
      case 'new-scene': newScene(); break;
      case 'refresh': el.disabled = true; if (state.controller.mode === 'live') await api('refresh', {}); await refresh(); toast(state.controller.mode === 'simulation' ? 'Simulation status refreshed.' : 'Controller status refreshed.'); break;
      case 'sync': el.disabled = true; await api('admin/sync', {}); await refresh(); toast('Controller inventory synchronized.'); break;
    }
  } catch (error) { if (dialog.open) document.querySelector('#dialog-error').innerHTML = `<div class="error">${esc(error.message)}</div>`; else toast(error.message); }
  finally { if (el.isConnected) el.disabled = false; }
});
document.addEventListener('change', event => {
  if (event.target.id === 'quick-source') { selectedSource = event.target.value; updateSelection(); }
  if (event.target.id === 'scene-mode') document.querySelector('#scene-route-fields').hidden = event.target.value === 'true';
});
document.addEventListener('submit', async event => {
  event.preventDefault(); const form = event.target, formId = form.getAttribute('id'), data = new FormData(form), values = Object.fromEntries(data);
  const submit = document.querySelector(`button[form="${formId}"]`) || form.querySelector('button[type="submit"],button:not([type])');
  if (submit) submit.disabled = true;
  const errorEl = dialog.open ? document.querySelector('#dialog-error') : document.querySelector(`#${formId === 'auth-form' ? 'auth' : formId === 'command-form' || formId === 'quick-form' ? 'command' : formId === 'controller-form' ? 'controller' : formId === 'connect-form' ? 'connect' : 'user'}-error`);
  if (errorEl) errorEl.innerHTML = '';
  try {
    switch (formId) {
      case 'auth-form': await api(recoveryUsername ? 'recover-pin' : setupRequired ? 'setup' : 'login', values); setupRequired = false; recoveryUsername = null; await refresh(); break;
      case 'command-form': await preview({ command: values.command }); break;
      case 'quick-form': await preview({ sourceId: values.sourceId, targetIds: [...selected] }); break;
      case 'execute-form': {
        const result = await api('execute', values); const failed = result.results.filter(r => !r.ok);
        await refresh(); selected.clear(); dialog.close(); renderApp();
        if (failed.length) modal('Some screens could not be changed', `<p>${result.results.length - failed.length} succeeded; ${failed.length} failed.</p>${failed.map(r => `<div class="error"><strong>${esc(r.targetName)}</strong><br>${esc(r.error)}</div>`).join('')}`, '<button data-action="close" class="primary">Done</button>');
        else toast(`${result.mode === 'simulation' ? 'Simulated: ' : ''}${result.results.length} screen${result.results.length !== 1 ? 's' : ''} updated.`);
        break;
      }
      case 'device-form': await api('admin/device', { ...values, index: Number(values.index), aliases: values.aliases.split(',').map(a => a.trim()).filter(Boolean) }); dialog.close(); await refresh(); toast('Device saved.'); break;
      case 'group-form': await api('admin/group', { ...values, id: values.id || undefined, deviceIds: data.getAll('targets') }); dialog.close(); await refresh(); toast('Screen group saved.'); break;
      case 'scene-form': await api('admin/scene', { ...values, capture: values.capture === 'true', targetIds: data.getAll('targets') }); dialog.close(); await refresh(); toast('Preset saved.'); break;
      case 'delete-form': await api('admin/delete', values); dialog.close(); await refresh(); toast('Item removed.'); break;
      case 'user-form': await api('admin/user', values); await refresh(); toast('Account saved.'); break;
      case 'controller-form': await api('admin/controller', values); await refresh(); toast('Connection settings saved.'); break;
      case 'connect-form': {
        try { const result = await api('admin/connect', values); await refresh(); toast(`Connected: ${result.deviceCount} components discovered. No screen routes changed.`); }
        finally { const passwordField = form.querySelector('[name="password"]'); if (passwordField) passwordField.value = ''; values.password = ''; }
        break;
      }
    }
  } catch (error) { if (errorEl?.isConnected) errorEl.innerHTML = `<div class="error">${esc(error.message)}</div>`; else toast(error.message); }
  finally { if (submit?.isConnected) submit.disabled = false; }
});
try { const session = await api('session'); setupRequired = session.setupRequired; recoveryUsername = session.recoveryUsername; if (session.user && !recoveryUsername) await refresh(); else renderAuth(); }
catch (error) { app.innerHTML = `<div class="loading">Could not open video control.<span>${esc(error.message)}</span></div>`; }
