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
    const r = await fetch(`${root}version.json?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) return { state: 'error' };
    const j = await r.json(); return { state: j.build && j.build !== mine ? 'available' : 'current', remote: j.build, built: j.built };
  } catch { return { state: online() ? 'error' : 'offline' }; }
}
// web: drop the stored copy so the next load fetches the new build, then reload. Projects live in IndexedDB and are not touched.
export async function applyUpdate() {
  try { const regs = await navigator.serviceWorker?.getRegistrations(); await Promise.all((regs ?? []).map(r => r.unregister())); const ks = await caches.keys(); await Promise.all(ks.map(k => caches.delete(k))); } catch {}
  window.location.reload();
}
