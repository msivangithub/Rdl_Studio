// Report mode (default, what clients see) vs Developer mode (opt-in, admins only).
// Purely a screen setting: the server still guards the Designer and RDL Studio.
// Kept per browser in localStorage `rdl_dev_mode`.
import { useSyncExternalStore } from 'react';

const KEY = 'rdl_dev_mode';
let allowed = false; // set by the app shell from /api/auth/me
const subs = new Set();
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
let wanted = read();
const emit = () => subs.forEach((f) => f());

/** may this user switch to developer mode? (single database, STUDIO_ADMINS, or user type ADMIN) */
export function setDevAllowed(v) { if (allowed !== !!v) { allowed = !!v; emit(); } }
export const devAllowed = () => allowed;
/** developer mode is on (and allowed) */
export const isDev = () => allowed && wanted;
export function setDev(on) {
  wanted = !!on;
  try { on ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* private mode */ }
  emit();
}
const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY) { wanted = read(); emit(); } });

/** [dev, setDev, allowed] — re-renders on a switch */
export function useDevMode() {
  const dev = useSyncExternalStore(subscribe, isDev);
  const can = useSyncExternalStore(subscribe, devAllowed);
  return [dev, setDev, can];
}

/** can this signed-in user use developer mode? same rule as the Designer guard, plus user type ADMIN */
export const canUseDev = (me) => !me?.auth || !!me?.studioAdmin || String(me?.user?.type || '').toUpperCase() === 'ADMIN';
