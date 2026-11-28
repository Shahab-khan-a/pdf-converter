// AllToolsScreen — the full catalogue of 20 tools, grouped:
// Conversion (10) / Advanced PDF (10) / OCR (3). Tapping a tool navigates
// to FilePicker with { tool }. No tool here is a dead button.
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import ToolCard from '../components/ToolCard';
import type { ToolId } from '../types';

type Props = { navigation: any };

type Tool = { id: ToolId; title: string; subtitle: string; icon: string; accent: 'word' | 'pdf' };

const GROUPS: { heading: string; accentType: 'word' | 'pdf' | 'ocr'; tools: Tool[] }[] = [
  {
    heading: 'Conversion',
    accentType: 'word',
    tools: [
      { id: 'pdf-to-word', title: 'PDF to Word', subtitle: 'PDF → editable DOCX', icon: 'document-text-outline', accent: 'word' },
      { id: 'word-to-pdf', title: 'Word to PDF', subtitle: 'DOCX → PDF', icon: 'swap-horizontal-outline', accent: 'pdf' },
      { id: 'pdf-to-excel', title: 'PDF to Excel', subtitle: 'Tables → XLSX', icon: 'grid-outline', accent: 'pdf' },
      { id: 'pdf-to-jpg', title: 'PDF to JPG', subtitle: 'Pages → JPG images', icon: 'image-outline', accent: 'pdf' },
      { id: 'jpg-to-pdf', title: 'JPG to PDF', subtitle: 'JPG images → PDF', icon: 'images-outline', accent: 'pdf' },
      { id: 'pdf-to-png', title: 'PDF to PNG', subtitle: 'Pages → PNG images', icon: 'image-outline', accent: 'pdf' },
      { id: 'png-to-pdf', title: 'PNG to PDF', subtitle: 'PNG images → PDF', icon: 'images-outline', accent: 'pdf' },
      { id: 'pdf-to-pptx', title: 'PDF to PowerPoint', subtitle: 'PDF → PPTX slides', icon: 'easel-outline', accent: 'pdf' },
      { id: 'pptx-to-pdf', title: 'PowerPoint to PDF', subtitle: 'PPTX → PDF', icon: 'swap-horizontal-outline', accent: 'pdf' },
      { id: 'pdf-to-text', title: 'PDF to Text', subtitle: 'Extract plain text', icon: 'reader-outline', accent: 'pdf' },
    ],
  },
  {
    heading: 'Advanced PDF',
    accentType: 'pdf',
    tools: [
      { id: 'merge-pdf', title: 'Merge PDF', subtitle: 'Combine PDFs into one', icon: 'git-merge-outline', accent: 'pdf' },
      { id: 'split-pdf', title: 'Split PDF', subtitle: 'Split by page ranges', icon: 'cut-outline', accent: 'pdf' },
      { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Smaller file, same content', icon: 'contract-outline', accent: 'pdf' },
      { id: 'rotate-pdf', title: 'Rotate PDF', subtitle: 'Rotate pages 90° / 180° / 270°', icon: 'refresh-outline', accent: 'pdf' },
      { id: 'extract-pages', title: 'Extract Pages', subtitle: 'Pull pages into a new PDF', icon: 'copy-outline', accent: 'pdf' },
      { id: 'delete-pages', title: 'Delete Pages', subtitle: 'Remove unwanted pages', icon: 'trash-outline', accent: 'pdf' },
      { id: 'reorder-pages', title: 'Reorder Pages', subtitle: 'Rearrange page order', icon: 'reorder-four-outline', accent: 'pdf' },
      { id: 'protect-pdf', title: 'Protect PDF', subtitle: 'Add a password', icon: 'lock-closed-outline', accent: 'pdf' },
      { id: 'unlock-pdf', title: 'Unlock PDF', subtitle: 'Remove password (if authorised)', icon: 'lock-open-outline', accent: 'pdf' },
      { id: 'watermark-pdf', title: 'Add Watermark', subtitle: 'Stamp text on every page', icon: 'water-outline', accent: 'pdf' },
    ],
  },
  {
    heading: 'OCR',
    accentType: 'ocr',
    tools: [
      { id: 'ocr-scanner', title: 'OCR Scanner', subtitle: 'Scan → editable Word', icon: 'scan-outline', accent: 'word' },
      { id: 'pdf-to-word', title: 'Scanned PDF to Word', subtitle: 'OCR mode, English / Urdu / Arabic', icon: 'document-text-outline', accent: 'word' },
      { id: 'image-to-pdf', title: 'Image to PDF', subtitle: 'JPG / PNG → PDF', icon: 'images-outline', accent: 'pdf' },
    ],
  },
];

export default function AllToolsScreen({ navigation }: Props) {
  const { colors, spacing } = useTheme();
  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{ padding: spacing?.md ?? 16, paddingBottom: 36 }}>
      <Text style={[styles.title, { color: colors.onBackground }]}>All tools</Text>
      <Text style={[styles.sub, { color: colors.onSurfaceVariant }]}>
        20 tools — conversion, PDF editing and OCR.
      </Text>
      {GROUPS.map((g) => {
        const barColor =
          g.accentType === 'pdf'
            ? colors.secondary
            : g.accentType === 'ocr'
              ? colors.success
              : colors.primary;
        return (
          <View key={g.heading}>
            <View style={[styles.headingRow, { borderLeftColor: barColor }]}>
              <Text style={[styles.heading, { color: colors.onBackground }]}>{g.heading}</Text>
            </View>
            <View style={styles.grid}>
              {g.tools.map((t) => (
                <View key={`${g.heading}-${t.id}-${t.title}`} style={styles.cell}>
                  <ToolCard
                    title={t.title}
                    subtitle={t.subtitle}
                    icon={t.icon}
                    accent={t.accent}
                    onPress={() => navigation.navigate('FilePicker', { tool: t.id })}
                  />
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 26, fontWeight: '800' },
  sub: { fontSize: 14, marginTop: 4 },
  headingRow: {
    borderLeftWidth: 4,
    paddingLeft: 10,
    marginTop: 22,
    marginBottom: 10,
  },
  heading: { fontSize: 18, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  cell: { width: '50%', padding: 6 },
});
