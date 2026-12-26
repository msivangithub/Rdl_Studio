// 401 anywhere = the session ended: the app shows the login screen again.
const handle = async (r) => {
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !r.url.includes('/api/auth/')) window.dispatchEvent(new Event('auth:lost'));
  if (!r.ok) throw Object.assign(new Error(j.error || `${r.status} ${r.statusText}`), { status: r.status, code: j.code, clash: j.clash });
  return j;
};
const get = async (url, signal) => handle(await fetch(url, { signal, credentials: 'same-origin' }));
const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(Object.assign(new Error('Cancelled'), { name: 'AbortError' })); }, { once: true });
});
// The server answers { pending: true, seconds } while the report's data is still loading (so no request ever
// runs long enough for a proxy to cut it into a 504); ask again until the data is there.
async function getSection(url, signal, onWait) {
  for (;;) {
    const r = await get(url, signal);
    if (!r.pending) return r;
    onWait?.(r.seconds);
    await sleep(1500, signal);
  }
}
const text = async (url) => {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) { const j = await r.json().catch(() => ({})); if (r.status === 401) window.dispatchEvent(new Event('auth:lost')); throw new Error(j.error || `${r.status} ${r.statusText}`); }
  return r.text();
};
const post = async (url, body) => handle(await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }));

const handle_delete = async (url) => handle(await fetch(url, { method: 'DELETE', credentials: 'same-origin' }));

export const api = {
  me: () => get('/api/auth/me'),
  login: (b) => post('/api/auth/login', b),
  logout: () => post('/api/auth/logout'),
  switchTenant: (tenant) => post('/api/auth/switch', { tenant }),
  setup: () => get('/api/setup/status'),
  setupRun: (force) => post('/api/setup/run' + (force ? '?force=1' : '')),
  reports: (signal) => get('/api/reports', signal),
  report: (id, signal) => get(`/api/reports/${id}`, signal),
  section: (report, id, params, signal, onWait) => getSection(`/api/reports/${report}/sections/${id}?` + new URLSearchParams(params), signal, onWait),
  sectionSql: (report, id, params) => get(`/api/reports/${report}/sections/${id}/sql?` + new URLSearchParams(params)),
  dateCheck: (report, params, signal) => get(`/api/reports/${report}/datecheck?` + new URLSearchParams(params), signal),
  exploreFields: (report) => get(`/api/reports/${report}/explore/fields`),
  explore: (report, params, rows, cols, signal, onWait) => getSection(`/api/reports/${report}/explore?` + new URLSearchParams({ ...params, _rows: rows.join(','), _cols: cols.join(',') }), signal, onWait),
  templates: () => get('/api/templates'),
  checkTemplateName: (name, scope, id, signal) => get('/api/templates/check?' + new URLSearchParams({ name, scope, ...(id ? { id } : {}) }), signal),
  saveTemplate: (t) => post('/api/templates', t),
  deleteTemplate: (id, rowVer) => handle_delete(`/api/templates/${id}?` + new URLSearchParams(rowVer ? { rowVer } : {})),
  reconcile: (report, params, signal) => get(`/api/reports/${report}/reconcile?` + new URLSearchParams(params), signal),
  index: (signal) => get('/api/studio/index', signal),
  files: (id, signal) => get(`/api/studio/${id}/files`, signal),
  fileUrl: (id, name, download) => `/api/studio/${id}/files/${name.split('/').map(encodeURIComponent).join('/')}${download ? '?download=1' : ''}`,
  zipUrl: (id) => `/api/studio/${id}/pack.zip`,
  // SQL files panel (read-only)
  source: (id, signal) => get(`/api/reports/${id}/source`, signal),
  sourceObject: (id, name) => get(`/api/reports/${id}/source/object?` + new URLSearchParams({ name })),
  sourceRdlUrl: (id, download) => `/api/reports/${id}/source/rdl${download ? '?download=1' : ''}`,
  sourceRdl: (id) => text(`/api/reports/${id}/source/rdl`),
  fileText: (id, name) => text(`/api/studio/${id}/files/${name.split('/').map(encodeURIComponent).join('/')}`),
};
