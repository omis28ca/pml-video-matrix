import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { scryptSync } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
async function startServer(t, directory, env = {}) {
  const child = spawn(process.execPath, ['server.mjs'], { cwd: root, env: { ...process.env, STATE_DIR: directory, PORT: '0', HOST:'127.0.0.1', ...env }, stdio: ['ignore','pipe','pipe'] });
  t.after(async () => { if (child.exitCode === null) { child.kill(); await new Promise(r => child.once('exit',r)); } });
  return await new Promise((resolveStart, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Server start timed out')), 8000);
    child.on('exit', code => { clearTimeout(timer); if (!output.includes('PM Lounge')) reject(new Error(`Server exited ${code}: ${output}`)); });
    child.stderr.on('data', chunk => { output += chunk; });
    child.stdout.on('data', chunk => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)/); if (match) { clearTimeout(timer); resolveStart({ child, url:`http://127.0.0.1:${match[1]}` }); } });
  });
}
async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(),'pml-matrix-test-'));
  t.after(async () => { assert.ok(resolve(dir).startsWith(resolve(tmpdir()) + '\\pml-matrix-test-') || resolve(dir).startsWith(resolve(tmpdir()) + '/pml-matrix-test-')); await rm(dir, {recursive:true,force:true}); });
  return dir;
}
function client(url) {
  let cookie;
  return async (path, body, custom = {}) => {
    const response = await fetch(`${url}/api/${path}`, { ...(body === undefined ? {} : {method:'POST',body:JSON.stringify(body)}), headers: { 'Content-Type':'application/json', ...(cookie ? {Cookie:cookie} : {}), ...custom } });
    if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status:response.status, body:await response.json() };
  };
}
test('new app accounts require four to six digits and preserve a leading zero', async t => {
  const directory = await temporary(t), {url} = await startServer(t,directory);
  const admin = client(url);
  for (const password of ['123','1234567','abc1','１２３４']) assert.equal((await admin('setup',{username:'owner',password})).status,400);
  assert.equal((await admin('setup',{username:'owner',password:'0123'})).status,200);
  await admin('logout',{});
  assert.equal((await admin('login',{password:'0123'})).status,200);
  assert.equal((await admin('admin/user',{username:'duplicate',password:'0123',role:'staff'})).status,400);
  assert.equal((await admin('admin/user',{username:'staff',password:'long-old-password',role:'staff'})).status,400);
  assert.equal((await admin('recover-pin',{password:'654321',confirmPin:'654321'})).status,403);
});

test('administrators configure and verify the EPGtalk fallback without storing a key', async t => {
  const directory = await temporary(t);
  let requests = 0;
  const mock = http.createServer((req,res) => {
    requests++;
    if (req.url.startsWith('/lineups?')) { res.statusCode = 503; return res.end('{}'); }
    assert.equal(req.url, '/sports.json');
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({ guide:'Sports', updated:new Date().toISOString(), channels:[] }));
  });
  await new Promise(resolve => mock.listen(0,'127.0.0.1',resolve)); t.after(() => mock.close());
  const mockBase = `http://127.0.0.1:${mock.address().port}`;
  const {url} = await startServer(t,directory,{ EPGTALK_BASE_URL:mockBase, TVMEDIA_BASE_URL:mockBase, TVMEDIA_API_KEY:'test-only', TVMEDIA_ZIPCODE:'00000' });
  const admin = client(url), staff = client(url);
  assert.equal((await admin('setup',{username:'owner',password:'0123'})).status,200);
  assert.equal((await admin('admin/tv-guide',{fallbackEnabled:true,fallbackGuide:'sports'})).status,200);
  assert.equal(requests,1);
  const guide = await admin('tv/lineup');
  assert.equal(guide.status,200);
  assert.equal(guide.body.provider,'epgtalk');
  assert.equal(guide.body.primaryUnavailable,true);
  assert.equal(requests,2);
  const state = (await admin('state')).body;
  assert.equal(state.tvGuideAdmin.fallbackEnabled,true);
  assert.equal(state.tvGuideAdmin.fallbackGuide,'sports');
  assert.equal((await admin('admin/user',{username:'staff',password:'5678',role:'staff'})).status,200);
  await staff('login',{password:'5678'});
  assert.equal((await staff('admin/tv-guide',{fallbackEnabled:false,fallbackGuide:'combined'})).status,403);
  const stored = JSON.parse(await readFile(join(directory,'state.json'),'utf8'));
  assert.deepEqual(stored.tvGuide,{fallbackEnabled:true,fallbackGuide:'sports'});
  assert.ok(!JSON.stringify(stored).toLowerCase().includes('api_key'));
});

test('authenticated preview proxy returns image bytes without controller credentials and coalesces requests', async t => {
  const directory = await temporary(t), {seed} = await import('../lib/seed.mjs');
  const fixture = seed(); fixture.controller.mode = 'live';
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jUuoAAAAASUVORK5CYII=', 'base64');
  let images = 0, writes = 0;
  const mock = http.createServer((req,res) => {
    assert.equal(req.headers.authorization,'Bearer preview-server-only');
    if (req.method !== 'GET') writes++;
    if (req.url === '/api/v1/moip/group_tx/1005') { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({associations:{video_tx:1002}})); }
    else if (req.url === '/api/v1/moip/video_tx/1002/preview') { images++; res.setHeader('Content-Type','image/png'); res.end(png); }
    else res.writeHead(404).end();
  });
  await new Promise(r=>mock.listen(0,'127.0.0.1',r)); t.after(()=>mock.close());
  fixture.controller.url = `http://127.0.0.1:${mock.address().port}`;
  await writeFile(join(directory,'state.json'),JSON.stringify(fixture));
  const {url} = await startServer(t,directory,{MOIP_TOKEN:'preview-server-only'});
  const login = await fetch(`${url}/api/setup`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'owner',password:'012345'})});
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const responses = await Promise.all([1,2].map(()=>fetch(`${url}/api/source-preview/1005`,{headers:{Cookie:cookie}})));
  for (const response of responses) {
    assert.equal(response.status,200); assert.equal(response.headers.get('content-type'),'image/png');
    assert.equal(response.headers.get('cache-control'),'no-store'); assert.ok(response.headers.get('x-preview-fetched-at'));
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);
    assert.ok(!JSON.stringify([...response.headers]).includes('preview-server-only'));
  }
  assert.equal(images,1); assert.equal(writes,0);
});
test('explicit one-time recovery replaces legacy password, revokes sessions and preserves configuration', async t => {
  const directory = await temporary(t), {seed} = await import('../lib/seed.mjs');
  const fixture = seed(), salt = 'test-recovery-salt';
  fixture.users = [{id:'owner-id',username:'owner',role:'admin',hash:`${salt}:${scryptSync('old-password',salt,64).toString('hex')}`}];
  await writeFile(join(directory,'state.json'),JSON.stringify(fixture));
  const {url} = await startServer(t,directory,{PML_RECOVER_ACCOUNT:'owner'});
  const oldSession = client(url), recovery = client(url);
  assert.equal((await oldSession('login',{username:'owner',password:'old-password'})).status,200);
  assert.equal((await recovery('session')).body.recoveryUsername,'owner');
  assert.equal((await recovery('recover-pin',{password:'012345',confirmPin:'999999'})).status,400);
  assert.equal((await recovery('recover-pin',{password:'012345',confirmPin:'012345'},{Origin:'https://other.example'})).status,403);
  assert.equal((await recovery('recover-pin',{password:'012345',confirmPin:'012345'})).status,200);
  assert.equal((await recovery('recover-pin',{password:'654321',confirmPin:'654321'})).status,403);
  assert.equal((await oldSession('state')).status,401);
  const saved = JSON.parse(await readFile(join(directory,'state.json'),'utf8'));
  assert.deepEqual(saved.devices,fixture.devices); assert.deepEqual(saved.controller,fixture.controller);
  assert.equal(saved.users[0].credentialType,'pin'); assert.ok(!JSON.stringify(saved).includes('012345'));
  await recovery('logout',{});
  assert.equal((await recovery('login',{username:'owner',password:'old-password'})).status,401);
  assert.equal((await recovery('login',{username:'owner',password:'012345'})).status,200);
  assert.equal((await recovery('session')).body.recoveryUsername,null);
});
test('session authorization, stable IDs, revisions, groups, presets and durable state', async t => {
  const directory = await temporary(t);
  const { url } = await startServer(t,directory);
  const admin = client(url), staff = client(url), anonymous = client(url);
  assert.equal((await anonymous('state')).status,401);
  assert.equal((await anonymous('source-preview/1005')).status,401);
  assert.equal((await admin('setup',{username:'owner',password:'028461'})).status,200);
  assert.equal((await admin('setup',{username:'second',password:'937286'})).status,409);
  assert.equal((await admin('admin/user',{username:'team',password:'573829',role:'staff'})).status,200);
  assert.equal((await staff('login',{password:'573829'})).status,200);
  assert.equal((await staff('admin/device',{id:'1095',name:'Bad',index:99,aliases:[]})).status,403);
  assert.equal((await staff('source-preview/1005')).status,409);
  assert.equal((await staff('source-preview/1095')).status,404);
  assert.equal((await admin('admin/device',{id:'1095',name:'Lobby TV',index:55,aliases:['Front TV']})).status,200);
  assert.equal((await admin('admin/device',{id:'1125',name:'Other',index:55,aliases:[]})).status,400);
  assert.equal((await admin('admin/device',{id:'1005',name:'Cable Box 1',index:1,aliases:['Cable'],icon:'tv'})).status,200);
  assert.equal((await admin('admin/device',{id:'1011',name:'TX-2',index:2,aliases:[],icon:'invalid'})).status,400);
  assert.equal((await admin('admin/group',{name:'Lobby',deviceIds:['1095']})).status,200);
  let preview = await staff('preview',{command:'Show Cable on Front TV'});
  assert.equal(preview.body.routes[0].targetId,'1095');
  let executed = await staff('execute',{token:preview.body.token});
  assert.equal(executed.body.results[0].ok,true);
  assert.equal((await staff('execute',{token:preview.body.token})).status,409);
  preview = await staff('preview',{command:'Show TX-2 on all screens'});
  assert.equal(preview.body.routes.length,10);
  await admin('admin/group',{name:'Bar',deviceIds:['1131']});
  assert.equal((await staff('execute',{token:preview.body.token})).status,409);
  assert.equal((await admin('admin/scene',{name:'Opening Setup',sourceId:'1005',targetIds:['1095']})).status,200);
  assert.equal((await staff('preview',{command:'Run Opening Setup'})).body.routes.length,1);
  assert.equal((await staff('state')).body.users,undefined);
  assert.equal((await admin('admin/controller',{url:'http://10.10.1.117',mode:'live'})).status,400);
  assert.equal((await admin('admin/group',{name:'Blocked',deviceIds:['1095']},{Origin:'https://other.example'})).status,403);
  const saved = JSON.parse(await readFile(join(directory,'state.json'),'utf8'));
  assert.equal(saved.devices.find(d=>d.id === '1095').name,'Lobby TV');
  assert.equal(saved.devices.find(d=>d.id === '1005').icon,'tv');
  assert.equal(saved.users.length,2);
  assert.ok(!JSON.stringify(saved).includes('028461'));
  const account = (await admin('state')).body.users.find(u => u.username === 'team');
  await admin('admin/delete',{collection:'users',id:account.id});
  assert.equal((await staff('state')).status,401);
});

test('partial live failure is explicit and only verified routes change local state', async t => {
  const directory = await temporary(t);
  const { seed } = await import('../lib/seed.mjs');
  const fixture = seed();
  fixture.controller.mode = 'live'; fixture.lastSync = new Date().toISOString();
  const paired = new Map();
  const mock = http.createServer(async (req,res) => {
    let body=''; for await (const chunk of req) body += chunk;
    const id = req.url.split('/').at(-1);
    if (id === '1125') { res.writeHead(503).end('{}'); return; }
    if (req.method === 'PUT') { paired.set(id,JSON.parse(body).associations.paired_tx); res.writeHead(204).end(); }
    else { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({associations:{paired_tx:paired.get(id)}})); }
  });
  await new Promise(r=>mock.listen(0,'127.0.0.1',r)); t.after(()=>mock.close());
  fixture.controller.url = `http://127.0.0.1:${mock.address().port}`;
  await writeFile(join(directory,'state.json'),JSON.stringify(fixture));
  const {url} = await startServer(t,directory,{MOIP_TOKEN:'test-jwt'});
  const admin = client(url);
  await admin('setup',{username:'owner',password:'028461'});
  const preview = await admin('preview',{sourceId:'1011',targetIds:['1095','1125']});
  const result = await admin('execute',{token:preview.body.token});
  assert.deepEqual(result.body.results.map(r=>r.ok),[true,false]);
  const updated = (await admin('state')).body;
  assert.equal(updated.devices.find(d=>d.id === '1095').sourceId,'1011');
  assert.equal(updated.devices.find(d=>d.id === '1125').sourceId,'1005');
});

test('interactive connection requires admin, discovers before enabling live, and never persists credentials', async t => {
  const directory = await temporary(t);
  let rejectLogin = true, writes = 0;
  const mock = http.createServer((req,res) => {
    res.setHeader('Content-Type','application/json');
    if (req.url === '/api/v1/base/auth/login') {
      if (!req.headers.authorization || rejectLogin) { res.writeHead(401,{'WWW-Authenticate':'Digest realm="moip", nonce="test-nonce", stale=false'}).end('{}'); return; }
      res.end(JSON.stringify({accessToken:'ephemeral-test-token'})); return;
    }
    if (req.method !== 'GET') writes++;
    const paths = {
      '/api/v1/base':{model:'B-900-MOIP-4K-CTRL',version:'4.7.0'},
      '/api/v1/moip/unit':{items:[1000,1126]},
      '/api/v1/moip/unit/1000':{associations:{group:{tx:[1005]}},status:{model:'B-900-MOIP-4K-TX'}},
      '/api/v1/moip/unit/1126':{associations:{group:{rx:[1131]}},status:{model:'B-900-MOIP-4K-RX'}},
      '/api/v1/moip/group_tx/1005':{id:1005,settings:{name:'TX-1',index:1},status:{state:'connected'}},
      '/api/v1/moip/group_rx/1131':{id:1131,settings:{name:'RX-BAR-RIGHT',index:9},associations:{paired_tx:1005},status:{state:'connected'}}
    };
    res.end(JSON.stringify(paths[req.url] || {}));
  });
  await new Promise(r=>mock.listen(0,'127.0.0.1',r)); t.after(()=>mock.close());
  const {url} = await startServer(t,directory);
  const admin = client(url), staff = client(url);
  await admin('setup',{username:'owner',password:'028461'});
  await admin('admin/user',{username:'staff',password:'573829',role:'staff'});
  await staff('login',{password:'573829'});
  const connect = {url:`http://127.0.0.1:${mock.address().port}`,username:'admin',password:'test-controller-password'};
  assert.equal((await staff('admin/connect',connect)).status,403);
  assert.equal((await admin('admin/connect',connect)).status,400);
  assert.equal((await admin('state')).body.controller.mode,'simulation');
  rejectLogin = false;
  const result = await admin('admin/connect',connect);
  assert.equal(result.status,200); assert.equal(result.body.deviceCount,2); assert.equal(writes,0);
  const publicState = (await admin('state')).body;
  assert.equal(publicState.controller.mode,'live'); assert.equal(publicState.credentialsConfigured,true);
  const saved = await readFile(join(directory,'state.json'),'utf8');
  assert.ok(!saved.includes('test-controller-password')); assert.ok(!saved.includes('ephemeral-test-token'));
  assert.ok(!JSON.stringify(publicState).includes('test-controller-password'));
});
