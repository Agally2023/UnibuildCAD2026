import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { supabase } from '../lib/supabase';
import { clearModelCache } from '../lib/useModel';
import { session } from '../lib/session';
import { initBackend } from '../lib/backend';
import { status } from '../lib/licence';
import { registerPwa } from '../lib/pwa';
import UpdateBanner from '../components/UpdateBanner';

export default function Layout() {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const router = useRouter();
  const segments = useSegments();

  const [expired, setExpired] = useState(false);
  useEffect(() => { registerPwa(); }, []);
  useEffect(() => { void status().then(x => setExpired(x.state === 'expired')); }, [segments]);

  useEffect(() => {
    let off = () => {};
    void initBackend().then(async () => {
      const { data } = await supabase.auth.getSession(); setSignedIn(!!data.session); setReady(true);
      const sub = supabase.auth.onAuthStateChange((_e, x) => { if (!x) { clearModelCache(); session.autoOpened = false; } setSignedIn(!!x); });
      off = () => sub.data.subscription.unsubscribe();
    });
    return () => off();
  }, []);

  useEffect(() => {
    if (!ready) return;
    const onLogin = (segments as string[]).length === 0, onLicence = (segments as string[])[0] === 'licence';
    if (expired && !onLicence) { router.replace('/licence' as any); return; }
    if (!signedIn && !onLogin) router.replace('/');
    if (signedIn && onLogin) router.replace('/launcher');
  }, [ready, signedIn, segments, expired]);

  const toHub = ({ route }: { route: { name: string; params?: any } }) => ({
    headerTitleStyle: { fontWeight: '700' as const },
    headerLeft: route.params?.id && !['hub/[id]', 'project/[id]', 'parts/[id]'].includes(route.name)
      ? () => <Pressable style={{ paddingRight: 14, paddingVertical: 8 }} onPress={() => router.navigate(`/project/${route.params.id}` as any)}><Text style={{ color: '#146c43', fontWeight: '800', fontSize: 15 }}>← Plan</Text></Pressable>
      : undefined,
    headerRight: route.params?.id && route.name !== 'hub/[id]' && route.name !== 'project/[id]'
      ? () => <Pressable style={{ paddingHorizontal: 12, paddingVertical: 8 }} onPress={() => router.navigate(`/hub/${route.params.id}` as any)}><Text style={{ color: '#146c43', fontWeight: '700' }}>☰ Modules</Text></Pressable>
      : undefined,
  });

  if (!ready) return null;   // the saved mode and the on-device database load first

  return <View style={{ flex: 1 }}><UpdateBanner /><Stack screenOptions={toHub as any}>
    <Stack.Screen name="index" options={{ title: 'Unibuild' }} />
    <Stack.Screen name="launcher" options={{ title: 'Start', headerShown: false }} />
    <Stack.Screen name="licence" options={{ title: 'Licence and storage', headerShown: false }} />
    <Stack.Screen name="manual" options={{ title: 'Manual and guides' }} />
    <Stack.Screen name="schedules/[id]" options={{ title: 'Schedules' }} />
    <Stack.Screen name="views/[id]" options={{ title: 'Elevations and sections' }} />
    <Stack.Screen name="sheets/[id]" options={{ title: 'Drawing sheets' }} />
    <Stack.Screen name="projects" options={{ title: 'Projects' }} />
    <Stack.Screen name="hub/[id]" options={{ title: 'Modules' }} />
    <Stack.Screen name="project/[id]" options={{ title: 'Plan', headerShown: false }} />
    <Stack.Screen name="view3d/[id]" options={{ title: '3D view' }} />
    <Stack.Screen name="dashboard/[id]" options={{ title: 'Dashboard' }} />
    <Stack.Screen name="clashes/[id]" options={{ title: 'Clash detection' }} />
    <Stack.Screen name="design/[id]" options={{ title: 'Member design' }} />
    <Stack.Screen name="foundations/[id]" options={{ title: 'Slab and foundations' }} />
    <Stack.Screen name="import/[id]" options={{ title: 'Import IFC' }} />
    <Stack.Screen name="mep/[id]" options={{ title: 'MEP routing and sizing' }} />
    <Stack.Screen name="lateral/[id]" options={{ title: 'Wind and earthquake' }} />
    <Stack.Screen name="parts/[id]" options={{ title: 'Mechanical and Automotive' }} />
  </Stack></View>;
}
