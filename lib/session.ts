import AsyncStorage from '@react-native-async-storage/async-storage';

// Opening behaviour: after sign-in the app goes straight to the Plan of the last project used (or the newest one).
// The jump happens once per sign-in, so choosing "All projects" afterwards stays on the project list.
const KEY = 'unibuild.lastProject';
export const session = { autoOpened: false };
export const rememberProject = (id: string) => { AsyncStorage.setItem(KEY, id).catch(() => {}); void touchRecent(id); };
export const lastProject = async (): Promise<string | null> => { try { return await AsyncStorage.getItem(KEY); } catch { return null; } };

// ---- recent projects for the launcher: when each was last opened, and which are pinned ----
const RKEY = 'unibuild.recents';
export type Recents = Record<string, { t: number; pin?: boolean }>;
export const loadRecents = async (): Promise<Recents> => { try { return JSON.parse((await AsyncStorage.getItem(RKEY)) ?? '{}') ?? {}; } catch { return {}; } };
const saveRecents = (r: Recents) => { AsyncStorage.setItem(RKEY, JSON.stringify(r)).catch(() => {}); };
export const touchRecent = async (id: string) => { const r = await loadRecents(); r[id] = { ...r[id], t: Date.now() }; saveRecents(r); };
export const togglePin = async (id: string): Promise<Recents> => { const r = await loadRecents(); r[id] = { t: r[id]?.t ?? 0, pin: !r[id]?.pin }; saveRecents(r); return r; };

// the last project opened in each workspace, so "Open" on the Start screen returns to the right kind of project
export const rememberFor = (ws: string, id: string) => { AsyncStorage.setItem(`unibuild.last.${ws}`, id).catch(() => {}); };
export const lastFor = async (ws: string): Promise<string | null> => { try { return await AsyncStorage.getItem(`unibuild.last.${ws}`); } catch { return null; } };
