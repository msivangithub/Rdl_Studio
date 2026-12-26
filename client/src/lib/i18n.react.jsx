/**
 * i18n.react.jsx: React provider + hooks for i18n.js (from the globalization package's manchala-i18n.react.js).
 *   <I18nProvider apiBase="">…</I18nProvider>
 *   const t = useT();                     t('ui.view_report', 'View report')
 *   const { lang, active, setLang, reset, formatCurrency, formatDate, formatNumber, label } = useI18n();
 *   <LanguageSwitcher companyLocale="ar-AE" />   globe + current language; India / International groups
 * Every consumer re-renders when the language changes, so the components below them show the new texts
 * and formats; nothing is fetched again from the reports.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import ManchalaI18n, { tr } from './i18n.js';

const Ctx = createContext(null);

export function I18nProvider({ apiBase = '', cacheTTLms = 3600000, children }) {
  const [version, setVersion] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const off = ManchalaI18n.subscribe(() => setVersion(ManchalaI18n.version()));
    ManchalaI18n.init({ apiBase, cacheTTLms }).then(() => setReady(true), () => setReady(true));
    return off;
  }, [apiBase, cacheTTLms]);
  const setLang = useCallback((code) => ManchalaI18n.setLang(code), []);
  const reset = useCallback(() => ManchalaI18n.reset(), []);
  const value = useMemo(() => ({
    version, ready,
    lang: ManchalaI18n.currentLang(),
    active: ManchalaI18n.isActive(),
    rtl: ManchalaI18n.isRtl(),
    locales: ManchalaI18n.locales(),
    setLang, reset,
    refresh: () => ManchalaI18n.refresh(),
    t: (k, f, v) => ManchalaI18n.t(k, f, v),
    label: (field, en) => ManchalaI18n.label(field, en),
    formatNumber: (n, o) => ManchalaI18n.formatNumber(n, o),
    formatCurrency: (n, o) => ManchalaI18n.formatCurrency(n, o),
    formatDate: (d, f) => ManchalaI18n.formatDate(d, f),
    formatDateTime: (d) => ManchalaI18n.formatDateTime(d),
  }), [version, ready, setLang, reset]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const fallback = { version: 0, ready: false, lang: 'en-IN', active: false, rtl: false, locales: ManchalaI18n.locales(), setLang: ManchalaI18n.setLang, reset: ManchalaI18n.reset, refresh: ManchalaI18n.refresh,
  t: ManchalaI18n.t, label: ManchalaI18n.label, formatNumber: ManchalaI18n.formatNumber, formatCurrency: ManchalaI18n.formatCurrency, formatDate: ManchalaI18n.formatDate, formatDateTime: ManchalaI18n.formatDateTime };
export function useI18n() { return useContext(Ctx) || fallback; }
export function useT() { return useI18n().t; }

const GROUPS = [['india', 'India', 'india'], ['india-other', 'India', 'india'], ['international', 'International', 'international'], ['international-other', 'International', 'international']];

/**
 * The language menu. Nothing changes until the user picks a language here (on demand).
 * companyLocale: the signed-in company's locale (webapp.clientmaster.Country), offered first.
 */
export function LanguageSwitcher({ companyLocale, className = '' }) {
  const { lang, active, locales, setLang, reset } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  const cur = locales.find((l) => l.code === lang);
  const company = locales.find((l) => l.code === companyLocale);
  const pick = async (code) => { setBusy(true); try { await setLang(code); } finally { setBusy(false); setOpen(false); } };
  const item = (l, extra) => (
    <li key={(extra ? 'c-' : '') + l.code}>
      <button type="button" role="menuitemradio" aria-checked={active && lang === l.code} lang={l.code} dir={l.rtl ? 'rtl' : 'ltr'} onClick={() => pick(l.code)}>
        <span className="lang-native">{l.label}</span>
        <span className="lang-en" dir="ltr">{l.english || l.code}{l.rtl ? ' (RTL)' : ''}{extra ? ' · ' + extra : ''}</span>
      </button>
    </li>
  );
  const shownGroups = [];
  for (const [g, title, key] of GROUPS) {
    const items = locales.filter((l) => (l.group || 'india') === g);
    if (!items.length) continue;
    const last = shownGroups[shownGroups.length - 1];
    if (last && last.title === title) last.items.push(...items); else shownGroups.push({ title, key, items: [...items] });
  }
  return (
    <div className={'lang-switch ' + className + (open ? ' open' : '')} ref={box}>
      <button type="button" className="lang-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} title={tr('language', 'Language')}>
        <span className="globe" aria-hidden="true">🌐</span>
        <span className="lang-cur">{active && cur ? cur.label : tr('language', 'Language')}</span>
        {active && cur?.rtl && <span className="note">RTL</span>}
        <span className="ms-caret" aria-hidden="true">{busy ? '…' : '▾'}</span>
      </button>
      {open && (
        <div className="lang-pop" role="menu" aria-label={tr('language', 'Language')}>
          <ul>
            <li><button type="button" role="menuitemradio" aria-checked={!active} onClick={() => { reset(); setOpen(false); }}><span className="lang-native">{tr('app_default', 'App default (no change)')}</span><span className="lang-en">English · Rs · DD-MM-YYYY</span></button></li>
            {company && item(company, tr('company_language', 'Company language'))}
          </ul>
          {shownGroups.map((g) => (
            <React.Fragment key={g.title}>
              <h5>{tr(g.key, g.title)}</h5>
              <ul>{g.items.map((l) => item(l))}</ul>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
