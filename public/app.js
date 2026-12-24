import { sourcesView, mountSources } from './source-previews.js';
import { remoteView, mountRemote } from './remote.js';

let stopSourcePreviews = () => {};
const app = document.querySelector('#app'), dialog = document.querySelector('#dialog');
let arranging = false, arrangeDrag = null;
let state, page = 'home', adminTab = 'devices', filter = 'all', selectedSource = '', setupRequired = false, recoveryUsername = null, toastTimer, pointerDrag = null, suppressSourceClickUntil = 0, tvLineup = null, channelQuery = '', channelFilter = 'all', channelLimit = 80;
const glyphs = {
 home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10M9 20v-6h6v6"/>',
 group: '<rect x="3" y="5" width="13" height="10" rx="2"/><path d="M7 19h14V9h-2M7 15v4"/>',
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
 eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.7"/>',
 tv: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="m8 2 4 4 4-4M8 22h8"/>',
 laptop: '<rect x="5" y="4" width="14" height="12" rx="1"/><path d="M2 19h20l-2 2H4z"/>',
 film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14m10-14v14M3 9h4m10 0h4M3 15h4m10 0h4"/>',
 game: '<path d="M8 8h8a6 6 0 0 1 5 8l-1 3a2 2 0 0 1-3 1l-3-3h-4l-3 3a2 2 0 0 1-3-1l-1-3a6 6 0 0 1 5-8z"/><path d="M7 12v4m-2-2h4m7-1h.01m2 3h.01"/>',
 receiver: '<rect x="3" y="7" width="18" height="11" rx="2"/><path d="M7 11h7m-7 3h4"/><circle cx="17" cy="13" r="2"/>',
 stream: '<path d="M5 10a10 10 0 0 1 14 0M8 13a6 6 0 0 1 8 0m-5 3a2 2 0 0 1 2 0"/><circle cx="12" cy="19" r="1"/>',
 music: '<path d="M9 18V6l10-2v12M9 10l10-2"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/>',
 presentation: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 13V9m4 4V7m4 6v-2M12 17v4m-4 0h8"/>',
 camera: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
  send: '<path d="m3 3 18 9-18 9 4-9z"/><path d="M7 12h14"/>',
 remote: '<rect x="7" y="2" width="10" height="20" rx="4"/><circle cx="12" cy="9" r="2.5"/><path d="M10 15h.01M14 15h.01M10 18h.01M14 18h.01"/>',
 search: '<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/>',
 logout: '<path d="M9 4H4v16h5m5-12 4 4-4 4m-5-4h13"/>'
};
const sourceIconChoices = [
  ['tv','TV'], ['laptop','Laptop'], ['film','Media'], ['game','Game'], ['receiver','Cable box'],
  ['stream','Streaming'], ['music','Music'], ['presentation','Presentation'], ['camera','Camera']
];
const sourceIconName = source => source?.icon || sourceIconChoices[((Number(source?.index) || 1) - 1) % sourceIconChoices.length][0];
const sourceIconLabel = source => sourceIconChoices.find(([name]) => name === sourceIconName(source))?.[1] || 'Source';
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${glyphs[name] || glyphs.screen}</svg>`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const normalizeText = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const timeLabel = value => new Date(value).toLocaleTimeString([], { hour:'numeric', minute:'2-digit' });
const programTitle = program => program?.title || 'Programming unavailable';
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
async function refresh(render = true) { state = await api('state'); if (render) renderApp(); }
function options(items, current = '') { return items.map(d => `<option value="${esc(d.id)}" ${d.id === current ? 'selected' : ''}>${esc(d.name)}</option>`).join(''); }
function modal(title, content, footer = '') {
  dialog.innerHTML = `<div class="dialog-head row between"><h2>${esc(title)}</h2><button class="ghost" data-action="close" aria-label="Close dialog">✕</button></div><div class="dialog-body">${content}<div id="dialog-error" role="alert"></div></div>${footer ? `<div class="dialog-footer">${footer}</div>` : ''}`;
  if (!dialog.open) dialog.showModal();
}
function checkboxes(ids = [], name = 'targets') { return `<div class="target-list">${screens().map(d => `<label class="check-row"><input type="checkbox" name="${name}" value="${esc(d.id)}" ${ids.includes(d.id) ? 'checked' : ''}>${esc(d.name)}<small>#${d.index}</small></label>`).join('')}</div>`; }
function formFooter(label, form) { return `<button data-action="close" class="ghost">Cancel</button><button type="submit" form="${form}" class="primary">${esc(label)}</button>`; }
function updateAuthPin() {
  const form = document.querySelector('#auth-form'), input = document.querySelector('#auth-pin');
  if (!form || !input) return;
  const count = input.value.length, status = form.querySelector('.pin-status'), submit = form.querySelector('button[type="submit"]');
  const username = form.elements.username;
  if (status) status.textContent = count ? `${count} of 6 digits entered` : 'Enter 4 to 6 digits';
  if (submit) submit.disabled = Boolean(username && !username.value.trim()) || count < 4 || count > 6;
}
function renderAuth() {
  stopSourcePreviews(); arranging = false;
  const recovering = Boolean(recoveryUsername);
  const pinOnlyLogin = !recovering && !setupRequired;
  const title = recovering ? 'Choose your new PIN.' : setupRequired ? 'Make yourself at home.' : 'Welcome back.';
  const description = recovering ? `Reset app access for ${recoveryUsername}. This one-time recovery expires after 15 minutes and does not change the Binary controller login.` : setupRequired ? 'Create the first administrator with a 4–6 digit PIN. You can add staff accounts afterward.' : 'Enter the 4–6 digit PIN your manager gave you, then tap Sign in.';
  app.innerHTML = `<div class="auth-page"><section class="auth-story"><div class="brand"><div class="brand-mark">${icon('screen')}</div><div><strong>PM Lounge</strong><small>Video control</small></div></div><div class="eyebrow">A better view</div><h1>The right content.<br>The right screens.</h1><p>A little less setup.<br>A lot more lounge.</p></section><main class="auth-content"><div class="eyebrow">The PM Lounge TV management system</div><h2>${title}</h2><p class="muted">${esc(description)}</p><form id="auth-form" class="stack">
    ${pinOnlyLogin ? '' : `<label class="field auth-username"><span>Account name</span><input name="username" autocomplete="username" maxlength="50" value="${esc(recoveryUsername || '')}" ${recovering ? 'readonly' : ''} enterkeyhint="next" required autofocus></label>`}
    <div class="pin-entry">
      <label class="field"><span class="pin-label">${recovering ? 'New PIN' : setupRequired ? 'Create a PIN' : 'Staff PIN'}</span><input id="auth-pin" class="pin-display" name="password" type="password" inputmode="none" pattern="[0-9]{4,6}" minlength="4" maxlength="6" autocomplete="${recovering || setupRequired ? 'new-password' : 'current-password'}" aria-describedby="pin-status" readonly required ${pinOnlyLogin ? 'autofocus' : ''}><small id="pin-status" class="pin-status" aria-live="polite">Enter 4 to 6 digits</small></label>
      <div class="pin-pad" aria-label="PIN keypad">${[1,2,3,4,5,6,7,8,9].map(number => `<button type="button" data-pin-key="${number}" aria-label="${number}">${number}</button>`).join('')}<button type="button" class="pin-action" data-pin-key="clear">Clear</button><button type="button" data-pin-key="0" aria-label="0">0</button><button type="button" class="pin-action pin-backspace" data-pin-key="backspace" aria-label="Delete last digit">⌫</button></div>
    </div>
    ${recovering ? '<label class="field"><span>Confirm PIN</span><input name="confirmPin" type="password" inputmode="numeric" pattern="[0-9]{4,6}" minlength="4" maxlength="6" autocomplete="new-password" required><small>Enter the same 4–6 digits again.</small></label>' : ''}
    <div id="auth-error" role="alert"></div><button class="primary auth-submit" type="submit" disabled>${recovering ? 'Save PIN & sign in' : setupRequired ? 'Create administrator' : 'Sign in'}</button></form><p class="footer-note">For staff use only · Your PIN is securely stored as a salted hash.</p></main></div>`;
  requestAnimationFrame(updateAuthPin);
}
function homePage() {
  if (!state.tvGuide?.configured) return `<section class="page-title"><div class="eyebrow">PM Lounge</div><h1>Channel guide</h1><p>Find the Comcast/Xfinity channel your guests want to watch.</p></section><div class="notice">The channel guide is not configured. Add TVMEDIA_API_KEY and TVMEDIA_ZIPCODE to the server environment.</div>`;
  const reservations = state.programReservations || [];
  const scheduled = reservations.length ? `<section class="reservation-strip"><div><span class="tv-provider-label">Automatic channel control</span><h2>${reservations.length} program${reservations.length === 1 ? '' : 's'} reserved</h2></div><div class="reservation-chips">${reservations.slice(0,4).map(item => `<span><strong>${esc(item.title)}</strong>${esc(item.boxName)} · ${esc(timeLabel(item.startAt))}</span>`).join('')}</div></section>` : '';
  return `<section class="page-title row between wrap"><div><div class="eyebrow">PM Lounge</div><h1>Find a channel</h1><p>Search the local Comcast/Xfinity lineup by channel, network, program, or team.</p></div><button class="ghost" data-action="refresh-tv">${icon('refresh')} Refresh lineup</button></section>${scheduled}<section class="tv-guide panel" aria-labelledby="tv-guide-title"><header class="tv-guide-header"><div><span class="tv-provider-label" id="tv-provider-label">TV channel guide</span><h2 id="tv-guide-title">Loading your local lineup…</h2><p id="tv-guide-meta">Please wait a moment.</p></div><span class="tv-guide-count" id="tv-guide-count">Loading</span></header><div class="tv-guide-tools"><label class="tv-channel-search">${icon('search')}<input id="channel-search" type="search" value="${esc(channelQuery)}" placeholder="Search channel number, ESPN, CNN…" autocomplete="off" aria-label="Search channels"></label><div class="tv-filter-pills" aria-label="Channel filters"><button data-channel-filter="all" class="${channelFilter === 'all' ? 'active' : ''}">All channels</button><button data-channel-filter="sports" class="${channelFilter === 'sports' ? 'active' : ''}">Sports</button><button data-channel-filter="hd" class="${channelFilter === 'hd' ? 'active' : ''}">HD only</button></div></div><div id="tv-guide-error" role="alert"></div><div id="channel-results" class="channel-results" aria-live="polite"><div class="channel-loading">Loading TV channels…</div></div><div class="tv-guide-footer"><span id="channel-summary"></span><button class="ghost" data-action="more-channels" hidden>Show more channels</button><span id="tv-guide-attribution">TV listings data</span></div></section>`;
}
function renderTvGuide() {
  if (page !== 'home' || !tvLineup) return;
  const title = document.querySelector('#tv-guide-title'), meta = document.querySelector('#tv-guide-meta'), count = document.querySelector('#tv-guide-count'), results = document.querySelector('#channel-results'), summary = document.querySelector('#channel-summary'), more = document.querySelector('[data-action="more-channels"]'), provider = document.querySelector('#tv-provider-label'), attribution = document.querySelector('#tv-guide-attribution');
  if (!results) return;
  title.textContent = tvLineup.providerName || 'Comcast/Xfinity';
  provider.textContent = tvLineup.provider === 'epgtalk' ? 'EPGtalk backup guide' : 'Comcast/Xfinity channel guide';
  provider.classList.toggle('backup', tvLineup.provider === 'epgtalk');
  meta.textContent = [tvLineup.primaryUnavailable && 'TV Media unavailable — backup active', tvLineup.lineupName, tvLineup.serviceArea].filter(Boolean).join(' · ');
  attribution.innerHTML = tvLineup.provider === 'epgtalk' ? '<a href="https://epgtalk.com" target="_blank" rel="noreferrer">Backup listings provided by EPGtalk</a>' : '<a href="https://www.tvmedia.ca" target="_blank" rel="noreferrer">TV listings data provided by TV Media</a>';
  count.textContent = `${tvLineup.channels.length} channels`;
  const query = normalizeText(channelQuery);
  const matches = tvLineup.channels.filter(channel => (channelFilter !== 'hd' || channel.hd) && (channelFilter !== 'sports' || (channel.programs || []).some(program => program.sports)) && (!query || normalizeText(`${channel.number} ${channel.callsign} ${channel.name} ${channel.network} ${(channel.programs || []).map(program => `${program.title} ${program.episodeTitle} ${program.league} ${(program.teams || []).join(' ')}`).join(' ')}`).includes(query)));
  const visible = matches.slice(0, channelLimit);
  const now = Date.now();
  results.innerHTML = visible.length ? visible.map(channel => {
    const programs = channel.programs || [];
    const current = programs.find(program => Date.parse(program.startAt) <= now && Date.parse(program.endAt) > now);
    const next = programs.find(program => Date.parse(program.startAt) >= (current ? Date.parse(current.endAt) : now));
    const onNow = current ? `<div class="program-line now"><span>${current.live ? 'Live now' : 'Now'}</span><strong>${esc(programTitle(current))}</strong><time>${esc(timeLabel(current.endAt))}</time></div>` : `<div class="program-line now"><span>Now</span><strong>Schedule unavailable</strong></div>`;
    const upNext = next ? `<div class="program-line"><span>Up next</span><strong>${esc(programTitle(next))}</strong><time>${esc(timeLabel(next.startAt))}</time></div>` : '<div class="program-line"><span>Up next</span><strong>No listing available</strong></div>';
    const label = channel.callsign || channel.network || channel.name;
    return `<button class="channel-card" data-channel-guide="${esc(channel.stationId)}" aria-label="Open the schedule for channel ${esc(channel.number)}, ${esc(label)}"><div class="channel-station"><div class="channel-number"><span>Channel</span><strong>${esc(channel.number)}</strong></div><div class="channel-logo"><span>${esc((label || '?').slice(0, 3))}</span>${channel.logoUrl ? `<img src="${esc(channel.logoUrl)}" alt="" loading="lazy">` : ''}</div><div class="channel-details"><strong>${esc(label)}</strong><span>${esc(channel.network || channel.name || 'TV channel')}</span>${channel.hd ? '<small>HD</small>' : ''}</div></div><div class="channel-programs">${onNow}${upNext}</div><div class="channel-tap-hint">Tap for the next ${tvLineup.guideHours || 4} hours</div></button>`;
  }).join('') : '<div class="channel-empty"><strong>No channels found.</strong><span>Try a channel number, network, show name, or a shorter search.</span></div>';
  results.querySelectorAll('img').forEach(image => image.addEventListener('error', () => image.remove(), { once:true }));
  summary.textContent = matches.length === tvLineup.channels.length ? `Showing ${visible.length} of ${matches.length}` : `${matches.length} matching channel${matches.length === 1 ? '' : 's'}`;
  more.hidden = visible.length >= matches.length;
}
function showChannelGuide(stationId) {
  const channel = tvLineup?.channels.find(item => item.stationId === stationId);
  if (!channel) return;
  const now = Date.now(), programs = channel.programs || [];
  const schedule = programs.length ? programs.map(program => {
    const current = Date.parse(program.startAt) <= now && Date.parse(program.endAt) > now;
    const flags = [program.live && 'Live', program.new && 'New', program.hd && 'HD', program.sports && (program.league || 'Sports')].filter(Boolean);
    return `<article class="schedule-row ${current ? 'current' : ''}"><time>${esc(timeLabel(program.startAt))}<small>${esc(timeLabel(program.endAt))}</small></time><div><div class="schedule-title"><strong>${esc(programTitle(program))}</strong>${current ? '<span>On now</span>' : ''}</div>${program.episodeTitle ? `<p>${esc(program.episodeTitle)}</p>` : ''}${program.description ? `<p>${esc(program.description)}</p>` : ''}${flags.length ? `<div class="schedule-flags">${flags.map(flag => `<span>${esc(flag)}</span>`).join('')}</div>` : ''}${current || state.reservationsEnabled !== false ? `<button class="schedule-watch" data-watch-program="${esc(channel.stationId)}" data-program-start="${esc(program.startAt)}">${icon(current ? 'tv' : 'history')}<span>${current ? 'Play now' : 'Set for later'}</span></button>` : ''}</div></article>`;
  }).join('') : '<div class="channel-empty"><strong>No schedule is available for this channel.</strong><span>Try refreshing the guide in a few minutes.</span></div>';
  modal(`Channel ${channel.number} · ${channel.callsign || channel.network || channel.name}`, `<div class="schedule-heading"><span class="tv-provider-label">Now and the next ${tvLineup.guideHours || 4} hours</span><p>${esc(channel.network || channel.name || '')}</p></div><div class="channel-schedule">${schedule}</div>`, '<button data-action="close" class="primary">Done</button>');
}
function showProgramTargets(stationId, startAt) {
  if (!state.remoteConfigured) return modal('Remote control setup needed', '<p>An administrator must connect the IR hub and map the Xfinity boxes before programs can be played from the guide.</p>', '<button data-action="close" class="primary">Done</button>');
  const groupTiles = state.groups.filter(group => group.deviceIds.some(id => device(id)?.kind === 'screen')).map(group => {
    const members = group.deviceIds.map(id => device(id)).filter(item => item?.kind === 'screen');
    return `<label class="program-target-card group"><input type="checkbox" name="destinations" value="group:${esc(group.id)}"><span class="program-target-icon">${icon('group')}</span><span><strong>${esc(group.name)}</strong><small>Group · ${members.length} screen${members.length === 1 ? '' : 's'}</small><em>${members.map(member => esc(member.name)).join(' · ')}</em></span><span class="program-target-check">✓</span></label>`;
  }).join('');
  const screenTiles = screens().map(screen => {
    const source = device(screen.sourceId);
    return `<label class="program-target-card"><input type="checkbox" name="destinations" value="screen:${esc(screen.id)}"><span class="program-target-icon">${icon('screen')}</span><span><strong>${esc(screen.name)}</strong><small>Screen ${screen.index}${source ? ` · ${esc(source.name)}` : ' · Ready'}</small></span><span class="program-target-check">✓</span></label>`;
  }).join('');
  const activeReservation = sourceId => (state.programReservations || []).find(item => item.sourceId === sourceId && item.status === 'active');
  const boxTiles = (state.remoteBoxes || []).map(box => {
    const watching = screens().filter(screen => screen.sourceId === box.sourceId), reserved = activeReservation(box.sourceId);
    const status = reserved ? `Reserved: ${reserved.title}` : watching.length ? `On ${watching.map(screen => screen.name).join(' · ')}` : 'Not on any screen';
    return `<label class="program-target-card"><input type="radio" name="boxSourceId" value="${esc(box.sourceId)}"><span class="program-target-icon">${icon('receiver')}</span><span><strong>${esc(box.name)}</strong><small>IR output ${box.channel}</small><em>${esc(status)}</em></span><span class="program-target-check">✓</span></label>`;
  }).join('');
  // Box first: on a tablet the screen list is long enough to push anything below it out of sight.
  // No native "required" here — the inputs are visually hidden, so the browser cannot show its prompt;
  // the submit handler reports a missing box or screen instead.
  modal('Choose a box and screens', `<form id="program-form" class="stack"><input type="hidden" name="stationId" value="${esc(stationId)}"><input type="hidden" name="startAt" value="${esc(startAt)}"><div><h3>1. Xfinity box</h3><p class="muted small">Pick the box to tune to this channel. If other screens are watching that box, their channel changes too.</p></div><div class="program-target-grid">${boxTiles}</div><div><h3>2. Screens</h3><p class="muted small">Tap every destination where this program should play. Selecting a group includes all of its screens.</p></div><div class="program-target-grid">${groupTiles}${screenTiles}</div></form>`, formFooter('Continue', 'program-form'));
}
async function mountHome() {
  if (!state.tvGuide?.configured) return;
  if (tvLineup) return renderTvGuide();
  try { tvLineup = await api('tv/lineup'); renderTvGuide(); }
  catch (error) {
    const target = document.querySelector('#tv-guide-error'), loading = document.querySelector('#channel-results');
    if (target) target.innerHTML = `<div class="error">${esc(error.message)}</div>`;
    if (loading) loading.innerHTML = '';
  }
}
function groupsPage() {
  const create = isAdmin() ? `<button class="primary" data-action="new-group">${icon('plus')} New group</button>` : '';
  const cards = state.groups.map(group => {
    const members = group.deviceIds.map(id => device(id)).filter(item => item?.kind === 'screen');
    return `<article class="group-manage-card"><div class="group-manage-icon">${icon('group')}</div><div><span class="group-label">Screen group</span><h2>${esc(group.name)}</h2><p>${members.map(member => esc(member.name)).join(' · ') || 'No screens assigned'}</p><strong>${members.length} screen${members.length === 1 ? '' : 's'}</strong></div>${isAdmin() ? `<div class="group-actions"><button data-edit-group="${group.id}">Edit group</button><button class="ghost" data-delete="${group.id}" data-collection="groups">Delete</button></div>` : ''}</article>`;
  }).join('');
  return `<section class="page-title row between wrap"><div><div class="eyebrow">Screen organization</div><h1>Groups</h1><p>Combine screens that staff commonly control together.</p></div>${create}</section>${cards ? `<div class="group-manage-grid">${cards}</div>` : `<div class="empty-state">${icon('group')}<h2>No screen groups yet.</h2><p>${isAdmin() ? 'Create a group such as “Bar”, “Patio”, or “Main Lounge”. It will become a routing destination on the Screens page.' : 'An administrator can create groups of screens for the lounge team.'}</p></div>`}`;
}
function renderApp() {
  stopSourcePreviews();
  const admin = isAdmin();
  const pageName = page === 'home' ? 'Home' : page === 'screens' ? 'Screens' : page === 'groups' ? 'Groups' : page === 'presets' ? 'Presets' : page === 'sources' ? 'Sources' : page === 'remote' ? 'Remote' : 'Administration';
  const pageContent = page === 'home' ? homePage() : page === 'screens' ? screensPage() : page === 'groups' ? groupsPage() : page === 'presets' ? presetsPage() : page === 'sources' ? sourcesView(state, esc, icon) : page === 'remote' ? remoteView() : adminPage();
  app.innerHTML = `<aside class="sidebar"><div class="brand"><div class="brand-mark">${icon('screen')}</div><div><strong>PM Lounge</strong><small>Video control</small></div></div><nav class="nav" aria-label="Main navigation"><button data-page="home" class="${page === 'home' ? 'active' : ''}">${icon('home')}Home</button><button data-page="screens" class="${page === 'screens' ? 'active' : ''}">${icon('screen')}Screens</button><button data-page="groups" class="${page === 'groups' ? 'active' : ''}">${icon('group')}Groups</button><button data-page="sources" class="${page === 'sources' ? 'active' : ''}">${icon('source')}Sources</button><button data-page="remote" class="${page === 'remote' ? 'active' : ''}">${icon('remote')}Remote</button><button data-page="presets" class="${page === 'presets' ? 'active' : ''}">${icon('scenes')}Presets</button>${admin ? `<button data-page="admin" class="${page === 'admin' ? 'active' : ''}">${icon('settings')}Administration</button>` : ''}</nav><div class="sidebar-bottom"><div class="row"><div class="avatar">${esc(state.user.username[0].toUpperCase())}</div><div><strong class="small">${esc(state.user.username)}</strong><div class="muted small">${admin ? 'Administrator' : 'Lounge staff'}</div></div></div><button class="ghost row" data-action="logout">${icon('logout')}Sign out</button></div></aside><main class="main"><header class="topbar row between"><div class="breadcrumb">Lounge / ${pageName}</div><div class="row"><span class="badge ${state.controller.mode === 'simulation' ? 'demo' : ''}">${modeLabel()}</span><button class="ghost" data-action="logout" aria-label="Sign out">${icon('logout')}</button></div></header>${pageContent}</main>`;
  if (page === 'sources') stopSourcePreviews = mountSources(app.querySelector('.sources-view'), state, () => { state = null; renderAuth(); });
  if (page === 'remote') stopSourcePreviews = mountRemote(app.querySelector('.remote-view'), state, { esc, toast, onSessionExpired:() => { state = null; renderAuth(); } });
  if (page === 'screens') mountMatrixPreviews();
  if (page === 'home') mountHome();
  app.querySelectorAll('[data-page]').forEach(button => button.setAttribute('aria-current', button.dataset.page === page ? 'page' : 'false'));
  updateSelection();
}
// Shared order arranged by an administrator. Items not in the saved order (e.g. newly
// discovered devices) keep their default order after the arranged ones.
function inLayoutOrder(items, order = []) {
  const rank = new Map(order.map((id, index) => [id, index]));
  return items.map((item, index) => ({ item, index }))
    .sort((a, b) => (rank.get(a.item.id) ?? order.length + a.index) - (rank.get(b.item.id) ?? order.length + b.index))
    .map(entry => entry.item);
}
function arrangeMoves(id, name, vertical) {
  return `<span class="arrange-moves"><button type="button" data-arrange-move="-1" data-arrange-id="${esc(id)}" aria-label="Move ${esc(name)} ${vertical ? 'up' : 'earlier'}">${vertical ? '▲' : '◀'}</button><button type="button" data-arrange-move="1" data-arrange-id="${esc(id)}" aria-label="Move ${esc(name)} ${vertical ? 'down' : 'later'}">${vertical ? '▼' : '▶'}</button></span>`;
}
function arrangedIds(list) { return [...app.querySelectorAll(`[data-arrange-list="${list}"][data-arrange-item]`)].map(item => item.dataset.arrangeItem); }
function visibleScreens() {
  return filter === 'all' ? screens() : screens().filter(d => state.groups.find(g => g.id === filter)?.deviceIds.includes(d.id));
}
function updateSelection() {
  if (page !== 'screens') return;
  app.querySelectorAll('[data-source]').forEach(button => {
    const checked = button.dataset.source === selectedSource;
    button.classList.toggle('selected', checked); button.setAttribute('aria-pressed', String(checked));
  });
  const sourceHint = app.querySelector('#source-choice'); if (sourceHint) sourceHint.textContent = device(selectedSource) ? `${device(selectedSource).name} selected — now tap a screen or group` : 'Choose a source, then tap a screen or group';
}
function mountMatrixPreviews() {
  app.querySelectorAll('.matrix-preview-image').forEach(image => {
    image.addEventListener('load', () => image.closest('.matrix-preview')?.classList.add('has-image'), { once:true });
    image.addEventListener('error', () => { image.hidden = true; }, { once:true });
  });
}
function matrixPreview(source, label) {
  const liveImage = source && state.controller.mode === 'live' && source.controllerState !== 'unconnected' ? `<img class="matrix-preview-image" src="/api/source-preview/${encodeURIComponent(source.id)}?revision=${state.revision}" alt="Snapshot preview of ${esc(source.name)}" loading="lazy">` : '';
  return `<div class="matrix-preview ${source ? 'has-source' : ''}">${liveImage}<div class="matrix-preview-fallback">${icon(source ? 'source' : 'screen')}<span>${source ? esc(source.name) : 'No source assigned'}</span></div>${source ? `<span class="playing-badge">${icon('source')} Playing</span>` : '<span class="playing-badge ready">Ready</span>'}<span class="preview-label">${esc(label)}</span></div>`;
}
function showScreenPreview(screenId) {
  const screen = device(screenId), source = screen && device(screen.sourceId); if (!screen) return;
  const liveImage = source && state.controller.mode === 'live' && source.controllerState !== 'unconnected' ? `<img src="/api/source-preview/${encodeURIComponent(source.id)}?revision=${state.revision}" alt="Snapshot preview of ${esc(source.name)}">` : '';
  modal(`${screen.name} preview`, `<div class="screen-preview-modal">${liveImage || `<div class="screen-preview-placeholder">${icon(source ? sourceIconName(source) : 'screen')}<strong>${source ? esc(source.name) : 'No source assigned'}</strong><span>${state.controller.mode === 'simulation' ? 'Live snapshots appear when connected to the lounge controller.' : 'A preview is not available for this source.'}</span></div>`}<div class="preview-caption">${source ? `${sourceIconLabel(source)} icon · Currently playing ${esc(source.name)}` : 'This screen has no source assigned.'}</div></div>`, '<button data-action="close" class="primary">Done</button>');
}
function screensPage() {
  const visible = screens();
  const aiReady = state.assistant?.mode === 'ai';
  const layout = state.layout || {};
  const groupCard = group => {
    const members = group.deviceIds.map(id => device(id)).filter(item => item?.kind === 'screen');
    if (arranging) return `<article class="matrix-screen-card matrix-group-card arrange-item" data-arrange-item="${esc(group.id)}" data-arrange-list="destinations"><div class="matrix-group-target"><span class="matrix-group-top"><span class="matrix-group-icon">${icon('group')}</span><span class="matrix-group-badge">Group</span></span><strong>${esc(group.name)}</strong><small>${members.length} screen${members.length === 1 ? '' : 's'}</small></div>${arrangeMoves(group.id, group.name, false)}</article>`;
    return `<article class="matrix-screen-card matrix-group-card" data-drop-group="${group.id}"><span class="drop-cue">Drop on group</span><button type="button" class="matrix-group-target" data-group="${group.id}" aria-label="Show the selected source on ${esc(group.name)} group containing ${members.length} screens"><span class="matrix-group-top"><span class="matrix-group-icon">${icon('group')}</span><span class="matrix-group-badge">Group</span></span><strong>${esc(group.name)}</strong><small>${members.length} screen${members.length === 1 ? '' : 's'} · ${members.map(member => esc(member.name)).join(', ') || 'Empty'}</small></button></article>`;
  };
  const screenCard = screen => {
    const source = device(screen.sourceId);
    const sourceSymbol = source ? `<span class="assigned-source-icon" title="${sourceIconLabel(source)} source">${icon(sourceIconName(source))}</span>` : '';
    const image = source && state.controller.mode === 'live' && source.controllerState !== 'unconnected'
      ? `<img class="matrix-preview-image" src="/api/source-preview/${encodeURIComponent(source.id)}?revision=${state.revision}" alt="" draggable="false">`
      : `<span class="compact-preview-fallback">${icon(source ? sourceIconName(source) : 'screen')}</span>`;
    if (arranging) return `<article class="matrix-screen-card arrange-item" data-arrange-item="${esc(screen.id)}" data-arrange-list="destinations"><div class="compact-preview">${image}${sourceSymbol}<span class="compact-playing ${source ? '' : 'ready'}">${source ? 'Playing' : 'Ready'}</span></div><div class="compact-screen-info"><strong>${esc(screen.name)}</strong><small>${source ? `${sourceIconLabel(source)} · ${esc(source.name)}` : 'No source'}</small></div>${arrangeMoves(screen.id, screen.name, false)}</article>`;
    return `<article class="matrix-screen-card" data-drop-screen="${screen.id}"><span class="drop-cue">Drop here</span><button type="button" class="compact-preview" data-preview-screen="${screen.id}" aria-label="Preview ${esc(screen.name)}">${image}${sourceSymbol}<span class="compact-playing ${source ? '' : 'ready'}">${source ? 'Playing' : 'Ready'}</span><span class="preview-eye">${icon('eye')}</span></button><button type="button" class="compact-screen-info" data-screen="${screen.id}" aria-label="Show the selected source on ${esc(screen.name)}. ${source ? `Currently playing ${sourceIconLabel(source)} source ${esc(source.name)}` : 'No source assigned'}"><strong>${esc(screen.name)}</strong><small>${source ? `${sourceIconLabel(source)} · ${esc(source.name)}` : 'No source'}</small></button></article>`;
  };
  const destinationCards = inLayoutOrder([...state.groups.map(group => ({ id:group.id, group })), ...visible.map(screen => ({ id:screen.id, screen }))], layout.destinationOrder)
    .map(item => item.group ? groupCard(item.group) : screenCard(item.screen)).join('');
  const sourceCard = (source, index) => arranging
    ? `<div class="matrix-source-card arrange-item" data-arrange-item="${esc(source.id)}" data-arrange-list="sources"><span class="matrix-source-thumb tone${index % 3}">${icon(sourceIconName(source))}</span><span class="matrix-source-name"><strong>${esc(source.name)}</strong><small>${sourceIconLabel(source)}${source.controllerState === 'unconnected' ? ' · Offline' : ''}</small></span>${arrangeMoves(source.id, source.name, true)}</div>`
    : `<button type="button" class="matrix-source-card ${selectedSource === source.id ? 'selected' : ''}" data-source="${source.id}" aria-pressed="${selectedSource === source.id}" aria-label="${sourceIconLabel(source)} icon, ${esc(source.name)}. Tap to select or drag to a destination."><span class="matrix-source-thumb tone${index % 3}" title="${sourceIconLabel(source)}">${icon(sourceIconName(source))}</span><span class="matrix-source-name"><strong>${esc(source.name)}</strong><small>${sourceIconLabel(source)}${source.controllerState === 'unconnected' ? ' · Offline' : ''}</small></span></button>`;
  const sourceCards = inLayoutOrder(sources(), layout.sourceOrder).map(sourceCard).join('');
  const titleActions = arranging ? '' : `<div class="row">${isAdmin() ? `<button class="ghost" data-action="arrange">${icon('scenes')} Arrange</button>` : ''}<button class="ghost" data-action="refresh">${icon('refresh')} Refresh status</button></div>`;
  const arrangeBar = arranging ? `<div class="notice info arrange-bar"><div><strong>Arrange mode.</strong> Drag sources and screens into the order you want, or use the arrows. The saved order is shown on every tablet. Routing is paused until you finish.</div><div class="row wrap"><button class="primary" data-action="arrange-save">Save order</button><button class="ghost" data-action="arrange-reset">Reset to default</button><button class="ghost" data-action="arrange-cancel">Cancel</button></div></div>` : '';
  return `<section class="page-title row between wrap"><div><div class="eyebrow">Lounge TV control</div><h1>Choose what plays where.</h1><p>Drag a source icon onto a screen or group, or tap a source and then a destination.</p></div>${titleActions}</section>${arrangeBar}${state.controller.mode === 'simulation' ? '<div class="notice">Simulation mode is on. You can try the controls without changing a lounge TV.</div>' : `<div class="notice info">Controller ${esc(state.controller.url)} · Last synced ${esc(dateLabel(state.lastSync))}.</div>`}<div class="matrix-layout"><aside class="matrix-sources" aria-label="Available sources"><div class="matrix-heading"><div><span class="step-number">1</span><h2>Sources <span class="count">${sources().length}</span></h2></div><p>Drag an icon onto any destination.</p></div><div class="matrix-source-list">${sourceCards}</div></aside><section class="matrix-destinations" aria-label="Available screens and groups"><div class="matrix-heading"><div><span class="step-number">2</span><h2>Available screens <span class="count">${visible.length} screens${state.groups.length ? ` · ${state.groups.length} group${state.groups.length === 1 ? '' : 's'}` : ''}</span></h2></div></div><div class="matrix-route-hint"><strong id="source-choice">${esc(device(selectedSource) ? `${sourceIconLabel(device(selectedSource))} icon selected — now tap a screen or group` : 'Choose a source icon, then tap a screen or group')}</strong><span>Or drag a source icon directly onto a destination.</span></div><div class="matrix-screen-grid">${destinationCards}</div></section></div><section class="matrix-chat-card" aria-labelledby="lounge-assistant-title"><header class="matrix-chat-header"><span class="matrix-chat-avatar">${icon('spark')}</span><div><h2 id="lounge-assistant-title">Lounge assistant</h2><p>Describe what you want to play and where.</p></div><span class="matrix-chat-status ${aiReady ? '' : 'basic'}">${aiReady ? 'AI ready' : 'Basic mode'}</span></header><div class="matrix-chat-conversation" role="log" aria-live="polite"><div class="matrix-chat-message assistant"><span class="matrix-chat-avatar small">${icon('spark')}</span><p>${aiReady ? 'Tell me naturally what you want to show—even if you do not know the exact source name. ' : ''}For example: “Put the TV on RX-4.” I’ll let you review the routing before anything changes.</p></div></div><form id="command-form" class="matrix-chat-composer"><textarea id="command" name="command" aria-label="Message the lounge assistant" placeholder="Message the lounge assistant…" maxlength="500" rows="2" required autocomplete="off"></textarea><button class="primary" type="submit">${icon('send')}<span>Send</span></button></form><div id="command-error" class="inline-error" role="alert"></div></section>`;
}
function presetsPage() {
  return `<section class="page-title row between wrap"><div><div class="eyebrow">The usual, in one tap</div><h1>A setting for every occasion.</h1><p>Save a favorite setup and bring it back whenever you need it.</p></div>${isAdmin() ? '<button class="primary" data-action="new-scene">Save a preset</button>' : ''}</section>${state.scenes.length ? `<div class="preset-grid">${state.scenes.map(s => `<article class="preset-card"><div class="row between"><div class="preset-art">${icon('scenes')}</div>${isAdmin() ? `<button class="ghost" data-delete="${s.id}" data-collection="scenes" aria-label="Delete ${esc(s.name)}">✕</button>` : ''}</div><h2>${esc(s.name)}</h2><p class="muted small">${s.routes.length} screen${s.routes.length !== 1 ? 's' : ''} · saved routing</p><button class="primary" data-scene="${s.id}">Review preset</button></article>`).join('')}</div>` : `<div class="empty-state">${icon('scenes')}<h2>Your favorites belong here.</h2><p>${isAdmin() ? 'Set up your screens, then capture their current routing—or create a preset that puts one source on a group of screens.' : 'An administrator can save your lounge’s favorite screen arrangements here.'}</p>${isAdmin() ? '<button class="primary" data-action="new-scene">Create your first preset</button>' : ''}</div>`}`;
}
function adminPage() {
  const tabs = ['devices','controller','guide','remote','access','activity'];
  return `<section class="page-title"><div class="eyebrow">Behind the scenes</div><h1>Set up your lounge.</h1><p>Friendly names for the team. Detailed controls for you.</p></section><nav class="admin-tabs" aria-label="Administration sections">${tabs.map(t => `<button data-admin-tab="${t}" class="${adminTab === t ? 'active' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</nav>${adminTab === 'devices' ? devicesAdmin() : adminTab === 'controller' ? controllerAdmin() : adminTab === 'guide' ? guideAdmin() : adminTab === 'remote' ? remoteAdmin() : adminTab === 'access' ? accessAdmin() : activityAdmin()}`;
}
function devicesAdmin() {
  return `<div class="notice info">Names and indexes can change. The app keeps presets and groups linked using stable controller IDs. Audio receivers are listed separately and excluded from “all screens”. ${state.controller.mode === 'live' ? 'Saving a name or index here also updates the controller.' : 'Edits are local while in simulation; live discovery replaces names and indexes with controller settings.'}</div><div class="panel"><div class="row between section-top"><h2>Device directory <span class="count">${state.devices.length}</span></h2><span class="muted small">${sources().length} sources · ${screens().length} screens · ${state.devices.filter(d => d.kind === 'audio').length} audio</span></div><div class="table-wrap"><table><thead><tr><th>Device</th><th>Type</th><th>Index</th><th>Stable ID</th><th>MAC address</th><th>Aliases</th><th></th></tr></thead><tbody>${state.devices.map(d => `<tr><td><span class="type-icon">${icon(d.kind === 'source' ? sourceIconName(d) : d.kind)}<strong>${esc(d.name)}</strong></span></td><td data-label="Type">${d.kind === 'source' ? sourceIconLabel(d) : d.kind}</td><td data-label="Index">${d.index}</td><td data-label="Stable ID"><code>${d.id}</code></td><td data-label="MAC address">${d.mac ? `<code>${esc(d.mac)}</code>` : '<span class="muted">Not discovered</span>'}</td><td data-label="Aliases" class="muted">${esc(d.aliases.join(', ') || 'None yet')}</td><td><button class="ghost" data-edit-device="${d.id}">Edit</button></td></tr>`).join('')}</tbody></table></div></div>`;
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
function guideAdmin() {
  const config = state.tvGuideAdmin || { fallbackEnabled:true, fallbackGuide:'combined', primaryConfigured:false, activeProvider:null, lastError:'' };
  const guides = [['combined','Combined — broadest channel selection'],['us','United States'],['uslocal','US local stations'],['sports','Sports channels'],['latino','Latino'],['uk','United Kingdom'],['freetv','Free TV']];
  const active = config.activeProvider === 'epgtalk' ? 'EPGtalk backup' : config.activeProvider === 'tvmedia' ? 'TV Media' : 'Not loaded yet';
  return `<div class="two-col"><section class="panel"><h2>TV guide providers</h2><p class="muted small">TV Media remains the primary Comcast/Xfinity guide. If it cannot respond, the app can switch to EPGtalk automatically.</p><form id="guide-form" class="stack"><label class="field"><span>Automatic backup</span><select name="fallbackEnabled"><option value="true" ${config.fallbackEnabled ? 'selected' : ''}>Enabled — use EPGtalk if TV Media fails</option><option value="false" ${!config.fallbackEnabled ? 'selected' : ''}>Disabled — show an error if TV Media fails</option></select></label><label class="field"><span>EPGtalk backup guide</span><select name="fallbackGuide">${guides.map(([value,label]) => `<option value="${value}" ${config.fallbackGuide === value ? 'selected' : ''}>${label}</option>`).join('')}</select><small>EPGtalk is a public, keyless service. Combined provides the widest emergency coverage; its channel numbers may differ from the local Comcast lineup.</small></label><div id="guide-error" role="alert"></div><button class="primary" type="submit">Save & test backup</button></form></section><section class="panel"><h2>Provider status</h2><div class="stat-line"><span>Primary</span><strong>${config.primaryConfigured ? 'TV Media configured' : 'TV Media not configured'}</strong></div><div class="stat-line"><span>Backup</span><strong>${config.fallbackEnabled ? `EPGtalk · ${esc(config.fallbackGuide)}` : 'Disabled'}</strong></div><div class="stat-line"><span>Currently serving Home</span><strong>${active}</strong></div>${config.lastError ? `<div class="notice remove-margin">Last primary/provider message: ${esc(config.lastError)}</div>` : ''}<p class="footer-note">No EPGtalk API key is required or stored. During failover, Home clearly identifies that backup data is active.</p></section></div>`;
}
function remoteAdmin() {
  const config = state.remoteAdmin || { url:'', boxes:[], status:null, checkedAt:null };
  const mapped = new Map(config.boxes.map(box => [Number(box.channel), box.sourceId]));
  const sourceOptions = channel => `<option value="">Not connected</option>${sources().map(source => `<option value="${esc(source.id)}" ${mapped.get(channel) === source.id ? 'selected' : ''}>${esc(source.name)} · source ${source.index}</option>`).join('')}`;
  const boxRows = [1,2,3,4].map(channel => `<label class="remote-box-row"><span><strong>IR output ${channel}</strong><small>${esc(config.status?.aliases?.[channel - 1] || `Xfinity box ${channel}`)}</small></span><select name="box${channel}">${sourceOptions(channel)}</select></label>`).join('');
  const history = state.reservationHistory || [];
  const reservationsOn = state.reservationsEnabled !== false;
  const reservationToggle = `<section class="panel stack"><div class="row between wrap"><div><h2>Program reservations</h2><p class="muted small">${reservationsOn ? 'On: “Play now” locks the chosen Xfinity box for the whole program, and staff can set programs for later.' : 'Off: “Play now” still tunes a free box and routes the screens, but the box is not locked and nothing can be set for later.'}</p></div><span class="badge ${reservationsOn ? '' : 'demo'}">${reservationsOn ? 'On' : 'Off'}</span></div><form id="reservations-form" class="stack"><label class="field"><span>Reservations</span><select name="enabled"><option value="true" ${reservationsOn ? 'selected' : ''}>On — lock boxes and allow scheduling</option><option value="false" ${reservationsOn ? '' : 'selected'}>Off — play now only, no locking</option></select><small>Turning reservations off cancels every scheduled or active reservation. Screens and boxes stay on whatever they are showing.</small></label><div id="reservations-error" role="alert"></div><button class="primary" type="submit">Save reservation setting</button></form></section><div class="divider"></div>`;
  return `${reservationToggle}<section class="panel stack"><div class="row between wrap"><div><h2>Xfinity automatic channel control</h2><p class="muted small">Connect the four-output ESP32 IR Hub, then map each emitter to the matching video-matrix source.</p></div>${config.status ? '<span class="badge">Hub online</span>' : '<span class="badge demo">Not checked</span>'}</div><form id="remote-form" class="stack"><label class="field"><span>IR hub address</span><input name="url" type="url" value="${esc(config.url)}" placeholder="http://irhub-4EF5A0.local" required><small>The hub must be on the same trusted lounge network. Its API has no authentication or TLS.</small></label><div class="remote-box-grid">${boxRows}</div><div id="remote-error" role="alert"></div><button class="primary" type="submit">Save & test IR hub</button></form>${config.status ? `<div class="notice info remove-margin">Connected to ${esc(config.status.hostname || config.url)}${config.status.ip ? ` · ${esc(config.status.ip)}` : ''}${config.checkedAt ? ` · checked ${esc(dateLabel(config.checkedAt))}` : ''}</div>` : ''}</section><div class="divider"></div><section class="panel"><div class="row between section-top"><div><h2>Program reservations</h2><p class="muted small">The app never assigns one box to overlapping programs unless both screens are showing the same program.</p></div><span class="count">${history.length}</span></div>${history.length ? history.slice(0,30).map(item => `<article class="reservation-admin-row"><div><span class="badge ${item.status === 'failed' ? 'demo' : ''}">${esc(item.status)}</span><strong>${esc(item.title)}</strong><p>${esc(item.boxName)} · channel ${esc(item.channelNumber)} · ${esc(new Date(item.startAt).toLocaleString([], { dateStyle:'short', timeStyle:'short' }))}</p></div>${['scheduled','active'].includes(item.status) ? `<button class="ghost" data-cancel-reservation="${esc(item.id)}">Cancel</button>` : ''}</article>`).join('') : '<div class="empty-state"><h2>No program reservations yet.</h2><p>Staff can choose Watch or Schedule from a channel’s program details on Home.</p></div>'}</section>`;
}
function accessAdmin() {
  return `<div class="two-col"><section class="panel"><h2>Authorized team</h2><p class="muted small">Staff can route screens and recall presets. Administrators also manage configuration and access.</p>${state.users.map(u => `<div class="stat-line"><div><strong>${esc(u.username)}</strong> <span class="badge">${u.role}</span></div>${u.username !== state.user.username ? `<button class="ghost" data-delete="${u.id}" data-collection="users">Remove</button>` : '<span class="muted small">You</span>'}</div>`).join('')}</section><section class="panel"><h2>Add a team member or update your PIN</h2><form id="user-form" class="stack"><label class="field"><span>Username</span><input name="username" autocomplete="off" maxlength="50" required></label><label class="field"><span>4–6 digit PIN</span><input name="password" type="password" inputmode="numeric" pattern="[0-9]{4,6}" autocomplete="new-password" minlength="4" maxlength="6" required></label><label class="field"><span>Access level</span><select name="role"><option value="staff">Staff — daily controls</option><option value="admin">Administrator — full configuration</option></select></label><div id="user-error" role="alert"></div><button class="primary">Save account</button><small class="muted">Enter your own username and choose Administrator to change your PIN.</small></form></section></div>`;
}
function activityAdmin() {
  return `<section class="panel"><div class="row between section-top"><h2>Activity log</h2><span class="muted small">Most recent 500 events</span></div>${state.audit.length ? state.audit.map(a => `<article class="audit-row"><div class="muted">${esc(dateLabel(a.at))}</div><div><strong>${esc(a.user)}</strong><div class="badge ${a.mode === 'simulation' ? 'demo' : ''}">${a.mode}</div></div><div><strong>${esc(a.action)}</strong>${typeof a.detail === 'string' ? `<p class="muted small">${esc(a.detail)}</p>` : `<details><summary class="muted small">View results</summary><pre>${esc(JSON.stringify(a.detail, null, 2))}</pre></details>`}</div></article>`).join('') : '<p class="muted">Activity will appear here as your team uses the app.</p>'}</section>`;
}
function editDevice(id) {
  const d = device(id);
  modal(`Edit ${d.name}`, `<form id="device-form" class="stack"><input type="hidden" name="id" value="${d.id}"><label class="field"><span>Display name</span><input name="name" value="${esc(d.name)}" maxlength="80" required></label>${d.kind === 'source' ? `<label class="field"><span>Staff icon</span><select name="icon">${sourceIconChoices.map(([name, label]) => `<option value="${name}" ${sourceIconName(d) === name ? 'selected' : ''}>${label}</option>`).join('')}</select><small>This icon follows the source onto every screen card.</small></label>` : ''}<label class="field"><span>Matrix index</span><input name="index" type="number" min="1" max="999" value="${d.index}" required><small>Must be unique among ${d.kind === 'source' ? 'sources' : 'receivers'}. Saved routes continue to use stable ID ${d.id}.</small></label><label class="field"><span>Also known as</span><input name="aliases" value="${esc(d.aliases.join(', '))}" placeholder="Lobby TV, Front TV"><small>Separate aliases with commas. Use these names in plain-text requests.</small></label>${state.controller.mode === 'live' ? '<div class="notice remove-margin">Saving writes the name and index to the live controller. The staff icon stays in this app.</div>' : '<div class="notice info remove-margin">Simulation: these changes apply only to the app.</div>'}</form>`, formFooter('Save device', 'device-form'));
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
  showPlan(plan);
}
function showPlan(plan) {
  const program = plan.program;
  if (program) {
    const screenNames = [...new Set(plan.routes.map(route => route.targetName))];
    const destinations = plan.destinations?.length ? plan.destinations : screenNames.map(name => ({ name, kind:'screen' }));
    const when = program.scheduled ? `${dateLabel(program.startAt)} at ${timeLabel(program.startAt)}` : 'Starts now';
    const action = program.scheduled ? `Schedule for ${timeLabel(program.startAt)}` : `Play on ${screenNames.length} screen${screenNames.length === 1 ? '' : 's'}`;
    const destinationCards = destinations.map(destination => `<div class="confirm-destination"><span>${icon(destination.kind === 'group' ? 'group' : 'screen')}</span><div><strong>${esc(destination.name)}</strong><small>${destination.kind === 'group' ? 'Screen group' : 'Screen'}</small></div></div>`).join('');
    modal(program.scheduled ? 'Ready to schedule?' : 'Ready to play?', `<div class="program-confirm"><span class="badge ${plan.mode === 'simulation' ? 'demo' : ''}">${plan.mode === 'simulation' ? 'Simulation — no TVs will change' : when}</span><div class="program-confirm-show"><span>${icon('tv')}</span><div><small>Channel ${esc(program.channelNumber)} · ${esc(program.channelName)}</small><h2>${esc(plan.title)}</h2><p>${esc(when)}</p></div></div><div class="program-confirm-destinations"><small>Play on</small>${destinationCards}<p>${screenNames.length} screen${screenNames.length === 1 ? '' : 's'} total</p></div><div class="program-confirm-destinations"><small>Xfinity box</small>${(program.assignments || []).map(assignment => `<div class="confirm-destination"><span>${icon('receiver')}</span><div><strong>${esc(assignment.boxName)}</strong><small>IR output ${esc(assignment.irChannel)}</small></div></div>`).join('')}</div></div><form id="execute-form"><input type="hidden" name="token" value="${plan.token}"></form>`, formFooter(action, 'execute-form'));
    return;
  }
  const routes = plan.routes.length ? `<div>${plan.routes.map(r => `<div class="route-row"><strong>${esc(r.targetName)}</strong><span>${esc(r.sourceName)}</span></div>`).join('')}</div>` : '';
  modal('Ready to show?', `<div><span class="badge ${plan.mode === 'simulation' ? 'demo' : ''}">${plan.mode === 'simulation' ? 'Simulation — no physical changes' : 'Live — changes lounge screens'}</span><h2>${esc(plan.title)}</h2><p class="muted small">${plan.routes.length} screen${plan.routes.length !== 1 ? 's' : ''}. Review your selection below.</p></div>${routes}<form id="execute-form"><input type="hidden" name="token" value="${plan.token}"></form>`, formFooter(plan.mode === 'simulation' ? 'Apply simulation' : 'Show on screens', 'execute-form'));
}
document.addEventListener('click', async event => {
  const el = event.target.closest('button'); if (!el || el.disabled) return;
  try {
    if (el.dataset.pinKey) {
      const input = document.querySelector('#auth-pin'); if (!input) return;
      if (el.dataset.pinKey === 'clear') input.value = '';
      else if (el.dataset.pinKey === 'backspace') input.value = input.value.slice(0, -1);
      else if (input.value.length < 6) input.value += el.dataset.pinKey;
      input.dispatchEvent(new Event('input', { bubbles: true })); input.focus();
    }
    else if (el.dataset.page) { page = el.dataset.page; arranging = false; renderApp(); window.scrollTo({top:0,behavior:'auto'}); }
    else if (el.dataset.arrangeMove) {
      const item = el.closest('[data-arrange-item]'), list = item?.dataset.arrangeList;
      const siblings = [...item.parentElement.children].filter(child => child.dataset.arrangeList === list), index = siblings.indexOf(item);
      const neighbor = siblings[index + Number(el.dataset.arrangeMove)];
      if (neighbor) { Number(el.dataset.arrangeMove) < 0 ? neighbor.before(item) : neighbor.after(item); el.focus(); }
    }
    else if (el.dataset.adminTab) { adminTab = el.dataset.adminTab; renderApp(); window.scrollTo({top:0,behavior:'auto'}); }
    else if (el.dataset.channelFilter) { channelFilter = el.dataset.channelFilter; channelLimit = 80; renderApp(); }
    else if (el.dataset.channelGuide) showChannelGuide(el.dataset.channelGuide);
    else if (el.dataset.watchProgram) showProgramTargets(el.dataset.watchProgram, el.dataset.programStart);
    else if (el.dataset.cancelReservation) { el.disabled = true; await api('admin/reservation/cancel', { id:el.dataset.cancelReservation }); await refresh(); toast('Program reservation cancelled.'); }
    else if (el.dataset.source) { if (Date.now() < suppressSourceClickUntil) return; selectedSource = el.dataset.source; updateSelection(); }
    else if (el.dataset.previewScreen) showScreenPreview(el.dataset.previewScreen);
    else if (el.dataset.screen) { if (!selectedSource) toast('Choose a source first.'); else { el.disabled = true; await reviewDroppedSource(selectedSource, el.dataset.screen); } }
    else if (el.dataset.group) { if (!selectedSource) toast('Choose a source first.'); else { el.disabled = true; await reviewDroppedGroup(selectedSource, el.dataset.group); } }
    else if (el.dataset.command) { document.querySelector('#command').value = el.dataset.command; document.querySelector('#command').focus(); }
    else if (el.dataset.editDevice) editDevice(el.dataset.editDevice);
    else if (el.dataset.editGroup) editGroup(el.dataset.editGroup);
    else if (el.dataset.scene) { el.disabled = true; await preview({ sceneId: el.dataset.scene }); }
    else if (el.dataset.delete) modal('Remove this item?', `<p>Remove this ${el.dataset.collection === 'users' ? 'account and its access' : 'saved item'}? Device routing will stay as it is.</p><form id="delete-form"><input type="hidden" name="id" value="${el.dataset.delete}"><input type="hidden" name="collection" value="${el.dataset.collection}"></form>`, formFooter('Remove', 'delete-form'));
    else switch (el.dataset.action) {
      case 'close': dialog.close(); break;
      case 'logout': await api('logout', {}); state = null; renderAuth(); break;
      case 'new-group': editGroup(); break;
      case 'new-scene': newScene(); break;
      case 'refresh': el.disabled = true; if (state.controller.mode === 'live') await api('refresh', {}); await refresh(); toast(state.controller.mode === 'simulation' ? 'Simulation status refreshed.' : 'Controller status refreshed.'); break;
      case 'refresh-tv': el.disabled = true; tvLineup = await api('tv/refresh', {}); renderTvGuide(); toast('TV guide refreshed.'); break;
      case 'more-channels': channelLimit += 80; renderTvGuide(); break;
      case 'arrange': arranging = true; selectedSource = ''; renderApp(); break;
      case 'arrange-cancel': arranging = false; renderApp(); break;
      case 'arrange-save': case 'arrange-reset': {
        el.disabled = true;
        const reset = el.dataset.action === 'arrange-reset';
        await api('admin/layout', reset ? { sourceOrder:[], destinationOrder:[] } : { sourceOrder:arrangedIds('sources'), destinationOrder:arrangedIds('destinations') });
        arranging = false; await refresh(); toast(reset ? 'Screens page reset to the default order.' : 'Order saved for every tablet.'); break;
      }
      case 'sync': el.disabled = true; await api('admin/sync', {}); await refresh(); toast('Controller inventory synchronized.'); break;
    }
  } catch (error) { if (dialog.open) document.querySelector('#dialog-error').innerHTML = `<div class="error">${esc(error.message)}</div>`; else toast(error.message); }
  finally { if (el.isConnected) el.disabled = false; }
});
function clearDragUi() {
  pointerDrag?.ghost?.remove();
  pointerDrag = null;
  document.body.classList.remove('dragging-source');
  document.querySelectorAll('.drop-active').forEach(element => element.classList.remove('drop-active'));
}
async function reviewDroppedSource(sourceId, screenId) {
  selectedSource = sourceId; updateSelection();
  await preview({ sourceId, targetIds:[screenId] });
}
async function reviewDroppedGroup(sourceId, groupId) {
  const group = state.groups.find(candidate => candidate.id === groupId);
  if (!group?.deviceIds.length) throw new Error('This group has no screens.');
  selectedSource = sourceId; updateSelection();
  await preview({ sourceId, targetIds:group.deviceIds });
}
document.addEventListener('dragstart', event => {
  const source = event.target.closest?.('[data-source]'); if (!source) return;
  event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData('text/plain', source.dataset.source);
  document.body.classList.add('dragging-source');
});
document.addEventListener('dragover', event => {
  const screen = event.target.closest?.('[data-drop-screen], [data-drop-group]'); if (!screen) return;
  event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
  document.querySelectorAll('.drop-active').forEach(element => { if (element !== screen) element.classList.remove('drop-active'); });
  screen.classList.add('drop-active');
});
document.addEventListener('drop', async event => {
  const screen = event.target.closest?.('[data-drop-screen], [data-drop-group]'), sourceId = event.dataTransfer.getData('text/plain');
  clearDragUi(); if (!screen || !sourceId) return;
  event.preventDefault(); suppressSourceClickUntil = Date.now() + 400;
  try {
    if (screen.dataset.dropGroup) await reviewDroppedGroup(sourceId, screen.dataset.dropGroup);
    else await reviewDroppedSource(sourceId, screen.dataset.dropScreen);
  } catch (error) { toast(error.message); }
});
document.addEventListener('dragend', () => { suppressSourceClickUntil = Date.now() + 400; clearDragUi(); });
document.addEventListener('pointerdown', event => {
  const source = event.target.closest?.('[data-source]');
  if (!source || event.button !== 0) return;
  pointerDrag = { pointerId:event.pointerId, sourceId:source.dataset.source, source, startX:event.clientX, startY:event.clientY, moved:false, ghost:null, target:null };
});
document.addEventListener('pointermove', event => {
  if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) return;
  const distance = Math.hypot(event.clientX - pointerDrag.startX, event.clientY - pointerDrag.startY);
  if (!pointerDrag.moved && distance < 10) return;
  if (!pointerDrag.moved) {
    pointerDrag.moved = true; pointerDrag.source.setPointerCapture?.(event.pointerId); document.body.classList.add('dragging-source');
    const ghost = document.createElement('div'); ghost.className = 'source-drag-ghost'; ghost.textContent = device(pointerDrag.sourceId)?.name || 'Source'; document.body.append(ghost); pointerDrag.ghost = ghost;
  }
  event.preventDefault(); pointerDrag.ghost.style.left = `${event.clientX}px`; pointerDrag.ghost.style.top = `${event.clientY}px`;
  const target = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('[data-drop-screen], [data-drop-group]');
  if (pointerDrag.target !== target) { pointerDrag.target?.classList.remove('drop-active'); target?.classList.add('drop-active'); pointerDrag.target = target; }
}, { passive:false });
document.addEventListener('pointerup', async event => {
  if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) return;
  const drag = pointerDrag, screenId = drag.moved ? drag.target?.dataset.dropScreen : null, groupId = drag.moved ? drag.target?.dataset.dropGroup : null;
  if (drag.moved) { event.preventDefault(); suppressSourceClickUntil = Date.now() + 500; }
  clearDragUi();
  if (screenId || groupId) {
    try {
      if (groupId) await reviewDroppedGroup(drag.sourceId, groupId);
      else await reviewDroppedSource(drag.sourceId, screenId);
    } catch (error) { toast(error.message); }
  }
});
document.addEventListener('pointercancel', clearDragUi);
// Arrange mode: drag a card within its own list (sources, or screens and groups) to reorder it.
document.addEventListener('pointerdown', event => {
  if (!arranging || event.button !== 0 || event.target.closest?.('[data-arrange-move]')) return;
  const item = event.target.closest?.('[data-arrange-item]'); if (!item) return;
  arrangeDrag = { pointerId:event.pointerId, item, list:item.dataset.arrangeList, startX:event.clientX, startY:event.clientY, moved:false };
});
document.addEventListener('pointermove', event => {
  if (!arrangeDrag || arrangeDrag.pointerId !== event.pointerId) return;
  if (!arrangeDrag.moved && Math.hypot(event.clientX - arrangeDrag.startX, event.clientY - arrangeDrag.startY) < 8) return;
  arrangeDrag.moved = true; arrangeDrag.item.classList.add('arrange-dragging'); event.preventDefault();
  // The dragged card is under the finger, so look past it for the card being hovered.
  const over = document.elementsFromPoint(event.clientX, event.clientY).map(element => element.closest(`[data-arrange-list="${arrangeDrag.list}"][data-arrange-item]`)).find(element => element && element !== arrangeDrag.item);
  if (!over || over.parentElement !== arrangeDrag.item.parentElement) return;
  const siblings = [...over.parentElement.children];
  siblings.indexOf(arrangeDrag.item) < siblings.indexOf(over) ? over.after(arrangeDrag.item) : over.before(arrangeDrag.item);
}, { passive:false });
const endArrangeDrag = event => {
  if (!arrangeDrag || arrangeDrag.pointerId !== event.pointerId) return;
  arrangeDrag.item.classList.remove('arrange-dragging'); arrangeDrag = null;
};
document.addEventListener('pointerup', endArrangeDrag);
document.addEventListener('pointercancel', endArrangeDrag);
document.addEventListener('change', event => {
  if (event.target.id === 'quick-source') { selectedSource = event.target.value; updateSelection(); }
  if (event.target.id === 'scene-mode') document.querySelector('#scene-route-fields').hidden = event.target.value === 'true';
});
document.addEventListener('input', event => {
  if (event.target.closest('#auth-form')) updateAuthPin();
  if (event.target.id === 'channel-search') { channelQuery = event.target.value; channelLimit = 80; renderTvGuide(); }
});
document.addEventListener('keydown', event => {
  const input = document.querySelector('#auth-pin');
  if (!input || event.target.matches('input:not(#auth-pin)')) return;
  if (/^\d$/.test(event.key)) { event.preventDefault(); if (input.value.length < 6) input.value += event.key; }
  else if (event.key === 'Backspace') { event.preventDefault(); input.value = input.value.slice(0, -1); }
  else return;
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
document.addEventListener('submit', async event => {
  event.preventDefault(); const form = event.target, formId = form.getAttribute('id'), data = new FormData(form), values = Object.fromEntries(data);
  const submit = document.querySelector(`button[form="${formId}"]`) || form.querySelector('button[type="submit"],button:not([type])');
  if (submit) submit.disabled = true;
  const errorEl = dialog.open ? document.querySelector('#dialog-error') : document.querySelector(`#${formId === 'auth-form' ? 'auth' : formId === 'command-form' ? 'command' : formId === 'controller-form' ? 'controller' : formId === 'connect-form' ? 'connect' : formId === 'guide-form' ? 'guide' : formId === 'remote-form' ? 'remote' : formId === 'reservations-form' ? 'reservations' : 'user'}-error`);
  if (errorEl) errorEl.innerHTML = '';
  try {
    switch (formId) {
      case 'auth-form': await api(recoveryUsername ? 'recover-pin' : setupRequired ? 'setup' : 'login', values); setupRequired = false; recoveryUsername = null; await refresh(); break;
      case 'command-form': await preview({ command: values.command }); break;
      case 'program-form': {
        const selectedDestinations = data.getAll('destinations');
        const targetIds = selectedDestinations.flatMap(value => {
          const [kind, id] = String(value).split(':');
          if (kind === 'screen') return [id];
          return kind === 'group' ? (state.groups.find(group => group.id === id)?.deviceIds || []) : [];
        }).filter(id => device(id)?.kind === 'screen');
        if (!targetIds.length) throw new Error('Choose at least one screen or group.');
        if (!values.boxSourceId) throw new Error('Choose the Xfinity box to play this on.');
        const plan = await api('tv/program-preview', { stationId:values.stationId, startAt:values.startAt, targetIds:[...new Set(targetIds)], sourceId:values.boxSourceId });
        plan.destinations = selectedDestinations.map(value => {
          const [kind, id] = String(value).split(':');
          return kind === 'group' ? { kind, name:state.groups.find(group => group.id === id)?.name || 'Screen group' } : { kind:'screen', name:device(id)?.name || 'Screen' };
        });
        showPlan(plan); break;
      }
      case 'execute-form': {
        const result = await api('execute', values); const failed = result.results.filter(r => !r.ok);
        await refresh(); dialog.close(); renderApp();
        if (failed.length) modal('Some screens could not be changed', `<p>${result.results.length - failed.length} succeeded; ${failed.length} failed.</p>${failed.map(r => `<div class="error"><strong>${esc(r.targetName)}</strong><br>${esc(r.error)}</div>`).join('')}`, '<button data-action="close" class="primary">Done</button>');
        else if (result.scheduled) toast('Program scheduled. The app will tune and route it automatically.');
        else toast(`${result.mode === 'simulation' ? 'Simulated: ' : ''}${result.results.length} screen${result.results.length !== 1 ? 's' : ''} updated.`);
        break;
      }
      case 'device-form': await api('admin/device', { ...values, index: Number(values.index), aliases: values.aliases.split(',').map(a => a.trim()).filter(Boolean) }); dialog.close(); await refresh(); toast('Device saved.'); break;
      case 'group-form': await api('admin/group', { ...values, id: values.id || undefined, deviceIds: data.getAll('targets') }); dialog.close(); await refresh(); toast('Screen group saved.'); break;
      case 'scene-form': await api('admin/scene', { ...values, capture: values.capture === 'true', targetIds: data.getAll('targets') }); dialog.close(); await refresh(); toast('Preset saved.'); break;
      case 'delete-form': await api('admin/delete', values); dialog.close(); await refresh(); toast('Item removed.'); break;
      case 'user-form': await api('admin/user', values); await refresh(); toast('Account saved.'); break;
      case 'controller-form': await api('admin/controller', values); await refresh(); toast('Connection settings saved.'); break;
      case 'guide-form': await api('admin/tv-guide', { fallbackEnabled:values.fallbackEnabled === 'true', fallbackGuide:values.fallbackGuide }); tvLineup = null; await refresh(); toast('TV guide backup saved and tested.'); break;
      case 'reservations-form': {
        const enabled = values.enabled === 'true';
        const result = await api('admin/program-reservations', { enabled }); await refresh();
        toast(enabled ? 'Program reservations turned on.' : `Program reservations turned off${result.cancelled ? ` — ${result.cancelled} cancelled` : ''}.`); break;
      }
      case 'remote-form': {
        const boxes = [1,2,3,4].filter(channel => values[`box${channel}`]).map(channel => ({ channel, sourceId:values[`box${channel}`] }));
        await api('admin/remote', { url:values.url, boxes }); await refresh(); toast(boxes.length ? 'IR hub connected and Xfinity boxes mapped.' : 'IR hub connected. Map each output before automatic tuning.'); break;
      }
      case 'connect-form': {
        try { const result = await api('admin/connect', values); await refresh(); toast(`Connected: ${result.deviceCount} components discovered. No screen routes changed.`); }
        finally { const passwordField = form.querySelector('[name="password"]'); if (passwordField) passwordField.value = ''; values.password = ''; }
        break;
      }
    }
  } catch (error) {
    // Dialog errors sit below long tile lists; bring them into view so the tap never looks ignored.
    if (errorEl?.isConnected) { errorEl.innerHTML = `<div class="error">${esc(error.message)}</div>`; errorEl.scrollIntoView({ block:'nearest', behavior:'smooth' }); }
    else toast(error.message);
  }
  finally { if (submit?.isConnected) submit.disabled = false; }
});
try { const session = await api('session'); setupRequired = session.setupRequired; recoveryUsername = session.recoveryUsername; if (session.user && !recoveryUsername) await refresh(); else renderAuth(); }
catch (error) { app.innerHTML = `<div class="loading">Could not open video control.<span>${esc(error.message)}</span></div>`; }
