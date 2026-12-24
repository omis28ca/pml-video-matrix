import test from 'node:test';
import assert from 'node:assert/strict';
import { IRHub, validateIRHubUrl, remoteButtons } from '../lib/ir-hub.mjs';

test('IR hub reports every Xfinity remote button it lists, including empty-summary built-ins', async () => {
  const fetcher = async () => new Response(JSON.stringify({
    XF_OK:{ summary:'XMP 64b 0x170F443E18002500', builtin:true },
    XF_GUIDE:{ summary:'? 0b 0x', builtin:true },
    XF_MENU:{ summary:'RAW 68 marks', builtin:false },
    XF_TV_POWER:{ summary:'NEC 32b 0x20DF10EF', builtin:true },
    MY_CUSTOM:{ summary:'NEC 32b 0x1', builtin:false }
  }), { status:200 });
  const commands = await new IRHub('http://10.0.0.5', { fetcher }).commands();
  assert.deepEqual(commands.sort(), ['XF_GUIDE', 'XF_MENU', 'XF_OK', 'XF_TV_POWER']);
  // The full built-in Xfinity set on the lounge hub (44 commands).
  const hubBuiltins = ['XF_POWER','XF_ALL_POWER','XF_CH_UP','XF_CH_DOWN',...Array.from({length:10},(_, d) => `XF_NUM_${d}`),'XF_OK','XF_UP','XF_DOWN','XF_LEFT','XF_RIGHT','XF_EXIT','XF_INFO','XF_GUIDE','XF_MENU','XF_LAST','XF_FAV','XF_PAGE_UP','XF_PAGE_DOWN','XF_REWIND','XF_PLAY','XF_PAUSE','XF_FF','XF_STOP','XF_REC','XF_SEARCH','XF_SWAP','XF_A','XF_B','XF_C','XF_D','XF_TV_POWER','XF_TV_INPUT','XF_TV_VOL_UP','XF_TV_VOL_DOWN','XF_TV_MUTE'];
  assert.deepEqual([...remoteButtons].sort(), hubBuiltins.sort());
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
  await hub.send(1, 'XF_TV_VOL_UP');
  assert.deepEqual(calls.at(-1).body, { ch:1, cmd:'XF_TV_VOL_UP', repeat:0 });
  await assert.rejects(() => hub.send(1, 'MY_CUSTOM'), /Unsupported/);
  await assert.rejects(() => hub.send(5, 'XF_OK'), /output 1–4/);
  assert.throws(() => validateIRHubUrl('https://example.com/path'), /HTTP IR hub origin/);
});
