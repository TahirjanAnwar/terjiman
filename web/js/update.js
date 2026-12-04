// Updates and installing. The service worker (sw.js) keeps a copy of the page on the device, so it opens fast,
// also without internet. The update button asks for version.json; when that is newer, the new copy is downloaded
// and the page reloads with it. The key and the settings stay.
import { VERSION } from './version.js';

let reg = null;
let wantReload = false;
let waiting = null;            // a newer version ('new' when the browser found it by itself)
let deferredInstall = null;
const listeners = new Set();
const notify = () => listeners.forEach(fn => fn());

export const onChange = fn => listeners.add(fn);
export const latest = () => waiting;

export function newer(a, b) {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

export async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try {
    reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  } catch {
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (wantReload) { wantReload = false; location.reload(); }
  });
  // The browser also looks for a new version by itself; show the update button when one is ready.
  const seen = sw => sw && sw.addEventListener('statechange', () => {
    if (sw.state === 'installed' && navigator.serviceWorker.controller) { waiting = waiting || 'new'; notify(); }
  });
  reg.addEventListener('updatefound', () => seen(reg.installing));
  if (reg.waiting && navigator.serviceWorker.controller) { waiting = waiting || 'new'; notify(); }
}

/** { state: 'available' | 'current' | 'offline' | 'error', version } */
export async function checkForUpdate() {
  if (navigator.onLine === false) return { state: 'offline' };
  try {
    const response = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!response.ok) return { state: 'error' };
    const { version } = await response.json();
    if (newer(version, VERSION)) { waiting = version; notify(); return { state: 'available', version }; }
    return { state: 'current', version };
  } catch {
    return { state: 'offline' };
  }
}

/** A quiet check a little after the page opens. */
export function autoCheck() {
  if (navigator.onLine !== false) setTimeout(() => checkForUpdate().catch(() => {}), 2500);
}

function waitInstalled(sw, ms = 60000) {
  return new Promise((resolve, reject) => {
    const ok = () => ['installed', 'activating', 'activated'].includes(sw.state);
    if (ok()) { resolve(); return; }
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    sw.addEventListener('statechange', () => {
      if (ok()) { clearTimeout(timer); resolve(); }
      else if (sw.state === 'redundant') { clearTimeout(timer); reject(new Error('failed')); }
    });
  });
}

export async function applyUpdate() {
  if (!reg) { location.reload(); return; }
  wantReload = true;
  await reg.update();
  const sw = reg.installing || reg.waiting;
  if (!sw) {
    if (!navigator.serviceWorker.controller) { location.reload(); return; }
    wantReload = false;
    throw new Error('no new version');
  }
  await waitInstalled(sw);
  if (reg.waiting) reg.waiting.postMessage('skipWaiting');
  else { location.reload(); return; }
  setTimeout(() => location.reload(), 10000);
}

// "Install app": Android, and Chrome or Edge on a computer, offer this. On iPhone: Share → Add to Home Screen.
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferredInstall = event; notify(); });
window.addEventListener('appinstalled', () => { deferredInstall = null; notify(); });
export const canInstall = () => !!deferredInstall;
export async function install() {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  try { await deferredInstall.userChoice; } catch { /* closed */ }
  deferredInstall = null;
  notify();
}
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
