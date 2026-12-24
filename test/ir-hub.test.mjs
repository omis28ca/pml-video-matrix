import test from 'node:test';
import assert from 'node:assert/strict';
import { IRHub, validateIRHubUrl, remoteButtons } from '../lib/ir-hub.mjs';

test('IR hub reports only programmed Xfinity remote buttons', async () => {
  const fetcher = async () => new Response(JSON.stringify({
    XF_OK:{ summary:'XMP 64b 0x170F443E18002500', builtin:true },
    XF_GUIDE:{ summary:'? 0b 0x', builtin:true },
    XF_MENU:{ summary:'RAW 68 marks', builtin:false },
    XF_TV_POWER:{ summary:'NEC 32b 0x20DF10EF', builtin:true },
    MY_CUSTOM:{ summary:'NEC 32b 0x1', builtin:false }
  }), { status:200 });
  const commands = await new IRHub('http://10.0.0.5', { fetcher }).commands();
  assert.deepEqual(commands.sort(), ['XF_MENU', 'XF_OK']);
  assert.ok(remoteButtons.has('XF_NUM_0') && remoteButtons.has('XF_PAGE_DOWN') && !remoteButtons.has('XF_TV_POWER'));
});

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
  await hub.send(4, 'XF_GUIDE');
  assert.deepEqual(calls.at(-1).body, { ch:4, cmd:'XF_GUIDE', repeat:0 });
  await assert.rejects(() => hub.send(1, 'XF_TV_POWER'), /Unsupported/);
  await assert.rejects(() => hub.send(5, 'XF_OK'), /output 1–4/);
  assert.throws(() => validateIRHubUrl('https://example.com/path'), /HTTP IR hub origin/);
});
