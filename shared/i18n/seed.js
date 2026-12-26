// The translations the app ships (reports-seed.json) as rows and as a flat dictionary.
// English labels are not shipped: in English the reports keep their own labels.

/** -> [{ scope, key, lang_code, value }] */
export function seedRows(seed) {
  const out = [];
  for (const scope of ['ui', 'labels']) {
    for (const [key, vals] of Object.entries(seed[scope] || {})) {
      seed.langs.forEach((lang, i) => {
        if (scope === 'labels' && lang === 'en-IN') return;
        if (vals[i] != null && vals[i] !== '') out.push({ scope, key, lang_code: lang, value: String(vals[i]) });
      });
    }
  }
  return out;
}

/** -> { 'ui.view_report': '...', 'labels.netsales': '...' } for one language */
export function seedFlat(seed, lang) {
  const i = seed.langs.indexOf(lang), out = {};
  if (i < 0) return out;
  for (const scope of ['ui', 'labels']) {
    if (scope === 'labels' && lang === 'en-IN') continue;
    for (const [key, vals] of Object.entries(seed[scope] || {})) if (vals[i]) out[scope + '.' + key] = vals[i];
  }
  return out;
}

/** the key a label is looked up by in scope "labels": lower case, letters and digits only (Net sales -> netsales) */
export const labelKey = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
