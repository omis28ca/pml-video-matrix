// CORE IDs from the supplied export. Labels/indexes are deliberately not identity.
export function seed() {
  const source = (id, index, name, icon) => ({ id: String(id), index, name, icon, aliases: [], kind: 'source' });
  const screen = (id, index, name, sourceId, kind = 'screen') => ({ id: String(id), index, name, aliases: [], kind, sourceId: sourceId ? String(sourceId) : null });
  return {
    revision: 1,
    tvGuide: { fallbackEnabled: true, fallbackGuide: 'combined' },
    remote: { url: '', boxes: [] },
    programReservations: [],
    controller: { url: 'http://10.10.1.117', firmware: '4.7.0', mode: 'simulation' },
    devices: [
      source(1005, 1, 'TX-1', 'tv'), source(1011, 2, 'TX-2', 'laptop'), source(1083, 3, 'TX-3', 'film'), source(1065, 4, 'TX-4', 'game'),
      source(1077, 5, 'TX-5', 'receiver'), source(1071, 6, 'TX-6', 'stream'), source(1047, 7, 'TX-7', 'music'), source(1029, 8, 'TX-D46A91E193D2', 'presentation'), source(1119, 9, 'TX-9 Cam', 'camera'),
      screen(1095, 1, 'RX-5', 1005), screen(1125, 2, 'RX-2', 1005), screen(1053, 3, 'RX-4', 1005),
      screen(1101, 4, 'RX-3', 1005), screen(1059, 5, 'RX-6', 1005), screen(1107, 6, 'RX-7', 1119),
      screen(1089, 7, 'RX-8', 1005), screen(1113, 8, 'RX-9 Stream', 1005), screen(1131, 9, 'RX-BAR-RIGHT', null), screen(1023, 10, 'RX-1', 1077),
      screen(1032, 15, 'Rack Audio 1', 1005, 'audio'), screen(1041, 16, 'Rack Audio 2', 1005, 'audio'),
      screen(1038, 17, 'Rack Audio 3', 1005, 'audio'), screen(1035, 18, 'Rack Audio 4', 1083, 'audio')
    ],
    groups: [], scenes: [], users: [], audit: [], lastSync: null
  };
}
