// Coalesce requests from multiple tablets and limit load on the MoIP controller.
export class PreviewCache {
  constructor(load, { ttl = 5000, failureTtl = 5000, concurrency = 2 } = {}) {
    this.load = load; this.ttl = ttl; this.failureTtl = failureTtl; this.concurrency = concurrency;
    this.entries = new Map(); this.active = 0; this.waiting = [];
  }
  clear() { this.entries.clear(); }
  get(id) {
    const cached = this.entries.get(id);
    if (cached && (cached.pending || cached.expires > Date.now())) return cached.promise;
    const entry = { pending: true, expires: Infinity };
    entry.promise = (async () => {
      if (this.active >= this.concurrency) await new Promise(resolve => this.waiting.push(resolve));
      else this.active++;
      try { const result = await this.load(id); entry.expires = Date.now() + this.ttl; return result; }
      catch (error) { entry.expires = Date.now() + this.failureTtl; throw error; }
      finally { entry.pending = false; const next = this.waiting.shift(); if (next) next(); else this.active--; }
    })();
    this.entries.set(id, entry); return entry.promise;
  }
}
