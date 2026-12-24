const pending = reservation => ['scheduled', 'active'].includes(reservation.status);
const overlaps = (aStart, aEnd, bStart, bEnd) => Date.parse(aStart) < Date.parse(bEnd) && Date.parse(bStart) < Date.parse(aEnd);
const sameProgram = (reservation, program) => reservation.stationId === program.stationId && reservation.channelNumber === program.channelNumber && reservation.startAt === program.startAt;

// Validates the Xfinity box staff chose for a program against pending reservations.
// If the box is already reserved for this same program, the caller joins that reservation.
export function checkCableBox({ box, reservations, program, targetIds }) {
  if (!box) throw new Error('Choose one of the mapped Xfinity boxes.');
  const conflicts = reservations.filter(reservation => pending(reservation) && overlaps(reservation.startAt, reservation.endAt, program.startAt, program.endAt));
  const screenConflict = conflicts.find(reservation => !sameProgram(reservation, program) && reservation.targetIds.some(id => targetIds.includes(id)));
  if (screenConflict) throw new Error(`A selected screen is already reserved for “${screenConflict.title}” during that time.`);
  const boxConflict = conflicts.find(reservation => reservation.sourceId === box.sourceId && !sameProgram(reservation, program));
  if (boxConflict) throw new Error(`${box.name} is reserved for “${boxConflict.title}” during that time. Choose another box.`);
  const shared = conflicts.find(reservation => reservation.sourceId === box.sourceId && sameProgram(reservation, program));
  return { ...box, shared:Boolean(shared), sharedReservationId:shared?.id || null };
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
