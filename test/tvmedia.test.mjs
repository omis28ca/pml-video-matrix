import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { TVMediaService } from '../lib/tvmedia.mjs';

test('TV Media selects the Xfinity digital lineup, sanitizes channels and caches results', async t => {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/lineups?')) return res.end(JSON.stringify([
      { lineupID:'other', lineupName:'Other Cable', lineupType:'CAB', providerName:'Other' },
      { lineupID:'cable', lineupName:'Comcast Local', lineupType:'CAB', providerName:'Xfinity - Comcast' },
      { lineupID:'digital', lineupName:'Comcast Local - Digital', lineupType:'CAB', providerName:'Xfinity - Comcast' }
    ]));
    if (req.url.startsWith('/lineups/digital?')) return res.end(JSON.stringify({
      lineupID:'digital', lineupName:'Comcast Local - Digital', lineupType:'CAB', providerName:'Xfinity - Comcast', serviceArea:'Test Area',
      stations:[
        { stationID:2, number:'10', callsign:'TEN', name:'Channel Ten', stationHD:false, logoFilename:'ten.png' },
        { stationID:1, number:'2', callsign:'TWO', name:'Channel Two', network:'Two Network', stationHD:true, logoFilename:'v2/two.png' }
      ]
    }));
    res.statusCode = 404; res.end('{}');
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => server.close());
  const service = new TVMediaService({ apiKey:'secret-key', postalCode:'00000', baseUrl:`http://127.0.0.1:${server.address().port}` });
  const first = await service.lineup(), second = await service.lineup();
  assert.strictEqual(first, second);
  assert.equal(first.lineupId, 'digital');
  assert.deepEqual(first.channels.map(channel => channel.number), ['2','10']);
  assert.equal(first.channels[0].hd, true);
  assert.equal(first.channels[0].logoUrl, 'https://cdn.tvpassport.com/image/station/100x100/v2/two.png');
  assert.equal(requests.length, 2);
  assert.ok(requests.every(url => url.includes('api_key=secret-key')));
  assert.ok(requests[0].includes('postalCode=00000'));
});

test('TV Media adds current and upcoming programs to channels and caches the guide', async t => {
  const requests = [];
  const now = Date.parse('2026-12-19T04:00:00Z');
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/lineups/digital/listings?')) return res.end(JSON.stringify([
      { stationID:1, showID:10, showName:'SportsCenter', episodeTitle:'Evening Edition', listDateTime:'2026-12-19 03:30:00', duration:60, live:true, hd:true, league:'NCAA' },
      { stationID:1, showID:11, showName:'NBA Basketball', listDateTime:'2026-12-19 04:30:00', duration:150, new:true, league:'NBA', team1:'Kings', team2:'Lakers' },
      { stationID:2, showID:12, showName:'Movie', episodeTitle:'Holiday Film', showTypeID:'M', listDateTime:'2026-12-19 04:00:00', duration:120 }
    ]));
    if (req.url.startsWith('/lineups?')) return res.end(JSON.stringify([
      { lineupID:'digital', lineupName:'Comcast Digital', lineupType:'CAB', providerName:'Xfinity' }
    ]));
    if (req.url.startsWith('/lineups/digital?')) return res.end(JSON.stringify({
      lineupID:'digital', lineupName:'Comcast Digital', lineupType:'CAB', providerName:'Xfinity',
      stations:[
        { stationID:1, number:'32', callsign:'ESPN', name:'ESPN' },
        { stationID:2, number:'45', callsign:'MOV', name:'Movies' }
      ]
    }));
    res.statusCode = 404; res.end('{}');
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => server.close());
  const service = new TVMediaService({ apiKey:'key', postalCode:'00000', baseUrl:`http://127.0.0.1:${server.address().port}`, now:() => now });
  const first = await service.guide(), second = await service.guide();
  assert.strictEqual(first, second);
  assert.equal(first.guideHours, 4);
  assert.equal(first.channels[0].programs.length, 2);
  assert.equal(first.channels[0].programs[0].title, 'SportsCenter');
  assert.equal(first.channels[0].programs[0].live, true);
  assert.equal(first.channels[0].programs[0].sports, true);
  assert.deepEqual(first.channels[0].programs[1].teams, ['Kings','Lakers']);
  assert.equal(first.channels[1].programs[0].title, 'Holiday Film');
  assert.equal(requests.length, 3);
  const listingRequest = new URL(requests[2], 'http://example.test');
  assert.equal(listingRequest.searchParams.get('timezone'), 'UTC');
  assert.equal(listingRequest.searchParams.get('start'), '2026-12-19T01:00');
  assert.equal(listingRequest.searchParams.get('end'), '2026-12-19T08:00');
});
