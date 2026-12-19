const defaultBaseUrl = 'https://epgtalk.com/api/now';
export const epgTalkGuides = new Set(['combined', 'us', 'uslocal', 'sports', 'latino', 'uk', 'freetv']);
const logoHosts = new Set(['zpmc.tmsimg.com', 'a.espncdn.com']);

function clean(value, limit = 160) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function safeLogo(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && logoHosts.has(url.hostname) ? url.href : '';
  } catch { return ''; }
}

export class EPGTalkService {
  constructor({ baseUrl = defaultBaseUrl, cacheMs = 30 * 60 * 1000, fetcher = fetch, now = () => Date.now() } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.cacheMs = cacheMs;
    this.fetcher = fetcher;
    this.now = now;
    this.cache = new Map();
    this.inflight = new Map();
  }

  async load(guide) {
    if (!epgTalkGuides.has(guide)) throw new Error('Choose a supported EPGtalk guide.');
    let response;
    try {
      response = await this.fetcher(`${this.baseUrl}/${guide}.json`, { signal:AbortSignal.timeout(12000), redirect:'error', headers:{ Accept:'application/json' } });
    } catch { throw new Error('The EPGtalk backup guide is temporarily unavailable.'); }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('The EPGtalk backup guide is temporarily unavailable.');
    }
    let data; try { data = await response.json(); } catch { throw new Error('The EPGtalk backup returned an unreadable response.'); }
    if (!data || !Array.isArray(data.channels)) throw new Error('The EPGtalk backup returned an invalid guide.');
    const now = this.now(), cutoff = now + 4 * 60 * 60 * 1000;
    const channels = data.channels.map((channel, index) => {
      const name = clean(channel.name, 140), number = clean(channel.number, 20);
      const programs = (Array.isArray(channel.programmes) ? channel.programmes : []).flatMap(program => {
        const start = Number(program.start), stop = Number(program.stop);
        if (!Number.isFinite(start) || !Number.isFinite(stop) || stop <= start) return [];
        return [{
          showId:'',
          title:clean(program.title || 'Programming unavailable', 160),
          episodeTitle:clean(program.subtitle, 160),
          description:'',
          startAt:new Date(start * 1000).toISOString(),
          endAt:new Date(stop * 1000).toISOString(),
          live:Boolean(program.live),
          new:Boolean(program.new),
          hd:/\bHD\b/i.test(name),
          sports:program.type === 'sports',
          league:'',
          teams:[]
        }];
      }).filter(program => Date.parse(program.endAt) > now && Date.parse(program.startAt) <= cutoff).sort((a, b) => a.startAt.localeCompare(b.startAt)).slice(0, 8);
      return {
        stationId:`epgtalk:${guide}:${index}`,
        number:number || String(index + 1),
        callsign:name,
        name,
        network:'',
        hd:/\bHD\b/i.test(name),
        logoUrl:safeLogo(channel.logo),
        programs
      };
    }).filter(channel => channel.name && channel.programs.length).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric:true }));
    return {
      provider:'epgtalk',
      providerName:'EPGtalk backup',
      lineupId:`epgtalk-${guide}`,
      lineupName:`${clean(data.guide) || guide} public guide`,
      serviceArea:'Backup programming data',
      lineupType:'Internet',
      fetchedAt:new Date(now).toISOString(),
      guideFetchedAt:new Date(now).toISOString(),
      sourceUpdatedAt:clean(data.updated, 40),
      guideHours:4,
      channels
    };
  }

  async guide(guide = 'combined', { refresh = false } = {}) {
    const cached = this.cache.get(guide), now = this.now();
    if (refresh && cached && cached.refreshed > now - 5 * 60 * 1000) return cached.value;
    if (!refresh && cached && cached.expires > now) return cached.value;
    if (!refresh && this.inflight.has(guide)) return this.inflight.get(guide);
    const request = this.load(guide).then(value => {
      this.cache.set(guide, { value, expires:this.now() + this.cacheMs, refreshed:this.now() });
      return value;
    }).finally(() => this.inflight.delete(guide));
    this.inflight.set(guide, request);
    return request;
  }
}
