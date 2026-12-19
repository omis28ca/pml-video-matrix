import test from 'node:test';
import assert from 'node:assert/strict';
import { IRHub, validateIRHubUrl } from '../lib/ir-hub.mjs';

test('IR hub validates status and tunes Xfinity boxes with isolated numeric commands', async () => {
  const calls = [];
  const fetcher = async (url, options = {}) => {
    calls.push({ url, body:options.body ? JSON.parse(options.body) : null });
    if (url.endsWith('/api/status')) return new Response(JSON.stringify({ hostname:'irhub-test', ip:'10.0.0.5', rssi:-55, mqtt:'off', channels:4, channelAliases:['Box 1','Box 2','Box 3','Box 4'] }), { status:200 });
    return new Response('{"ok":true}', { status:200 });
  };
  const hub = new IRHub('http://10.0.0.5', { fetcher, pause:async () => {} });
  const status = await hub.status();
  assert.equal(status.aliases[1], 'Box 2');
  await hub.tune(2, '724');
  assert.deepEqual(calls.slice(1).map(call => call.body), [
    { ch:2, cmd:'XF_EXIT', repeat:0 },
    { ch:2, cmd:'XF_NUM_7', repeat:0 },
    { ch:2, cmd:'XF_NUM_2', repeat:0 },
    { ch:2, cmd:'XF_NUM_4', repeat:0 },
    { ch:2, cmd:'XF_OK', repeat:0 }
  ]);
  await assert.rejects(() => hub.tune(1, '2.1'), /channel number/);
  assert.throws(() => validateIRHubUrl('https://example.com/path'), /HTTP IR hub origin/);
});
