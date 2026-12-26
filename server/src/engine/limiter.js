// Caps how many queries run on SQL Server at once; the rest wait in order. Waiting requests can be aborted.
export class Limiter {
  constructor(max) { this.max = max; this.active = 0; this.queue = []; }
  async run(fn, signal) {
    if (this.active >= this.max) {
      await new Promise((resolve, reject) => {
        const item = { resolve, reject };
        this.queue.push(item);
        signal?.addEventListener('abort', () => {
          const i = this.queue.indexOf(item);
          if (i >= 0) { this.queue.splice(i, 1); reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })); }
        }, { once: true });
      });
    }
    this.active++;
    try { return await fn(); } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next.resolve();
    }
  }
}
