// Sign-in (multi-tenant mode): login + password checked against the master database; a login with
// several company databases picks one. Mobile first: one column, large touch targets, native keyboards.
import React, { useState } from 'react';
import { APP_VERSION } from '../../shared/version.js';
import { api } from './lib/api.js';
import ThemePicker from './components/ThemePicker.jsx';
import ManchalaI18n, { tr } from './lib/i18n.js';
import { LanguageSwitcher } from './lib/i18n.react.jsx';
import { TRANSLATIONS } from './lib/i18nConfig.js';

// Sign-in texts: the shipped translations (no server needed), then the package's static portal texts (Option C)
function lt(key, portalKey, en) {
  const v = tr(key, '');
  if (v) return v;
  if (ManchalaI18n.isActive() && portalKey) { const p = TRANSLATIONS[ManchalaI18n.currentLang().slice(0, 2)]?.[portalKey]; if (p) return p; }
  return en;
}

export default function Login({ onDone }) {
  const [f, setF] = useState({ login: '', password: '' });
  const [tenants, setTenants] = useState(null);
  const [tenant, setTenant] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const r = await api.login({ ...f, tenant: tenants ? tenant : undefined });
      if (r.needTenant) { setTenants(r.tenants); setTenant(r.tenants[0]); }
      else onDone(r);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };

  return (
    <main className="login">
      <div className="login-tools"><LanguageSwitcher /><ThemePicker /></div>
      <form className="login-card" onSubmit={submit}>
        <h1>Reports</h1>
        <p className="note">{lt('sign_in_hint', null, 'Sign in with your company login.')}</p>
        {!tenants ? (
          <>
            <label>{lt('login', 'usernamePlaceholder', 'Login')}<input name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck="false" required value={f.login} onChange={(e) => setF({ ...f, login: e.target.value })} /></label>
            <label>{lt('password', 'passwordPlaceholder', 'Password')}<input name="password" type="password" autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
          </>
        ) : (
          <fieldset className="tenants">
            <legend>{lt('choose_company', 'selectCompany', 'Choose a company')}</legend>
            {tenants.map((t) => <label key={t} className="radio"><input type="radio" name="tenant" value={t} checked={tenant === t} onChange={() => setTenant(t)} />{t}</label>)}
          </fieldset>
        )}
        {err && <p className="note sec-err" role="alert">{err}</p>}
        <button className="pri" type="submit" disabled={busy}>{busy ? lt('signing_in', 'signingIn', 'Signing in…') : tenants ? lt('open', null, 'Open') : lt('sign_in', 'signInBtn', 'Sign in')}</button>
        {tenants && <button type="button" onClick={() => { setTenants(null); setErr(''); }}>{lt('back', 'backToLogin', 'Back')}</button>}
        <p className="note side-ver">{lt('version', null, 'Version')} {APP_VERSION}</p>
      </form>
    </main>
  );
}
