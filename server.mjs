import http from 'node:http';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname, resolve as resolvePath } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual, randomUUID } from 'node:crypto';
import { seed } from './lib/seed.mjs';
import { routePlan, normalize } from './lib/control.mjs';
import { assistantPlan, assistantConfigured } from './lib/assistant.mjs';
import { Controller } from './lib/controller.mjs';
import { PreviewCache } from './lib/previews.mjs';
import { TVMediaService } from './lib/tvmedia.mjs';
import { EPGTalkService, epgTalkGuides } from './lib/epgtalk.mjs';
import { IRHub, validateIRHubUrl, remoteButtons } from './lib/ir-hub.mjs';
import { allocateCableBox, findGuideProgram, reservationState } from './lib/programs.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.STATE_DIR ? resolvePath(process.env.STATE_DIR) : join(root, '.data');
await mkdir(dataDir, { recursive: true });
const statePath = join(dataDir, 'state.json');
let state;
try { state = JSON.parse(await readFile(statePath, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; state = seed(); }
const sessions = new Map(), plans = new Map(), attempts = new Map();
const sourceIcons = new Set(['tv', 'laptop', 'film', 'game', 'receiver', 'stream', 'music', 'presentation', 'camera']);
let queue = Promise.resolve();
let controller;
const previews = new PreviewCache(id => apiController().preview(id));
const tvMedia = new TVMediaService({ apiKey:process.env.TVMEDIA_API_KEY, postalCode:process.env.TVMEDIA_ZIPCODE, baseUrl:process.env.TVMEDIA_BASE_URL });
const epgTalk = new EPGTalkService({ baseUrl:process.env.EPGTALK_BASE_URL });
let lastTvProvider = null, lastTvError = '', primaryRetryAt = 0;
let lastRemoteStatus = null, lastRemoteCheck = null, hubCommandsCache = null;
const tvGuideSettings = () => ({ fallbackEnabled:state.tvGuide?.fallbackEnabled !== false, fallbackGuide:epgTalkGuides.has(state.tvGuide?.fallbackGuide) ? state.tvGuide.fallbackGuide : 'combined' });
const remoteSettings = () => ({ url:typeof state.remote?.url === 'string' ? state.remote.url : '', boxes:Array.isArray(state.remote?.boxes) ? state.remote.boxes : [] });
const reservations = () => Array.isArray(state.programReservations) ? state.programReservations : (state.programReservations = []);
// When off, "Play now" still tunes and routes, but boxes are not locked and nothing can be scheduled.
const reservationsEnabled = () => state.programSettings?.reservationsEnabled !== false;
const mappedBoxes = () => remoteSettings().boxes.map(box => ({ ...box, name:state.devices.find(device => device.id === box.sourceId)?.name || `Xfinity box ${box.channel}` })).filter(box => state.devices.some(device => device.id === box.sourceId && device.kind === 'source'));
const remoteOutputs = () => [1, 2, 3, 4].map(channel => {
  const box = mappedBoxes().find(item => item.channel === channel);
  return { channel, sourceId:box?.sourceId || null, name:box?.name || lastRemoteStatus?.aliases?.[channel - 1] || `IR output ${channel}` };
});
function remoteChannel(value) {
  if (!Number.isInteger(value) || value < 1 || value > 4) fail('Choose IR output 1–4.');
  return value;
}
function remoteHub() {
  const { url } = remoteSettings();
  if (!url) fail('The IR hub is not configured. An administrator can add it under Administration → Remote.', 409);
  return new IRHub(url);
}
async function hubCommands(url) {
  if (hubCommandsCache?.url === url && hubCommandsCache.expires > Date.now()) return hubCommandsCache.commands;
  const commands = await new IRHub(url).commands();
  hubCommandsCache = { url, commands, expires:Date.now() + 60000 };
  return commands;
}
async function loadTvGuide({ refresh = false } = {}) {
  const settings = tvGuideSettings();
  let primaryError;
  if (tvMedia.configured && (refresh || Date.now() >= primaryRetryAt)) {
    try {
      const guide = await tvMedia.guide({ refresh });
      lastTvProvider = 'tvmedia'; lastTvError = ''; primaryRetryAt = 0;
      return { ...guide, provider:'tvmedia', providerLabel:'TV Media' };
    } catch (error) {
      primaryError = error; lastTvError = error.message; primaryRetryAt = Date.now() + 5 * 60 * 1000;
    }
  }
  if (settings.fallbackEnabled) {
    try {
      const guide = await epgTalk.guide(settings.fallbackGuide, { refresh });
      lastTvProvider = 'epgtalk';
      return { ...guide, primaryUnavailable:Boolean(tvMedia.configured), providerLabel:'EPGtalk backup' };
    } catch (error) { lastTvError = error.message; if (!primaryError) primaryError = error; }
  }
  lastTvProvider = null;
  throw primaryError || new Error('The TV guide is not configured.');
}
async function runProgramReservation(reservation) {
  const box = mappedBoxes().find(item => item.sourceId === reservation.sourceId && item.channel === reservation.irChannel);
  if (!box) throw new Error('The reserved Xfinity box mapping no longer exists.');
  if (state.controller.mode === 'simulation') {
    const results = reservation.targetIds.map(targetId => {
      const target = state.devices.find(device => device.id === targetId && device.kind === 'screen');
      if (!target) return { targetId, targetName:'Missing screen', ok:false, error:'Screen no longer exists.' };
      target.sourceId = box.sourceId;
      return { targetId, targetName:target.name, sourceId:box.sourceId, sourceName:box.name, ok:true };
    });
    reservation.status = 'simulated'; reservation.completedAt = new Date().toISOString();
    return { simulated:true, results };
  }
  const remote = remoteSettings();
  if (!remote.url) throw new Error('The IR hub is not configured.');
  if (!reservation.shared) await new IRHub(remote.url).tune(box.channel, reservation.channelNumber);
  reservation.tunedAt = new Date().toISOString(); reservation.status = 'active';
  const results = [];
  for (const targetId of reservation.targetIds) {
    const target = state.devices.find(device => device.id === targetId && device.kind === 'screen');
    if (!target) { results.push({ targetId, targetName:'Missing screen', ok:false, error:'Screen no longer exists.' }); continue; }
    try {
      await apiController().route(targetId, box.sourceId);
      target.sourceId = box.sourceId; results.push({ targetId, targetName:target.name, sourceId:box.sourceId, sourceName:box.name, ok:true });
    } catch (error) { results.push({ targetId, targetName:target.name, sourceId:box.sourceId, sourceName:box.name, ok:false, error:error.message }); }
  }
  return { simulated:false, results };
}

async function processScheduledPrograms() {
  const now = Date.now(); let changed = false;
  for (const reservation of reservations()) {
    const status = reservationState(reservation, now);
    if (status === 'complete' && reservation.status !== 'complete') { reservation.status = 'complete'; changed = true; continue; }
    if (reservation.status !== 'scheduled' || !reservationsEnabled() || Date.parse(reservation.startAt) > now + 10000 || Date.parse(reservation.endAt) <= now) continue;
    try {
      const outcome = await runProgramReservation(reservation);
      reservation.results = outcome.results; changed = true;
      audit({ username:reservation.createdBy || 'scheduler' }, 'program-start', `${reservation.title} on ${reservation.boxName}.`);
    } catch (error) {
      reservation.status = 'failed'; reservation.error = error.message; changed = true;
      audit({ username:reservation.createdBy || 'scheduler' }, 'program-failed', `${reservation.title}: ${error.message}`);
    }
  }
  if (changed) { state.revision++; await save(); }
}
// Explicit, short-lived recovery mode can only be enabled by the local server operator.
let recoveryAccount = process.env.PML_RECOVER_ACCOUNT || null;
delete process.env.PML_RECOVER_ACCOUNT;
const recoveryDeadline = Date.now() + 15 * 60000;
const isLoopback = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const canRecover = req => Boolean(recoveryAccount && Date.now() < recoveryDeadline && isLoopback(req));
let credentials = { username: process.env.MOIP_USERNAME, password: process.env.MOIP_PASSWORD, token: process.env.MOIP_TOKEN };
const save = async () => { await writeFile(`${statePath}.tmp`, JSON.stringify(state, null, 2), { mode: 0o600 }); await rename(`${statePath}.tmp`, statePath); };
function audit(user, action, detail) { state.audit.unshift({ id: randomUUID(), at: new Date().toISOString(), user: user.username, action, detail, mode: state.controller.mode }); state.audit = state.audit.slice(0, 500); }
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function bounded(value, label, limit = 80) { if (typeof value !== 'string' || !value.trim() || value.length > limit) fail(`${label} must contain 1–${limit} characters.`); return value.trim(); }
function passwordHash(password, salt = randomBytes(16).toString('hex')) { return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`; }
function verify(password, hash) { const [salt, expected] = hash.split(':'); return timingSafeEqual(Buffer.from(passwordHash(password, salt).split(':')[1], 'hex'), Buffer.from(expected, 'hex')); }
function checkPassword(password) { if (typeof password !== 'string' || !/^\d{4,6}$/.test(password)) fail('Enter a 4–6 digit app PIN.'); }
function newSession(user, res) {
  const token = randomBytes(32).toString('hex');
  sessions.set(token, { userId: user.id, expires: Date.now() + 8 * 60 * 60 * 1000 });
  res.setHeader('Set-Cookie', `pml_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.SECURE_COOKIE === 'true' ? '; Secure' : ''}`);
}
function getUser(req) {
  const token = req.headers.cookie?.match(/(?:^|;\s*)pml_session=([a-f0-9]{64})/)?.[1];
  const session = sessions.get(token);
  if (!session || session.expires < Date.now()) { sessions.delete(token); return null; }
  return state.users.find(u => u.id === session.userId);
}
function apiController() { return controller ||= new Controller(state.controller, credentials); }
async function syncController() {
  previews.clear();
  const discovered = await apiController().discover();
  const old = new Map(state.devices.map(d => [d.id, d]));
  state.devices = discovered.devices.map(d => ({ ...d, aliases: old.get(d.id)?.aliases || [], ...(d.kind === 'source' && old.get(d.id)?.icon ? { icon:old.get(d.id).icon } : {}) }));
  state.controller.firmware = discovered.firmware; state.lastSync = new Date().toISOString(); state.revision++;
}
function controllerUrl(value) {
  let url; try { url = new URL(value); } catch { fail('Enter a valid controller URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) fail('Use an HTTP(S) origin without credentials or a path.');
  return url.origin;
}
function publicState(user) {
  const settings = tvGuideSettings();
  const publicReservations = reservations().filter(item => ['scheduled','active'].includes(reservationState(item))).map(({ error, results, ...item }) => ({ ...item, status:reservationState(item) }));
  const base = { revision: state.revision, controller: state.controller, devices: state.devices, groups: state.groups, scenes: state.scenes, programReservations:publicReservations, reservationsEnabled:reservationsEnabled(), remoteBoxes:mappedBoxes().map(({ channel, sourceId, name }) => ({ channel, sourceId, name })), lastSync: state.lastSync, assistant: { mode: assistantConfigured() ? 'ai' : 'basic' }, tvGuide: { configured:tvMedia.configured || settings.fallbackEnabled, activeProvider:lastTvProvider }, remoteConfigured:Boolean(remoteSettings().url && mappedBoxes().length), user: { username: user.username, role: user.role } };
  if (user.role === 'admin') Object.assign(base, { users: state.users.map(({ hash, ...rest }) => rest), audit: state.audit, credentialsConfigured: Boolean(credentials.token || (credentials.username && credentials.password)), tvGuideAdmin:{ ...settings, primaryConfigured:tvMedia.configured, activeProvider:lastTvProvider, lastError:lastTvError }, remoteAdmin:{ ...remoteSettings(), status:lastRemoteStatus, checkedAt:lastRemoteCheck }, reservationHistory:reservations().slice(-100).reverse().map(item => ({ ...item, status:reservationState(item) })) });
  return base;
}
function checkName(name, excludeId) {
  if (/^(all|every)( the)? (screens?|tvs?|displays?)$/.test(normalize(name)) || normalize(name) === 'everywhere') fail('That name is reserved for all screens.');
  if ([...state.devices, ...state.groups].some(d => d.id !== excludeId && [d.name, ...(d.aliases || [])].some(n => normalize(n) === normalize(name)))) fail(`The name or alias “${name}” is already in use.`);
}
async function readBody(req) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > 65536) fail('Request is too large.', 413); }
  try { return body ? JSON.parse(body) : {}; } catch { fail('Request must be valid JSON.'); }
}
function send(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); }
async function api(req, res, path) {
  const write = req.method !== 'GET';
  const expectedOrigin = process.env.PUBLIC_ORIGIN || `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`;
  if (write && req.headers.origin && req.headers.origin !== expectedOrigin) fail('Cross-origin request rejected.', 403);
  const body = write ? await readBody(req) : {};
  if (path === '/api/session' && req.method === 'GET') return send(res, 200, { setupRequired: !state.users.length, recoveryUsername: canRecover(req) ? recoveryAccount : null, user: getUser(req) ? { username: getUser(req).username, role: getUser(req).role } : null });
  if (path === '/api/recover-pin' && req.method === 'POST') {
    if (!canRecover(req)) fail('Local PIN recovery is not enabled or has expired.', 403);
    checkPassword(body.password);
    if (body.password !== body.confirmPin) fail('The PINs do not match.');
    const account = state.users.find(u => u.username.toLowerCase() === recoveryAccount.toLowerCase());
    if (!account) fail('Recovery account not found.', 404);
    account.hash = passwordHash(body.password); account.credentialType = 'pin';
    audit(account, 'recover-pin', 'App PIN reset through one-time local recovery.');
    await save();
    recoveryAccount = null; sessions.clear(); plans.clear(); attempts.clear();
    newSession(account, res); return send(res, 200, { ok: true });
  }
  if ((path === '/api/setup' || path === '/api/login') && req.method === 'POST') {
    const key = req.socket.remoteAddress;
    const attempt = attempts.get(key) || { count: 0, until: Date.now() + 15 * 60000 };
    if (attempt.until < Date.now()) { attempt.count = 0; attempt.until = Date.now() + 15 * 60000; }
    if (++attempt.count > 20) fail('Too many sign-in attempts. Try again in 15 minutes.', 429);
    attempts.set(key, attempt);
    let user;
    if (path === '/api/setup') {
      const username = bounded(body.username, 'Username', 50);
      if (state.users.length) fail('Setup is already complete.', 409);
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) fail('Create the first administrator from this server’s localhost address.', 403);
      checkPassword(body.password);
      user = { id: randomUUID(), username, role: 'admin', credentialType: 'pin', hash: passwordHash(body.password) };
      state.users.push(user); audit(user, 'setup', 'Created the first administrator.'); await save();
    } else {
      if (typeof body.password !== 'string' || body.password.length > 200) fail('PIN is incorrect.', 401);
      const matches = state.users.filter(candidate => verify(body.password, candidate.hash));
      if (matches.length !== 1) fail('PIN is incorrect.', 401);
      user = matches[0];
    }
    attempts.delete(key); newSession(user, res); return send(res, 200, { ok: true });
  }
  const user = getUser(req);
  if (!user) fail('Please sign in.', 401);
  if (path === '/api/logout' && req.method === 'POST') {
    const token = req.headers.cookie?.match(/pml_session=([a-f0-9]{64})/)?.[1]; sessions.delete(token);
    res.setHeader('Set-Cookie', 'pml_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); return send(res, 200, { ok: true });
  }
  if (path === '/api/state' && req.method === 'GET') return send(res, 200, publicState(user));
  if (path === '/api/tv/lineup' && req.method === 'GET') return send(res, 200, await loadTvGuide());
  if (path === '/api/tv/refresh' && req.method === 'POST') return send(res, 200, await loadTvGuide({ refresh:true }));
  if (path === '/api/tv/program-preview' && req.method === 'POST') {
    if (!Array.isArray(body.targetIds) || !body.targetIds.length || body.targetIds.some(id => !state.devices.some(device => device.id === id && device.kind === 'screen'))) fail('Choose at least one valid screen.');
    const targetIds = [...new Set(body.targetIds)];
    const guide = await loadTvGuide();
    const { channel, program } = findGuideProgram(guide, body.stationId, body.startAt);
    if (Date.parse(program.endAt) <= Date.now()) fail('That program has already ended. Refresh the guide and choose another.');
    const scheduled = Date.parse(program.startAt) > Date.now() + 60000;
    const locking = reservationsEnabled();
    if (scheduled && !locking) fail('Scheduling programs for later is turned off. Choose a program that is on now.');
    // Without reservations, existing bookings neither block boxes nor get shared.
    const pendingReservations = locking ? reservations().filter(item => ['scheduled','active'].includes(reservationState(item))) : [];
    const boxes = mappedBoxes(), assignments = [], assignedTargets = new Set();
    const conflictingReservation = box => pendingReservations.find(item => item.sourceId === box.sourceId && Date.parse(item.startAt) < Date.parse(program.endAt) && Date.parse(program.startAt) < Date.parse(item.endAt) && !(item.stationId === program.stationId && item.startAt === program.startAt));
    const chosenBox = body.sourceId ? boxes.find(box => box.sourceId === String(body.sourceId)) : null;
    if (body.sourceId && !chosenBox) fail('Choose one of the mapped Xfinity boxes, or Automatic.');
    if (chosenBox) {
      // Staff picked the box: every selected screen uses it, even if other screens are watching it too.
      const reserved = conflictingReservation(chosenBox);
      if (reserved) fail(`${chosenBox.name} is reserved for “${reserved.title}” during that time. Choose another box or Automatic.`);
      const box = allocateCableBox({ boxes:[chosenBox], reservations:pendingReservations, program, targetIds, occupiedSourceIds:[] });
      const existing = pendingReservations.find(item => item.sourceId === box.sourceId && item.stationId === program.stationId && item.startAt === program.startAt);
      assignments.push({ ...box, targetIds, keepCurrent:false, sharedReservationId:existing?.id || null });
      targetIds.forEach(id => assignedTargets.add(id));
    } else if (!scheduled) {
      for (const box of boxes) {
        const boxTargets = targetIds.filter(id => state.devices.find(device => device.id === id)?.sourceId === box.sourceId);
        if (!boxTargets.length) continue;
        const usedOutsideTargets = state.devices.some(device => device.kind === 'screen' && device.sourceId === box.sourceId && !targetIds.includes(device.id));
        if (usedOutsideTargets || conflictingReservation(box)) continue;
        const existing = pendingReservations.find(item => item.sourceId === box.sourceId && item.stationId === program.stationId && item.startAt === program.startAt);
        assignments.push({ ...box, targetIds:boxTargets, keepCurrent:true, sharedReservationId:existing?.id || null });
        boxTargets.forEach(id => assignedTargets.add(id));
      }
    }
    const remainingTargets = targetIds.filter(id => !assignedTargets.has(id));
    if (remainingTargets.length) {
      const occupiedSourceIds = state.devices.filter(device => device.kind === 'screen' && device.sourceId && !remainingTargets.includes(device.id)).map(device => device.sourceId);
      const availableBoxes = boxes.filter(box => !assignments.some(assignment => assignment.sourceId === box.sourceId));
      const box = allocateCableBox({ boxes:availableBoxes, reservations:pendingReservations, program, targetIds:remainingTargets, occupiedSourceIds });
      const existing = pendingReservations.find(item => item.sourceId === box.sourceId && item.stationId === program.stationId && item.startAt === program.startAt);
      assignments.push({ ...box, targetIds:remainingTargets, keepCurrent:false, sharedReservationId:existing?.id || null });
    }
    const routes = assignments.flatMap(assignment => routePlan(state, assignment.sourceId, assignment.targetIds).routes);
    const plan = {
      title:program.title,
      routes,
      program:{ ...program, channelName:channel.callsign || channel.name, targetIds, scheduled, assignments:assignments.map(assignment => ({ boxName:assignment.name, sourceId:assignment.sourceId, irChannel:assignment.channel, targetIds:assignment.targetIds, keepCurrent:assignment.keepCurrent, shared:assignment.shared, sharedReservationId:assignment.sharedReservationId })) }
    };
    if (plans.size > 1000) plans.clear();
    const token = randomUUID(); plans.set(token, { ...plan, revision:state.revision, userId:user.id, expires:Date.now() + 60000 });
    return send(res, 200, { token, ...plan, mode:state.controller.mode });
  }
  const previewMatch = path.match(/^\/api\/source-preview\/(\d+)$/);
  if (previewMatch && req.method === 'GET') {
    const source = state.devices.find(d => d.id === previewMatch[1] && d.kind === 'source');
    if (!source) fail('Transmitter not found.', 404);
    if (state.controller.mode !== 'live') fail('Connect the live controller to see source previews.', 409);
    if (source.controllerState === 'unconnected') fail('This transmitter is disconnected.', 503);
    let preview; try { preview = await previews.get(`${source.id}`); } catch (e) { fail(e.message, 502); }
    res.writeHead(200, { 'Content-Type': preview.type, 'Cache-Control': 'no-store', 'X-Preview-Fetched-At': preview.fetchedAt, 'Content-Length': preview.bytes.length });
    return res.end(preview.bytes);
  }
  if (path === '/api/refresh' && req.method === 'POST') {
    if (state.controller.mode === 'live') { await syncController(); await save(); }
    return send(res, 200, { ok: true });
  }
  if (path === '/api/preview' && req.method === 'POST') {
    let plan;
    if (body.sceneId) {
      const scene = state.scenes.find(s => s.id === body.sceneId); if (!scene) fail('Preset no longer exists.');
      plan = { title: scene.name, routes: scene.routes.flatMap(r => routePlan(state, r.sourceId, [r.targetId]).routes) };
    } else plan = body.command !== undefined ? await assistantPlan(state, body.command) : routePlan(state, body.sourceId, body.targetIds);
    if (!plan.routes.length) fail('Choose a preset with at least one route.');
    if (plans.size > 1000) plans.clear();
    const token = randomUUID(); plans.set(token, { ...plan, revision: state.revision, userId: user.id, expires: Date.now() + 60000 });
    return send(res, 200, { token, ...plan, mode: state.controller.mode });
  }
  if (path === '/api/execute' && req.method === 'POST') {
    const plan = plans.get(body.token); plans.delete(body.token);
    if (!plan || plan.userId !== user.id || plan.expires < Date.now()) fail('This preview expired. Please review the command again.', 409);
    if (plan.revision !== state.revision) fail('Settings or routes changed. Please review the command again.', 409);
    if (state.controller.mode === 'live' && !state.lastSync) fail('Discover and sync the live controller before routing.', 409);
    if (plan.program) {
      const program = plan.program;
      const created = [], results = [], locking = reservationsEnabled();
      for (const assignment of program.assignments) {
        const shared = assignment.sharedReservationId ? reservations().find(item => item.id === assignment.sharedReservationId && ['scheduled','active'].includes(reservationState(item))) : null;
        if (shared) {
          const addedTargets = assignment.targetIds.filter(id => !shared.targetIds.includes(id));
          shared.targetIds = [...new Set([...shared.targetIds, ...assignment.targetIds])]; created.push(shared);
          if (!program.scheduled && addedTargets.length) {
            try { results.push(...(await runProgramReservation({ ...shared, targetIds:addedTargets, shared:true })).results); }
            catch (error) { results.push(...addedTargets.map(targetId => ({ targetId, targetName:state.devices.find(device => device.id === targetId)?.name || 'Screen', ok:false, error:error.message }))); }
          }
          continue;
        }
        const reservation = {
          id:randomUUID(), stationId:program.stationId, channelNumber:program.channelNumber, channelName:program.channelName,
          title:program.title, episodeTitle:program.episodeTitle, startAt:program.startAt, endAt:program.endAt,
          sourceId:assignment.sourceId, irChannel:assignment.irChannel, boxName:assignment.boxName, targetIds:assignment.targetIds,
          status:program.scheduled ? 'scheduled' : 'active', shared:false, createdAt:new Date().toISOString(), createdBy:user.username
        };
        // Unlocked "Play now" still tunes and routes; it just isn't recorded as a reservation.
        if (locking) reservations().push(reservation);
        created.push(reservation);
        if (!program.scheduled) {
          try { results.push(...(await runProgramReservation(reservation)).results); }
          catch (error) { reservation.status = 'failed'; reservation.error = error.message; results.push(...assignment.targetIds.map(targetId => ({ targetId, targetName:state.devices.find(device => device.id === targetId)?.name || 'Screen', ok:false, error:error.message }))); }
        }
      }
      if (reservations().length > 500) state.programReservations = reservations().slice(-500);
      state.revision++; audit(user, program.scheduled ? 'program-schedule' : 'program-watch', `${program.title} using ${created.map(item => item.boxName).join(', ')}.`); await save();
      return send(res, 200, { results, mode:state.controller.mode, scheduled:program.scheduled, reservations:created });
    }
    const results = [];
    for (const route of plan.routes) {
      try {
        if (state.controller.mode === 'live') await apiController().route(route.targetId, route.sourceId);
        state.devices.find(d => d.id === route.targetId).sourceId = route.sourceId;
        results.push({ ...route, ok: true });
      } catch (e) { results.push({ ...route, ok: false, error: e.message }); }
    }
    state.revision++;
    audit(user, 'route', { title: plan.title, results }); await save();
    return send(res, 200, { results, mode: state.controller.mode });
  }
  if (path === '/api/remote' && req.method === 'GET') {
    const { url } = remoteSettings();
    let available = null, error = '';
    if (url) { try { available = await hubCommands(url); } catch (e) { error = e.message; } }
    return send(res, 200, { configured:Boolean(url), simulation:state.controller.mode === 'simulation', outputs:remoteOutputs(), available, error });
  }
  if (path === '/api/remote/press' && req.method === 'POST') {
    const channel = remoteChannel(body.channel);
    if (typeof body.command !== 'string' || !remoteButtons.has(body.command)) fail('Unsupported Xfinity remote button.');
    if (state.controller.mode === 'simulation') return send(res, 200, { ok:true, simulated:true });
    try { await remoteHub().send(channel, body.command); } catch (e) { fail(e.message, e.status || 502); }
    return send(res, 200, { ok:true });
  }
  if (path === '/api/remote/tune' && req.method === 'POST') {
    const channel = remoteChannel(body.channel);
    const number = typeof body.number === 'string' ? body.number.trim() : '';
    if (!/^\d{1,4}$/.test(number)) fail('Enter a channel number of up to four digits.');
    const name = remoteOutputs()[channel - 1].name;
    if (state.controller.mode === 'simulation') return send(res, 200, { ok:true, simulated:true });
    try { await remoteHub().tune(channel, number); } catch (e) { fail(e.message, e.status || 502); }
    audit(user, 'remote-tune', `${name}: channel ${number}.`); await save();
    return send(res, 200, { ok:true });
  }
  if (user.role !== 'admin') fail('Administrator access required.', 403);
  if (path === '/api/admin/remote' && req.method === 'POST') {
    const url = validateIRHubUrl(body.url);
    if (!Array.isArray(body.boxes) || body.boxes.length > 4) fail('Map up to four Xfinity boxes.');
    const boxes = body.boxes.map(box => ({ channel:Number(box.channel), sourceId:String(box.sourceId || '') }));
    if (boxes.some(box => !Number.isInteger(box.channel) || box.channel < 1 || box.channel > 4)) fail('IR outputs must be numbered 1–4.');
    if (new Set(boxes.map(box => box.channel)).size !== boxes.length || new Set(boxes.map(box => box.sourceId)).size !== boxes.length) fail('Each IR output and source can be mapped only once.');
    if (boxes.some(box => !state.devices.some(device => device.id === box.sourceId && device.kind === 'source'))) fail('Choose valid source devices for every Xfinity box.');
    const status = await new IRHub(url).status();
    state.remote = { url, boxes }; lastRemoteStatus = status; lastRemoteCheck = new Date().toISOString(); state.revision++;
    audit(user, 'remote', `Configured ${boxes.length} Xfinity box mappings on ${status.hostname || url}.`); await save();
    return send(res, 200, { ok:true, status });
  }
  if (path === '/api/admin/reservation/cancel' && req.method === 'POST') {
    const reservation = reservations().find(item => item.id === body.id);
    if (!reservation || !['scheduled','active'].includes(reservationState(reservation))) fail('That reservation is no longer active.', 404);
    reservation.status = 'cancelled'; reservation.cancelledAt = new Date().toISOString(); state.revision++;
    audit(user, 'program-cancel', `Cancelled ${reservation.title}.`); await save(); return send(res, 200, { ok:true });
  }
  if (path === '/api/admin/program-reservations' && req.method === 'POST') {
    if (typeof body.enabled !== 'boolean') fail('Choose whether program reservations are on or off.');
    let cancelled = 0;
    if (!body.enabled) {
      for (const item of reservations()) {
        if (!['scheduled','active'].includes(reservationState(item))) continue;
        item.status = 'cancelled'; item.cancelledAt = new Date().toISOString(); cancelled++;
      }
    }
    state.programSettings = { ...state.programSettings, reservationsEnabled:body.enabled }; state.revision++;
    audit(user, 'program-reservations', body.enabled ? 'Program reservations turned on.' : `Program reservations turned off${cancelled ? `; cancelled ${cancelled} pending reservation${cancelled === 1 ? '' : 's'}` : ''}. Screens and boxes were left as they are.`);
    await save(); return send(res, 200, { ok:true, cancelled });
  }
  if (path === '/api/admin/tv-guide' && req.method === 'POST') {
    if (typeof body.fallbackEnabled !== 'boolean') fail('Choose whether the backup guide is enabled.');
    if (!epgTalkGuides.has(body.fallbackGuide)) fail('Choose a supported EPGtalk guide.');
    if (body.fallbackEnabled) await epgTalk.guide(body.fallbackGuide);
    state.tvGuide = { fallbackEnabled:body.fallbackEnabled, fallbackGuide:body.fallbackGuide };
    primaryRetryAt = 0; lastTvError = ''; state.revision++;
    audit(user, 'tv-guide', `EPGtalk backup ${body.fallbackEnabled ? `enabled (${body.fallbackGuide})` : 'disabled'}.`);
    await save(); return send(res, 200, { ok:true });
  }
  if (path === '/api/admin/connect' && req.method === 'POST') {
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    if (!loopback && !req.socket.encrypted) fail('Enter controller credentials from localhost or through HTTPS.', 403);
    const url = controllerUrl(body.url);
    const username = bounded(body.username, 'Controller username', 100);
    if (typeof body.password !== 'string' || !body.password || body.password.length > 200) fail('Enter the controller password (up to 200 characters).');
    const candidateCredentials = { username, password: body.password };
    const candidate = new Controller({ ...state.controller, url }, candidateCredentials);
    // Login and inventory reads must succeed before switching modes or retaining credentials.
    const discovered = await candidate.discover();
    const old = new Map(state.devices.map(d => [d.id, d]));
    state.devices = discovered.devices.map(d => ({ ...d, aliases: old.get(d.id)?.aliases || [], ...(d.kind === 'source' && old.get(d.id)?.icon ? { icon:old.get(d.id).icon } : {}) }));
    credentials = candidateCredentials; controller = candidate; previews.clear();
    state.controller = { ...state.controller, url, mode: 'live', firmware: discovered.firmware };
    state.lastSync = new Date().toISOString(); state.revision++;
    audit(user, 'connect', `Authenticated and discovered ${state.devices.length} components. No routing changes sent.`);
    await save(); return send(res, 200, { ok: true, deviceCount: state.devices.length });
  }
  if (path === '/api/admin/device' && req.method === 'POST') {
    const device = state.devices.find(d => d.id === body.id); if (!device) fail('Device not found.', 404);
    const name = bounded(body.name, 'Device name'); checkName(name, device.id);
    if (!Number.isInteger(body.index) || body.index < 1 || body.index > 999) fail('Index must be a whole number from 1–999.');
    if (state.devices.some(d => d.id !== device.id && (d.kind === 'source') === (device.kind === 'source') && d.index === body.index)) fail('That index is already assigned in this direction.');
    if (!Array.isArray(body.aliases) || body.aliases.length > 10) fail('Use at most ten aliases.');
    const aliases = body.aliases.map(a => bounded(a, 'Alias')); aliases.forEach(a => checkName(a, device.id));
    if (new Set([name, ...aliases].map(normalize)).size !== aliases.length + 1) fail('Names and aliases must be distinct.');
    const sourceIcon = device.kind === 'source' ? (body.icon || device.icon || 'tv') : undefined;
    if (device.kind === 'source' && !sourceIcons.has(sourceIcon)) fail('Choose a valid source icon.');
    const updated = { ...device, name, index: body.index, aliases, ...(device.kind === 'source' ? { icon:sourceIcon } : {}) };
    if (state.controller.mode === 'live') { try { await apiController().updateDevice(updated); } catch (e) { state.lastSync = null; fail(e.message, 502); } }
    Object.assign(device, updated); state.revision++; audit(user, 'device', `Updated ${name} (ID ${device.id}).`); await save(); return send(res, 200, { ok: true });
  }
  if (path === '/api/admin/group' && req.method === 'POST') {
    const name = bounded(body.name, 'Group name'); checkName(name, body.id);
    if (!Array.isArray(body.deviceIds) || !body.deviceIds.length || body.deviceIds.some(id => !state.devices.some(d => d.id === id && d.kind === 'screen'))) fail('Choose valid screens for the group.');
    const group = { id: body.id || randomUUID(), name, deviceIds: [...new Set(body.deviceIds)] };
    state.groups = [...state.groups.filter(g => g.id !== group.id), group]; state.revision++;
    audit(user, 'group', `Saved ${name}.`); await save(); return send(res, 200, { ok: true });
  }
  if (path === '/api/admin/scene' && req.method === 'POST') {
    const name = bounded(body.name, 'Preset name');
    if (state.scenes.some(s => s.id !== body.id && normalize(s.name) === normalize(name))) fail('That preset name already exists.');
    const routes = body.capture ? state.devices.filter(d => d.kind === 'screen' && d.sourceId).map(d => ({ targetId: d.id, sourceId: d.sourceId })) : routePlan(state, body.sourceId, body.targetIds).routes.map(({ targetId, sourceId }) => ({ targetId, sourceId }));
    if (!routes.length) fail('There are no assigned screens to save.');
    const scene = { id: body.id || randomUUID(), name, routes };
    state.scenes = [...state.scenes.filter(s => s.id !== scene.id), scene]; state.revision++; audit(user, 'preset', `Saved ${name}.`); await save(); return send(res, 200, { ok: true });
  }
  if (path === '/api/admin/delete' && req.method === 'POST') {
    if (!['groups', 'scenes', 'users'].includes(body.collection)) fail('Invalid collection.');
    if (body.collection === 'users' && body.id === user.id) fail('You cannot delete your own account.');
    state[body.collection] = state[body.collection].filter(x => x.id !== body.id); state.revision++; audit(user, 'delete', { collection: body.collection, id: body.id }); await save(); return send(res, 200, { ok: true });
  }
  if (path === '/api/admin/user' && req.method === 'POST') {
    const username = bounded(body.username, 'Username', 50); checkPassword(body.password);
    if (!['staff', 'admin'].includes(body.role)) fail('Choose staff or admin.');
    const existing = state.users.find(u => u.username.toLowerCase() === username.toLowerCase());
    if (existing && existing.id !== user.id) fail('That username already exists.');
    if (existing && body.role !== 'admin') fail('You cannot remove your own administrator access.');
    if (state.users.some(candidate => candidate.id !== existing?.id && verify(body.password, candidate.hash))) fail('That PIN is already assigned to another account. Choose a unique PIN.');
    if (existing) { existing.hash = passwordHash(body.password); existing.credentialType = 'pin'; for (const [token, session] of sessions) if (session.userId === existing.id) sessions.delete(token); newSession(existing, res); }
    else state.users.push({ id: randomUUID(), username, role: body.role, credentialType: 'pin', hash: passwordHash(body.password) });
    audit(user, 'account', `Saved account ${username}.`); await save(); return send(res, 200, { ok: true });
  }
  if (path === '/api/admin/controller' && req.method === 'POST') {
    const url = controllerUrl(body.url);
    if (!['simulation', 'live'].includes(body.mode)) fail('Choose simulation or live.');
    if (body.mode === 'live' && !credentials.token && !(credentials.username && credentials.password)) fail('Controller credentials are not configured on the server.');
    state.controller = { ...state.controller, url, mode: body.mode }; state.lastSync = null; controller = null; previews.clear(); state.revision++;
    audit(user, 'controller', `Controller mode: ${body.mode}.`); await save(); return send(res, 200, { ok: true });
  }
  if (path === '/api/admin/sync' && req.method === 'POST') {
    if (state.controller.mode !== 'live') fail('Sync is available in live mode.');
    await syncController();
    audit(user, 'sync', `Discovered ${state.devices.length} components.`); await save(); return send(res, 200, { ok: true });
  }
  fail('Endpoint not found.', 404);
}
const staticFiles = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/source-previews.js': ['source-previews.js', 'text/javascript'], '/remote.js': ['remote.js', 'text/javascript'], '/remote.css': ['remote.css', 'text/css'], '/previews.css': ['previews.css', 'text/css'], '/style.css': ['style.css', 'text/css'], '/tablet.css': ['tablet.css', 'text/css'], '/auth.css': ['auth.css', 'text/css'], '/matrix.css': ['matrix.css', 'text/css'], '/home.css': ['home.css', 'text/css'], '/groups.css': ['groups.css', 'text/css'], '/favicon.svg': ['favicon.svg', 'image/svg+xml'] };
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data: https://cdn.tvpassport.com https://zpmc.tmsimg.com https://a.espncdn.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path.startsWith('/api/')) {
      if (req.method === 'GET') await api(req, res, path);
      else { const pending = queue.then(() => api(req, res, path)); queue = pending.catch(() => {}); await pending; }
    } else {
      const file = staticFiles[path]; if (!file || req.method !== 'GET') fail('Not found.', 404);
      const content = await readFile(join(root, 'public', file[0])); res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-cache' }); res.end(content);
    }
  } catch (e) { if (!res.headersSent) send(res, e.status || 400, { error: e.message === 'fetch failed' ? 'Cannot reach the controller. Check the address and network.' : e.message }); else res.end(); }
});
const port = Number(process.env.PORT || 3333), host = process.env.HOST || '127.0.0.1';
setInterval(() => { const pending = queue.then(processScheduledPrograms); queue = pending.catch(() => {}); }, 15000).unref();
server.listen(port, host, () => console.log(`PM Lounge Video Control: http://${host}:${server.address().port} (${state.controller.mode})`));
