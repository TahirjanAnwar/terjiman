// The page's texts in five languages: locales/*.json (where the desktop app has the same text, it is the same).
export const LANGUAGE_ORDER = ['en', 'ug', 'tr', 'ar', 'nl'];
export const RTL = new Set(['ug', 'ar']);
const IS_MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');

let locales = {};
let strings = {};
export let lang = 'en';

export async function loadLocales() {
  const loaded = await Promise.all(LANGUAGE_ORDER.map(async code => {
    try {
      const response = await fetch(`locales/${code}.json`);
      return [code, response.ok ? await response.json() : {}];
    } catch {
      return [code, {}];
    }
  }));
  locales = Object.fromEntries(loaded);
}

export function setLanguage(code) {
  lang = locales[code] && Object.keys(locales[code]).length ? code : 'en';
  strings = { ...locales.en, ...locales[lang] };
  document.documentElement.lang = lang;
  document.documentElement.dir = RTL.has(lang) ? 'rtl' : 'ltr';
}

export const hasText = name => Object.prototype.hasOwnProperty.call(strings, name);

/** The text called name in the page's language, with {placeholders} filled in. */
export function t(name, args = {}) {
  let text = hasText(name) ? strings[name] : name;
  for (const [key, value] of Object.entries(args)) text = text.split(`{${key}}`).join(String(value));
  if (IS_MAC) text = text.split('Ctrl+').join('⌘');      // Mac and iPhone keyboards copy and paste with ⌘
  return text;
}

export const languageName = code => t(`lang_${code}`);
/** A language's name in itself (for choosing the page's language). */
export const ownName = code => (locales[code] && locales[code]._language_name) || code;
