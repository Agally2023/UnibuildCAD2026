// Checks whether a newer build of Unibuild exists, and applies it.
// On the web / installed web app: compares this build with the one on the server, then clears the offline copy and reloads.
// In the Windows or Android app (which carry their own copy): compares with the published site and points to the download page.
import { Platform } from 'react-native';

export const SITE = 'https://agally2023.github.io/UnibuildCAD2026/';
export const RELEASES = 'https://github.com/Agally2023/UnibuildCAD2026/releases/latest';
export const isShell = () => Platform.OS === 'web' && typeof window !== 'undefined' && (!!(window as any).Capacitor || /UnibuildDesktop/.test(navigator.userAgent) || /wv\)/.test(navigator.userAgent));
export const thisBuild = (): string => (Platform.OS === 'web' && typeof document !== 'undefined' ? document.querySelector('meta[name="unibuild-build"]')?.getAttribute('content') : null) ?? '';
export const online = () => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);

export type Check = { state: 'current' | 'available' | 'offline' | 'error' | 'dev'; remote?: string; built?: string };
export async function checkForUpdate(): Promise<Check> {
  if (!online()) return { state: 'offline' };
  const mine = thisBuild(); if (!mine) return { state: 'dev' };
  try {
    const root = isShell() ? SITE : new URL(document.querySelector('script[src*="/_expo/"]')?.getAttribute('src')?.split('_expo')[0] ?? '/', window.location.href).href;
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
    const r = await fetch(`${root}version.json?t=${Date.now()}`, { cache: 'no-store', signal: ac.signal }).finally(() => clearTimeout(to)); if (!r.ok) return { state: 'error' };
    const j = await r.json(); return { state: j.build && j.build !== mine ? 'available' : 'current', remote: j.build, built: j.built };
  } catch { return { state: online() ? 'error' : 'offline' }; }
}
// web: drop the stored copy so the next load fetches the new build, then reload. Projects live in IndexedDB and are not touched.
export async function applyUpdate() {
  try { const regs = await navigator.serviceWorker?.getRegistrations(); await Promise.all((regs ?? []).map(r => r.unregister())); const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch {}
  window.location.reload();
}

// Looks for a newer build by itself: at start, whenever the device comes back online, when the app is brought back to the front,
// and every 30 minutes while it is open. Offline it stays silent; the app simply keeps working from its stored copy.
let found: Check | null = null; const subs = new Set<() => void>(); let started = false, running = false;
export const pendingUpdate = () => found;
export const onUpdateFound = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const dismissUpdate = () => { try { sessionStorage.setItem('unibuild.dismissed', found?.remote ?? ''); } catch {} found = null; subs.forEach(f => f()); };
async function watchOnce() {
  if (running || !online()) return; running = true;
  try { const r = await checkForUpdate(); let gone = ''; try { gone = sessionStorage.getItem('unibuild.dismissed') ?? ''; } catch {}
    if (r.state === 'available' && r.remote !== gone) { found = r; subs.forEach(f => f()); } else if (r.state === 'current') { found = null; subs.forEach(f => f()); } }
  finally { running = false; }
}
export function startUpdateWatch() {
  if (started || Platform.OS !== 'web' || typeof window === 'undefined' || !thisBuild()) return; started = true;
  setTimeout(() => { void watchOnce(); }, 4000);
  window.addEventListener('online', () => { setTimeout(() => { void watchOnce(); }, 1500); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void watchOnce(); });
  setInterval(() => { void watchOnce(); }, 30 * 60 * 1000);
}
