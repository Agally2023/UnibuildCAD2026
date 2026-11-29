// Install and offline support on the web: registers the service worker, and offers the browser's "install app" prompt.
import { Platform } from 'react-native';

let deferred: any = null; const subs = new Set<() => void>();
export const canInstall = () => !!deferred;
export const onInstallChange = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const isInstalled = () => Platform.OS === 'web' && typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true || !!(window as any).Capacitor || /UnibuildDesktop/.test(navigator.userAgent));
export async function install(): Promise<boolean> { if (!deferred) return false; deferred.prompt(); const r = await deferred.userChoice; deferred = null; subs.forEach(f => f()); return r.outcome === 'accepted'; }

export function registerPwa() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e: any) => { e.preventDefault(); deferred = e; subs.forEach(f => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; subs.forEach(f => f()); });
  if (!('serviceWorker' in navigator) || window.location.protocol === 'file:') return;
  // the worker sits next to index.html, so its scope is the whole app, wherever the app is hosted
  const entry = document.querySelector('script[src*="/_expo/"]')?.getAttribute('src') ?? '', root = entry ? entry.slice(0, entry.indexOf('_expo')) : '/';
  const href = new URL(root + 'sw.js', window.location.href).href;
  navigator.serviceWorker.register(href).catch(() => {});
}
