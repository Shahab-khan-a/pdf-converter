// FilePickerScreen — picks real files via fileManager, shows name / size /
// page count, supports multi-select (merge / batch), remove, then Continue
// to ConversionSettings. Picker cancel is a non-error; permission / picker
// failures are shown in plain language.
import React, { useState } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import PrimaryButton from '../components/PrimaryButton';
import EmptyState from '../components/EmptyState';
import type { PickedFile, ToolId } from '../types';
import * as fileManager from '../services/fileManager';

type Props = { navigation: any; route: any };

const TOOL_LABELS: Record<string, string> = {
  'pdf-to-word': 'PDF to Word', 'word-to-pdf': 'Word to PDF', 'pdf-to-excel': 'PDF to Excel',
  'pdf-to-jpg': 'PDF to JPG', 'pdf-to-png': 'PDF to PNG', 'pdf-to-pptx': 'PDF to PowerPoint',
  'pptx-to-pdf': 'PowerPoint to PDF', 'pdf-to-text': 'PDF to Text',
  'image-to-pdf': 'Image to PDF', 'png-to-pdf': 'PNG to PDF', 'jpg-to-pdf': 'JPG to PDF',
  'ocr-scanner': 'OCR Scanner', 'merge-pdf': 'Merge PDF', 'split-pdf': 'Split PDF',
  'compress-pdf': 'Compress PDF', 'rotate-pdf': 'Rotate PDF', 'extract-pages': 'Extract Pages',
  'delete-pages': 'Delete Pages', 'reorder-pages': 'Reorder Pages',
  'protect-pdf': 'Protect PDF', 'unlock-pdf': 'Unlock PDF', 'watermark-pdf': 'Add Watermark',
  'edit-pdf': 'Edit PDF',
};

const PDF_TOOLS = new Set(['pdf-to-word', 'pdf-to-excel', 'pdf-to-jpg', 'pdf-to-png', 'pdf-to-pptx', 'pdf-to-text', 'merge-pdf', 'split-pdf', 'compress-pdf', 'rotate-pdf', 'extract-pages', 'delete-pages', 'reorder-pages', 'protect-pdf', 'unlock-pdf', 'watermark-pdf', 'edit-pdf']);
const IMAGE_TOOLS = new Set(['image-to-pdf', 'png-to-pdf', 'jpg-to-pdf', 'ocr-scanner']);
const MULTI_TOOLS = new Set(['merge-pdf', 'image-to-pdf', 'ocr-scanner']);

export function formatSize(bytes?: number | null): string {
  if (bytes == null || Number.isNaN(bytes)) return 'Unknown size';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function FilePickerScreen({ navigation, route }: Props) {
  const { colors, spacing, shadows } = useTheme();
  const tool: ToolId = route?.params?.tool ?? 'pdf-to-word';
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const multi = MULTI_TOOLS.has(tool as string);
  const label = TOOL_LABELS[tool as string] ?? 'Convert';

  const pick = async () => {
    setError(null);
    setPicking(true);
    try {
      const fm: any = fileManager as any;
      let picked: PickedFile[] | PickedFile | null = null;
      if (tool === 'word-to-pdf' && typeof fm.pickWordFiles === 'function') {
        picked = await fm.pickWordFiles({ multiple: multi });
      } else if (tool === 'pptx-to-pdf' && typeof fm.pickPptFiles === 'function') {
        picked = await fm.pickPptFiles({ multiple: multi });
      } else if (IMAGE_TOOLS.has(tool as string) && typeof fm.pickImageFiles === 'function') {
        picked = await fm.pickImageFiles({ multiple: multi });
      } else if (typeof fm.pickPdfFiles === 'function') {
        picked = await fm.pickPdfFiles({ multiple: multi });
      } else if (typeof fm.pickFiles === 'function') {
        picked = await fm.pickFiles({ multiple: multi });
      } else {
        throw new Error('No file picker is available in this build.');
      }
      if (!picked || (Array.isArray(picked) && picked.length === 0)) return;
      const list = Array.isArray(picked) ? picked : [picked];
      const enriched = await Promise.all(
        list.map(async (f: any) => {
          if (f.pageCount != null) return f;
          try {
            const info = typeof fm.getFileInfo === 'function' ? await fm.getFileInfo(f.uri) : null;
            return { ...f, pageCount: info?.pageCount ?? f.pageCount, size: f.size ?? info?.size };
          } catch { return f; }
        }),
      );
      setFiles((prev) => (multi ? [...prev, ...enriched] : enriched));
    } catch (e: any) {
      const msg = String(e?.message ?? e ?? '');
      if (/cancel/i.test(msg)) return;
      if (/permission|denied|not allowed/i.test(msg)) {
        setError('Permission needed: allow file access in your device Settings, then try again.');
      } else {
        setError(msg || 'Could not open the file picker. Please try again.');
      }
    } finally {
      setPicking(false);
    }
  };

  const removeFile = (uri: string) => setFiles((prev) => prev.filter((f: any) => f.uri !== uri));

  return (
    <View style={[styles.root, { backgroundColor: colors.background, padding: spacing?.md ?? 16 }]}>
      <Text style={[styles.title, { color: colors.onBackground }]}>{label}</Text>
      <Text style={[styles.sub, { color: colors.onSurfaceVariant }]}>
        {multi ? 'Select one or more files. Tap × to remove a file.' : 'Select a file to convert.'}
      </Text>

      <TouchableOpacity
        onPress={pick}
        disabled={picking}
        activeOpacity={0.85}
        style={[
          styles.pickBox,
          { backgroundColor: colors.surface, borderColor: colors.primary },
          shadows.small,
        ]}
        accessibilityRole="button">
        <View style={[styles.pickCircle, { backgroundColor: colors.primaryContainer }]}>
          <Ionicons name="cloud-upload-outline" size={30} color={colors.primary} />
        </View>
        <Text style={[styles.pickText, { color: colors.primary }]}>
          {picking ? 'Opening picker…' : 'Browse files'}
        </Text>
        <Text style={[styles.pickHint, { color: colors.onSurfaceVariant }]}>
          {PDF_TOOLS.has(tool as string)
            ? 'Supports PDF documents'
            : tool === 'word-to-pdf'
              ? 'Supports Word (.docx) documents'
              : tool === 'pptx-to-pdf'
                ? 'Supports PowerPoint (.pptx) files'
                : 'Supports JPG and PNG images'}
        </Text>
      </TouchableOpacity>

      {error && (
        <View style={[styles.errorBox, { backgroundColor: colors.errorContainer, borderColor: colors.error }]}>
          <Ionicons name="alert-circle" size={20} color={colors.error} style={{ marginRight: 10 }} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
            <TouchableOpacity onPress={pick}>
              <Text style={{ color: colors.primary, fontWeight: '700', marginTop: 6 }}>Try again</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {files.length === 0 ? (
        <EmptyState
          title="No file selected yet"
          message="Browse and pick a file to see its name, size and page count here."
          actionLabel="Browse files"
          onActionPress={pick}
        />
      ) : (
        <FlatList
          data={files}
          keyExtractor={(f: any, i) => String(f.uri ?? f.name ?? i)}
          renderItem={({ item, index }: any) => {
            const ext = (item.name ?? '?').split('.').pop()?.toUpperCase() ?? 'FILE';
            const isPdf = ext === 'PDF';
            return (
              <View style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
                <View style={[styles.fileIcon, { backgroundColor: isPdf ? colors.secondaryContainer : colors.primaryContainer }]}>
                  <Text style={{ color: isPdf ? colors.secondary : colors.primary, fontWeight: '800', fontSize: 12 }}>
                    {ext.slice(0, 4)}
                  </Text>
                </View>
                <View style={styles.rowText}>
                  <Text style={[styles.fileName, { color: colors.onSurface }]} numberOfLines={1}>
                    {item.name ?? item.uri?.split('/').pop()}
                  </Text>
                  <Text style={[styles.fileMeta, { color: colors.onSurfaceVariant }]}>
                    {formatSize(item.size)}
                    {item.pageCount != null ? ` · ${item.pageCount} page${item.pageCount === 1 ? '' : 's'}` : ''}
                    {multi ? ` · #${index + 1}` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => removeFile(item.uri)}
                  style={[styles.removeBtn, { backgroundColor: colors.errorContainer }]}
                  accessibilityLabel={`Remove ${item.name}`}>
                  <Ionicons name="close" size={18} color={colors.error} />
                </TouchableOpacity>
              </View>
            );
          }}
        />
      )}

      <View style={styles.bottom}>
        <PrimaryButton
          title="Continue"
          icon="arrow-forward"
          disabled={files.length === 0}
          onPress={() => {
            if (tool === 'edit-pdf') {
              navigation.navigate('PdfEditor', { file: files[0] });
            } else {
              navigation.navigate('ConversionSettings', { tool, files });
            }
          }}
        />
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.cancel}>
          <Text style={{ color: colors.onSurfaceVariant, fontWeight: '600' }}>Back</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 26, fontWeight: '800' },
  sub: { fontSize: 14, marginTop: 4, marginBottom: 16 },
  pickBox: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    marginBottom: 16,
  },
  pickCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  pickText: { fontSize: 17, fontWeight: '700' },
  pickHint: { fontSize: 13, marginTop: 4 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
  },
  errorText: { fontSize: 14, lineHeight: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginBottom: 10,
  },
  fileIcon: { width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  rowText: { flex: 1 },
  fileName: { fontSize: 15, fontWeight: '700' },
  fileMeta: { fontSize: 13, marginTop: 2 },
  removeBtn: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  bottom: { marginTop: 'auto', paddingTop: 12 },
  cancel: { alignItems: 'center', padding: 12 },
});
