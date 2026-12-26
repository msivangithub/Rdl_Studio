// Browser-side line for section requests: at most 2 at a time, in the order they became visible,
// so the page fills from the top down instead of everything waiting on everything.
const MAX = 2;
let active = 0;
const waiting = [];

function next() {
  while (active < MAX && waiting.length) {
    const job = waiting.shift();
    if (job.signal.aborted) continue;
    active++;
    job.fn().then(job.resolve, job.reject).finally(() => { active--; next(); });
  }
}

export function enqueue(fn, signal) {
  return new Promise((resolve, reject) => {
    waiting.push({ fn, signal, resolve, reject });
    signal.addEventListener('abort', () => {
      const i = waiting.findIndex((j) => j.signal === signal);
      if (i >= 0) { waiting.splice(i, 1); reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })); }
    }, { once: true });
    next();
  });
}
