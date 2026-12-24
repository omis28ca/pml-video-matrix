// Xfinity set-top box buttons the app may send. TV-control codes on the hub are
// deliberately excluded: the emitters face the cable boxes, not the screens.
export const remoteButtons = new Set([
  'XF_POWER', 'XF_GUIDE', 'XF_MENU', 'XF_INFO', 'XF_SEARCH',
  'XF_UP', 'XF_DOWN', 'XF_LEFT', 'XF_RIGHT', 'XF_OK', 'XF_EXIT', 'XF_LAST', 'XF_FAV',
  'XF_CH_UP', 'XF_CH_DOWN', 'XF_PAGE_UP', 'XF_PAGE_DOWN',
  'XF_REWIND', 'XF_PLAY', 'XF_PAUSE', 'XF_FF', 'XF_STOP', 'XF_REC',
  'XF_A', 'XF_B', 'XF_C', 'XF_D',
  ...Array.from({ length:10 }, (_, digit) => `XF_NUM_${digit}`)
]);

const wait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function parseOrigin(value) {
  let url; try { url = new URL(value); } catch { throw new Error('Enter a valid IR hub address.'); }
  if (url.protocol !== 'http:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Use an HTTP IR hub origin without credentials or a path.');
  return url.origin;
}

async function jsonResponse(response, message) {
  let data; try { data = await response.json(); } catch { throw new Error(message); }
  if (!response.ok || data?.ok === false) throw new Error(typeof data?.error === 'string' ? `IR hub: ${data.error}` : message);
  return data;
}

export class IRHub {
  constructor(url, { fetcher = fetch, pause = wait } = {}) {
    this.url = parseOrigin(url);
    this.fetcher = fetcher;
    this.pause = pause;
  }

  async request(path, options = {}) {
    let response;
    try {
      response = await this.fetcher(`${this.url}${path}`, { signal:AbortSignal.timeout(5000), redirect:'error', ...options });
    } catch { throw new Error('The IR hub is unreachable.'); }
    return jsonResponse(response, 'The IR hub returned an invalid response.');
  }

  async status() {
    const data = await this.request('/api/status');
    if (data.channels !== 4 || !Array.isArray(data.channelAliases) || data.channelAliases.length !== 4) throw new Error('The device did not report four IR outputs.');
    return {
      hostname:String(data.hostname || '').slice(0, 80),
      ip:String(data.ip || '').slice(0, 64),
      rssi:Number.isFinite(data.rssi) ? data.rssi : null,
      mqtt:String(data.mqtt || '').slice(0, 20),
      aliases:data.channelAliases.map(alias => String(alias || '').slice(0, 40))
    };
  }

  // Hub command names whose code is actually programmed (built-ins with an empty
  // code, e.g. "? 0b 0x", are listed by the hub but transmit nothing).
  async commands() {
    const data = await this.request('/api/commands');
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The IR hub returned an invalid command list.');
    return Object.entries(data).filter(([name, info]) => remoteButtons.has(name) && !/(^|\s)0b(\s|$)/.test(String(info?.summary || ''))).map(([name]) => name);
  }

  async send(channel, command) {
    if (!Number.isInteger(channel) || channel < 1 || channel > 4) throw new Error('Choose IR output 1–4.');
    if (!remoteButtons.has(command)) throw new Error('Unsupported Xfinity remote command.');
    return this.request('/api/send', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ ch:channel, cmd:command, repeat:0 }) });
  }

  async tune(channel, channelNumber) {
    const number = String(channelNumber || '').trim();
    if (!/^\d{1,4}$/.test(number)) throw new Error('This listing does not have a cable-box channel number that can be entered automatically.');
    await this.send(channel, 'XF_EXIT');
    await this.pause(120);
    for (const digit of number) {
      await this.send(channel, `XF_NUM_${digit}`);
      await this.pause(180);
    }
    await this.pause(250);
    await this.send(channel, 'XF_OK');
    return { ok:true, channel, channelNumber:number };
  }
}

export function validateIRHubUrl(value) { return parseOrigin(value); }
