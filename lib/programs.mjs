const pending = reservation => ['scheduled', 'active'].includes(reservation.status);
const overlaps = (aStart, aEnd, bStart, bEnd) => Date.parse(aStart) < Date.parse(bEnd) && Date.parse(bStart) < Date.parse(aEnd);
const sameProgram = (reservation, program) => reservation.stationId === program.stationId && reservation.channelNumber === program.channelNumber && reservation.startAt === program.startAt;

export function allocateCableBox({ boxes, reservations, program, targetIds, occupiedSourceIds = [], now = Date.now() }) {
  if (!Array.isArray(boxes) || !boxes.length) throw new Error('An administrator must map at least one Xfinity box in Administration → Remote.');
  const conflicts = reservations.filter(reservation => pending(reservation) && overlaps(reservation.startAt, reservation.endAt, program.startAt, program.endAt));
  const screenConflict = conflicts.find(reservation => !sameProgram(reservation, program) && reservation.targetIds.some(id => targetIds.includes(id)));
  if (screenConflict) throw new Error(`A selected screen is already reserved for “${screenConflict.title}” during that time.`);
  const shared = conflicts.find(reservation => sameProgram(reservation, program) && boxes.some(box => box.sourceId === reservation.sourceId));
  if (shared) return { ...boxes.find(box => box.sourceId === shared.sourceId), shared:true };
  const busySources = new Set(conflicts.map(reservation => reservation.sourceId));
  const startsNow = Date.parse(program.startAt) <= now + 60 * 1000;
  const free = boxes.find(box => !busySources.has(box.sourceId) && (!startsNow || !occupiedSourceIds.includes(box.sourceId)));
  if (!free) throw new Error('All configured Xfinity boxes are busy during this program. Choose another time or free a box first.');
  return { ...free, shared:false };
}

export function reservationState(reservation, now = Date.now()) {
  if (reservation.status === 'failed' || reservation.status === 'cancelled' || reservation.status === 'simulated') return reservation.status;
  if (Date.parse(reservation.endAt) <= now) return 'complete';
  if (Date.parse(reservation.startAt) <= now) return 'active';
  return 'scheduled';
}

export function findGuideProgram(guide, stationId, startAt) {
  const channel = guide.channels.find(item => item.stationId === stationId);
  const program = channel?.programs.find(item => item.startAt === startAt);
  if (!channel || !program) throw new Error('That program is no longer in the current guide. Refresh and choose it again.');
  return { channel, program:{ ...program, stationId:channel.stationId, channelNumber:channel.number } };
}
