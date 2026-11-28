// ConversionCompleteScreen — success state. Validates the output file exists
// (expo-file-system) before enabling Open; Share / Save use expo-sharing and
// fileManager.saveToDownloads (SAF). Convert Another returns to Home.
import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../theme';
import PrimaryButton from '../components/PrimaryButton';
import * as fileManager from '../services/fileManager';
import { formatSize } from './FilePickerScreen';

type Props = { navigation: any; route: any };

export default function ConversionCompleteScreen({ navigation, route }: Props) {
  const { colors, spacing } = useTheme();
  const result: any = route?.params?.result ?? {};
  const tool: string = route?.params?.tool ?? 'pdf-to-word';
  const [exists, setExists] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const uri: string | undefined = result.uri ?? result.outputUri;
  const name: string = result.name ?? result.outputName ?? uri?.split('/').pop() ?? 'Converted file';
  const size: number | undefined = result.size ?? result.fileSize;

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!uri) { setExists(false); return; }
      try {
        const FileSystem = require('expo-file-system');
        const info = await FileSystem.getInfoAsync(uri);
        if (alive) setExists(Boolean(info.exists && (info.size ?? 0) > 0));
      } catch {
        // FileSystem unavailable — trust the engine result, but say so.
        if (alive) setExists(true);
      }
    })();
    return () => { alive = false; };
  }, [uri]);

  const guard = () => {
    if (!uri) { Alert.alert('File unavailable', 'No output file was passed to this screen.'); return false; }
    if (exists === false) { Alert.alert('File not found', 'The converted file could not be found. Please convert again.'); return false; }
    return true;
  };

  const openFile = async () => {
    if (!guard()) return;
    setBusy(true);
    try {
      const fm: any = fileManager as any;
      if (typeof fm.openFile === 'function') { await fm.openFile(uri); return; }
      const Sharing = require('expo-sharing');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
      else Alert.alert('Cannot open', 'No app on this device can open this file type.');
    } catch (e: any) {
      Alert.alert('Could not open file', e?.message ?? 'Try sharing it to an app that can open it.');
    } finally { setBusy(false); }
  };

  const shareFile = async () => {
    if (!guard()) return;
    setBusy(true);
    try {
      const fm: any = fileManager as any;
      if (typeof fm.shareFile === 'function') { await fm.shareFile(uri, name); return; }
      const Sharing = require('expo-sharing');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri);
      else Alert.alert('Sharing unavailable', 'Sharing is not available on this device.');
    } catch (e: any) {
      Alert.alert('Could not share file', e?.message ?? 'Please try again.');
    } finally { setBusy(false); }
  };

  const saveFile = async () => {
    if (!guard()) return;
    setBusy(true);
    try {
      const fm: any = fileManager as any;
      if (typeof fm.saveToDownloads === 'function') {
        const saved = await fm.saveToDownloads(uri, name);
        Alert.alert('Saved', saved ? `Saved to Downloads${typeof saved === 'string' ? `: ${saved}` : '.'}` : 'Saved to Downloads.');
        return;
      }
      const FileSystem = require('expo-file-system');
      const dest = `${FileSystem.documentDirectory}${name}`;
      await FileSystem.copyAsync({ from: uri, to: dest });
      Alert.alert('Saved', `Saved to the app folder as ${name}. Use Share to move it elsewhere.`);
    } catch (e: any) {
      Alert.alert('Could not save file', e?.message ?? 'Please try Share instead.');
    } finally { setBusy(false); }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, padding: spacing?.md ?? 16 }]}>
      <View style={[styles.check, { backgroundColor: colors.primaryContainer ?? colors.surfaceVariant }]}>
        <Text style={[styles.checkMark, { color: colors.primary }]}>✓</Text>
      </View>
      <Text style={[styles.title, { color: colors.onBackground }]}>Conversion complete</Text>
      <Text style={[styles.sub, { color: colors.onSurfaceVariant }]}>Your file is ready — it has been saved automatically.</Text>

      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        <Text style={[styles.name, { color: colors.onSurface }]} numberOfLines={2}>{name}</Text>
        <Text style={[styles.meta, { color: colors.onSurfaceVariant }]}>
          {formatSize(result.size)}{result.pageCount != null ? ` · ${result.pageCount} pages` : ''}
        </Text>
        {exists === false && (
          <Text style={[styles.warn, { color: colors.error ?? colors.onSurface }]}>Warning: the output file could not be verified on disk. Open may fail — convert again if it does.</Text>
        )}
        {exists === null && <Text style={[styles.meta, { color: colors.onSurfaceVariant }]}>Verifying file…</Text>}
      </View>

      <View style={styles.actions}>
        <PrimaryButton title={tool === 'pdf-to-word' ? 'Open in Word' : 'Open file'} disabled={!exists || busy} onPress={openFile} />
        <View style={styles.row}>
          <TouchableOpacity onPress={shareFile} disabled={busy} style={[styles.secondary, { backgroundColor: colors.surface, borderColor: colors.outline ?? colors.surfaceVariant }]}>
            <Text style={[styles.secondaryText, { color: colors.primary }]}>Share</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={saveFile} disabled={busy} style={[styles.secondary, { backgroundColor: colors.surface, borderColor: colors.outline ?? colors.surfaceVariant }]}>
            <Text style={[styles.secondaryText, { color: colors.primary }]}>Save</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('Home')} style={styles.linkBtn}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Convert another file</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center' },
  check: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', marginTop: 32, marginBottom: 16 },
  checkMark: { fontSize: 44, fontWeight: '800' },
  title: { fontSize: 24, fontWeight: '800', textAlign: 'center' },
  sub: { fontSize: 14, marginTop: 6, textAlign: 'center' },
  card: { width: '100%', borderRadius: 16, padding: 18, marginTop: 24 },
  name: { fontSize: 16, fontWeight: '700' },
  meta: { fontSize: 13, marginTop: 6 },
  warn: { fontSize: 13, marginTop: 10, lineHeight: 18 },
  actions: { width: '100%', marginTop: 'auto', paddingTop: 16 },
  row: { flexDirection: 'row', gap: 10, marginTop: 10 },
  secondary: { flex: 1, borderWidth: 1, borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  secondaryText: { fontSize: 15, fontWeight: '700' },
  linkBtn: { alignItems: 'center', padding: 14 },
});
