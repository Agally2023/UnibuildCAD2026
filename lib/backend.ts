// Where the app keeps its data. "cloud" is the Supabase project (sign in, shared, needs a network). "local" is a database on this
// device, saved in the browser (IndexedDB) or the phone, that works with no network at all.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { LocalDb, emptyTables, type Tables } from './localdb';

export type Mode = 'cloud' | 'local';
const MODE_KEY = 'unibuild.mode', DB_KEY = 'unibuild.localdb.v1';
export const backend: { mode: Mode; ready: boolean; db: LocalDb | null; owner: string } = { mode: 'cloud', ready: false, db: null, owner: 'This device' };

// ---- storage: IndexedDB on the web (room for big projects), AsyncStorage elsewhere ----
const hasIdb = () => Platform.OS === 'web' && typeof indexedDB !== 'undefined';
const openIdb = () => new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open('unibuild', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function kvGet(key: string): Promise<string | null> {
  if (!hasIdb()) return AsyncStorage.getItem(key);
  const db = await openIdb();
  return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(key); q.onsuccess = () => res((q.result as string) ?? null); q.onerror = () => rej(q.error); });
}
async function kvSet(key: string, val: string): Promise<void> {
  if (!hasIdb()) { await AsyncStorage.setItem(key, val); return; }
  const db = await openIdb();
  await new Promise<void>((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(val, key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}

let timer: any = null, pending: Tables | null = null;
const flush = () => { if (!pending) return; const t = pending; pending = null; clearTimeout(timer); timer = null; kvSet(DB_KEY, JSON.stringify(t)).catch(() => {}); };
const persist = (t: Tables) => { pending = t; if (!timer) timer = setTimeout(flush, 400); };
if (Platform.OS === 'web' && typeof window !== 'undefined') { window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); }); }

/** Reads the saved mode (and the local database when it is in use). Call once before the first screen. */
export async function initBackend(): Promise<void> {
  if (backend.ready) return;
  let mode = (await AsyncStorage.getItem(MODE_KEY).catch(() => null)) as Mode | null;
  if (mode !== 'cloud' && mode !== 'local') {
    // first start: keep the cloud for anyone who already signed in, otherwise start on this device
    const keys = await AsyncStorage.getAllKeys().catch(() => [] as readonly string[]);
    mode = keys.some(k => k.startsWith('sb-') && k.endsWith('-auth-token')) ? 'cloud' : 'local';
  }
  backend.mode = mode;
  if (mode === 'local') await loadLocal();
  backend.ready = true;
}
async function loadLocal() {
  let tables: Tables | null = null;
  try { const raw = await kvGet(DB_KEY); if (raw) tables = JSON.parse(raw); } catch { tables = null; }
  backend.db = new LocalDb(tables, persist);
  if (!tables) persist(backend.db.tables);
}
/** Switches between this device and the cloud. The app reloads so every screen starts clean. */
export async function setMode(m: Mode): Promise<void> {
  flush(); await AsyncStorage.setItem(MODE_KEY, m);
  if (Platform.OS === 'web' && typeof location !== 'undefined') location.reload(); else { backend.mode = m; if (m === 'local' && !backend.db) await loadLocal(); }
}
/** Everything held on this device, as one file's text, for a backup or to move to another device. */
export async function exportLocal(): Promise<string> {
  flush(); if (!backend.db) await loadLocal();
  const keys = (await AsyncStorage.getAllKeys().catch(() => [] as readonly string[])).filter(k => k.startsWith('parts:') || k.startsWith('unibuild.'));
  const pairs = await AsyncStorage.multiGet(keys.filter(k => k !== MODE_KEY && k !== 'unibuild.licence' && k !== 'unibuild.trial'));
  return JSON.stringify({ app: 'unibuild', v: 1, at: new Date().toISOString(), tables: backend.db!.tables, store: Object.fromEntries(pairs.filter(p => p[1] != null)) });
}
export async function importLocal(text: string): Promise<{ projects: number }> {
  const f = JSON.parse(text); if (f?.app !== 'unibuild' || !f.tables) throw new Error('That is not a Unibuild backup file');
  const t: Tables = { ...emptyTables(), ...f.tables };
  await kvSet(DB_KEY, JSON.stringify(t)); backend.db = new LocalDb(t, persist);
  await AsyncStorage.multiSet(Object.entries(f.store ?? {}).map(([k, v]) => [k, String(v)] as [string, string]));
  return { projects: t.projects.length };
}
