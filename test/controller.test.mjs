import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { Controller } from '../lib/controller.mjs';

for (const qop of [undefined, 'auth']) {
  test(`Digest login supports ${qop || 'legacy no-qop'} challenges without transmitting a password`, async t => {
    let checked = false;
    const md5 = s => createHash('md5').update(s).digest('hex');
    const mock = http.createServer((req,res) => {
      const header = req.headers.authorization || '';
      if (!header) { res.writeHead(401, { 'WWW-Authenticate': `Digest realm="moip", nonce="test-nonce", stale=false${qop ? ', qop="auth"' : ''}` }).end(); return; }
      const fields = Object.fromEntries([...header.matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]+))/g)].map(m => [m[1],m[2] ?? m[3]]));
      const ha1 = md5('admin:moip:test-controller-password'), ha2 = md5('GET:/api/v1/base/auth/login');
      const expected = md5(qop ? `${ha1}:test-nonce:${fields.nc}:${fields.cnonce}:auth:${ha2}` : `${ha1}:test-nonce:${ha2}`);
      assert.equal(fields.response,expected); assert.equal(fields.qop,qop);
      assert.ok(!header.includes('test-controller-password')); checked = true;
      res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({accessToken:'test-token'}));
    });
    await new Promise(r=>mock.listen(0,'127.0.0.1',r)); t.after(()=>mock.close());
    const controller = new Controller({url:`http://127.0.0.1:${mock.address().port}`},{username:'admin',password:'test-controller-password'});
    await controller.login(); assert.equal(controller.token,'test-token'); assert.ok(checked);
  });
}

test('published unit/group shape discovers correctly, writes stable IDs, and checks readback', async t => {
  let paired = 1005, name = 'Lobby TV', index = 1, rejectReadback = false;
  const received = [];
  const mock = http.createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    received.push({ path: req.url, method: req.method });
    res.setHeader('Content-Type','application/json');
    if (req.headers.authorization !== 'Bearer test-jwt') { res.writeHead(401).end('{}'); return; }
    let result;
    if (req.url === '/api/v1/base') result = { model:'B-900-MOIP-4K-CTRL', version:'4.7.0' };
    else if (req.url === '/api/v1/moip/unit') result = { items:[1000,1090] };
    else if (req.url === '/api/v1/moip/unit/1000') result = { associations: { group: { tx:[1005], rx:[] } }, status:{model:'B-900-MOIP-4K-TX',mac:'d46a91e193de'} };
    else if (req.url === '/api/v1/moip/unit/1090') result = { associations: { group: { rx:[1095], tx:[] } }, status:{model:'B-900-MOIP-4K-RX'} };
    else if (req.url === '/api/v1/moip/group_tx/1005') result = { id:1005, settings:{name:'Cable',index:1}, status:{state:'connected'} };
    else if (req.url === '/api/v1/moip/group_rx/1095') {
      if (req.method === 'PUT') { const data = JSON.parse(body); if (data.associations && !rejectReadback) paired = data.associations.paired_tx; if (data.settings) ({name,index} = data.settings); res.writeHead(204).end(); return; }
      result = {id:1095,settings:{name,index},associations:{paired_tx:paired},status:{state:'connected'}};
    } else { res.writeHead(404).end('{}'); return; }
    res.end(JSON.stringify(result));
  });
  await new Promise(r => mock.listen(0,'127.0.0.1',r)); t.after(() => mock.close());
  const client = new Controller({url:`http://127.0.0.1:${mock.address().port}`},{token:'test-jwt'});
  const discovered = await client.discover();
  assert.equal(discovered.devices.length,2); assert.equal(discovered.devices[1].kind,'screen');
  assert.equal(discovered.devices[0].mac,'D4:6A:91:E1:93:DE'); assert.equal(discovered.devices[1].mac,null);
  await client.route('1095','1005');
  await client.updateDevice({...discovered.devices[1],name:'New Lobby',index:42});
  assert.equal(name,'New Lobby'); assert.equal(index,42);
  rejectReadback = true;
  await assert.rejects(client.route('1095','1011'), /did not confirm/);
  assert.ok(received.some(r => r.method === 'PUT' && r.path.endsWith('/1095')));
});
