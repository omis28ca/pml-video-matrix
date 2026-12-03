import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Controller } from '../lib/controller.mjs';
import { PreviewCache } from '../lib/previews.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jUuoAAAAASUVORK5CYII=', 'base64');
test('preview resolves group ID to video component, proxies bytes and rejects unsafe responses', async t => {
  let contentType = 'image/png', bytes = png;
  const paths = [];
  const mock = http.createServer((req,res) => {
    paths.push(req.url); assert.equal(req.method,'GET'); assert.equal(req.headers.authorization,'Bearer server-only-token');
    if (req.url === '/api/v1/moip/group_tx/1005') { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({associations:{video_tx:1002}})); }
    else if (req.url === '/api/v1/moip/video_tx/1002/preview') { res.setHeader('Content-Type',contentType); res.end(bytes); }
    else res.writeHead(404).end();
  });
  await new Promise(r=>mock.listen(0,'127.0.0.1',r)); t.after(()=>mock.close());
  const controller = new Controller({url:`http://127.0.0.1:${mock.address().port}`},{token:'server-only-token'});
  const image = await controller.preview('1005');
  assert.deepEqual(image.bytes,png); assert.equal(image.type,'image/png'); assert.ok(Number.isFinite(Date.parse(image.fetchedAt)));
  assert.deepEqual(paths,['/api/v1/moip/group_tx/1005','/api/v1/moip/video_tx/1002/preview']);
  contentType = 'image/svg+xml'; await assert.rejects(controller.preview('1005'),/JPEG or PNG/);
  contentType = 'image/png'; bytes = Buffer.from('<html>login</html>'); await assert.rejects(controller.preview('1005'),/invalid/);
  bytes = Buffer.alloc(2 * 1024 * 1024 + 1); await assert.rejects(controller.preview('1005'),/2 MB/);
});
test('preview requests coalesce across tablets and controller concurrency stays bounded', async () => {
  let calls = 0, active = 0, max = 0;
  const cache = new PreviewCache(async id => { calls++; active++; max = Math.max(max, active); await new Promise(r=>setTimeout(r,5)); active--; return id; });
  const a = cache.get('a'); assert.equal(cache.get('a'),a);
  assert.deepEqual(await Promise.all([a,cache.get('b'),cache.get('c')]),['a','b','c']);
  assert.equal(max,2); assert.equal(calls,3); await cache.get('a'); assert.equal(calls,3);
  cache.clear(); await cache.get('a'); assert.equal(calls,4);
});
test('preview failures are throttled and expired images are fetched again', async () => {
  let failures = 0;
  const bad = new PreviewCache(async () => { failures++; throw new Error('No signal'); });
  await assert.rejects(bad.get('a'),/No signal/); await assert.rejects(bad.get('a'),/No signal/); assert.equal(failures,1);
  let calls = 0;
  const expired = new PreviewCache(async () => ++calls,{ttl:0});
  await expired.get('a'); await expired.get('a'); assert.equal(calls,2);
});
