import { createHash, randomBytes } from 'node:crypto';

// Units report a bare 12-digit MAC (e.g. D46A91E193DE); present it colon-separated.
export function formatMac(value) {
  const hex = String(value ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase();
  return hex.length === 12 ? hex.match(/../g).join(':') : null;
}

// Credentials stay in the server process, never in the browser or saved app state.
export class Controller {
  constructor(config, credentials = {}) { this.config = config; this.credentials = credentials; this.token = null; }
  async fetch(path, options = {}) {
    return fetch(`${this.config.url}${path}`, { ...options, signal: AbortSignal.timeout(8000), redirect: 'error' });
  }
  async login() {
    if (this.credentials.token) { this.token = this.credentials.token; return; }
    const { username, password } = this.credentials;
    if (!username || !password) throw new Error('Set MOIP_USERNAME and MOIP_PASSWORD on the server, then restart.');
    let response;
    const path = '/api/v1/base/auth/login';
    if (this.config.url.startsWith('https:')) {
      response = await this.fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
    } else {
      const challenge = await this.fetch(path);
      const header = challenge.headers.get('www-authenticate') || '';
      if (!/^Digest /i.test(header)) throw new Error('Controller did not offer Digest authentication. Use HTTPS or a server-side MOIP_TOKEN.');
      const fields = Object.fromEntries([...header.matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]+))/g)].map(m => [m[1], m[2] ?? m[3]]));
      if (fields.algorithm && fields.algorithm.toUpperCase() !== 'MD5') throw new Error('Unsupported Digest algorithm; configure HTTPS.');
      if (!fields.realm || !fields.nonce || (fields.qop && !fields.qop.split(',').map(s => s.trim()).includes('auth'))) throw new Error('Unsupported Digest challenge; configure HTTPS.');
      const md5 = s => createHash('md5').update(s).digest('hex');
      const cnonce = randomBytes(16).toString('hex'), nc = '00000001';
      const ha1 = md5(`${username}:${fields.realm}:${password}`), ha2 = md5(`GET:${path}`);
      // Firmware 4.7.0 on the test-room controller advertises RFC 2069 Digest without qop.
      const digest = md5(fields.qop ? `${ha1}:${fields.nonce}:${nc}:${cnonce}:auth:${ha2}` : `${ha1}:${fields.nonce}:${ha2}`);
      const quote = s => `"${String(s).replace(/["\\]/g, '\\$&')}"`;
      const auth = `Digest username=${quote(username)}, realm=${quote(fields.realm)}, nonce=${quote(fields.nonce)}, uri=${quote(path)}, response=${quote(digest)}${fields.qop ? `, qop=auth, nc=${nc}, cnonce=${quote(cnonce)}` : ''}${fields.opaque ? `, opaque=${quote(fields.opaque)}` : ''}`;
      response = await this.fetch(path, { headers: { Authorization: auth } });
    }
    if (!response.ok) throw new Error(`Controller login failed (${response.status}).`);
    const body = await response.json();
    if (!body.accessToken) throw new Error('Controller did not return an access token.');
    this.token = body.accessToken;
  }
  async request(path, method = 'GET', body, retry = true) {
    if (!this.token) await this.login();
    const response = await this.fetch(path, { method, headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (response.status === 401 && retry && !this.credentials.token) { this.token = null; return this.request(path, method, body, false); }
    if (!response.ok) throw new Error(`Controller request failed (${response.status}) for ${path}.`);
    return response.status === 204 ? null : response.json();
  }
  async discover() {
    const base = await this.request('/api/v1/base');
    if (base.model !== 'B-900-MOIP-4K-CTRL') throw new Error('The connected device is not a B-900-MOIP-4K-CTRL.');
    const units = await this.request('/api/v1/moip/unit');
    const devices = [];
    // Group IDs are references, while the matrix index and name are editable metadata.
    for (const id of units.items || []) {
      const unit = await this.request(`/api/v1/moip/unit/${id}`);
      const mac = formatMac(unit.status?.mac);
      for (const [field, kind] of [['group_tx', 'source'], ['group_rx', unit.status?.model?.includes('4K') ? 'screen' : 'audio']]) {
        const ids = unit.associations?.group?.[field === 'group_tx' ? 'tx' : 'rx'];
        for (const groupId of Array.isArray(ids) ? ids : ids ? [ids] : []) {
          const group = await this.request(`/api/v1/moip/${field}/${groupId}`);
          devices.push({ id: String(group.id), kind, index: group.settings.index, name: group.settings.name, aliases: [], sourceId: group.associations?.paired_tx ? String(group.associations.paired_tx) : null, videoTxId: kind === 'source' ? group.associations?.video_tx : undefined, online: Boolean(group.status?.state && group.status.state !== 'unconnected'), controllerState: group.status?.state, mac });
        }
      }
    }
    if (!devices.some(d => d.kind === 'screen') || !devices.some(d => d.kind === 'source')) throw new Error('Discovery returned no routable video system. Check API compatibility.');
    return { devices, firmware: base.version };
  }
  async route(targetId, sourceId) {
    await this.request(`/api/v1/moip/group_rx/${targetId}`, 'PUT', { associations: { paired_tx: Number(sourceId) } });
    const group = await this.request(`/api/v1/moip/group_rx/${targetId}`);
    if (String(group.associations?.paired_tx) !== String(sourceId)) throw new Error('Controller did not confirm the requested route.');
  }
  async preview(sourceId) {
    // The app inventory uses GROUP IDs; the image endpoint requires a VIDEO component ID.
    const group = await this.request(`/api/v1/moip/group_tx/${sourceId}`);
    const videoId = group.associations?.video_tx;
    if (!Number.isInteger(videoId) || videoId < 1) throw new Error('This transmitter has no video preview component.');
    const path = `/api/v1/moip/video_tx/${videoId}/preview`;
    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!this.token) await this.login();
      response = await this.fetch(path, { headers: { Authorization: `Bearer ${this.token}`, Accept: 'image/jpeg, image/png' } });
      if (response.status !== 401 || this.credentials.token || attempt) break;
      await response.body?.cancel(); this.token = null;
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Preview unavailable (${response.status}). Check the transmitter signal and connection.`); }
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!['image/jpeg', 'image/png'].includes(type)) { await response.body?.cancel(); throw new Error('The controller did not return a JPEG or PNG preview.'); }
    const chunks = []; let size = 0;
    for await (const chunk of response.body) { size += chunk.length; if (size > 2 * 1024 * 1024) throw new Error('Preview exceeded the 2 MB size limit.'); chunks.push(chunk); }
    const bytes = Buffer.concat(chunks);
    const png = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
    if (!(type === 'image/png' ? png : jpeg)) throw new Error('The preview image is invalid.');
    return { bytes, type, fetchedAt: new Date().toISOString() };
  }
  async updateDevice(device) {
    const type = device.kind === 'source' ? 'group_tx' : 'group_rx';
    await this.request(`/api/v1/moip/${type}/${device.id}`, 'PUT', { settings: { name: device.name, index: device.index } });
    const result = await this.request(`/api/v1/moip/${type}/${device.id}`);
    if (result.settings.name !== device.name || result.settings.index !== device.index) throw new Error('Controller did not confirm the device settings. Sync before retrying.');
  }
}
