import http from 'node:http';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname, resolve as resolvePath } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual, randomUUID } from 'node:crypto';
import { seed } from './lib/seed.mjs';
import { textPlan, routePlan, normalize } from './lib/control.mjs';
import { Controller } from './lib/controller.mjs';
import { PreviewCache } from './lib/previews.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.STATE_DIR ? resolvePath(process.env.STATE_DIR) : join(root, '.data');
await mkdir(dataDir, { recursive: true });
const statePath = join(dataDir, 'state.json');
let state;
try { state = JSON.parse(await readFile(statePath, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; state = seed(); }
const sessions = new Map(), plans = new Map(), attempts = new Map();
let queue = Promise.resolve();
let controller;
const previews = new PreviewCache(id => apiController().preview(id));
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
function checkPassword(password) { if (typeof password !== 'string' || !/^\d{6}$/.test(password)) fail('Enter exactly six digits for the app PIN.'); }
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
  state.devices = discovered.devices.map(d => ({ ...d, aliases: old.get(d.id)?.aliases || [] }));
  state.controller.firmware = discovered.firmware; state.lastSync = new Date().toISOString(); state.revision++;
}
function controllerUrl(value) {
  let url; try { url = new URL(value); } catch { fail('Enter a valid controller URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) fail('Use an HTTP(S) origin without credentials or a path.');
  return url.origin;
}
function publicState(user) {
  const base = { revision: state.revision, controller: state.controller, devices: state.devices, groups: state.groups, scenes: state.scenes, lastSync: state.lastSync, user: { username: user.username, role: user.role } };
  if (user.role === 'admin') Object.assign(base, { users: state.users.map(({ hash, ...rest }) => rest), audit: state.audit, credentialsConfigured: Boolean(credentials.token || (credentials.username && credentials.password)) });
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
    const username = bounded(body.username, 'Username', 50);
    let user;
    if (path === '/api/setup') {
      if (state.users.length) fail('Setup is already complete.', 409);
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) fail('Create the first administrator from this server’s localhost address.', 403);
      checkPassword(body.password);
      user = { id: randomUUID(), username, role: 'admin', credentialType: 'pin', hash: passwordHash(body.password) };
      state.users.push(user); audit(user, 'setup', 'Created the first administrator.'); await save();
    } else {
      user = state.users.find(u => u.username.toLowerCase() === username.toLowerCase());
      if (typeof body.password !== 'string' || body.password.length > 200 || !verify(body.password, user?.hash || passwordHash('invalid-placeholder'))) fail('Username or password is incorrect.', 401);
      if (!user) fail('Username or password is incorrect.', 401);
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
    } else plan = body.command !== undefined ? textPlan(state, body.command) : routePlan(state, body.sourceId, body.targetIds);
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
  if (user.role !== 'admin') fail('Administrator access required.', 403);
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
    state.devices = discovered.devices.map(d => ({ ...d, aliases: old.get(d.id)?.aliases || [] }));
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
    const updated = { ...device, name, index: body.index, aliases };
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
const staticFiles = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/source-previews.js': ['source-previews.js', 'text/javascript'], '/previews.css': ['previews.css', 'text/css'], '/style.css': ['style.css', 'text/css'], '/tablet.css': ['tablet.css', 'text/css'], '/favicon.svg': ['favicon.svg', 'image/svg+xml'] };
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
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
server.listen(port, host, () => console.log(`PM Lounge Video Control: http://${host}:${server.address().port} (${state.controller.mode})`));
