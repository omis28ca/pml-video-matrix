const defaultBaseUrl = 'https://api.tvmedia.ca/tv/v4';

function clean(value, limit = 160) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function logoUrl(filename) {
  const value = clean(filename, 220);
  if (!value || !/^[a-zA-Z0-9_./-]+$/.test(value) || value.includes('..')) return '';
  return `https://cdn.tvpassport.com/image/station/100x100/${value.split('/').map(encodeURIComponent).join('/')}`;
}

function channelNumber(channel) {
  return clean(channel.number || `${channel.channelNumber ?? ''}${channel.subChannelNumber ? `.${channel.subChannelNumber}` : ''}`, 20);
}

function utcDate(value) {
  const text = clean(value, 40);
  if (!text) return null;
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function apiTime(date) {
  return date.toISOString().slice(0, 16);
}

export class TVMediaService {
  constructor({ apiKey, postalCode, baseUrl = defaultBaseUrl, cacheMs = 6 * 60 * 60 * 1000, listingsCacheMs = 30 * 60 * 1000, fetcher = fetch, now = () => Date.now() } = {}) {
    this.apiKey = apiKey;
    this.postalCode = postalCode;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.cacheMs = cacheMs;
    this.fetcher = fetcher;
    this.now = now;
    this.listingsCacheMs = listingsCacheMs;
    this.cached = null;
    this.inflight = null;
    this.guideCached = null;
    this.guideInflight = null;
  }

  get configured() { return Boolean(this.apiKey && this.postalCode); }

  async request(path, params = {}) {
    if (!this.configured) throw new Error('TV channel guide is not configured.');
    const query = new URLSearchParams({ ...params, api_key:this.apiKey });
    let response;
    try {
      response = await this.fetcher(`${this.baseUrl}${path}?${query}`, { signal:AbortSignal.timeout(12000), redirect:'error', headers:{ Accept:'application/json' } });
    } catch {
      throw new Error('The TV channel guide is temporarily unavailable.');
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('The TV channel guide is temporarily unavailable.');
    }
    try { return await response.json(); }
    catch { throw new Error('The TV channel guide returned an unreadable response.'); }
  }

  async load() {
    const lineups = await this.request('/lineups', { postalCode:this.postalCode });
    if (!Array.isArray(lineups)) throw new Error('The TV channel guide returned an invalid lineup list.');
    const candidates = lineups.filter(lineup => lineup.lineupType === 'CAB' && /comcast|xfinity/i.test(`${lineup.providerName || ''} ${lineup.lineupName || ''}`));
    const selected = candidates.sort((a, b) => Number(/digital/i.test(b.lineupName || '')) - Number(/digital/i.test(a.lineupName || '')))[0];
    if (!selected?.lineupID) throw new Error('No Comcast/Xfinity channel lineup was found for the configured ZIP code.');
    const lineup = await this.request(`/lineups/${encodeURIComponent(selected.lineupID)}`);
    if (!lineup || !Array.isArray(lineup.stations)) throw new Error('The Comcast/Xfinity lineup did not include any channels.');
    const channels = lineup.stations.map(station => ({
      stationId:String(station.stationID || ''),
      number:channelNumber(station),
      callsign:clean(station.callsign, 40),
      name:clean(station.name, 140),
      network:clean(station.network, 80),
      hd:Boolean(station.stationHD),
      logoUrl:logoUrl(station.logoFilename)
    })).filter(channel => channel.stationId && channel.number).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric:true }));
    return {
      lineupId:String(lineup.lineupID || selected.lineupID),
      lineupName:clean(lineup.lineupName || selected.lineupName),
      providerName:clean(lineup.providerName || selected.providerName),
      serviceArea:clean(lineup.serviceArea || selected.serviceArea),
      lineupType:clean(lineup.lineupType || selected.lineupType, 12),
      fetchedAt:new Date().toISOString(),
      channels
    };
  }

  async lineup({ refresh = false } = {}) {
    // A deliberate refresh can bypass the long cache, but repeated taps should
    // not consume the provider's request allowance.
    if (refresh && this.cached && this.cached.refreshed > Date.now() - 5 * 60 * 1000) return this.cached.value;
    if (!refresh && this.cached && this.cached.expires > Date.now()) return this.cached.value;
    if (!refresh && this.inflight) return this.inflight;
    this.inflight = this.load().then(value => {
      this.cached = { value, expires:Date.now() + this.cacheMs, refreshed:Date.now() };
      return value;
    }).finally(() => { this.inflight = null; });
    return this.inflight;
  }

  async loadGuide() {
    const lineup = await this.lineup();
    const now = this.now();
    const listings = await this.request(`/lineups/${encodeURIComponent(lineup.lineupId)}/listings`, {
      timezone:'UTC',
      detail:'brief',
      start:apiTime(new Date(now - 3 * 60 * 60 * 1000)),
      end:apiTime(new Date(now + 4 * 60 * 60 * 1000))
    });
    if (!Array.isArray(listings)) throw new Error('The TV channel guide returned an invalid program list.');
    const byStation = new Map();
    for (const listing of listings) {
      const stationId = String(listing.stationID || '');
      const start = utcDate(listing.listDateTime);
      const duration = Math.min(1440, Math.max(1, Number(listing.duration) || 30));
      if (!stationId || !start) continue;
      const end = new Date(start.getTime() + duration * 60000);
      if (end.getTime() <= now || start.getTime() > now + 4 * 60 * 60 * 1000) continue;
      const program = {
        showId:String(listing.showID || ''),
        title:clean(listing.showTypeID === 'M' && listing.episodeTitle ? listing.episodeTitle : listing.showName || listing.episodeTitle || 'Programming unavailable', 160),
        episodeTitle:listing.showTypeID === 'M' ? '' : clean(listing.episodeTitle, 160),
        description:clean(listing.description, 500),
        startAt:start.toISOString(),
        endAt:end.toISOString(),
        live:Boolean(listing.live),
        new:Boolean(listing.new),
        hd:Boolean(listing.hd),
        sports:Boolean(clean(listing.league, 80) || clean(listing.team1, 100) || clean(listing.team2, 100)),
        league:clean(listing.league, 80),
        teams:[clean(listing.team1, 100), clean(listing.team2, 100)].filter(Boolean)
      };
      if (!byStation.has(stationId)) byStation.set(stationId, []);
      byStation.get(stationId).push(program);
    }
    const channels = lineup.channels.map(channel => ({
      ...channel,
      programs:(byStation.get(channel.stationId) || []).sort((a, b) => a.startAt.localeCompare(b.startAt)).slice(0, 8)
    }));
    return { ...lineup, guideFetchedAt:new Date(now).toISOString(), guideHours:4, channels };
  }

  async guide({ refresh = false } = {}) {
    const now = this.now();
    if (refresh && this.guideCached && this.guideCached.refreshed > now - 5 * 60 * 1000) return this.guideCached.value;
    if (!refresh && this.guideCached && this.guideCached.expires > now) return this.guideCached.value;
    if (!refresh && this.guideInflight) return this.guideInflight;
    this.guideInflight = this.loadGuide().then(value => {
      this.guideCached = { value, expires:this.now() + this.listingsCacheMs, refreshed:this.now() };
      return value;
    }).finally(() => { this.guideInflight = null; });
    return this.guideInflight;
  }
}
