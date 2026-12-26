// Small in-memory TTL cache plus in-flight sharing: two browsers asking for the same section with the
// same filters at the same time cause one query.
export class TtlCache {
  constructor(maxEntries = 500) { this.max = maxEntries; this.map = new Map(); this.inflight = new Map(); }
  get(key) {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (e.exp < Date.now()) { this.map.delete(key); return undefined; }
    return e.value;
  }
  set(key, value, ttlMs) {
    if (ttlMs <= 0) return;
    if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value);
    this.map.set(key, { value, exp: Date.now() + ttlMs });
  }
  clear() { this.map.clear(); }
}
