// GET /api/setup/status  -> pre-run progress of the signed-in tenant
// POST /api/setup/run    -> run it again now (force=1: reinstall every report)
import { Router } from 'express';
import { currentTenant } from '../tenant/context.js';
import { setupStatus, startPrerun } from './prerun.js';

export function setupRouter() {
  const r = Router();
  const view = (st) => ({ state: st.state, total: st.total, done: st.done, error: st.error, at: st.at, finished: st.finished, items: st.items });
  r.get('/status', (req, res) => res.json(view(setupStatus(currentTenant()?.key || '_'))));
  r.post('/run', (req, res) => { startPrerun(currentTenant(), { force: req.query.force === '1' }); res.json(view(setupStatus(currentTenant()?.key || '_'))); });
  return r;
}
