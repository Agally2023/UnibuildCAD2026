import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { backend } from './backend';

const cloud = createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'http://localhost',
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? 'offline',
  { auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false } }
);
let localClient: any = null;
// Every screen calls `supabase`. It is the cloud client in cloud mode and the on-device database in local mode (see lib/backend.ts).
export const supabase: typeof cloud = new Proxy({} as typeof cloud, {
  get: (_t, k: string) => {
    if (backend.mode === 'local' && backend.db) { localClient ??= backend.db.client(() => ({ email: backend.owner })); const v = localClient[k]; return typeof v === 'function' ? v.bind(localClient) : v; }
    const v = (cloud as any)[k]; return typeof v === 'function' ? v.bind(cloud) : v;
  },
});
