// The 18 locales of the globalization package (v2.7.0), their default formats, and how a company's
// webapp.clientmaster.Country becomes a locale. Shared by the server and the screen.

export const DEFAULT_LANG = 'en-IN';

// grouped for the language menu: India (primary 5) -> India (others) -> International (top 5) -> International (others)
export const LOCALES = [
  { code: 'en-IN', label: 'English', english: 'English', rtl: false, group: 'india' },
  { code: 'hi-IN', label: 'हिन्दी', english: 'Hindi', rtl: false, group: 'india' },
  { code: 'te-IN', label: 'తెలుగు', english: 'Telugu', rtl: false, group: 'india' },
  { code: 'ta-IN', label: 'தமிழ்', english: 'Tamil', rtl: false, group: 'india' },
  { code: 'kn-IN', label: 'ಕನ್ನಡ', english: 'Kannada', rtl: false, group: 'india' },
  { code: 'mr-IN', label: 'मराठी', english: 'Marathi', rtl: false, group: 'india-other' },
  { code: 'bn-IN', label: 'বাংলা', english: 'Bengali', rtl: false, group: 'india-other' },
  { code: 'gu-IN', label: 'ગુજરાતી', english: 'Gujarati', rtl: false, group: 'india-other' },
  { code: 'ml-IN', label: 'മലയാളം', english: 'Malayalam', rtl: false, group: 'india-other' },
  { code: 'pa-IN', label: 'ਪੰਜਾਬੀ', english: 'Punjabi', rtl: false, group: 'india-other' },
  { code: 'or-IN', label: 'ଓଡ଼ିଆ', english: 'Odia', rtl: false, group: 'india-other' },
  { code: 'ur-IN', label: 'اردو', english: 'Urdu', rtl: true, group: 'india-other' },
  { code: 'ar-AE', label: 'العربية', english: 'Arabic', rtl: true, group: 'international' },
  { code: 'fr-FR', label: 'Français', english: 'French', rtl: false, group: 'international' },
  { code: 'es-ES', label: 'Español', english: 'Spanish', rtl: false, group: 'international' },
  { code: 'de-DE', label: 'Deutsch', english: 'German', rtl: false, group: 'international' },
  { code: 'it-IT', label: 'Italiano', english: 'Italian', rtl: false, group: 'international' },
  { code: 'el-GR', label: 'Ελληνικά', english: 'Greek', rtl: false, group: 'international-other' },
];
export const LOCALE_CODES = new Set(LOCALES.map((l) => l.code));
export const isRtl = (code) => !!LOCALES.find((l) => l.code === code)?.rtl;

const f = (lang_code, currency_code, currency_symbol, currency_position, thousands_sep, decimal_sep, date_format, first_day_of_week = 1) =>
  ({ lang_code, currency_code, currency_symbol, currency_position, thousands_sep, decimal_sep, decimal_places: 2, date_format, time_format: 'HH:mm', first_day_of_week });
const INR = (c) => f(c, 'INR', '₹', 'prefix', ',', '.', 'DD/MM/YYYY');
/** same rows as server/sql/master/03_globalization.sql seeds into webapp.tbl_locale_formats (used when there is no master database) */
export const DEFAULT_FORMATS = [
  ...['en-IN', 'hi-IN', 'te-IN', 'ta-IN', 'kn-IN', 'mr-IN', 'bn-IN', 'gu-IN', 'ml-IN', 'pa-IN', 'or-IN', 'ur-IN'].map(INR),
  f('ar-AE', 'AED', 'د.إ', 'suffix', ',', '.', 'DD/MM/YYYY', 6),
  f('fr-FR', 'EUR', '€', 'suffix', ' ', ',', 'DD/MM/YYYY'),
  f('es-ES', 'EUR', '€', 'suffix', '.', ',', 'DD/MM/YYYY'),
  f('de-DE', 'EUR', '€', 'suffix', '.', ',', 'DD.MM.YYYY'),
  f('it-IT', 'EUR', '€', 'suffix', '.', ',', 'DD/MM/YYYY'),
  f('el-GR', 'EUR', '€', 'suffix', '.', ',', 'DD/MM/YYYY'),
];

// clientmaster.Country may hold a locale (ar-AE), a language (ar), a 2/3-letter country (AE, ARE), a dialling code (971)
// or a country name (India, UAE, United Arab Emirates, Dubai, Saudi Arabia, France, Germany ...)
const BY_COUNTRY = { IN: 'en-IN', IND: 'en-IN', 91: 'en-IN', AE: 'ar-AE', ARE: 'ar-AE', 971: 'ar-AE', SA: 'ar-AE', SAU: 'ar-AE', 966: 'ar-AE',
  FR: 'fr-FR', FRA: 'fr-FR', 33: 'fr-FR', ES: 'es-ES', ESP: 'es-ES', 34: 'es-ES', DE: 'de-DE', DEU: 'de-DE', 49: 'de-DE',
  IT: 'it-IT', ITA: 'it-IT', 39: 'it-IT', GR: 'el-GR', GRC: 'el-GR', 30: 'el-GR',
  INDIA: 'en-IN', BHARAT: 'en-IN', UAE: 'ar-AE', 'U.A.E': 'ar-AE', 'U.A.E.': 'ar-AE', 'UNITED ARAB EMIRATES': 'ar-AE', DUBAI: 'ar-AE', 'ABU DHABI': 'ar-AE',
  SHARJAH: 'ar-AE', 'SAUDI ARABIA': 'ar-AE', KSA: 'ar-AE', FRANCE: 'fr-FR', SPAIN: 'es-ES', GERMANY: 'de-DE', ITALY: 'it-IT', GREECE: 'el-GR' };
/** a clientmaster.Country value -> one of the 18 locale codes (unknown or empty -> en-IN) */
export function resolveLocale(raw) {
  const s = String(raw ?? '').trim().replace('_', '-');
  if (!s) return DEFAULT_LANG;
  const exact = LOCALES.find((l) => l.code.toLowerCase() === s.toLowerCase());
  if (exact) return exact.code;
  const up = s.toUpperCase().replace(/^\+/, '').replace(/\s+/g, ' ');
  if (BY_COUNTRY[up]) return BY_COUNTRY[up];
  const lang = LOCALES.find((l) => l.code.slice(0, 2).toLowerCase() === s.slice(0, 2).toLowerCase() && /^[a-z]{2}(-|$)/i.test(s));
  return lang ? lang.code : DEFAULT_LANG;
}
