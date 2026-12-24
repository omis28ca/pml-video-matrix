import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCableBox, reservationState } from '../lib/programs.mjs';

test('chosen cable box is refused when reserved for another program and joined for the same program', () => {
  const boxes = [1,2,3,4].map(channel => ({ channel, sourceId:`box-${channel}`, name:`Box ${channel}` }));
  const program = { stationId:'espn', channelNumber:'724', startAt:'2026-12-19T04:00:00Z', endAt:'2026-12-19T06:00:00Z' };
  const reservations = [{ id:'one', sourceId:'box-1', stationId:'cnn', channelNumber:'759', title:'News', startAt:'2026-12-19T03:30:00Z', endAt:'2026-12-19T04:30:00Z', targetIds:['screen-1'], status:'active' }];
  assert.throws(() => checkCableBox({ box:undefined, reservations, program, targetIds:['screen-2'] }), /Choose one of the mapped/);
  assert.throws(() => checkCableBox({ box:boxes[0], reservations, program, targetIds:['screen-2'] }), /Box 1 is reserved for “News”/);
  assert.throws(() => checkCableBox({ box:boxes[1], reservations, program, targetIds:['screen-1'] }), /selected screen is already reserved for “News”/);
  const free = checkCableBox({ box:boxes[1], reservations, program, targetIds:['screen-2'] });
  assert.equal(free.sourceId,'box-2'); assert.equal(free.shared,false); assert.equal(free.sharedReservationId,null);
  reservations.push({ id:'two', sourceId:'box-3', stationId:'espn', channelNumber:'724', title:'Game', startAt:program.startAt, endAt:program.endAt, targetIds:['screen-3'], status:'active' });
  const joined = checkCableBox({ box:boxes[2], reservations, program, targetIds:['screen-3', 'screen-4'] });
  assert.equal(joined.shared,true); assert.equal(joined.sharedReservationId,'two');
  // Cancelled reservations never block a box.
  assert.equal(checkCableBox({ box:boxes[0], reservations:[{ ...reservations[0], status:'cancelled' }], program, targetIds:['screen-1'] }).shared,false);
  assert.equal(reservationState({status:'scheduled',startAt:program.startAt,endAt:program.endAt},Date.parse('2026-12-19T05:00:00Z')),'active');
});
