import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateCableBox, reservationState } from '../lib/programs.mjs';

test('cable-box allocator avoids overlapping programs and reuses the same program', () => {
  const boxes = [1,2,3,4].map(channel => ({ channel, sourceId:`box-${channel}`, name:`Box ${channel}` }));
  const program = { stationId:'espn', channelNumber:'724', startAt:'2026-12-19T04:00:00Z', endAt:'2026-12-19T06:00:00Z' };
  const reservations = [{ id:'one', sourceId:'box-1', stationId:'cnn', channelNumber:'759', title:'News', startAt:'2026-12-19T03:30:00Z', endAt:'2026-12-19T04:30:00Z', targetIds:['screen-1'], status:'active' }];
  const selected = allocateCableBox({ boxes, reservations, program, targetIds:['screen-2'], now:Date.parse('2026-12-19T04:05:00Z') });
  assert.equal(selected.sourceId,'box-2');
  reservations.push({ id:'two', sourceId:'box-3', stationId:'espn', channelNumber:'724', title:'Game', startAt:program.startAt, endAt:program.endAt, targetIds:['screen-3'], status:'active' });
  assert.equal(allocateCableBox({ boxes, reservations, program, targetIds:['screen-4'] }).sourceId,'box-3');
  assert.throws(() => allocateCableBox({ boxes:[boxes[0]], reservations, program:{...program,stationId:'fox'}, targetIds:['screen-1'] }), /already reserved/);
  assert.equal(reservationState({status:'scheduled',startAt:program.startAt,endAt:program.endAt},Date.parse('2026-12-19T05:00:00Z')),'active');
});
