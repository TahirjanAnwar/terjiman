// Terjiman Web: write in your own language, send it in English (or Turkish, Arabic, Dutch).
// The page of the desktop app's box: type, and three versions appear, each with its meaning in your language;
// tap one to copy it. "Read a message" translates a message you got, and your reply is made to fit it.
// Without a Claude key the free Google Translate is used. The key and the settings stay on this device.
import { ClaudeEngine, GoogleEngine, DemoEngine, EngineError, checkKey } from './engine.js';
import { LANGUAGE_ORDER, RTL, loadLocales, setLanguage, t, hasText, languageName, ownName, lang } from './i18n.js';
import { VERSION } from './version.js';
import * as updates from './update.js';

const SETTINGS_STORE = 'terjiman.settings';
const KEY_STORE = 'terjiman.key';
const TYPING_PAUSE_MS = 900;        // translate when the writer stops typing for this long
const GOOGLE_PAUSE_MS = 500;        // Google answers in well under a second and costs nothing, so it can ask sooner
const UYGHUR_LETTERS = /[ەۆۇۈۋېڭھ]/;     // letters only Uyghur uses
const PARAMS = new URLSearchParams(location.search);
const DEMO = PARAMS.has('demo');       // ?demo=1: canned answers, no internet (for tests)
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

const $ = id => document.getElementById(id);
const input = $('input');
const readInput = $('readInput');

// ---------------------------------------------------------------- settings and the key

function guessTarget() {
  for (const code of navigator.languages || [navigator.language || '']) {
    const short = String(code).slice(0, 2).toLowerCase();
    if (['en', 'tr', 'ar', 'nl'].includes(short)) return short;
  }
  return 'en';
}

const DEFAULTS = { language: 'ug', quality: 'best', mine: 'ug', target: guessTarget() };

function loadSettings() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(SETTINGS_STORE) || '{}') || {}; } catch { /* broken: defaults */ }
  const s = { ...DEFAULTS, ...saved };
  for (const name of ['language', 'mine', 'target']) if (!LANGUAGE_ORDER.includes(s[name])) s[name] = DEFAULTS[name];
  if (!['best', 'fast', 'google'].includes(s.quality)) s.quality = DEFAULTS.quality;
  if (s.mine === s.target) s.target = s.mine === 'en' ? 'tr' : 'en';
  return s;
}

const S = loadSettings();
const storeSettings = () => { try { localStorage.setItem(SETTINGS_STORE, JSON.stringify(S)); } catch { /* private mode */ } };
let key = '';
try { key = localStorage.getItem(KEY_STORE) || ''; } catch { /* private mode */ }

/** best, fast or google. Without a Claude key Terjiman uses the free Google Translate, so it works for everyone. */
function quality() {
  if (S.quality === 'google' || !(DEMO || key)) return 'google';
  return S.quality;
}
/** True when Google is used only because there is no Claude key (then the page says how to get better). */
const freeByDefault = () => S.quality !== 'google' && !(DEMO || key);

const demo = new DemoEngine();
const google = new GoogleEngine();
let claude = null;
function engineFor(q) {
  if (DEMO) return demo;
  if (q === 'google') return google;
  if (!claude || claude.key !== key) claude = new ClaudeEngine(key);
  return claude;
}

function errorText(error) {
  if (!(error instanceof EngineError)) error = new EngineError('generic', String((error && error.message) || error));
  const name = `err_${error.kind}`;
  return t(hasText(name) ? name : 'err_generic', { detail: error.detail || error.kind });
}

// ---------------------------------------------------------------- small helpers

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children);
  return el;
}

/** Puts people's text (never read as HTML) in an element, in the Uyghur font when it is Uyghur. */
function setContent(el, text, error = false) {
  el.textContent = text;
  el.classList.toggle('uy', UYGHUR_LETTERS.test(text));
  el.classList.toggle('error', error);
  el.hidden = !text;
}

function paintFont(area) {
  const text = area.value;
  area.classList.toggle('uy', UYGHUR_LETTERS.test(text) || (!text.trim() && lang === 'ug'));
}

function fit(area) {
  area.style.height = 'auto';
  const most = Math.max(140, window.innerHeight * 0.42);
  area.style.height = Math.min(area.scrollHeight + 2, most) + 'px';
}

/** Phones and tablets without a mouse: Enter makes a new line there, and a tap copies. */
const touchOnly = () => matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;

let toastTimer = 0;
function toast(text, error = false, ms = 2800) {
  const el = $('toast');
  el.textContent = text;
  el.classList.toggle('error', error);
  el.classList.toggle('uy', UYGHUR_LETTERS.test(text));
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function showStatus(text, error = false) {
  const el = $('status');
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle('error', error);
}

// ---------------------------------------------------------------- the versions

const cards = [0, 1, 2].map(index => {
  const tag = h('span', { class: 'tag' });
  const num = h('span', { class: 'num' }, String(index + 1));
  const text = h('div', { class: 'text content', dir: 'auto' });
  const meaning = h('div', { class: 'meaning content', dir: 'auto' });
  const share = h('button', { class: 'share', type: 'button' });
  const el = h('div', { class: 'card', role: 'button', tabindex: '0', hidden: true },
    h('div', { class: 'cardTop' }, tag, num), text, meaning, share);
  el.addEventListener('click', event => {
    if (event.target.closest('.share')) return;
    if (String(window.getSelection ? window.getSelection() : '').trim()) return;   // selecting text to copy it by hand
    pick(index);
  });
  el.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(index); }
  });
  share.addEventListener('click', event => { event.stopPropagation(); shareVersion(index); });
  $('cards').append(el);
  return { el, tag, text, meaning, share };
});

function showResult(data, final) {
  data = data || {};
  const versions = data.versions || [];
  const mode = data.mode || '';
  const modeText = mode && versions.length ? t(`mode_${mode}`, { target: languageName(S.target) }) : '';
  $('mode').textContent = modeText;
  $('mode').hidden = !modeText;
  cards.forEach((card, i) => {
    const version = versions[i];
    card.el.hidden = !version;
    if (!version) return;
    card.tag.textContent = version.style ? t(`style_${version.style}`) : '';
    setContent(card.text, version.text);
    setContent(card.meaning, version.meaning ? '✓  ' + version.meaning : '');
    card.el.classList.toggle('ready', final);
    card.el.setAttribute('aria-disabled', final ? 'false' : 'true');
    card.el.classList.remove('copied');
  });
  // Google sends English back as it was typed: say why there is no correction.
  const note = data.note || (mode === 'same' ? t('google_no_grammar') : '');
  setContent($('note'), final ? note : '');
}

const clearResult = () => showResult(null, false);

// ---------------------------------------------------------------- writing: translate while the writer types

const cache = new Map();
let shownKey = null;        // the finished result on the screen
let runningKey = null;      // the request that is running
let writeController = null;
let writeJob = 0;
let pauseTimer = 0;
let received = '';          // the message the writer replies to ("Read a message")
let partialFrame = 0;
let partialData = null;
let pending = null;          // a copy that waits for the translation (Enter pressed early)

const cacheKey = text => JSON.stringify([text.trim(), S.mine, S.target, quality(), received]);

function remember(k, result) {
  cache.set(k, result);
  if (cache.size > 60) cache.delete(cache.keys().next().value);
}

function showFinal(k) {
  cancelAnimationFrame(partialFrame);
  partialFrame = 0;
  shownKey = k;
  showStatus('');
  showResult(cache.get(k), true);
}

function cancelWrite() {
  if (writeController) writeController.abort();
  writeController = null;
  runningKey = null;
}

function textChanged() {
  failPendingCopy();
  clearTimeout(pauseTimer);
  const text = input.value;
  if (!text.trim()) {
    cancelWrite();
    shownKey = null;
    clearResult();
    showStatus('');
    return;
  }
  const k = cacheKey(text);
  if (cache.has(k)) { showFinal(k); return; }
  pauseTimer = setTimeout(() => requestWrite(input.value), quality() === 'google' ? GOOGLE_PAUSE_MS : TYPING_PAUSE_MS);
}

function requestWrite(raw) {
  const text = raw.trim();
  if (!text) return;
  const k = cacheKey(text);
  if (cache.has(k)) { showFinal(k); return; }
  if (runningKey === k) return;
  cancelWrite();
  const job = ++writeJob;
  const controller = new AbortController();
  writeController = controller;
  runningKey = k;
  showStatus(t(pending ? 'copying' : 'translating'));
  const q = quality();
  const { mine, target } = S;
  engineFor(q).write(text, {
    mine, target, quality: q, received, signal: controller.signal,
    onPartial: partial => {
      if (job !== writeJob || !runningKey || shownKey === cacheKey(input.value)) return;
      partialData = partial;
      if (!partialFrame) {
        partialFrame = requestAnimationFrame(() => {
          partialFrame = 0;
          if (job === writeJob && runningKey) showResult(partialData, false);
        });
      }
    },
  }).then(result => {
    if (result) writeDone(job, k, result);
  }, error => writeFailed(job, error));
}

function writeDone(job, k, result) {
  remember(k, result);
  if (job !== writeJob) return;
  runningKey = null;
  writeController = null;
  if (k === cacheKey(input.value)) {
    showFinal(k);
    if (pending && result.versions.length) finishPendingCopy(result.versions[0].text);
  }
}

function writeFailed(job, error) {
  if (job !== writeJob || (error && error.name === 'AbortError')) return;
  runningKey = null;
  writeController = null;
  failPendingCopy();
  cancelAnimationFrame(partialFrame);
  partialFrame = 0;
  showStatus(errorText(error), true);
}

// ---------------------------------------------------------------- copying

/** Copies by hand-made selection: the old way, for browsers without the clipboard API. */
function legacyCopy(text) {
  const area = h('textarea', { class: 'offscreen', readonly: true });
  area.value = text;
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  return ok;
}

function flash(index) {
  if (index == null || !cards[index]) return;
  const el = cards[index].el;
  el.classList.add('copied');
  setTimeout(() => el.classList.remove('copied'), 1400);
}

async function copyText(text, index) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    if (!legacyCopy(text)) { toast(t('copy_failed'), true); return false; }
  }
  flash(index);
  toast(t('copied'));
  return true;
}

// Enter before the translation is ready: copy version 1 as soon as it is. Safari (and so every iPhone browser)
// only copies inside the key press, so the copy starts now with a promise of the text.
function startPendingCopy() {
  failPendingCopy();
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  promise.catch(() => {});
  const copy = { resolve, reject, early: false, text: null };
  pending = copy;
  if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) {
    try {
      const item = new ClipboardItem({ 'text/plain': promise.then(text => new Blob([text], { type: 'text/plain' })) });
      copy.early = true;
      navigator.clipboard.write([item]).then(
        () => { flash(0); toast(t('copied')); },
        () => { if (copy.text !== null) copyText(copy.text, 0); });   // not allowed: try the plain way
    } catch {
      copy.early = false;
    }
  }
}

function finishPendingCopy(text) {
  const copy = pending;
  pending = null;
  if (!copy) return;
  copy.text = text;
  if (copy.early) copy.resolve(text);
  else copyText(text, 0);
}

function failPendingCopy() {
  const copy = pending;
  pending = null;
  if (copy) copy.reject(new Error('cancelled'));
}

/** Enter: copy version 1 (when it isn't ready yet, as soon as it is). */
function copyFirst() {
  const text = input.value.trim();
  if (!text) return;
  const k = cacheKey(text);
  const result = cache.get(k);
  if (result) {
    if (result.versions.length) copyText(result.versions[0].text, 0);
    return;
  }
  startPendingCopy();
  clearTimeout(pauseTimer);
  if (runningKey === k) showStatus(t('copying'));
  else requestWrite(text);
}

/** A tap on a version (or Enter on it): copy it. */
function pick(index) {
  const result = cache.get(cacheKey(input.value));
  if (result && result.versions[index]) copyText(result.versions[index].text, index);
}

function shareVersion(index) {
  const result = cache.get(cacheKey(input.value));
  if (result && result.versions[index] && navigator.share) navigator.share({ text: result.versions[index].text }).catch(() => {});
}

// ---------------------------------------------------------------- reading a message the writer got

let readController = null;
let readJob = 0;
let lastRead = '';

function openRead() {
  $('readPanel').hidden = false;
  readInput.focus();
}

function readMessage(raw) {
  const text = (raw || '').trim();
  const out = $('readOut');
  if (!text) { setContent(out, t('nothing_to_read'), true); return; }
  if (text === lastRead) return;           // the same message again (pasted, then Translate)
  if (readController) readController.abort();
  const job = ++readJob;
  const controller = new AbortController();
  readController = controller;
  lastRead = text;
  received = text;
  setContent(out, t('reading'));
  out.classList.add('waiting');
  $('replyHint').hidden = true;
  const q = quality();
  engineFor(q).read(text, {
    mine: S.mine, target: S.target, quality: q, signal: controller.signal,
    onText: soFar => { if (job === readJob && soFar.trim()) { setContent(out, soFar); out.classList.remove('waiting'); } },
  }).then(answer => {
    if (job !== readJob || answer == null) return;
    readController = null;
    setContent(out, answer);
    out.classList.remove('waiting');
    $('replyHint').hidden = false;
  }, error => {
    if (job !== readJob || (error && error.name === 'AbortError')) return;
    readController = null;
    lastRead = '';
    setContent(out, errorText(error), true);
    out.classList.remove('waiting');
  });
  if (input.value.trim()) textChanged();     // the reply now has a message to fit
}

function closeRead() {
  if (readController) readController.abort();
  readController = null;
  readJob++;
  received = '';
  lastRead = '';
  $('readPanel').hidden = true;
  readInput.value = '';
  fit(readInput);
  setContent($('readOut'), '');
  $('replyHint').hidden = true;
  if (input.value.trim()) textChanged();
}

async function pasteMessage() {
  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch {
    toast(t('paste_failed'), true);
    readInput.focus();
    return;
  }
  if (!text.trim()) { toast(t('nothing_to_read'), true); return; }
  readInput.value = text;
  fit(readInput);
  paintFont(readInput);
  readMessage(text);
}

// ---------------------------------------------------------------- settings

function say(text, error = false) {
  const el = $('sMessage');
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle('error', error);
}

function fillSelect(select, codes, label, current) {
  select.replaceChildren(...codes.map(code => h('option', { value: code }, label(code))));
  select.value = current;
}

function openSettings() {
  fillSelect($('sTarget'), LANGUAGE_ORDER, languageName, S.target);
  fillSelect($('sMine'), LANGUAGE_ORDER, languageName, S.mine);
  fillSelect($('sLang'), LANGUAGE_ORDER, ownName, S.language);
  for (const radio of document.querySelectorAll('input[name="quality"]')) radio.checked = radio.value === S.quality;
  $('sKey').value = '';
  paintKey();
  $('sVersion').textContent = t('upd_version', { version: VERSION });
  paintUpdateButton();
  paintInstall();
  say('');
  $('settings').hidden = false;
  document.body.classList.add('noscroll');
  if (!touchOnly()) $('sTarget').focus({ preventScroll: true });
}

function closeSettings() {
  $('settings').hidden = true;
  document.body.classList.remove('noscroll');
}

function paintKey() {
  $('sKey').placeholder = key ? t('key_placeholder_saved') : t('key_placeholder_new');
  $('sKeyRemove').hidden = !key;
}

const typedKey = () => $('sKey').value.replace(/\s+/g, '');

async function checkTypedKey() {
  const k = typedKey() || key;
  if (!k) { say(t('key_missing'), true); return; }
  if (DEMO) { say(t('key_ok')); return; }
  say(t('key_checking'));
  $('sKeyCheck').disabled = true;
  try {
    await checkKey(k);
    say(t('key_ok'));
  } catch (error) {
    say(errorText(error), true);
  } finally {
    $('sKeyCheck').disabled = false;
  }
}

function removeKey() {
  try { localStorage.removeItem(KEY_STORE); } catch { /* private mode */ }
  key = '';
  claude = null;
  cache.clear();
  shownKey = null;
  $('sKey').value = '';
  paintKey();
  paintBanner();
  say(t('key_removed'));
}

function saveSettings() {
  const mine = $('sMine').value, target = $('sTarget').value;
  if (mine === target) { say(t('same_lang', { mine: t('mine_label'), target: t('target_label') }), true); return; }
  const typed = typedKey();
  if (typed) {
    try {
      localStorage.setItem(KEY_STORE, typed);
    } catch {
      say(t('err_generic', { detail: 'localStorage' }), true);
      return;
    }
    key = typed;
  }
  const before = [S.mine, S.target, quality()].join();
  const chosen = document.querySelector('input[name="quality"]:checked');
  S.quality = chosen ? chosen.value : S.quality;
  S.mine = mine;
  S.target = target;
  S.language = $('sLang').value;
  storeSettings();
  closeSettings();
  applyLanguage();
  // The results are kept by language and quality, so only a real change asks again.
  if (received && before !== [S.mine, S.target, quality()].join()) { lastRead = ''; readMessage(received); }
  else if (input.value.trim()) textChanged();
}

// ---------------------------------------------------------------- updates and installing

let updateFound = null;

async function runUpdate() {
  toast(t('upd_installing'), false, 60000);
  try {
    await updates.applyUpdate();
  } catch {
    toast(t('upd_failed'), true);
  }
}

function paintUpdate() {
  const button = $('updateBtn');
  button.hidden = !updates.latest();
  button.textContent = '⟳  ' + t('update_ready');
}

function paintUpdateButton() {
  const button = $('sUpdate');
  const ready = !!(updateFound || updates.latest());
  button.textContent = ready ? t('update_now') : t('check_updates');
  button.classList.toggle('primary', ready);
}

async function checkUpdatesClicked() {
  if (updateFound || updates.latest()) { runUpdate(); return; }
  const button = $('sUpdate');
  button.disabled = true;
  button.textContent = t('key_checking');
  const result = await updates.checkForUpdate();
  button.disabled = false;
  if (result.state === 'available') {
    updateFound = result.version;
    say(t('upd_ready_text', { version: result.version }));
  } else if (result.state === 'current') {
    say(t('upd_latest'));
  } else {
    say(result.state === 'offline' ? t('no_internet') : t('upd_failed'), true);
  }
  paintUpdateButton();
}

function paintInstall() {
  $('sInstall').hidden = !updates.canInstall();
  $('sInstallIos').hidden = !(updates.isIOS() && !updates.isStandalone());
}

// ---------------------------------------------------------------- the page's language

function paintBanner() {
  $('banner').hidden = !freeByDefault();
}

function applyLanguage() {
  setLanguage(S.language);
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-t-placeholder]')) el.placeholder = t(el.dataset.tPlaceholder);
  for (const el of document.querySelectorAll('[data-t-aria]')) {
    el.setAttribute('aria-label', t(el.dataset.tAria));
    el.title = t(el.dataset.tAria);
  }
  document.title = t('app_title') === 'Terjiman' ? 'Terjiman · تەرجىمان' : `${t('app_title')} · Terjiman`;
  input.placeholder = t('placeholder', { mine: languageName(S.mine), target: languageName(S.target) });
  input.lang = S.mine;
  readInput.lang = S.target;
  $('pair').textContent = `${languageName(S.mine)}  ${RTL.has(lang) ? '←' : '→'}  ${languageName(S.target)}`;
  $('hint').textContent = touchOnly() ? t('hint_touch') : t('hint_keys');
  for (const card of cards) {
    card.share.textContent = t('share');
    card.el.setAttribute('aria-label', t('copy'));
  }
  paintFont(input);
  paintFont(readInput);
  paintUpdate();
  paintBanner();
  if (shownKey && cache.has(shownKey)) showResult(cache.get(shownKey), true);
}

// ---------------------------------------------------------------- start

function wire() {
  input.addEventListener('input', () => { fit(input); paintFont(input); textChanged(); });
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !touchOnly()) {
      event.preventDefault();
      copyFirst();
    }
  });
  readInput.addEventListener('input', () => { fit(readInput); paintFont(readInput); });
  readInput.addEventListener('paste', () => setTimeout(() => readMessage(readInput.value), 0));
  readInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !touchOnly()) {
      event.preventDefault();
      readMessage(readInput.value);
    }
  });
  $('readBtn').addEventListener('click', openRead);
  $('readClose').addEventListener('click', closeRead);
  $('readGo').addEventListener('click', () => { lastRead = ''; readMessage(readInput.value); });
  $('readPaste').addEventListener('click', pasteMessage);

  $('settingsBtn').addEventListener('click', openSettings);
  $('bannerBtn').addEventListener('click', openSettings);
  $('pair').addEventListener('click', openSettings);
  $('sCancel').addEventListener('click', closeSettings);
  $('sSave').addEventListener('click', saveSettings);
  $('sKeyCheck').addEventListener('click', checkTypedKey);
  $('sKeyRemove').addEventListener('click', removeKey);
  $('sUpdate').addEventListener('click', checkUpdatesClicked);
  $('sInstall').addEventListener('click', () => updates.install());
  $('settings').addEventListener('click', event => { if (event.target === $('settings')) closeSettings(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('settings').hidden) closeSettings();
  });
  $('updateBtn').addEventListener('click', runUpdate);
  updates.onChange(() => { paintUpdate(); paintUpdateButton(); paintInstall(); });
  window.addEventListener('resize', () => { fit(input); fit(readInput); });
}

async function start() {
  await loadLocales();
  wire();
  applyLanguage();
  $('demo').hidden = !DEMO;
  document.body.classList.toggle('can-share', !!navigator.share && touchOnly());
  fit(input);
  fit(readInput);
  document.body.classList.remove('loading');
  if (!touchOnly()) input.focus();
  if (LOCAL && !PARAMS.has('sw')) {
    // Testing on this computer: no offline copy, so every reload shows the newest files (?sw=1 turns it on).
    if ('serviceWorker' in navigator) {
      for (const registration of await navigator.serviceWorker.getRegistrations()) registration.unregister();
    }
  } else {
    await updates.registerSW();
  }
  updates.autoCheck();
}

start();
