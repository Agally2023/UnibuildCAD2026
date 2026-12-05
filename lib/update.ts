// Checks whether a newer build of Unibuild exists, and applies it.
// On the web / installed web app: compares this build with the one on the server, then clears the offline copy and reloads.
// In the Windows or Android app (which carry their own copy): compares with the published site and points to the download page.
import { Platform } from 'react-native';

export const SITE = 'https://agally2023.github.io/UnibuildCAD2026/';
export const RELEASES = 'https://github.com/Agally2023/UnibuildCAD2026/releases/latest';
export const isShell = () => Platform.OS === 'web' && typeof window !== 'undefined' && (!!(window as any).Capacitor?.isNativePlatform?.() || /UnibuildDesktop/.test(navigator.userAgent));
export const thisBuild = (): string => (Platform.OS === 'web' && typeof document !== 'undefined' ? document.querySelector('meta[name="unibuild-build"]')?.getAttribute('content') : null) ?? '';
export const online = () => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true);

export type Check = { state: 'current' | 'available' | 'offline' | 'error' | 'dev'; remote?: string; built?: string; why?: string };

// ---- the Windows and Android apps update themselves in the background: the new build is downloaded into the app's own storage,
// then "Update now" switches to it. Nothing is uninstalled and the projects stay where they are. ----
const OTA = SITE + 'ota/';
const W = () => (typeof window !== 'undefined' ? (window as any) : {});
const electron = () => W().ubShell as { check(): Promise<{ state: string; remote?: string }>; apply(): Promise<boolean>; onReady(cb: (v: string) => void): void } | undefined;
const capUpdater = () => W().Capacitor?.Plugins?.CapacitorUpdater as any;
let capReady: any = null;
async function getRetry(url: string, tries = 3, ms = 20000): Promise<Response> {   // patchy mobile data: try again before giving up
  let last: any;
  for (let a = 0; a < tries; a++) {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), ms);
    try { const r = await fetch(url, { cache: 'no-store', signal: ac.signal }); if (!r.ok) throw new Error(`server answered ${r.status}`); return r; }
    catch (e) { last = e; await new Promise(res => setTimeout(res, 1200 * (a + 1))); } finally { clearTimeout(to); }
  }
  throw last;
}
async function shellCheck(): Promise<Check> {
  try {
    const e = electron();
    if (e) { const r = await e.check(); return r.state === 'ready' ? { state: 'available', remote: r.remote } : r.state === 'current' ? { state: 'current' } : r.state === 'offline' ? { state: 'offline' } : r.state === 'busy' ? { state: 'current' } : { state: 'error', why: (r as any).message }; }
    const u = capUpdater(); if (!u) return { state: 'error', why: 'updater not available in this app' };
    const remote = await (await getRetry(`${OTA}version.json?t=${Date.now()}`)).json();
    if (!remote.build || remote.build === thisBuild()) return { state: 'current' };
    if (!capReady || capReady.version !== remote.build) {
      const have = ((await u.list?.())?.bundles ?? []).find((b: any) => b.version === remote.build);   // already downloaded on an earlier start
      capReady = have ?? await u.download({ url: `${OTA}bundle.zip`, version: remote.build });
      try { await u.next?.(capReady); } catch {}   // and used from the next launch even if nobody taps Restart
    }
    return { state: 'available', remote: remote.build };
  } catch (e: any) { return online() ? { state: 'error', why: String(e?.message ?? e) } : { state: 'offline' }; }
}
export async function applyShellUpdate() { const e = electron(); if (e) { await e.apply(); return; } const u = capUpdater(); if (u && capReady) await u.set(capReady); }
export async function checkForUpdate(): Promise<Check> {
  if (!online()) return { state: 'offline' };
  const mine = thisBuild(); if (!mine) return { state: 'dev' };
  if (isShell()) return shellCheck();
  try {
    const root = isShell() ? SITE : new URL(document.querySelector('script[src*="/_expo/"]')?.getAttribute('src')?.split('_expo')[0] ?? '/', window.location.href).href;
    const r = await getRetry(`${root}version.json?t=${Date.now()}`, 2, 10000);
    const j = await r.json(); return { state: j.build && j.build !== mine ? 'available' : 'current', remote: j.build, built: j.built };
  } catch (e: any) { return online() ? { state: 'error', why: String(e?.message ?? e) } : { state: 'offline' }; }
}
// web: drop the stored copy so the next load fetches the new build, then reload. Projects live in IndexedDB and are not touched.
export async function applyUpdate() {
  if (isShell()) { await applyShellUpdate(); return; }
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
  try { void capUpdater()?.notifyAppReady?.(); } catch {}   // Android: tells the updater this build started well, so it is kept
  try { electron()?.onReady(() => { void watchOnce(); }); } catch {}
  setTimeout(() => { void watchOnce(); }, 4000);
  window.addEventListener('online', () => { setTimeout(() => { void watchOnce(); }, 1500); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void watchOnce(); });
  setInterval(() => { void watchOnce(); }, 30 * 60 * 1000);
}
