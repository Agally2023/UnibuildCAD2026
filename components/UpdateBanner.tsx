// A slim bar that appears on any screen when a newer version is available. Nothing shows while offline or up to date.
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { applyUpdate, dismissUpdate, isShell, onUpdateFound, pendingUpdate, startUpdateWatch } from '../lib/update';
import { C } from '../lib/theme';

export default function UpdateBanner() {
  const [, tick] = useState(0);
  useEffect(() => { startUpdateWatch(); return onUpdateFound(() => tick(n => n + 1)); }, []);
  if (!pendingUpdate()) return null;
  return (
    <View testID="update-banner" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap', paddingHorizontal: 14, paddingVertical: 8, backgroundColor: '#14365f', borderBottomWidth: 1, borderColor: C.blue }}>
      <Text style={{ color: '#fff', flex: 1, minWidth: 180, fontSize: 13 }}>{isShell() ? 'A new version has been downloaded. Restart to use it.' : 'A new version of Unibuild is ready.'}</Text>
      <Pressable testID="update-banner-go" onPress={() => { void applyUpdate(); }} style={{ backgroundColor: C.blue, borderRadius: 5, paddingVertical: 5, paddingHorizontal: 12 }}><Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>{isShell() ? 'Restart now' : 'Update now'}</Text></Pressable>
      <Pressable testID="update-banner-later" onPress={dismissUpdate}><Text style={{ color: '#b8d4f5', fontSize: 13 }}>Later</Text></Pressable>
    </View>
  );
}
