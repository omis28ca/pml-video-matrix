import test from 'node:test';
import assert from 'node:assert/strict';
import { seed } from '../lib/seed.mjs';
import { textPlan, routePlan } from '../lib/control.mjs';

test('all screens excludes audio and sources', () => {
  const state = seed();
  const plan = textPlan(state, 'Show TX-1 on all screens');
  assert.equal(plan.routes.length, 10);
  assert.ok(plan.routes.every(r => state.devices.find(d => d.id === r.targetId).kind === 'screen'));
});
test('renaming and reindexing preserves stable IDs, aliases, groups and presets', () => {
  const state = seed(), source = state.devices[0], screen = state.devices.find(d => d.id === '1095');
  source.name = 'Cable Box 1'; screen.name = 'Lobby TV'; screen.aliases = ['front television']; screen.index = 55;
  state.groups.push({ id: 'lobby', name: 'Lobby', deviceIds: [screen.id] });
  assert.equal(textPlan(state, 'please show Cable Box 1 on the Front Television.').routes[0].targetId, '1095');
  assert.equal(textPlan(state, 'route Cable Box 1 to Lobby').routes[0].targetId, '1095');
  state.scenes.push({ id: 'scene', name: 'Opening Setup', routes: [{ targetId: screen.id, sourceId: source.id }] });
  assert.equal(textPlan(state, 'Run Opening Setup').routes[0].targetId, '1095');
});
test('unknown or ambiguous names and audio targets cannot route', () => {
  const state = seed();
  assert.throws(() => textPlan(state, 'Show Cable Box 1 on Lobby TV'), /couldn't find/);
  state.devices[0].aliases = ['Cable']; state.devices[1].aliases = ['Cable'];
  assert.throws(() => textPlan(state, 'Show Cable on RX-5'), /multiple/);
  assert.throws(() => routePlan(state, '1005', ['1032']), /Only video/);
  assert.throws(() => textPlan(state, 'Reboot controller'), /Try/);
});
