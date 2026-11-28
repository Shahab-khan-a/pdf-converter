// ConversionSettingsScreen — options before converting.
// PDF to Word: Editable / Layout / OCR mode radio, OCR language (en/ur/ar),
// page selection, output filename. Other tools get their relevant options
// (merge order, split ranges, compress level, rotate, password, watermark).
// Convert navigates to ConversionProgress with { tool, files, settings }.
import React, { useState } from 'react';
import {
  Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useTheme } from '../theme';
import PrimaryButton from '../components/PrimaryButton';
import type { ConversionMode, ConversionSettings, PickedFile, ToolId } from '../types';
import { formatSize } from './FilePickerScreen';

type Props = { navigation: any; route: any };

const MODES: { id: ConversionMode; title: string; desc: string }[] = [
  { id: 'editable', title: 'Editable text', desc: 'Best for editing — flowing text, tables kept where possible.' },
  { id: 'layout', title: 'Layout preservation', desc: 'Keeps the original page look as closely as possible.' },
  { id: 'ocr', title: 'OCR (scanned PDF)', desc: 'Reads text from scanned pages or images. Needs a language below.' },
];
const OCR_LANGS = [
  { id: 'en', label: 'English' },
  { id: 'ur', label: 'Urdu' },
  { id: 'ar', label: 'Arabic' },
];
const COMPRESS_LEVELS = ['Low', 'Medium', 'High'] as const;
const ROTATIONS = [90, 180, 270] as const;

export default function ConversionSettingsScreen({ navigation, route }: Props) {
  const { colors, spacing } = useTheme();
  const tool: ToolId = route?.params?.tool ?? 'pdf-to-word';
  const files: PickedFile[] = route?.params?.files ?? [];
  const first = (files[0] as any) ?? {};
  const baseName = String(first.name ?? 'document').replace(/\.[^.]+$/, '') || 'document';

  const [mode, setMode] = useState<ConversionMode>('editable');
  const [ocrLanguage, setOcrLanguage] = useState<'en' | 'ur' | 'ar'>('en');
  const [pages, setPages] = useState('');
  const [outputName, setOutputName] = useState(baseName);
  const [compressLevel, setCompressLevel] = useState<(typeof COMPRESS_LEVELS)[number]>('Medium');
  const [splitRanges, setSplitRanges] = useState('');
  const [rotateDegrees, setRotateDegrees] = useState<number>(90);
  const [password, setPassword] = useState('');
  const [watermarkText, setWatermarkText] = useState('');
  const [order, setOrder] = useState<PickedFile[]>(files);

  const isPdfToWord = tool === 'pdf-to-word';
  const isOcrTool = tool === 'ocr-scanner';

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  };

  const convert = () => {
    const name = outputName.trim();
    if (!name) { Alert.alert('Output name required', 'Enter a name for the converted file.'); return; }
    if (/[/\\:*?"<>|]/.test(name)) { Alert.alert('Invalid name', 'The file name cannot contain / \\ : * ? " < > |'); return; }
    if (tool === 'protect-pdf' && password.length < 4) {
      Alert.alert('Password too short', 'Enter a password of at least 4 characters.'); return;
    }
    if (tool === 'watermark-pdf' && !watermarkText.trim()) {
      Alert.alert('Watermark text required', 'Enter the text to stamp on each page.'); return;
    }
    if (files.length === 0) { Alert.alert('No file selected', 'Go back and pick a file first.'); return; }

    const settings = {
      mode: isPdfToWord || isOcrTool ? (isOcrTool ? 'ocr' : mode) : 'editable',
      ocrLanguage: mode === 'ocr' || isOcrTool ? ocrLanguage : undefined,
      pages: pages.trim() || undefined,
      outputName: name,
      compressLevel, splitRanges: splitRanges.trim() || undefined,
      rotateDegrees, password: password || undefined,
      watermarkText: watermarkText.trim() || undefined,
      mergeOrder: tool === 'merge-pdf' ? order.map((f: any) => f.uri) : undefined,
    } as unknown as ConversionSettings;

    navigation.navigate('ConversionProgress', { tool, files: tool === 'merge-pdf' ? order : files, settings });
  };

  const section = (t: string) => <Text style={[styles.section, { color: colors.onBackground }]}>{t}</Text>;
  const radio = (selected: boolean, onPress: () => void, title: string, desc?: string) => (
    <TouchableOpacity key={title} onPress={onPress} style={[styles.radioRow, { backgroundColor: colors.surface }]} accessibilityRole="radio" accessibilityState={{ selected }}>
      <View style={[styles.radioOuter, { borderColor: selected ? colors.primary : colors.outline ?? colors.surfaceVariant }]}>
        {selected && <View style={[styles.radioInner, { backgroundColor: colors.primary }]} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.radioTitle, { color: colors.onSurface }]}>{title}</Text>
        {desc ? <Text style={[styles.radioDesc, { color: colors.onSurfaceVariant }]}>{desc}</Text> : null}
      </View>
    </TouchableOpacity>
  );

  return (
    <ScrollView style={[styles.root, { backgroundColor: colors.background }]} contentContainerStyle={{ padding: spacing?.md ?? 16 }}>
      <Text style={[styles.title, { color: colors.onBackground }]}>Conversion settings</Text>

      <View style={[styles.summary, { backgroundColor: colors.surface }]}>
        <Text style={[styles.summaryName, { color: colors.onSurface }]} numberOfLines={1}>{first.name ?? 'No file'}</Text>
        <Text style={[styles.summaryMeta, { color: colors.onSurfaceVariant }]}>
          {formatSize(first.size)}{first.pageCount != null ? ` · ${first.pageCount} pages` : ''}
          {files.length > 1 ? ` · ${files.length} files` : ''}
        </Text>
      </View>

      {(isPdfToWord || isOcrTool) && (
        <>
          {section('Conversion mode')}
          {MODES.map((m) => radio(mode === m.id, () => setMode(m.id), m.title, m.desc))}
          {(mode === 'ocr' || isOcrTool) && (
            <>
              {section('OCR language')}
              <View style={styles.chips}>
                {OCR_LANGS.map((l) => (
                  <TouchableOpacity
                    key={l.id}
                    onPress={() => setOcrLanguage(l.id as any)}
                    style={[styles.chip, { backgroundColor: ocrLanguage === l.id ? colors.primary : colors.surface, borderColor: colors.outline ?? colors.surfaceVariant }]}
                  >
                    <Text style={{ color: ocrLanguage === l.id ? colors.onPrimary : colors.onSurface, fontWeight: '600' }}>{l.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={[styles.hint, { color: colors.onSurfaceVariant }]}>Right-to-left languages (Urdu, Arabic) are supported. OCR quality depends on scan clarity.</Text>
            </>
          )}
        </>
      )}

      {tool === 'merge-pdf' && (
        <>
          {section('File order (tap ↑ / ↓ to reorder)')}
          {order.map((f: any, i) => (
            <View key={String(f.uri ?? i)} style={[styles.orderRow, { backgroundColor: colors.surface }]}>
              <Text style={[styles.orderName, { color: colors.onSurface }]} numberOfLines={1}>{i + 1}. {f.name}</Text>
              <TouchableOpacity onPress={() => move(i, -1)} disabled={i === 0}><Text style={{ color: i === 0 ? colors.outline : colors.primary, fontSize: 18, padding: 6 }}>↑</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => move(i, 1)} disabled={i === order.length - 1}><Text style={{ color: i === order.length - 1 ? colors.outline : colors.primary, fontSize: 18, padding: 6 }}>↓</Text></TouchableOpacity>
            </View>
          ))}
        </>
      )}

      {(tool === 'split-pdf' || tool === 'extract-pages' || tool === 'delete-pages') && (
        <>
          {section(tool === 'split-pdf' ? 'Split ranges' : 'Pages')}
          <TextInput
            value={splitRanges}
            onChangeText={setSplitRanges}
            placeholder="e.g. 1-3, 5, 8-10"
            placeholderTextColor={colors.onSurfaceVariant}
            style={[styles.input, { backgroundColor: colors.surface, color: colors.onSurface, borderColor: colors.outline ?? colors.surfaceVariant }]}
          />
          <Text style={[styles.hint, { color: colors.onSurfaceVariant }]}>Leave blank to split every page into its own file (Split) or keep all pages.</Text>
        </>
      )}

      {tool === 'compress-pdf' && (
        <>
          {section('Compression level')}
          <View style={styles.chips}>
            {COMPRESS_LEVELS.map((l) => (
              <TouchableOpacity key={l} onPress={() => setCompressLevel(l)} style={[styles.chip, { backgroundColor: compressLevel === l ? colors.primary : colors.surface, borderColor: colors.outline ?? colors.surfaceVariant }]}>
                <Text style={{ color: compressLevel === l ? colors.onPrimary : colors.onSurface, fontWeight: '600' }}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}

      {tool === 'rotate-pdf' && (
        <>
          {section('Rotate by')}
          <View style={styles.chips}>
            {ROTATIONS.map((d) => (
              <TouchableOpacity key={d} onPress={() => setRotateDegrees(d)} style={[styles.chip, { backgroundColor: rotateDegrees === d ? colors.primary : colors.surface, borderColor: colors.outline ?? colors.surfaceVariant }]}>
                <Text style={{ color: rotateDegrees === d ? colors.onPrimary : colors.onSurface, fontWeight: '600' }}>{d}°</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}

      {tool === 'protect-pdf' && (
        <>
          {section('Password')}
          <TextInput value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 4 characters" placeholderTextColor={colors.onSurfaceVariant} style={[styles.input, { backgroundColor: colors.surface, color: colors.onSurface, borderColor: colors.outline ?? colors.surfaceVariant }]} />
        </>
      )}

      {tool === 'watermark-pdf' && (
        <>
          {section('Watermark text')}
          <TextInput value={watermarkText} onChangeText={setWatermarkText} placeholder="e.g. CONFIDENTIAL" placeholderTextColor={colors.onSurfaceVariant} style={[styles.input, { backgroundColor: colors.surface, color: colors.onSurface, borderColor: colors.outline ?? colors.surfaceVariant }]} />
        </>
      )}

      {isPdfToWord && (
        <>
          {section('Pages (optional)')}
          <TextInput value={pages} onChangeText={setPages} placeholder="All pages, or e.g. 1-3, 5" placeholderTextColor={colors.onSurfaceVariant} style={[styles.input, { backgroundColor: colors.surface, color: colors.onSurface, borderColor: colors.outline ?? colors.surfaceVariant }]} />
        </>
      )}

      {section('Output file name')}
      <TextInput value={outputName} onChangeText={setOutputName} placeholder="Output file name" placeholderTextColor={colors.onSurfaceVariant} style={[styles.input, { backgroundColor: colors.surface, color: colors.onSurface, borderColor: colors.outline ?? colors.surfaceVariant }]} />

      <View style={{ marginTop: 20 }}>
        <PrimaryButton title="Convert" onPress={convert} />
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.cancel}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Back</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 24, fontWeight: '800', marginBottom: 12 },
  summary: { borderRadius: 14, padding: 14, marginBottom: 8 },
  summaryName: { fontSize: 15, fontWeight: '700' },
  summaryMeta: { fontSize: 13, marginTop: 4 },
  section: { fontSize: 16, fontWeight: '700', marginTop: 18, marginBottom: 8 },
  radioRow: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: 14, padding: 14, marginBottom: 8 },
  radioOuter: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginRight: 12, marginTop: 2 },
  radioInner: { width: 12, height: 12, borderRadius: 6 },
  radioTitle: { fontSize: 15, fontWeight: '700' },
  radioDesc: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 9 },
  hint: { fontSize: 13, marginTop: 8, lineHeight: 18 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15 },
  orderRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, padding: 12, marginBottom: 8 },
  orderName: { flex: 1, fontSize: 14, fontWeight: '600' },
  cancel: { alignItems: 'center', padding: 12 },
});
