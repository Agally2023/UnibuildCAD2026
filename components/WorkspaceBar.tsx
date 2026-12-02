import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';

export type WS = 'civil' | 'mech' | 'auto';
const ITEMS: [WS, string, string][] = [['civil', '🏗', 'Construction & Civil'], ['mech', '⚙', 'Mechanical'], ['auto', '🚗', 'Automotive']];
// Shows only the workspace chosen on the Start screen. Switching workspace is done from Start.
export default function WorkspaceBar({ current, projectId }: { current: WS; projectId?: string }) {
  const r = useRouter(), narrow = useWindowDimensions().width < 520;   // on a phone only the open workspace keeps its name
  const back = () => { if (r.canGoBack()) r.back(); else r.replace('/launcher' as any); };
  return (
    <View style={s.bar} testID="workspace-bar">
      <Pressable testID="ws-back" onPress={back} accessibilityLabel="Go back" style={s.back}><Text style={s.backT}>←</Text></Pressable>
      <View testID={`ws-${current}`} style={[s.b, s.on]}><Text style={[s.t, s.tOn]} numberOfLines={1}>{(() => { const it = ITEMS.find(x => x[0] === current)!; return `${it[1]} ${it[2]}`; })()}</Text></View>
      <View style={{ flex: 1 }} />
      <Pressable testID="ws-update" onPress={() => r.replace('/launcher?tab=update' as any)} accessibilityLabel="Check for updates" style={[s.b, { marginBottom: 0 }]}><Text style={s.t}>{narrow ? '⟳' : '⟳ Update'}</Text></Pressable>
      <Pressable testID="ws-start" onPress={() => r.replace('/launcher' as any)} accessibilityLabel="Back to the Start screen" style={[s.b, { marginBottom: 0 }]}><Text style={s.t}>{narrow ? '⌂' : '⌂ Start'}</Text></Pressable>
    </View>
  );
}
const s = StyleSheet.create({
  bar: { flexDirection: 'row', maxWidth: '100%', overflow: 'hidden', backgroundColor: '#07261a', paddingHorizontal: 6, paddingTop: 4, gap: 4 },
  back: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: '#146c43', marginBottom: 2, alignSelf: 'center' },
  backT: { color: '#fff', fontWeight: '900', fontSize: 18 },
  b: { paddingVertical: 8, paddingHorizontal: 14, borderTopLeftRadius: 8, borderTopRightRadius: 8, backgroundColor: '#0e3a28' },
  on: { backgroundColor: '#146c43' },
  t: { color: '#9fd3b8', fontWeight: '700', fontSize: 13 },
  tOn: { color: '#fff' },
});
