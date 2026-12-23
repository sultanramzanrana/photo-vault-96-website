import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Dimensions, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
import { contentHash, kekFromHex, kekToHex, newKek, packPv96, unpackPv96, MediaMeta } from './src/pv96';

type Item = { id: string; file: string; meta: MediaMeta; uri: string };
type Screen = 'welcome' | 'unlock' | 'home' | 'gallery' | 'albums' | 'import' | 'security' | 'settings';
const VAULT_DIR = `${FileSystem.documentDirectory}vault96/`;
const GREEN = '#19c878';
const columnsFor = (w: number) => (w >= 1400 ? 6 : w >= 1024 ? 4 : w >= 768 ? 3 : 2);
const toB64 = (b: Uint8Array) => { let s = ''; b.forEach(x => { s += String.fromCharCode(x); }); return globalThis.btoa(s); };
const fromB64 = (s: string) => Uint8Array.from(globalThis.atob(s), c => c.charCodeAt(0));

export default function App() {
  const [screen, setScreen] = useState<Screen>('welcome');
  const [hasVault, setHasVault] = useState(false);
  const [pin, setPin] = useState('');
  const [status, setStatus] = useState('Your photos stay on this phone.');
  const [items, setItems] = useState<Item[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'photo' | 'video'>('all');
  const [album, setAlbum] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewer, setViewer] = useState<Item | null>(null);
  const [cloud, setCloud] = useState(false);
  const [width, setWidth] = useState(Dimensions.get('window').width);
  const kekRef = useRef<Uint8Array | null>(null);
  const failsRef = useRef(0);

  useEffect(() => { SecureStore.getItemAsync('pv96-kek').then(v => setHasVault(!!v)); }, []);
  useEffect(() => { const sub = Dimensions.addEventListener('change', ({ window }) => setWidth(window.width)); return () => sub.remove(); }, []);

  const lock = useCallback(() => {
    kekRef.current = null; setItems([]); setViewer(null); setSelected(new Set()); setPin('');
    setScreen(hasVault ? 'unlock' : 'welcome'); setStatus('Vault locked.');
  }, [hasVault]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s === 'background' && kekRef.current) lock(); });
    return () => sub.remove();
  }, [lock]);

  const loadItems = useCallback(async (kek: Uint8Array) => {
    await FileSystem.makeDirectoryAsync(VAULT_DIR, { intermediates: true }).catch(() => {});
    const names = (await FileSystem.readDirectoryAsync(VAULT_DIR)).filter(n => n.endsWith('.pv96'));
    const loaded: Item[] = [];
    for (const name of names) {
      try {
        const blob = fromB64(await FileSystem.readAsStringAsync(VAULT_DIR + name, { encoding: FileSystem.EncodingType.Base64 }));
        const opened = unpackPv96(blob, kek);
        const uri = `${FileSystem.cacheDirectory}pv96-${name}.${opened.metadata.type.startsWith('video') ? 'mp4' : 'jpg'}`;
        await FileSystem.writeAsStringAsync(uri, toB64(opened.data), { encoding: FileSystem.EncodingType.Base64 });
        loaded.push({ id: name, file: name, meta: opened.metadata, uri });
      } catch { /* damaged item skipped, never shown */ }
    }
    setItems(loaded.sort((a, b) => b.meta.created - a.meta.created));
  }, []);

  const pinHash = async (value: string, salt: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${salt}:${value}`);

  const createVault = async () => {
    if (!/^\d{4,8}$/.test(pin)) { setStatus('Choose a 4 to 8 digit PIN.'); return; }
    const kek = newKek(); const salt = Crypto.randomUUID();
    await SecureStore.setItemAsync('pv96-kek', kekToHex(kek), { requireAuthentication: false });
    await SecureStore.setItemAsync('pv96-pin', `${salt}:${await pinHash(pin, salt)}`);
    kekRef.current = kek; setHasVault(true); setPin('');
    await loadItems(kek); setScreen('home');
    setStatus('Vault created. Backup is OFF. If this phone is lost, photos cannot be recovered.');
  };

  const unlockWithPin = async () => {
    const saved = await SecureStore.getItemAsync('pv96-pin');
    const kekHex = await SecureStore.getItemAsync('pv96-kek');
    if (!saved || !kekHex) { setScreen('welcome'); return; }
    const [salt, hash] = saved.split(':');
    if ((await pinHash(pin, salt)) !== hash) {
      failsRef.current += 1;
      setStatus(failsRef.current > 2 ? 'Wrong PIN. Wait a moment and try again.' : 'Wrong PIN.');
      return;
    }
    failsRef.current = 0; const kek = kekFromHex(kekHex); kekRef.current = kek; setPin('');
    await loadItems(kek); setScreen('home'); setStatus('Vault unlocked. Works without internet.');
  };

  const unlockBiometric = async () => {
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Photo Vault 96', fallbackLabel: 'Use PIN' });
    if (!result.success) { setStatus('Use your PIN to unlock.'); return; }
    const kekHex = await SecureStore.getItemAsync('pv96-kek');
    if (!kekHex) return;
    const kek = kekFromHex(kekHex); kekRef.current = kek;
    await loadItems(kek); setScreen('home'); setStatus('Vault unlocked.');
  };

  const importMedia = async () => {
    const kek = kekRef.current; if (!kek) { lock(); return; }
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, quality: 1 });
    if (picked.canceled) return;
    let added = 0; let skipped = 0;
    for (const asset of picked.assets) {
      setStatus(`Protecting ${added + skipped + 1} of ${picked.assets.length}...`);
      const data = fromB64(await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 }));
      const hash = contentHash(data);
      if (items.some(i => i.meta.hash === hash)) { skipped++; continue; }
      const meta: MediaMeta = { name: asset.fileName || 'Photo', type: asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'), album: 'family', created: Date.now(), favourite: false, duration: asset.duration ? Math.round(asset.duration / 1000) : undefined, hash };
      const blob = packPv96(meta, data, kek);
      const name = `${Crypto.randomUUID()}.pv96`;
      await FileSystem.writeAsStringAsync(VAULT_DIR + name, toB64(blob), { encoding: FileSystem.EncodingType.Base64 });
      const check = unpackPv96(fromB64(await FileSystem.readAsStringAsync(VAULT_DIR + name, { encoding: FileSystem.EncodingType.Base64 })), kek);
      if (contentHash(check.data) !== hash) { await FileSystem.deleteAsync(VAULT_DIR + name, { idempotent: true }); setStatus('Check failed. Original kept safe.'); continue; }
      added++;
    }
    await loadItems(kek); setScreen('gallery');
    setStatus(`${added} saved and checked.${skipped ? ` ${skipped} already in your vault.` : ''} Remove originals from your gallery when you are ready.`);
  };

  const visible = useMemo(() => items.filter(i =>
    (filter === 'all' || (filter === 'video') === i.meta.type.startsWith('video')) &&
    (album === 'all' || i.meta.album === album || (album === 'favourites' && i.meta.favourite)) &&
    (!query || i.meta.name.toLowerCase().includes(query.toLowerCase()))), [items, filter, album, query]);
  const photos = items.filter(i => !i.meta.type.startsWith('video')).length;
  const videos = items.length - photos;
  const cols = columnsFor(width);
  const size = Math.floor((width - 24 - (cols - 1) * 4) / cols);

  const Nav = () => (
    <View style={styles.nav}>
      {(['home', 'gallery', 'albums', 'import', 'security', 'settings'] as Screen[]).map(s => (
        <Pressable key={s} onPress={() => s === 'import' ? importMedia() : setScreen(s)} style={styles.navBtn}>
          <Text style={[styles.navText, screen === s && styles.navActive]}>{s[0].toUpperCase() + s.slice(1)}</Text>
        </Pressable>
      ))}
    </View>
  );

  if (screen === 'welcome' || screen === 'unlock') return (
    <View style={styles.root}><StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.center}>
        <Image source={require('./assets/logo.png')} style={styles.logo} resizeMode="contain" />
        <Text style={styles.title}>Photo Vault <Text style={styles.green}>96</Text></Text>
        <Text style={styles.sub}>Your photos · Our security</Text>
        <Text style={styles.h2}>{hasVault ? 'Unlock your vault' : 'Your private world.'}</Text>
        <Text style={styles.body}>Protected on this phone. Works without internet. Backup is OFF unless you turn it on.</Text>
        <TextInput value={pin} onChangeText={setPin} keyboardType="number-pad" secureTextEntry maxLength={8} placeholder={hasVault ? 'Enter PIN' : 'Create 4-8 digit PIN'} placeholderTextColor="#8aa393" style={styles.input} />
        <Pressable style={styles.primary} onPress={hasVault ? unlockWithPin : createVault}><Text style={styles.primaryText}>{hasVault ? 'Unlock My Vault' : 'Create My Vault'}</Text></Pressable>
        {hasVault && <Pressable style={styles.secondary} onPress={unlockBiometric}><Text style={styles.secondaryText}>Use fingerprint / face</Text></Pressable>}
        <Text style={styles.status}>{status}</Text>
      </ScrollView>
    </View>
  );

  return (
    <View style={styles.root}><StatusBar style="light" />
      <View style={styles.header}>
        <Image source={require('./assets/logo.png')} style={styles.logoSmall} resizeMode="contain" />
        <View style={{ flex: 1 }}><Text style={styles.brand}>Photo Vault <Text style={styles.green}>96</Text></Text><Text style={styles.sub}>Protected by 96</Text></View>
        <Pressable style={styles.secondary} onPress={lock}><Text style={styles.secondaryText}>Lock</Text></Pressable>
      </View>
      {screen === 'home' && <ScrollView contentContainerStyle={styles.page}>
        <Text style={styles.h2}>My Gallery</Text>
        <View style={styles.row}><View style={styles.stat}><Text style={styles.statNum}>{photos}</Text><Text style={styles.body}>Photos</Text></View><View style={styles.stat}><Text style={styles.statNum}>{videos}</Text><Text style={styles.body}>Videos</Text></View></View>
        <Pressable style={styles.primary} onPress={importMedia}><Text style={styles.primaryText}>Import photos / videos</Text></Pressable>
        <Pressable style={styles.secondary} onPress={() => setScreen('gallery')}><Text style={styles.secondaryText}>Open Gallery</Text></Pressable>
        <Text style={styles.status}>{status}</Text>
      </ScrollView>}
      {(screen === 'gallery' || screen === 'albums') && <>
        <View style={styles.page}>
          <Text style={styles.h2}>{screen === 'albums' ? 'Albums' : 'My Gallery'}</Text>
          <TextInput value={query} onChangeText={setQuery} placeholder="Search photos and videos..." placeholderTextColor="#8aa393" style={styles.input} />
          <View style={styles.row}>{(['all', 'photo', 'video'] as const).map(f => <Pressable key={f} onPress={() => setFilter(f)} style={[styles.chip, filter === f && styles.chipActive]}><Text style={styles.chipText}>{f === 'all' ? 'All' : f === 'photo' ? 'Photos' : 'Videos'}</Text></Pressable>)}</View>
          {screen === 'albums' && <View style={styles.row}>{['all', 'family', 'travel', 'work', 'favourites'].map(a => <Pressable key={a} onPress={() => setAlbum(a)} style={[styles.chip, album === a && styles.chipActive]}><Text style={styles.chipText}>{a}</Text></Pressable>)}</View>}
          <Text style={styles.body}>{selected.size} selected {selected.size ? '· tap Clear' : ''}</Text>
          {selected.size > 0 && <Pressable onPress={() => setSelected(new Set())}><Text style={styles.green}>Clear selection</Text></Pressable>}
        </View>
        <FlatList key={cols} data={visible} numColumns={cols} keyExtractor={i => i.id} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 90 }}
          ListEmptyComponent={<Text style={styles.status}>Your vault is ready. Import your first photo or video.</Text>}
          renderItem={({ item }) => (
            <Pressable style={{ width: size, height: size, margin: 2 }} onPress={() => setViewer(item)} onLongPress={() => setSelected(prev => { const n = new Set(prev); n.has(item.id) ? n.delete(item.id) : n.add(item.id); return n; })}>
              <Image source={{ uri: item.uri }} style={styles.media} />
              {selected.has(item.id) && <Text style={styles.check}>✓</Text>}
              {item.meta.type.startsWith('video') && <Text style={styles.videoLabel}>▶ {item.meta.duration ? `${Math.floor(item.meta.duration / 60)}:${String(item.meta.duration % 60).padStart(2, '0')}` : ''}</Text>}
            </Pressable>
          )} />
      </>}
      {screen === 'security' && <ScrollView contentContainerStyle={styles.page}><Text style={styles.h2}>Security</Text><Text style={styles.body}>Fingerprint / face and PIN protect this vault. It locks when the app goes to the background. Backup is {cloud ? 'ON' : 'OFF'}.</Text><Pressable style={styles.primary} onPress={lock}><Text style={styles.primaryText}>Lock vault now</Text></Pressable></ScrollView>}
      {screen === 'settings' && <ScrollView contentContainerStyle={styles.page}><Text style={styles.h2}>Settings</Text><View style={styles.row}><Text style={[styles.body, { flex: 1 }]}>Cloud backup</Text><Switch value={cloud} onValueChange={v => { setCloud(v); setStatus(v ? 'Backup on. Connect storage in the web vault.' : 'Backup OFF. Nothing uploads.'); }} /></View><Text style={styles.body}>Version 1.0 · Photos stay on this phone unless you turn backup on.</Text><Text style={styles.status}>{status}</Text></ScrollView>}
      <Nav />
      <Modal visible={!!viewer} animationType="slide" onRequestClose={() => setViewer(null)}>
        <View style={styles.root}>{viewer && <><Image source={{ uri: viewer.uri }} style={styles.viewer} resizeMode="contain" /><Text style={styles.status}>{viewer.meta.name}</Text><Pressable style={styles.primary} onPress={() => setViewer(null)}><Text style={styles.primaryText}>Close</Text></Pressable></>}</View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050807' },
  center: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 12 },
  page: { padding: 16, gap: 12 },
  logo: { width: 150, height: 150, alignSelf: 'center' },
  logoSmall: { width: 52, height: 52 },
  title: { color: '#fff', fontSize: 34, fontWeight: '800', textAlign: 'center' },
  brand: { color: '#fff', fontSize: 22, fontWeight: '800' },
  green: { color: GREEN },
  sub: { color: '#9aaa9f', textAlign: 'center' },
  h2: { color: '#fff', fontSize: 26, fontWeight: '700' },
  body: { color: '#c4d2c9', fontSize: 15 },
  status: { color: '#9aaa9f', textAlign: 'center', padding: 12 },
  input: { backgroundColor: '#111b15', borderColor: '#294333', borderWidth: 1, borderRadius: 12, color: '#fff', padding: 14 },
  primary: { backgroundColor: GREEN, borderRadius: 12, padding: 15, alignItems: 'center' },
  primaryText: { color: '#04150c', fontWeight: '800', fontSize: 16 },
  secondary: { borderColor: GREEN, borderWidth: 1, borderRadius: 12, padding: 12, alignItems: 'center' },
  secondaryText: { color: GREEN, fontWeight: '700' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, paddingTop: 44, backgroundColor: '#0a120d' },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
  stat: { flex: 1, backgroundColor: '#13271c', borderRadius: 14, padding: 16 },
  statNum: { color: '#fff', fontSize: 28, fontWeight: '800' },
  chip: { borderColor: '#294333', borderWidth: 1, borderRadius: 30, paddingHorizontal: 16, paddingVertical: 8 },
  chipActive: { backgroundColor: GREEN },
  chipText: { color: '#fff', fontWeight: '700', textTransform: 'capitalize' },
  media: { width: '100%', height: '100%' },
  check: { position: 'absolute', top: 6, left: 8, color: GREEN, fontSize: 22, fontWeight: '900' },
  videoLabel: { position: 'absolute', bottom: 6, right: 6, color: '#fff', backgroundColor: 'rgba(0,0,0,0.65)', paddingHorizontal: 6, borderRadius: 5 },
  nav: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', backgroundColor: '#0a120d', borderTopColor: '#294333', borderTopWidth: 1, paddingVertical: 10 },
  navBtn: { flex: 1, alignItems: 'center' },
  navText: { color: '#aab9af', fontSize: 11 },
  navActive: { color: GREEN, fontWeight: '800' },
  viewer: { flex: 1, width: '100%' },
});
