// Licence, storage and backup: where a product key is entered, where the data lives, and how to back it up.
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { activate, removeKey, status, type Status } from '../lib/licence';
import { C } from '../lib/theme';
import { backend, exportLocal, importLocal, setMode } from '../lib/backend';


export default function Licence() {
  const router = useRouter();
  const [st, setSt] = useState<Status | null>(null), [key, setKey] = useState(''), [msg, setMsg] = useState(''), [bad, setBad] = useState(false);
  const refresh = useCallback(() => { void status().then(setSt); }, []);
  useEffect(refresh, [refresh]);
  const web = Platform.OS === 'web';

  const apply = async () => { const r = await activate(key); setBad(!r.ok); setMsg(r.ok ? `Activated for ${r.licence.name}. Thank you.` : r.error); if (r.ok) { setKey(''); refresh(); } };
  const backup = async () => {
    const text = await exportLocal(), a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = `unibuild-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setBad(false); setMsg('Backup saved to your downloads.');
  };
  const restore = () => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = async () => { const f = i.files?.[0]; if (!f) return; try { const r = await importLocal(await f.text()); setBad(false); setMsg(`Restored ${r.projects} project(s). Reloading…`); setTimeout(() => location.reload(), 700); } catch (e: any) { setBad(true); setMsg(e.message); } };
    i.click();
  };

  const line = !st ? '…' : st.state === 'licensed' ? `${st.licence.edition} licence for ${st.licence.name}  ·  ${st.licence.expires ? 'valid to ' + st.licence.expires.toISOString().slice(0, 10) : 'perpetual'}  ·  serial ${st.licence.serial}`
    : st.state === 'trial' ? `Trial: ${st.daysLeft} day${st.daysLeft === 1 ? '' : 's'} left` : st.reason;
  const tone = st?.state === 'licensed' ? C.green : st?.state === 'trial' ? C.blue : C.red;

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={s.wrap}>
      <Text style={s.h1}>Licence and storage</Text>
      <View style={s.card}>
        <Text style={s.h2}>Product key</Text>
        <Text testID="licence-status" style={[s.status, { color: tone }]}>{line}</Text>
        <TextInput testID="licence-input" style={s.in} value={key} onChangeText={setKey} placeholder="UB1-XXXXX-XXXXX-XXXXX-…" placeholderTextColor={C.dim} autoCapitalize="characters" autoCorrect={false} multiline />
        <View style={s.row}>
          <Pressable testID="licence-activate" style={s.btn} onPress={() => { void apply(); }}><Text style={s.bt}>Activate</Text></Pressable>
          {st?.state === 'licensed' && <Pressable style={[s.btn, s.alt]} onPress={() => { void removeKey().then(refresh); }}><Text style={s.bt}>Remove key</Text></Pressable>}
        </View>
        {!!msg && <Text testID="licence-msg" style={{ color: bad ? C.red : C.green }}>{msg}</Text>}
        <Text style={s.note}>A key is checked on this device with no internet. Ask your administrator for a key if you do not have one.</Text>
      </View>
      <View style={s.card}>
        <Text style={s.h2}>Where your projects are kept</Text>
        <Text style={s.note}>{backend.mode === 'local' ? 'On this device. Everything works without a network. Take a backup now and then.' : 'In the cloud, under your account. A network is needed.'}</Text>
        <View style={s.row}>
          <Pressable testID="mode-toggle" style={[s.btn, s.alt]} onPress={() => { void setMode(backend.mode === 'local' ? 'cloud' : 'local').then(() => { if (!web) router.replace('/' as any); }); }}><Text style={s.bt}>{backend.mode === 'local' ? 'Switch to cloud account' : 'Work on this device (offline)'}</Text></Pressable>
          {web && backend.mode === 'local' && <><Pressable testID="backup" style={s.btn} onPress={() => { void backup(); }}><Text style={s.bt}>Save backup file</Text></Pressable><Pressable style={[s.btn, s.alt]} onPress={restore}><Text style={s.bt}>Restore backup</Text></Pressable></>}
        </View>
      </View>
      <Pressable testID="licence-update" onPress={() => router.replace('/launcher?tab=update' as any)}><Text style={{ color: C.blue, fontSize: 15 }}>Check for updates ›</Text></Pressable>
      <Pressable onPress={() => router.canGoBack() ? router.back() : router.replace('/launcher' as any)}><Text style={{ color: C.blue, fontSize: 15 }}>← Back</Text></Pressable>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  wrap: { padding: 20, gap: 16, maxWidth: 720, width: '100%', alignSelf: 'center' },
  h1: { color: C.text, fontSize: 24, fontWeight: '700' }, h2: { color: C.text, fontSize: 16, fontWeight: '700' },
  card: { backgroundColor: C.panel, borderRadius: 8, padding: 16, gap: 10, borderWidth: 1, borderColor: C.line },
  status: { fontSize: 15, fontWeight: '600' }, note: { color: C.dim, fontSize: 13 },
  in: { backgroundColor: C.bg, color: C.text, borderWidth: 1, borderColor: C.line, borderRadius: 6, padding: 10, minHeight: 70, fontSize: 14, fontFamily: Platform.select({ web: 'ui-monospace, Menlo, Consolas, monospace', default: 'Courier' }) },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  btn: { backgroundColor: C.blue, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 6 }, alt: { backgroundColor: 'transparent', borderWidth: 1, borderColor: C.line },
  bt: { color: '#fff', fontWeight: '600' },
});
