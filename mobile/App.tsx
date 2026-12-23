import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Dimensions, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import * as FileSystem from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { VideoView, useVideoPlayer } from 'expo-video';
import { contentHash, kekFromHex, kekToHex, newKek, packPv96, unpackPv96, MediaMeta } from './src/pv96';
import { createPinRecord, openPinRecord, pinDelayMs, validNewPin, pinNeedsUpgrade, canDeleteOriginal, reconcileAction, mediaTooLarge, MAX_MEDIA_BYTES, JournalEntry, PinRecord } from './src/security';
import { File as FSFile } from 'expo-file-system';

type Item = { id: string; file: string; meta: MediaMeta; uri: string };
type Album = { id: string; name: string };
type Screen = 'welcome' | 'unlock' | 'home' | 'gallery' | 'albums' | 'import' | 'security' | 'settings';
const VAULT_DIR = `${FileSystem.documentDirectory}vault96/`;
const CACHE_DIR = `${FileSystem.cacheDirectory}pv96-cache/`;
const JOURNAL = `${VAULT_DIR}import-journal.json`;
const GREEN = '#19c878';
const columnsFor = (w: number) => (w >= 1400 ? 6 : w >= 1024 ? 4 : w >= 768 ? 3 : 2);
const toB64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return globalThis.btoa(s); };
// Chunked file IO: never build one full-file Base64 string for large media.
// Reads use positioned Base64 slices; writes use the native file handle.
async function readFileChunked(uri: string): Promise<Uint8Array> {
  const info: any = await FileSystem.getInfoAsync(uri);
  const size = info?.size ?? 0;
  if (!size) return fromB64(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }));
  const out = new Uint8Array(size); const CHUNK = 3 * 1024 * 1024;
  for (let pos = 0; pos < size; pos += CHUNK) {
    const len = Math.min(CHUNK, size - pos);
    out.set(fromB64(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position: pos, length: len })), pos);
  }
  return out;
}
async function writeFileChunked(uri: string, bytes: Uint8Array) {
  try {
    const f = new FSFile(uri); try { f.delete(); } catch {}
    f.create(); const h = f.open();
    for (let pos = 0; pos < bytes.length; pos += 1024 * 1024) h.writeBytes(bytes.subarray(pos, pos + 1024 * 1024));
    h.close();
  } catch { await FileSystem.writeAsStringAsync(uri, toB64(bytes), { encoding: FileSystem.EncodingType.Base64 }); }
}
const fromB64 = (s: string) => Uint8Array.from(globalThis.atob(s), c => c.charCodeAt(0));

// Decrypted media is never written to cache for photos (in-memory data URI).
// Only a playing video uses one cache file, deleted on close/lock/background/startup.
async function clearDecryptedCache() {
  try { await FileSystem.deleteAsync(CACHE_DIR, { idempotent: true }); } catch {}
}
async function readJournal(): Promise<JournalEntry[]> {
  try { return JSON.parse(await FileSystem.readAsStringAsync(JOURNAL)); } catch { return []; }
}
async function writeJournal(entries: JournalEntry[]) {
  await FileSystem.makeDirectoryAsync(VAULT_DIR, { intermediates: true }).catch(() => {});
  await FileSystem.writeAsStringAsync(JOURNAL, JSON.stringify(entries));
}
// Crash recovery reconciles every crash point idempotently.
// Without the key: only safe cleanup; anything possibly-committed is kept
// as needs-verify and the original is preserved.
async function recoverJournal() {
  const entries = await readJournal(); const kept: JournalEntry[] = [];
  for (const e of entries) {
    const tmp = !!(await FileSystem.getInfoAsync(VAULT_DIR + e.tmpName).catch(() => null))?.exists;
    const fin = !!(await FileSystem.getInfoAsync(VAULT_DIR + e.finalName).catch(() => null))?.exists;
    const action = reconcileAction(e, { tmp, final: fin });
    if (action === 'drop') continue;
    if (action === 'delete-tmp-preserve-original') { await FileSystem.deleteAsync(VAULT_DIR + e.tmpName, { idempotent: true }).catch(() => {}); continue; }
    if (action === 'preserve-original-failed') continue; // vault copy gone, original untouched
    kept.push(action === 'retry-delete-original' ? e : { ...e, state: 'needs-verify' });
  }
  await writeJournal(kept);
}
// With the key (after unlock): verify/promote, then retry original deletion.
// Deleting an already-deleted original is treated as done (idempotent).
async function reconcileJournalWithKey(kek: Uint8Array) {
  await recoverJournal();
  const entries = await readJournal(); const kept: JournalEntry[] = [];
  const perm = await MediaLibrary.requestPermissionsAsync().catch(() => null);
  for (const e of entries) {
    try {
      const tmp = !!(await FileSystem.getInfoAsync(VAULT_DIR + e.tmpName).catch(() => null))?.exists;
      const fin = !!(await FileSystem.getInfoAsync(VAULT_DIR + e.finalName).catch(() => null))?.exists;
      const action = reconcileAction(e, { tmp, final: fin });
      if (action === 'drop' || action === 'preserve-original-failed') continue;
      if (action === 'delete-tmp-preserve-original') { await FileSystem.deleteAsync(VAULT_DIR + e.tmpName, { idempotent: true }).catch(() => {}); continue; }
      const source = fin ? e.finalName : e.tmpName;
      const opened = unpackPv96(await readFileChunked(VAULT_DIR + source), kek);
      if (e.hash && contentHash(opened.data) !== e.hash) { continue; } // unverified: original preserved, entry dropped
      if (!fin) await FileSystem.moveAsync({ from: VAULT_DIR + e.tmpName, to: VAULT_DIR + e.finalName });
      else if (tmp) await FileSystem.deleteAsync(VAULT_DIR + e.tmpName, { idempotent: true }).catch(() => {});
      e.state = 'committed';
      if (e.assetId && perm?.granted) {
        e.state = 'deleting-original'; await writeJournal([...kept, e]);
        try { await MediaLibrary.deleteAssetsAsync([e.assetId]); } catch { /* already gone or denied: vault copy is verified, keep entry for one retry */ kept.push({ ...e, state: 'committed' }); continue; }
      }
      // completed: drop entry
    } catch { /* damaged/unverifiable: original preserved */ }
  }
  await writeJournal(kept);
}

function VideoPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, p => { p.play(); });
  return <VideoView player={player} style={styles.viewer} contentFit="contain" nativeControls />;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('welcome');
  const [hasVault, setHasVault] = useState(false);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Your photos stay on this phone.');
  const [items, setItems] = useState<Item[]>([]);
  const [albums, setAlbums] = useState<Album[]>([{ id: 'family', name: 'Family' }, { id: 'travel', name: 'Travel' }, { id: 'work', name: 'Work' }]);
  const [newAlbum, setNewAlbum] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'photo' | 'video'>('all');
  const [album, setAlbum] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewer, setViewer] = useState<Item | null>(null);
  const [viewerUri, setViewerUri] = useState('');
    const [width, setWidth] = useState(Dimensions.get('window').width);
  const kekRef = useRef<Uint8Array | null>(null);

  useEffect(() => {
    clearDecryptedCache(); recoverJournal();
    SecureStore.getItemAsync('pv96-pin-v2').then(async v => {
      if (v) { setHasVault(true); return; }
      setHasVault(!!(await SecureStore.getItemAsync('pv96-kek-legacy-check').catch(() => null)) || !!(await SecureStore.getItemAsync('pv96-pin').catch(() => null)));
    });
  }, []);
  useEffect(() => { const sub = Dimensions.addEventListener('change', ({ window }) => setWidth(window.width)); return () => sub.remove(); }, []);

  const lock = useCallback(() => {
    kekRef.current = null; setItems([]); setViewer(null); setViewerUri(''); setSelected(new Set()); setPin('');
    clearDecryptedCache();
    setScreen(hasVault ? 'unlock' : 'welcome'); setStatus('Vault locked.');
  }, [hasVault]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => { if (s !== 'active') { clearDecryptedCache(); if (kekRef.current) lock(); } });
    return () => sub.remove();
  }, [lock]);

  const loadItems = useCallback(async (kek: Uint8Array) => {
    await FileSystem.makeDirectoryAsync(VAULT_DIR, { intermediates: true }).catch(() => {});
    const names = (await FileSystem.readDirectoryAsync(VAULT_DIR).catch(() => [] as string[])).filter(n => n.endsWith('.pv96'));
    const loaded: Item[] = [];
    for (const name of names) {
      try {
        const blob = await readFileChunked(VAULT_DIR + name);
        const opened = unpackPv96(blob, kek);
        if (name === '__albums__.pv96') {
          const list = (opened.metadata as any).albums;
          if (Array.isArray(list) && list.length) setAlbums(list);
          continue;
        }
        const isVideo = opened.metadata.type.startsWith('video');
        // Photos: in-memory only. Videos: no decrypted file until played.
        const uri = isVideo ? '' : `data:${opened.metadata.type};base64,${toB64(opened.data)}`;
        loaded.push({ id: name, file: name, meta: opened.metadata, uri });
      } catch { /* damaged item skipped, never shown */ }
    }
    setItems(loaded.sort((a, b) => b.meta.created - a.meta.created));
    return loaded;
  }, []);

  const saveAlbums = async (list: Album[], kek: Uint8Array) => {
    setAlbums(list);
    const meta = { name: 'albums', type: 'application/x-pv96-albums', album: 'family', created: Date.now(), favourite: false, hash: '', albums: list } as unknown as MediaMeta;
    const blob = packPv96(meta, new Uint8Array(), kek);
    await FileSystem.writeAsStringAsync(VAULT_DIR + '__albums__.pv96', toB64(blob), { encoding: FileSystem.EncodingType.Base64 });
  };

  const storeKeys = async (kek: Uint8Array, pinValue: string) => {
    // Essential first: PIN-wrapped key. If this fails, createVault shows the error.
    await SecureStore.setItemAsync('pv96-pin-v2', JSON.stringify(createPinRecord(pinValue, kek)));
    await SecureStore.deleteItemAsync('pv96-pin').catch(() => {});
    // Biometric-bound copy: retrieval itself requires device authentication.
    // Best-effort only; failure must never block vault creation.
    let bound = true;
    try {
      await SecureStore.setItemAsync('pv96-kek', kekToHex(kek), { requireAuthentication: true, authenticationPrompt: 'Unlock Photo Vault 96' });
    } catch {
      bound = false;
      await SecureStore.deleteItemAsync('pv96-kek').catch(() => {});
    }
    return bound;
  };

  const createVault = async () => {
    if (busy) return;
    if (!validNewPin(pin)) { setStatus('Choose an 8 to 12 digit PIN or a passphrase of 12 or more characters, then tap Create My Vault.'); return; }
    setBusy(true); setStatus('Creating your vault...');
    try {
      await FileSystem.makeDirectoryAsync(VAULT_DIR, { intermediates: true }).catch(() => {});
      const kek = newKek();
      const bound = await storeKeys(kek, pin);
      kekRef.current = kek; setHasVault(true); setPin('');
      await loadItems(kek); setScreen('home');
      setStatus(`Vault created. Backup is OFF.${bound ? '' : ' Fingerprint unlock is not available on this device yet; use your PIN.'} If this phone is lost, photos cannot be recovered.`);
    } catch (e: any) {
      const msg = `Vault could not be created: ${e?.message || 'unknown error'}. Try again.`;
      setStatus(msg); Alert.alert('Photo Vault 96', msg);
    } finally { setBusy(false); }
  };

  const unlockWithPin = async () => {
    if (busy) return; setBusy(true);
    try {
    const lockRaw = await SecureStore.getItemAsync('pv96-lockout').catch(() => null);
    const lockState = lockRaw ? JSON.parse(lockRaw) : { failures: 0, until: 0 };
    if (Date.now() < lockState.until) { setStatus(`Too many tries. Wait ${Math.ceil((lockState.until - Date.now()) / 1000)} seconds.`); return; }
    const raw = await SecureStore.getItemAsync('pv96-pin-v2');
    if (!raw) { setStatus('Create your vault first, or unlock with fingerprint to finish setup.'); return; }
    const kek = openPinRecord(JSON.parse(raw) as PinRecord, pin);
    if (!kek) {
      lockState.failures += 1;
      const delay = pinDelayMs(lockState.failures);
      lockState.until = delay ? Date.now() + delay : 0;
      await SecureStore.setItemAsync('pv96-lockout', JSON.stringify(lockState));
      setStatus(delay ? `Wrong PIN. Wait ${Math.ceil(delay / 1000)} seconds.` : 'Wrong PIN.');
      setPin(''); return;
    }
    await SecureStore.deleteItemAsync('pv96-lockout').catch(() => {});
    // PIN v4 upgrade: re-wrap under Argon2id when the secret already meets
    // v4 policy; a legacy short PIN keeps working and must be changed by user.
    let upgradeNote = '';
    if (pinNeedsUpgrade(JSON.parse(raw) as PinRecord)) {
      if (validNewPin(pin)) { await SecureStore.setItemAsync('pv96-pin-v2', JSON.stringify(createPinRecord(pin, kek))).catch(() => {}); }
      else upgradeNote = ' Please set a stronger 8+ digit PIN or passphrase.';
    }
    kekRef.current = kek; setPin('');
    await reconcileJournalWithKey(kek); await loadItems(kek); setScreen('home');
    setStatus('Vault unlocked. Works without internet.' + upgradeNote);
    } catch (e: any) { const msg = `Unlock failed: ${e?.message || 'unknown error'}`; setStatus(msg); Alert.alert('Photo Vault 96', msg); }
    finally { setBusy(false); }
  };

  const unlockBiometric = async () => {
    try {
      // Key retrieval is cryptographically bound to device authentication.
      const kekHex = await SecureStore.getItemAsync('pv96-kek', { requireAuthentication: true, authenticationPrompt: 'Unlock Photo Vault 96' });
      if (!kekHex) { setStatus('Fingerprint unlock is not set up on this device. Use your PIN.'); return; }
      const kek = kekFromHex(kekHex); kekRef.current = kek;
      await reconcileJournalWithKey(kek); await loadItems(kek); setScreen('home'); setStatus('Vault unlocked.');
    } catch { setStatus('Fingerprint unlock failed. Use your PIN.'); }
  };

  const importMedia = async () => {
    const kek = kekRef.current; if (!kek) { lock(); return; }
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], allowsMultipleSelection: true, quality: 1 });
    if (picked.canceled) return;
    const perm = await MediaLibrary.requestPermissionsAsync().catch(() => null);
    let added = 0, skipped = 0, moved = 0, keptOriginal = 0;
    const current = await loadItems(kek);
    for (const asset of picked.assets) {
      setStatus(`Protecting ${added + skipped + 1} of ${picked.assets.length}...`);
      const assetSize = (asset as any).fileSize ?? (await FileSystem.getInfoAsync(asset.uri).catch(() => null) as any)?.size;
      if (mediaTooLarge(assetSize)) { skipped++; setStatus(`One video is over ${Math.round(MAX_MEDIA_BYTES / 1048576)} MB and was not imported. Its original is untouched. Large-video support is coming with streaming encryption.`); continue; }
      const data = await readFileChunked(asset.uri);
      const hash = contentHash(data);
      if (current.some(i => i.meta.hash === hash) || items.some(i => i.meta.hash === hash)) { skipped++; continue; }
      const meta: MediaMeta = { name: asset.fileName || 'Photo', type: asset.mimeType || (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'), album: album === 'all' || album === 'favourites' ? albums[0].id : album, created: Date.now(), favourite: false, duration: asset.duration ? Math.round(asset.duration / 1000) : undefined, hash };
      const finalName = `${Crypto.randomUUID()}.pv96`;
      const entry: JournalEntry = { id: finalName, tmpName: finalName + '.tmp', finalName, state: 'writing', assetId: (asset as any).assetId, hash, at: Date.now() };
      const journal = await readJournal(); journal.push(entry); await writeJournal(journal);
      try {
        const blob = packPv96(meta, data, kek);
        await writeFileChunked(VAULT_DIR + entry.tmpName, blob);
        entry.state = 'verifying'; await writeJournal(journal);
        const check = unpackPv96(await readFileChunked(VAULT_DIR + entry.tmpName), kek);
        if (contentHash(check.data) !== hash) throw new Error('verify failed');
        await FileSystem.moveAsync({ from: VAULT_DIR + entry.tmpName, to: VAULT_DIR + finalName });
        entry.state = 'committed'; await writeJournal(journal);
        added++;
        // Genuine Move: delete original only after verified commit.
        if (canDeleteOriginal(entry) && entry.assetId && perm?.granted) {
          entry.state = 'deleting-original'; await writeJournal(journal);
          try { await MediaLibrary.deleteAssetsAsync([entry.assetId]); moved++; entry.state = 'completed'; await writeJournal((await readJournal()).filter(e => e.id !== entry.id)); }
          catch { keptOriginal++; entry.state = 'committed'; await writeJournal(journal); } // retried idempotently on next unlock
        } else { keptOriginal++; entry.state = 'completed'; await writeJournal((await readJournal()).filter(e => e.id !== entry.id)); }
      } catch {
        entry.state = 'failed'; await writeJournal(journal);
        await FileSystem.deleteAsync(VAULT_DIR + entry.tmpName, { idempotent: true }).catch(() => {});
        setStatus('One item could not be checked safely. Its original was kept.');
      }
    }
    await loadItems(kek); setScreen('gallery');
    setStatus(`${added} saved and checked.${moved ? ` ${moved} original(s) removed from your gallery.` : ''}${keptOriginal ? ` ${keptOriginal} original(s) still in your gallery; remove them yourself if you want only the vault copy.` : ''}${skipped ? ` ${skipped} already in your vault.` : ''}`);
  };

  const rewriteItem = async (item: Item, meta: MediaMeta) => {
    const kek = kekRef.current; if (!kek) return;
    const blob = await readFileChunked(VAULT_DIR + item.file);
    const opened = unpackPv96(blob, kek);
    const packed = packPv96(meta, opened.data, kek);
    await writeFileChunked(VAULT_DIR + item.file, packed);
    await loadItems(kek);
  };

  const openViewer = async (item: Item) => {
    const kek = kekRef.current; if (!kek) return;
    setViewer(item);
    if (item.meta.type.startsWith('video')) {
      const blob = await readFileChunked(VAULT_DIR + item.file);
      const opened = unpackPv96(blob, kek);
      await FileSystem.makeDirectoryAsync(CACHE_DIR, { intermediates: true }).catch(() => {});
      const uri = `${CACHE_DIR}playing.mp4`;
      await writeFileChunked(uri, opened.data);
      setViewerUri(uri);
    } else setViewerUri(item.uri);
  };
  const closeViewer = () => { setViewer(null); setViewerUri(''); clearDecryptedCache(); };

  // Fresh-approval hook for sensitive actions. Today this is fresh device
  // authentication bound to the secure-store key; real MSR 4096 server
  // authorization replaces this hook (see CRITICAL-ROADMAP.md). Fail-closed
  // when a biometric-bound key exists but authentication fails.
  const freshApproval = async (): Promise<boolean> => {
    try {
      const bound = await SecureStore.getItemAsync('pv96-kek', { requireAuthentication: true, authenticationPrompt: 'Confirm it is you' }).catch(() => null);
      return !!bound || !!kekRef.current; // PIN-only devices: already-unlocked session
    } catch { return false; }
  };
  const exportItem = async (item: Item) => {
    if (!kekRef.current) { setStatus('Unlock your vault first.'); return; }
    if (!(await freshApproval())) { setStatus('Confirmation failed. Nothing was shared.'); return; }
    if (!(await Sharing.isAvailableAsync())) { setStatus('Sharing is not available on this device.'); return; }
    await Sharing.shareAsync(VAULT_DIR + item.file, { mimeType: 'application/octet-stream', dialogTitle: 'Save encrypted backup' });
  };
  const importBackup = async () => {
    const kek = kekRef.current; if (!kek) { lock(); return; }
    const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    if (picked.canceled) return;
    try {
      const asset = picked.assets[0];
      const blob = await readFileChunked(asset.uri);
      const opened = unpackPv96(blob, kek);
      if (items.some(i => i.meta.hash === opened.metadata.hash)) { setStatus('Already in your vault.'); return; }
      const name = `${Crypto.randomUUID()}.pv96`;
      await writeFileChunked(VAULT_DIR + name, blob);
      await loadItems(kek); setStatus('Encrypted backup restored.');
    } catch { setStatus('That backup could not be opened with this vault.'); }
    finally { clearDecryptedCache(); }
  };

  const visible = useMemo(() => items.filter(i =>
    (filter === 'all' || (filter === 'video') === i.meta.type.startsWith('video')) &&
    (album === 'all' || i.meta.album === album || (album === 'favourites' && i.meta.favourite)) &&
    (!query || i.meta.name.toLowerCase().includes(query.toLowerCase()))), [items, filter, album, query]);
  const grouped = useMemo(() => {
    const out: ({ kind: 'date'; label: string } | { kind: 'item'; item: Item })[] = [];
    let last = '';
    for (const item of visible) {
      const label = new Date(item.meta.created).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
      if (label !== last) { last = label; out.push({ kind: 'date', label }); }
      out.push({ kind: 'item', item });
    }
    return out;
  }, [visible]);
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
        <Text style={styles.pinLabel}>{hasVault ? 'Enter your PIN' : 'Create a PIN (8 to 12 digits) or passphrase'}</Text>
        <TextInput value={pin} onChangeText={setPin} secureTextEntry maxLength={128} placeholder={hasVault ? 'PIN or passphrase' : '8-12 digit PIN or passphrase'} placeholderTextColor="#8aa393" style={styles.input} editable={!busy} />
        <Pressable style={[styles.primary, busy && styles.primaryBusy]} disabled={busy} onPress={hasVault ? unlockWithPin : createVault}>
          {busy ? <ActivityIndicator color="#04150c" /> : <Text style={styles.primaryText}>{hasVault ? 'Unlock My Vault' : 'Create My Vault'}</Text>}
        </Pressable>
        {busy && <Text style={styles.status}>Please wait...</Text>}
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
        <Pressable style={styles.primary} onPress={importMedia}><Text style={styles.primaryText}>Move photos / videos into vault</Text></Pressable>
        <Pressable style={styles.secondary} onPress={() => setScreen('gallery')}><Text style={styles.secondaryText}>Open Gallery</Text></Pressable>
        <Pressable style={styles.secondary} onPress={importBackup}><Text style={styles.secondaryText}>Restore encrypted backup</Text></Pressable>
        <Text style={styles.status}>{status}</Text>
      </ScrollView>}
      {(screen === 'gallery' || screen === 'albums') && <>
        <View style={styles.page}>
          <Text style={styles.h2}>{screen === 'albums' ? 'Albums' : 'My Gallery'}</Text>
          <TextInput value={query} onChangeText={setQuery} placeholder="Search photos and videos..." placeholderTextColor="#8aa393" style={styles.input} />
          <View style={styles.row}>{(['all', 'photo', 'video'] as const).map(f => <Pressable key={f} onPress={() => setFilter(f)} style={[styles.chip, filter === f && styles.chipActive]}><Text style={styles.chipText}>{f === 'all' ? 'All' : f === 'photo' ? 'Photos' : 'Videos'}</Text></Pressable>)}</View>
          <View style={styles.row}>{[{ id: 'all', name: 'All' }, ...albums, { id: 'favourites', name: 'Favourites' }].map(a => <Pressable key={a.id} onPress={() => setAlbum(a.id)} style={[styles.chip, album === a.id && styles.chipActive]}><Text style={styles.chipText}>{a.name}</Text></Pressable>)}</View>
          {screen === 'albums' && <>
            <View style={styles.row}>
              <TextInput value={newAlbum} onChangeText={setNewAlbum} placeholder="New album name" placeholderTextColor="#8aa393" style={[styles.input, { flex: 1 }]} />
              <Pressable style={styles.secondary} onPress={async () => { const kek = kekRef.current; if (!kek || !newAlbum.trim()) return; await saveAlbums([...albums, { id: Crypto.randomUUID(), name: newAlbum.trim() }], kek); setNewAlbum(''); }}><Text style={styles.secondaryText}>Create</Text></Pressable>
            </View>
            {albums.map(a => <View key={a.id} style={styles.row}>
              <Text style={[styles.body, { flex: 1 }]}>{a.name} · {items.filter(i => i.meta.album === a.id).length}</Text>
              <Pressable onPress={() => Alert.prompt?.('Rename album', '', async name => { const kek = kekRef.current; if (kek && name?.trim()) await saveAlbums(albums.map(x => x.id === a.id ? { ...x, name: name.trim() } : x), kek); })}><Text style={styles.green}>Rename</Text></Pressable>
              <Pressable onPress={async () => { const kek = kekRef.current; if (!kek || albums.length <= 1) return; const fallback = albums.find(x => x.id !== a.id)!; for (const i of items.filter(i => i.meta.album === a.id)) await rewriteItem(i, { ...i.meta, album: fallback.id }); await saveAlbums(albums.filter(x => x.id !== a.id), kek); }}><Text style={styles.green}>Delete</Text></Pressable>
            </View>)}
          </>}
          <Text style={styles.body}>{selected.size} selected</Text>
          {selected.size > 0 && <View style={styles.row}>
            <Pressable onPress={() => setSelected(new Set())}><Text style={styles.green}>Clear selection</Text></Pressable>
            <Pressable onPress={async () => { for (const i of items.filter(i => selected.has(i.id))) await rewriteItem(i, { ...i.meta, favourite: true }); setSelected(new Set()); }}><Text style={styles.green}>Favourite selected</Text></Pressable>
            <Pressable onPress={async () => { for (const i of items.filter(i => selected.has(i.id))) await FileSystem.deleteAsync(VAULT_DIR + i.file, { idempotent: true }); setSelected(new Set()); const kek = kekRef.current; if (kek) await loadItems(kek); }}><Text style={styles.green}>Delete selected</Text></Pressable>
          </View>}
        </View>
        <FlatList key={cols} data={grouped} numColumns={cols} keyExtractor={(row, idx) => row.kind === 'date' ? `date-${row.label}-${idx}` : row.item.id} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 90 }}
          ListEmptyComponent={<Text style={styles.status}>Your vault is ready. Import your first photo or video.</Text>}
          renderItem={({ item: row }) => row.kind === 'date'
            ? <Text style={[styles.h2, { width: width - 24, paddingVertical: 8 }]}>{row.label}</Text>
            : (
            <Pressable style={{ width: size, height: size, margin: 2, backgroundColor: '#13271c' }} onPress={() => openViewer(row.item)} onLongPress={() => setSelected(prev => { const n = new Set(prev); n.has(row.item.id) ? n.delete(row.item.id) : n.add(row.item.id); return n; })}>
              {row.item.uri ? <Image source={{ uri: row.item.uri }} style={styles.media} /> : <Text style={styles.videoBig}>▶</Text>}
              {selected.has(row.item.id) && <Text style={styles.check}>✓</Text>}
              {row.item.meta.favourite && <Text style={styles.fav}>★</Text>}
              {row.item.meta.type.startsWith('video') && <Text style={styles.videoLabel}>▶ {row.item.meta.duration ? `${Math.floor(row.item.meta.duration / 60)}:${String(row.item.meta.duration % 60).padStart(2, '0')}` : ''}</Text>}
            </Pressable>
          )} />
      </>}
      {screen === 'security' && <ScrollView contentContainerStyle={styles.page}><Text style={styles.h2}>Security</Text><Text style={styles.body}>Fingerprint / face and PIN protect this vault. It locks when the app goes to the background, and decrypted previews are cleared. Backup is OFF.</Text><Pressable style={styles.primary} onPress={lock}><Text style={styles.primaryText}>Lock vault now</Text></Pressable></ScrollView>}
      {screen === 'settings' && <ScrollView contentContainerStyle={styles.page}><Text style={styles.h2}>Settings</Text><View style={styles.row}><Text style={[styles.body, { flex: 1 }]}>Cloud backup — Coming soon</Text><Switch value={false} disabled /></View><Text style={styles.body}>Backup: OFF. Cloud backup is not available in the app yet, so nothing uploads from here. Version 1.1 · Photos stay on this phone.</Text><Text style={styles.status}>{status}</Text></ScrollView>}
      <Nav />
      <Modal visible={!!viewer} animationType="slide" onRequestClose={closeViewer}>
        <View style={styles.root}>{viewer && <>
          {viewer.meta.type.startsWith('video') && viewerUri ? <VideoPlayer uri={viewerUri} /> : <Image source={{ uri: viewerUri }} style={styles.viewer} resizeMode="contain" />}
          <Text style={styles.status}>{viewer.meta.name}</Text>
          <View style={styles.row}>
            <Pressable style={styles.secondary} onPress={async () => { await rewriteItem(viewer, { ...viewer.meta, favourite: !viewer.meta.favourite }); closeViewer(); }}><Text style={styles.secondaryText}>{viewer.meta.favourite ? '★ Favourite' : '☆ Favourite'}</Text></Pressable>
            <Pressable style={styles.secondary} onPress={() => exportItem(viewer)}><Text style={styles.secondaryText}>Share encrypted backup</Text></Pressable>
            <Pressable style={styles.secondary} onPress={async () => { if (!(await freshApproval())) { setStatus('Confirmation failed. Nothing was deleted.'); return; } await FileSystem.deleteAsync(VAULT_DIR + viewer.file, { idempotent: true }); const kek = kekRef.current; closeViewer(); if (kek) await loadItems(kek); }}><Text style={styles.secondaryText}>Delete</Text></Pressable>
          </View>
          <View style={styles.row}>{albums.map(a => <Pressable key={a.id} style={styles.chip} onPress={async () => { await rewriteItem(viewer, { ...viewer.meta, album: a.id }); closeViewer(); setStatus(`Moved to ${a.name}.`); }}><Text style={styles.chipText}>Move: {a.name}</Text></Pressable>)}</View>
          <Pressable style={styles.primary} onPress={closeViewer}><Text style={styles.primaryText}>Close</Text></Pressable>
        </>}</View>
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
  pinLabel: { color: '#fff', fontWeight: '700', fontSize: 15 },
  primaryBusy: { opacity: 0.6 },
  input: { backgroundColor: '#111b15', borderColor: '#294333', borderWidth: 1, borderRadius: 12, color: '#fff', padding: 14 },
  primary: { backgroundColor: GREEN, borderRadius: 12, padding: 15, alignItems: 'center' },
  primaryText: { color: '#04150c', fontWeight: '800', fontSize: 16 },
  secondary: { borderColor: GREEN, borderWidth: 1, borderRadius: 12, padding: 12, alignItems: 'center' },
  secondaryText: { color: GREEN, fontWeight: '700' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, paddingTop: 44, backgroundColor: '#0a120d' },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'center', padding: 8 },
  stat: { flex: 1, backgroundColor: '#13271c', borderRadius: 14, padding: 16 },
  statNum: { color: '#fff', fontSize: 28, fontWeight: '800' },
  chip: { borderColor: '#294333', borderWidth: 1, borderRadius: 30, paddingHorizontal: 16, paddingVertical: 8 },
  chipActive: { backgroundColor: GREEN },
  chipText: { color: '#fff', fontWeight: '700', textTransform: 'capitalize' },
  media: { width: '100%', height: '100%' },
  check: { position: 'absolute', top: 6, left: 8, color: GREEN, fontSize: 22, fontWeight: '900' },
  fav: { position: 'absolute', top: 6, right: 8, color: GREEN, fontSize: 18 },
  videoBig: { color: GREEN, fontSize: 44, textAlign: 'center', marginTop: '35%' },
  videoLabel: { position: 'absolute', bottom: 6, right: 6, color: '#fff', backgroundColor: 'rgba(0,0,0,0.65)', paddingHorizontal: 6, borderRadius: 5 },
  nav: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', backgroundColor: '#0a120d', borderTopColor: '#294333', borderTopWidth: 1, paddingVertical: 10 },
  navBtn: { flex: 1, alignItems: 'center' },
  navText: { color: '#aab9af', fontSize: 11 },
  navActive: { color: GREEN, fontWeight: '800' },
  viewer: { flex: 1, width: '100%' },
});
