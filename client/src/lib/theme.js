// Appearance: light / dark / follow the device, accent colour, density, and whether
// reports drawn from RDL files keep their original SSRS colours.
// Kept in this browser (localStorage) and, once signed in, per login.
import { useEffect, useState } from 'react';

export const ACCENTS = [
  ['blue', 'Blue', '#2563eb'], ['indigo', 'Indigo', '#4f46e5'], ['violet', 'Violet', '#7c3aed'],
  ['teal', 'Teal', '#0f766e'], ['emerald', 'Emerald', '#047857'], ['rose', 'Rose', '#e11d48'],
  ['amber', 'Amber', '#b45309'], ['graphite', 'Graphite', '#1f2937'],
];
const DEFAULT = { mode: 'system', accent: 'blue', density: 'comfortable', rdlOriginal: false };
const BASE_KEY = 'rdl.theme';
let userKey = null;
let prefs = load(BASE_KEY);
const subs = new Set();

function load(key) {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return { ...DEFAULT }; }
}
const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
export const isDark = () => prefs.mode === 'dark' || (prefs.mode === 'system' && !!mq?.matches);

function apply() {
  const el = document.documentElement;
  if (prefs.mode === 'system') delete el.dataset.theme; else el.dataset.theme = prefs.mode;
  if (prefs.accent === 'blue') delete el.dataset.accent; else el.dataset.accent = prefs.accent;
  if (prefs.density === 'compact') el.dataset.density = 'compact'; else delete el.dataset.density;
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = isDark() ? '#0d1117' : '#f6f7f9';
  el.style.colorScheme = isDark() ? 'dark' : 'light';
  subs.forEach((f) => f(prefs));
}
mq?.addEventListener?.('change', () => prefs.mode === 'system' && apply());

export function getTheme() { return prefs; }
export function setTheme(patch) {
  prefs = { ...prefs, ...patch };
  const s = JSON.stringify(prefs);
  try { localStorage.setItem(BASE_KEY, s); if (userKey) localStorage.setItem(userKey, s); } catch { /* private mode */ }
  apply();
}
/** After sign-in: switch to that login's saved appearance, if it has one. */
export function useThemeFor(login) {
  useEffect(() => {
    if (!login) return;
    userKey = BASE_KEY + '.' + login;
    if (localStorage.getItem(userKey)) { prefs = load(userKey); apply(); } else setTheme({});
    return () => { userKey = null; };
  }, [login]);
}
export function useTheme() {
  const [p, setP] = useState(prefs);
  useEffect(() => { subs.add(setP); return () => subs.delete(setP); }, []);
  return [p, setTheme];
}
apply();
