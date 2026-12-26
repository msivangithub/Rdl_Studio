// Runs one section of one report: validate params -> cache -> limiter -> SQL (cancellable, time-limited) -> transform.
import { config } from '../config.js';
import { getPool } from '../db.js';
import { Limiter } from './limiter.js';
import { TtlCache } from './cache.js';
import { parseParams, defaultBind } from './params.js';
import { tenantKey } from '../tenant/context.js';
import { permissionHint } from '../erpDate.js';

const limiter = new Limiter(config.engine.maxConcurrent);
const cache = new TtlCache(config.engine.cacheEntries);

/** Run SQL text with bound params; returns recordsets. Cancels on abort or timeout. */
export async function runSql(text, bind, { signal, timeoutMs = config.engine.timeoutMs } = {}) {
  return limiter.run(async () => {
    const pool = await getPool();
    const req = pool.request();
    for (const [name, [type, value]] of Object.entries(bind || {})) req.input(name, type, value);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; req.cancel(); }, timeoutMs);
    const onAbort = () => req.cancel();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await req.query(text);
      return res.recordsets;
    } catch (e) {
      if (timedOut) throw Object.assign(new Error(`Query took longer than ${Math.round(timeoutMs / 1000)} s and was stopped`), { status: 504 });
      if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
      // SQL Server reports the root cause first (e.g. "EXECUTE permission was denied") and a follow-on error last
      const first = e.precedingErrors?.find((x) => x?.message)?.message;
      if (first && first !== e.message) e.message = `${first} (then: ${e.message})`;
      throw permissionHint(e);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }, signal);
}

/** Prepare a report's context (bindings + helpers) for already-parsed params. */
export async function prepare(report, p, signal) {
  const base = { bind: defaultBind(report.params, p), p };
  if (!report.prepare) return base;
  return { ...base, ...(await report.prepare(p, { runSql: (t, b) => runSql(t, b, { signal }), signal })) };
}

// ---------------------------------------------------------------------------------------------
// Shared dataset: a report whose sections all summarise the same dataset (the RDL's DataSet1) runs that
// dataset ONCE per filter set, already grouped by every field the sections use, and keeps the rows in memory
// for a few minutes. Each section is then cut from it: its own small aggregate, no extra SQL.
// (Before, every section ran the whole dataset again: 25 sections = 25 full runs, hence 120 s timeouts.)
const datasets = new TtlCache(config.engine.datasetEntries);
const running = new Map(); // key -> { promise, ac, started, seen }

setInterval(() => { // nobody has asked for a running dataset for 60 s (page closed, filters changed): stop its query
  for (const [k, j] of running) if (Date.now() - j.seen > 60000) { j.ac.abort(); running.delete(k); }
}, 15000).unref();

function datasetJob(report, dsId, p, ctx) {
  // parameters only the screen uses (Column Basket, FIRM) do not change the rows: same dataset
  const keyP = Object.fromEntries(Object.entries(p).filter(([k]) => !report.params?.[k]?.uiOnly));
  const key = `${tenantKey()}|${report.id}|ds:${dsId}|${JSON.stringify(keyP)}`;
  const hit = datasets.get(key);
  if (hit) return { done: hit };
  let j = running.get(key);
  if (!j) {
    const ds = report.datasets[dsId], ac = new AbortController();
    j = { ac, started: Date.now(), seen: Date.now() };
    j.promise = (async () => {
      const go = () => runSql(ds.sql(ctx), ds.bind ? ds.bind(ctx) : ctx.bind, { signal: ac.signal, timeoutMs: config.engine.datasetTimeoutMs });
      let recordsets;
      try { recordsets = await go(); } catch (e) { if (!ds.retryOn?.(e)) throw e; recordsets = await go(); }
      const rows = ds.rows ? ds.rows(recordsets, ctx) : recordsets[0];
      if (!ds.ownLimit && rows.length > config.engine.datasetMaxRows) {
        throw Object.assign(new Error(`The report returned ${rows.length.toLocaleString('en-IN')} grouped rows for these filters (limit ${config.engine.datasetMaxRows.toLocaleString('en-IN')}). Choose a shorter date range or fewer sites.`), { status: 413 });
      }
      const out = { rows, ms: Date.now() - j.started, at: new Date().toISOString() };
      datasets.set(key, out, config.engine.datasetSeconds * 1000);
      return out;
    })();
    running.set(key, j);
    j.promise.finally(() => running.delete(key)).catch(() => {});
  }
  j.seen = Date.now();
  return { job: j };
}

/**
 * Run one section. opts.waitMs: how long to wait for a shared dataset that is still loading; after that
 * the answer is { pending: true, seconds } and the browser asks again (default: wait as long as it takes).
 */
export async function runSection(report, sectionId, query, signal, opts = {}) {
  const section = report.sections[sectionId];
  if (!section) throw Object.assign(new Error(`Unknown section ${sectionId}`), { status: 404 });
  return runSectionWith(report, sectionId, section, query, signal, opts);
}

/** Same as runSection for a section object made on the fly (the pivot / "build your own view"). */
export async function runSectionWith(report, sectionId, section, query, signal, { waitMs = Infinity } = {}) {
  if (section.dataset) {
    const p = parseParams(report.params, query);
    const key = `${tenantKey()}|${report.id}|${sectionId}|${JSON.stringify(p)}`;
    const hit = cache.get(key);
    if (hit) return { ...hit, cached: true };
    const ctx = await prepare(report, p, signal);
    const dsId = section.dataset(ctx);
    if (dsId) {
      const t0 = Date.now();
      let { done, job } = datasetJob(report, dsId, p, ctx);
      if (!done) {
        let timer;
        const later = new Promise((r) => { timer = setTimeout(() => r(null), Math.min(waitMs, 2147483647)); });
        const gone = new Promise((_, rej) => signal?.addEventListener('abort', () => rej(Object.assign(new Error('Cancelled'), { name: 'AbortError' })), { once: true }));
        gone.catch(() => {});
        try { done = await Promise.race([job.promise, later, gone]); } finally { clearTimeout(timer); }
        if (!done) return { pending: true, seconds: Math.round((Date.now() - job.started) / 1000) };
      }
      const data = section.fromDataset(done.rows, ctx);
      const out = { data, ms: Date.now() - t0, datasetMs: done.ms, at: done.at, mode: ctx.mode };
      cache.set(key, out, Math.min(config.engine.datasetSeconds, section.ttlSeconds ?? config.engine.cacheSeconds) * 1000);
      return out;
    }
  }
  return runOwnSql(report, sectionId, section, query, signal, waitMs);
}

/** The SQL a section runs for these filters (for the "SQL" view and for developers). */
export async function sectionSql(report, sectionId, query, signal) {
  const section = report.sections[sectionId];
  if (!section) throw Object.assign(new Error(`Unknown section ${sectionId}`), { status: 404 });
  const p = section.noParams ? {} : parseParams(report.params, query);
  const ctx = section.noParams ? { bind: {}, p } : section.prepareBind
    ? { p, bind: await section.prepareBind(p, (t, b) => runSql(t, b, { signal })) }
    : await prepare(report, p, signal);
  const dsId = section.dataset?.(ctx);
  const text = dsId ? report.datasets[dsId].sql(ctx) : typeof section.sql === 'function' ? section.sql(ctx) : section.sql;
  const params = Object.fromEntries(Object.entries(ctx.bind || {}).filter(([k]) => k !== '__cmd').map(([k, [, v]]) => [k, v instanceof Date ? v.toISOString().slice(0, 10) : v]));
  const cmd = ctx.bind?.__cmd?.[1];
  return { section: sectionId, mode: ctx.mode || 'live', shared: dsId ? `This section is cut from the report's dataset, which runs once for all sections (${dsId}).` : null,
    params, sql: text, ...(cmd ? { command: cmd } : {}), erpDate: ctx.erpDate || null };
}

async function runOwnSql(report, sectionId, section, query, signal, waitMs = Infinity) {
  const p = section.noParams ? {} : parseParams(report.params, query);
  const key = `${tenantKey()}|${report.id}|${sectionId}|${JSON.stringify(p)}`; // never shared between tenants
  const ttl = (section.ttlSeconds ?? config.engine.cacheSeconds) * 1000;

  const hit = cache.get(key);
  if (hit) return { ...hit, cached: true };

  // Identical request already running (another user, or a chart and a table sharing a section):
  // wait for it. The query is cancelled only when every waiting browser has gone.
  let entry = cache.inflight.get(key);
  if (!entry) {
    const ac = new AbortController();
    entry = { ac, waiters: 0 };
    entry.promise = (async () => {
      const t0 = Date.now();
      const ctx = section.noParams ? { bind: {}, p } : section.prepareBind
        ? { p, bind: {}, cascadeBind: await section.prepareBind(p, (t, b) => runSql(t, b, { signal: ac.signal })) } // a cascading list: only its parents
        : await prepare(report, p, ac.signal);
      const text = typeof section.sql === 'function' ? section.sql(ctx) : section.sql;
      const recordsets = await runSql(text, section.bind ? section.bind(ctx) : ctx.bind, { signal: ac.signal, timeoutMs: section.timeoutMs });
      const data = section.transform ? section.transform(recordsets, ctx) : recordsets.length === 1 ? recordsets[0] : recordsets;
      const out = { data, ms: Date.now() - t0, at: new Date().toISOString() };
      cache.set(key, out, ttl);
      return out;
    })();
    cache.inflight.set(key, entry);
    entry.promise.finally(() => cache.inflight.delete(key)).catch(() => {});
  }
  entry.waiters++;
  entry.started ??= Date.now();
  let onAbort, timer, answered = false;
  const aborted = new Promise((_, reject) => {
    onAbort = () => { if (answered) return; answered = true; if (--entry.waiters === 0) entry.ac.abort(); reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })); };
    if (signal?.aborted) onAbort(); else signal?.addEventListener('abort', onAbort, { once: true });
  });
  aborted.catch(() => {});
  // still running after waitMs: answer "pending" (the query keeps running, the browser asks again)
  const later = new Promise((r) => { timer = setTimeout(() => r(PENDING), Math.min(waitMs, 2147483647)); });
  try {
    const r = await Promise.race([entry.promise, aborted, later]);
    if (r === PENDING) { answered = true; entry.waiters--; return { pending: true, seconds: Math.round((Date.now() - entry.started) / 1000) }; }
    answered = true;
    return r;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}
const PENDING = Symbol('pending');
