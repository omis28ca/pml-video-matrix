import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { EPGTalkService } from '../lib/epgtalk.mjs';

test('EPGtalk sanitizes a public backup guide, identifies sports and caches it', async t => {
  const now = Date.parse('2026-12-19T04:00:00Z');
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++;
    assert.equal(req.url, '/combined.json');
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({ guide:'Combined', updated:'2026-12-19T03:00:00Z', channels:[
      { name:'ESPN US HD', number:'206', logo:'https://a.espncdn.com/logo.png', programmes:[
        { start:now / 1000 - 600, stop:now / 1000 + 1800, title:'NBA Basketball', subtitle:'Kings at Lakers', type:'sports', live:true },
        { start:now / 1000 + 1800, stop:now / 1000 + 3600, title:'SportsCenter' }
      ] },
      { name:'Unsafe logo', number:'9', logo:'https://tracker.example/logo.png', programmes:[
        { start:now / 1000, stop:now / 1000 + 1800, title:'News' }
      ] }
    ] }));
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(() => server.close());
  const service = new EPGTalkService({ baseUrl:`http://127.0.0.1:${server.address().port}`, now:() => now });
  const first = await service.guide('combined'), second = await service.guide('combined');
  assert.strictEqual(first, second);
  assert.equal(first.provider, 'epgtalk');
  assert.equal(first.channels[1].programs[0].sports, true);
  assert.equal(first.channels[1].logoUrl, 'https://a.espncdn.com/logo.png');
  assert.equal(first.channels[0].logoUrl, '');
  assert.equal(requests, 1);
  await assert.rejects(() => service.guide('invalid'), /supported EPGtalk guide/);
});
