// ConversionCompleteScreen — success state. Validates the output file exists
// (expo-file-system) before enabling Open; Share / Save use expo-sharing and
// fileManager.saveToDownloads (SAF). Convert Another returns to Home.
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import PrimaryButton from '../components/PrimaryButton';
import { PdfMiniDoc, WordMiniDoc } from '../components/DocIllustration';
import * as fileManager from '../services/fileManager';
import { getFileSize, readFileAsBytes } from '../services/pdfIo';
import { formatSize } from './FilePickerScreen';
import { showAlert } from '../utils/dialog';

type Props = { navigation: any; route: any };

function isImageName(fileName: string): boolean {
  return /\.(jpe?g|png|webp)$/i.test(fileName);
}

export default function ConversionCompleteScreen({ navigation, route }: Props) {
  const { colors, spacing, shadows } = useTheme();
  const result: any = route?.params?.result ?? {};
  const rawOutputs: any[] = Array.isArray(route?.params?.outputs) && route.params.outputs.length > 0
    ? route.params.outputs
    : [result];
  const tool: string = route?.params?.tool ?? result.tool ?? 'pdf-to-word';
  const [exists, setExists] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [previewModal, setPreviewModal] = useState<{
    paragraphs: string[];
    images: string[];
  } | null>(null);
  const [shareModal, setShareModal] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const pop = useRef(new Animated.Value(0.6)).current;

  const isMulti = rawOutputs.length > 1;
  const uri: string | undefined = result.uri ?? result.outputUri;
  const name: string = result.name ?? result.outputName ?? uri?.split('/').pop() ?? 'Converted file';

  useEffect(() => {
    Animated.spring(pop, {
      toValue: 1,
      friction: 5,
      tension: 90,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
    let alive = true;
    (async () => {
      if (!uri) { setExists(false); return; }
      try {
        const sz = await getFileSize(uri);
        if (alive) setExists(Boolean(sz != null && sz > 0));
      } catch {
        if (alive) setExists(false);
      }
    })();
    return () => { alive = false; };
  }, [uri, pop]);

  // Build real preview thumbnails for image outputs (including webmem:// URIs on web).
  useEffect(() => {
    let alive = true;
    const createdUrls: string[] = [];
    (async () => {
      const next: Record<string, string> = {};
      for (const item of rawOutputs) {
        const itemUri: string | undefined = item?.uri ?? item?.outputUri;
        const itemName: string = item?.name ?? item?.outputName ?? itemUri ?? '';
        if (!itemUri || !isImageName(itemName)) continue;
        if (Platform.OS === 'web' && itemUri.startsWith('webmem://')) {
          try {
            const bytes = await readFileAsBytes(itemUri);
            const mime = itemName.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
            const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
            const objUrl = URL.createObjectURL(new Blob([copy], { type: mime }));
            createdUrls.push(objUrl);
            next[itemUri] = objUrl;
          } catch {
            // Skip thumbnail if bytes cannot be read.
          }
        } else {
          next[itemUri] = itemUri;
        }
      }
      if (alive) setThumbnails(next);
    })();
    return () => {
      alive = false;
      for (const u of createdUrls) {
        try { URL.revokeObjectURL(u); } catch { /* noop */ }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.params?.outputs, uri]);

  const guard = (targetUri = uri) => {
    if (!targetUri) { showAlert('File unavailable', 'No output file was passed to this screen.'); return false; }
    if (exists === false && targetUri === uri) { showAlert('File not found', 'The converted file could not be found. Please convert again.'); return false; }
    return true;
  };

  const openFile = async (targetUri = uri, targetName = name) => {
    if (!guard(targetUri) || !targetUri) return;
    setBusy(true);
    try {
      const fm: any = fileManager as any;
      if (typeof fm.openFile === 'function') {
        const res = await fm.openFile(targetUri, targetName);
        if (res === 'preview-docx' && typeof fm.extractDocxPreview === 'function') {
          const preview = await fm.extractDocxPreview(targetUri);
          setPreviewModal(preview);
        }
        return;
      }
      const Sharing = require('expo-sharing');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(targetUri);
      else showAlert('Cannot open', 'No app on this device can open this file type.');
    } catch (e: any) {
      showAlert('Could not open file', e?.message ?? 'Try sharing it to an app that can open it.');
    } finally { setBusy(false); }
  };

  const shareFile = async (targetUri = uri, targetName = name) => {
    if (!guard(targetUri) || !targetUri) return;
    setBusy(true);
    try {
      const fm: any = fileManager as any;
      if (typeof fm.shareFile === 'function') {
        const res = await fm.shareFile(targetUri, targetName);
        if (res === 'unsupported') {
          setCopiedNotice(false);
          setShareModal(true);
        }
        return;
      }
      const Sharing = require('expo-sharing');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(targetUri);
      else showAlert('Sharing unavailable', 'Sharing is not available on this device.');
    } catch (e: any) {
      showAlert('Could not share file', e?.message ?? 'Please try again.');
    } finally { setBusy(false); }
  };

  const saveFile = async (targetUri = uri, targetName = name) => {
    if (!guard(targetUri) || !targetUri) return;
    setBusy(true);
    try {
      const fm: any = fileManager as any;
      if (typeof fm.saveToDownloads === 'function') {
        const saved = await fm.saveToDownloads(targetUri, targetName);
        if (saved === '') return; // User cancelled Save As dialog.
        showAlert('Saved', saved ? `Saved to Downloads${typeof saved === 'string' ? `: ${saved}` : '.'}` : 'Saved to Downloads.');
        return;
      }
      const FileSystem = require('expo-file-system');
      const dest = `${FileSystem.documentDirectory}${targetName}`;
      await FileSystem.copyAsync({ from: targetUri, to: dest });
      showAlert('Saved', `Saved to the app folder as ${targetName}. Use Share to move it elsewhere.`);
    } catch (e: any) {
      showAlert('Could not save file', e?.message ?? 'Please try Share instead.');
    } finally { setBusy(false); }
  };

  const saveAllFiles = async () => {
    setBusy(true);
    try {
      const items = rawOutputs
        .map((item) => {
          const itemUri: string | undefined = item?.uri ?? item?.outputUri;
          const itemName: string = item?.name ?? item?.outputName ?? itemUri?.split('/').pop() ?? 'Converted file';
          return itemUri ? { uri: itemUri, fileName: itemName } : null;
        })
        .filter((x): x is { uri: string; fileName: string } => x !== null);
      if (items.length === 0) return;
      if (typeof fileManager.saveMultipleToDownloads === 'function') {
        const count = await fileManager.saveMultipleToDownloads(items);
        if (count > 0) showAlert('Saved', `Saved ${count} file${count === 1 ? '' : 's'} to Downloads.`);
      } else {
        for (const it of items) await fileManager.saveToDownloads(it.uri, it.fileName);
        showAlert('Saved', `Saved ${items.length} files.`);
      }
    } catch (e: any) {
      showAlert('Could not save files', e?.message ?? 'Please try saving each file individually.');
    } finally { setBusy(false); }
  };

  const copyDocumentText = async () => {
    if (!uri) return;
    try {
      let text = `${name}`;
      if (name.toLowerCase().endsWith('.docx')) {
        const preview = await fileManager.extractDocxPreview(uri);
        if (preview.paragraphs.length > 0) {
          text = preview.paragraphs.join('\n\n');
        }
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedNotice(true);
      } else {
        showAlert('Copy unavailable', 'Clipboard access is blocked in this browser.');
      }
    } catch (e: any) {
      showAlert('Could not copy', e?.message ?? 'Please try again.');
    }
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, padding: spacing?.md ?? 16 }]}>
      <Animated.View style={[styles.checkWrap, { transform: [{ scale: pop }] }]}>
        <Ionicons name="checkmark-circle" size={88} color={colors.success} />
      </Animated.View>
      <Text style={[styles.title, { color: colors.onBackground }]}>Conversion complete</Text>
      <Text style={[styles.sub, { color: colors.onSurfaceVariant }]}>
        {isMulti
          ? `${rawOutputs.length} files are ready — they have been saved automatically.`
          : 'Your file is ready — it has been saved automatically.'}
      </Text>

      {isMulti ? (
        <ScrollView
          style={styles.multiList}
          contentContainerStyle={{ paddingBottom: 8 }}
          showsVerticalScrollIndicator={false}>
          {rawOutputs.map((item, idx) => {
            const itemUri: string | undefined = item?.uri ?? item?.outputUri;
            const itemName: string = item?.name ?? item?.outputName ?? itemUri?.split('/').pop() ?? `Page ${idx + 1}`;
            const thumb = itemUri ? thumbnails[itemUri] : undefined;
            return (
              <View
                key={`${itemUri ?? itemName}-${idx}`}
                style={[
                  styles.multiCard,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                  shadows.small,
                ]}>
                {thumb ? (
                  <Image source={{ uri: thumb }} style={styles.thumb} resizeMode="cover" />
                ) : (
                  <View style={styles.docWrap}>
                    {itemName.toLowerCase().endsWith('.pdf') ? <PdfMiniDoc size="sm" /> : <WordMiniDoc size="sm" />}
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.multiName, { color: colors.onSurface }]} numberOfLines={1}>
                    {itemName}
                  </Text>
                  <Text style={[styles.meta, { color: colors.onSurfaceVariant }]}>
                    Page {idx + 1} · {formatSize(item?.size ?? item?.fileSize)}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => openFile(itemUri, itemName)}
                  disabled={busy}
                  accessibilityLabel={`Open ${itemName}`}
                  style={[styles.miniBtn, { backgroundColor: colors.primaryContainer }]}>
                  <Ionicons name="open-outline" size={18} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => saveFile(itemUri, itemName)}
                  disabled={busy}
                  accessibilityLabel={`Save ${itemName}`}
                  style={[styles.miniBtn, { backgroundColor: colors.surfaceVariant, marginLeft: 6 }]}>
                  <Ionicons name="download-outline" size={18} color={colors.primary} />
                </TouchableOpacity>
              </View>
            );
          })}
        </ScrollView>
      ) : (
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
          {uri && thumbnails[uri] ? (
            <Image source={{ uri: thumbnails[uri] }} style={styles.thumbLg} resizeMode="cover" />
          ) : (
            <View style={styles.docWrap}>
              {name.toLowerCase().endsWith('.pdf') ? <PdfMiniDoc size="sm" /> : <WordMiniDoc size="sm" />}
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={[styles.name, { color: colors.onSurface }]} numberOfLines={2}>{name}</Text>
            <Text style={[styles.meta, { color: colors.onSurfaceVariant }]}>
              {formatSize(result.size)}{result.pageCount != null ? ` · ${result.pageCount} pages` : ''}
            </Text>
            {exists === false && (
              <Text style={[styles.warn, { color: colors.error }]}>
                Warning: the output file could not be verified on disk. Open may fail — convert again if it does.
              </Text>
            )}
            {exists === null && <Text style={[styles.meta, { color: colors.onSurfaceVariant }]}>Verifying file…</Text>}
          </View>
        </View>
      )}

      <View style={styles.actions}>
        {isMulti ? (
          <PrimaryButton
            title={`Save all (${rawOutputs.length} files)`}
            icon="download-outline"
            disabled={!exists || busy}
            onPress={saveAllFiles}
          />
        ) : (
          <PrimaryButton
            title={tool === 'pdf-to-word' ? 'Open in Word' : 'Open file'}
            icon="open-outline"
            disabled={!exists || busy}
            onPress={() => openFile()}
          />
        )}
        <View style={styles.row}>
          <TouchableOpacity
            onPress={() => shareFile()}
            disabled={busy}
            style={[styles.secondary, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Ionicons name="share-outline" size={18} color={colors.primary} style={{ marginRight: 6 }} />
            <Text style={[styles.secondaryText, { color: colors.primary }]}>Share</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => (isMulti ? openFile() : saveFile())}
            disabled={busy}
            style={[styles.secondary, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Ionicons
              name={isMulti ? 'open-outline' : 'download-outline'}
              size={18}
              color={colors.primary}
              style={{ marginRight: 6 }}
            />
            <Text style={[styles.secondaryText, { color: colors.primary }]}>
              {isMulti ? 'Open page 1' : 'Save'}
            </Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate('Home')} style={styles.linkBtn}>
          <Text style={{ color: colors.primary, fontWeight: '700' }}>Convert another file</Text>
        </TouchableOpacity>
      </View>

      {/* In-App Document Preview Modal (Open in Word on Web) */}
      <Modal
        visible={previewModal != null}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewModal(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.previewCard, { backgroundColor: colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]} numberOfLines={1}>
                {name}
              </Text>
              <TouchableOpacity onPress={() => setPreviewModal(null)} style={styles.closeIcon}>
                <Ionicons name="close" size={22} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.previewScroll} contentContainerStyle={styles.previewScrollContent}>
              {previewModal?.paragraphs.length ? (
                previewModal.paragraphs.map((p, idx) => (
                  <Text key={idx} style={[styles.previewPara, { color: colors.onSurface }]}>
                    {p}
                  </Text>
                ))
              ) : (
                <Text style={[styles.previewEmpty, { color: colors.onSurfaceVariant }]}>
                  {previewModal?.images.length
                    ? 'Image-based Word document preview:'
                    : 'Document preview is empty.'}
                </Text>
              )}
              {previewModal?.images.map((imgUri, idx) => (
                <Image
                  key={idx}
                  source={{ uri: imgUri }}
                  style={styles.previewImg}
                  resizeMode="contain"
                />
              ))}
            </ScrollView>
            <View style={styles.modalFooter}>
              <PrimaryButton
                title="Download to open in Word"
                icon="download-outline"
                onPress={() => {
                  setPreviewModal(null);
                  void saveFile();
                }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Desktop Web Share Options Modal */}
      <Modal
        visible={shareModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShareModal(false)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.shareCard, { backgroundColor: colors.surface }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.onSurface }]}>Share {name}</Text>
              <TouchableOpacity onPress={() => setShareModal(false)} style={styles.closeIcon}>
                <Ionicons name="close" size={22} color={colors.onSurfaceVariant} />
              </TouchableOpacity>
            </View>
            <Text style={[styles.shareHint, { color: colors.onSurfaceVariant }]}>
              Your desktop browser does not support direct file sharing. Choose an option below:
            </Text>
            <TouchableOpacity
              onPress={copyDocumentText}
              style={[styles.shareOption, { borderColor: colors.border }]}>
              <Ionicons name="copy-outline" size={20} color={colors.primary} />
              <Text style={[styles.shareOptionText, { color: colors.onSurface }]}>
                {copiedNotice ? 'Copied text to clipboard!' : 'Copy document text'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setShareModal(false);
                void Linking.openURL(
                  `mailto:?subject=${encodeURIComponent(name)}&body=${encodeURIComponent(
                    `Converted file: ${name}`,
                  )}`,
                );
              }}
              style={[styles.shareOption, { borderColor: colors.border }]}>
              <Ionicons name="mail-outline" size={20} color={colors.primary} />
              <Text style={[styles.shareOptionText, { color: colors.onSurface }]}>
                Compose Email
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setShareModal(false);
                void Linking.openURL(
                  `https://wa.me/?text=${encodeURIComponent(`Converted file: ${name}`)}`,
                );
              }}
              style={[styles.shareOption, { borderColor: colors.border }]}>
              <Ionicons name="logo-whatsapp" size={20} color="#16A34A" />
              <Text style={[styles.shareOptionText, { color: colors.onSurface }]}>
                Open WhatsApp
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setShareModal(false);
                void saveFile();
              }}
              style={[styles.shareOption, { borderColor: colors.border }]}>
              <Ionicons name="download-outline" size={20} color={colors.primary} />
              <Text style={[styles.shareOptionText, { color: colors.onSurface }]}>
                Save file to attach manually
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center' },
  checkWrap: { marginTop: 32, marginBottom: 14 },
  title: { fontSize: 26, fontWeight: '800', textAlign: 'center' },
  sub: { fontSize: 14, marginTop: 6, textAlign: 'center', maxWidth: 280 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    marginTop: 24,
  },
  docWrap: { marginRight: 14, alignItems: 'center', justifyContent: 'center' },
  multiList: { width: '100%', flex: 1, marginTop: 18 },
  multiCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
  },
  multiName: { fontSize: 14, fontWeight: '700' },
  thumb: { width: 42, height: 54, borderRadius: 6, marginRight: 12, backgroundColor: '#F3F4F6' },
  thumbLg: { width: 52, height: 68, borderRadius: 8, marginRight: 14, backgroundColor: '#F3F4F6' },
  miniBtn: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '700' },
  meta: { fontSize: 13, marginTop: 4 },
  warn: { fontSize: 13, marginTop: 8, lineHeight: 18 },
  actions: { width: '100%', marginTop: 'auto', paddingTop: 16 },
  row: { flexDirection: 'row', gap: 10, marginTop: 12 },
  secondary: {
    flex: 1,
    flexDirection: 'row',
    borderWidth: 1.5,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryText: { fontSize: 15, fontWeight: '700' },
  linkBtn: { alignItems: 'center', padding: 14 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  previewCard: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '85%',
    borderRadius: 20,
    padding: 18,
  },
  shareCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 20,
    padding: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', flex: 1, marginRight: 8 },
  closeIcon: { padding: 4 },
  previewScroll: { maxHeight: 420, marginBottom: 14 },
  previewScrollContent: { gap: 8, paddingBottom: 8 },
  previewPara: { fontSize: 14, lineHeight: 20 },
  previewEmpty: { fontSize: 14, fontStyle: 'italic' },
  previewImg: { width: '100%', height: 220, marginTop: 8, borderRadius: 8 },
  modalFooter: { marginTop: 4 },
  shareHint: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  shareOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 13,
    marginBottom: 8,
  },
  shareOptionText: { fontSize: 14.5, fontWeight: '600' },
});
