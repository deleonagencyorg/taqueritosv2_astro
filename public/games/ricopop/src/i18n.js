// Idioma: ?lang= na URL ou escolha salva do jogador. Padrao: espanhol.
import { DICT, HTML_LANG, LANGS, NUMBER_LOCALE } from './locales.js';

export { LANGS };

const KEY = 'ricopop.lang';

function pick(raw) {
  if (!raw) return null;
  const code = String(raw).toLowerCase().slice(0, 2);
  return DICT[code] ? code : null;
}

function detect() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { /* sem armazenamento */ }
  const param = new URLSearchParams(location.search).get('lang');
  return pick(param) || pick(saved) || 'es';
}

export let lang = detect();

export function setLang(code) {
  if (!DICT[code]) return;
  lang = code;
  try { localStorage.setItem(KEY, JSON.stringify(code)); } catch { /* sem armazenamento */ }
  document.documentElement.lang = HTML_LANG[lang] || 'en';
}

export function t(key, vars) {
  let s = DICT[lang][key] ?? DICT.en[key] ?? key;
  if (vars) for (const k of Object.keys(vars)) s = s.replace(`{${k}}`, vars[k]);
  return s;
}

export function formatNumber(n) {
  return Math.round(n).toLocaleString(NUMBER_LOCALE[lang] || 'en-US');
}

/** Preenche os elementos com data-i18n (texto) e data-i18n-aria (rotulo). */
export function applyTexts(root = document) {
  document.documentElement.lang = HTML_LANG[lang] || 'en';
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
  for (const el of root.querySelectorAll('[data-i18n-ph]')) el.setAttribute('placeholder', t(el.dataset.i18nPh));
}
