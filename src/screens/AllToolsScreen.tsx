// AllToolsScreen — the full catalogue of 20 tools, grouped:
// Conversion (10) / Advanced PDF (10) / OCR (3), with live search & category filter.
// Tapping a tool navigates to FilePicker with { tool }.
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import ToolCard from '../components/ToolCard';
import EmptyState from '../components/EmptyState';
import type { MockupToolKind } from '../components/DocIllustration';
import type { ToolId } from '../types';

type Props = { navigation: any };

type Tool = {
  id: ToolId;
  title: string;
  subtitle: string;
  icon: string;
  accent: 'word' | 'pdf';
  illustration?: MockupToolKind;
};

const GROUPS: { heading: string; accentType: 'word' | 'pdf' | 'ocr'; tools: Tool[] }[] = [
  {
    heading: 'Conversion',
    accentType: 'word',
    tools: [
      { id: 'pdf-to-word', title: 'PDF to Word', subtitle: 'PDF → editable DOCX', icon: 'document-text-outline', accent: 'word', illustration: 'pdf-to-word' },
      { id: 'word-to-pdf', title: 'Word to PDF', subtitle: 'DOCX → PDF', icon: 'swap-horizontal-outline', accent: 'pdf', illustration: 'word-to-pdf' },
      { id: 'pdf-to-excel', title: 'PDF to Excel', subtitle: 'Tables → XLSX', icon: 'grid-outline', accent: 'pdf', illustration: 'pdf-to-excel' },
      { id: 'pdf-to-jpg', title: 'PDF to JPG', subtitle: 'Pages → JPG images', icon: 'image-outline', accent: 'pdf', illustration: 'pdf-to-jpg' },
      { id: 'jpg-to-pdf', title: 'JPG to PDF', subtitle: 'JPG images → PDF', icon: 'images-outline', accent: 'pdf', illustration: 'image-to-pdf' },
      { id: 'pdf-to-png', title: 'PDF to PNG', subtitle: 'Pages → PNG images', icon: 'image-outline', accent: 'pdf', illustration: 'pdf-to-png' },
      { id: 'png-to-pdf', title: 'PNG to PDF', subtitle: 'PNG images → PDF', icon: 'images-outline', accent: 'pdf', illustration: 'image-to-pdf' },
      { id: 'pdf-to-pptx', title: 'PDF to PowerPoint', subtitle: 'PDF → PPTX slides', icon: 'easel-outline', accent: 'pdf', illustration: 'pdf-to-pptx' },
      { id: 'pptx-to-pdf', title: 'PowerPoint to PDF', subtitle: 'PPTX → PDF', icon: 'swap-horizontal-outline', accent: 'pdf', illustration: 'pptx-to-pdf' },
      { id: 'pdf-to-text', title: 'PDF to Text', subtitle: 'Extract plain text', icon: 'reader-outline', accent: 'pdf', illustration: 'pdf-to-text' },
    ],
  },
  {
    heading: 'Advanced PDF',
    accentType: 'pdf',
    tools: [
      { id: 'edit-pdf', title: 'Edit PDF', subtitle: 'Add text, highlight & sign directly', icon: 'create-outline', accent: 'word' },
      { id: 'merge-pdf', title: 'Merge PDF', subtitle: 'Combine PDFs into one', icon: 'git-merge-outline', accent: 'pdf', illustration: 'merge-pdf' },
      { id: 'split-pdf', title: 'Split PDF', subtitle: 'Split by page ranges', icon: 'cut-outline', accent: 'pdf', illustration: 'split-pdf' },
      { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Smaller file, same content', icon: 'contract-outline', accent: 'pdf', illustration: 'compress-pdf' },
      { id: 'rotate-pdf', title: 'Rotate PDF', subtitle: 'Rotate pages 90° / 180° / 270°', icon: 'refresh-outline', accent: 'pdf', illustration: 'rotate-pdf' },
      { id: 'extract-pages', title: 'Extract Pages', subtitle: 'Pull pages into a new PDF', icon: 'copy-outline', accent: 'pdf', illustration: 'extract-pages' },
      { id: 'delete-pages', title: 'Delete Pages', subtitle: 'Remove unwanted pages', icon: 'trash-outline', accent: 'pdf', illustration: 'delete-pages' },
      { id: 'reorder-pages', title: 'Reorder Pages', subtitle: 'Rearrange page order', icon: 'reorder-four-outline', accent: 'pdf', illustration: 'reorder-pages' },
      { id: 'protect-pdf', title: 'Protect PDF', subtitle: 'Add a password', icon: 'lock-closed-outline', accent: 'pdf', illustration: 'protect-pdf' },
      { id: 'unlock-pdf', title: 'Unlock PDF', subtitle: 'Remove password (if authorised)', icon: 'lock-open-outline', accent: 'pdf', illustration: 'unlock-pdf' },
      { id: 'watermark-pdf', title: 'Add Watermark', subtitle: 'Stamp text on every page', icon: 'water-outline', accent: 'pdf', illustration: 'watermark-pdf' },
    ],
  },
  {
    heading: 'OCR',
    accentType: 'ocr',
    tools: [
      { id: 'ocr-scanner', title: 'OCR Scanner', subtitle: 'Scan → editable Word', icon: 'scan-outline', accent: 'word', illustration: 'ocr-scanner' },
      { id: 'pdf-to-word', title: 'Scanned PDF to Word', subtitle: 'OCR mode, English / Urdu / Arabic', icon: 'document-text-outline', accent: 'word', illustration: 'pdf-to-word' },
      { id: 'image-to-pdf', title: 'Image to PDF', subtitle: 'JPG / PNG → PDF', icon: 'images-outline', accent: 'pdf', illustration: 'image-to-pdf' },
    ],
  },
];

export default function AllToolsScreen({ navigation }: Props) {
  const { colors, spacing, shadows } = useTheme();
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('All');

  const visibleGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GROUPS.filter((g) => groupFilter === 'All' || g.heading === groupFilter)
      .map((g) => ({
        ...g,
        tools: g.tools.filter(
          (t) =>
            !q ||
            t.title.toLowerCase().includes(q) ||
            t.subtitle.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.tools.length > 0);
  }, [query, groupFilter]);

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{ padding: spacing?.md ?? 16, paddingBottom: 36 }}>
      <Text style={[styles.title, { color: colors.onBackground }]}>All tools</Text>
      <Text style={[styles.sub, { color: colors.onSurfaceVariant }]}>
        20+ tools — conversion, PDF editing and OCR.
      </Text>

      <View
        style={[
          styles.searchBox,
          { backgroundColor: colors.surface, borderColor: colors.border },
          shadows.small,
        ]}>
        <Ionicons name="search-outline" size={18} color={colors.onSurfaceVariant} style={{ marginRight: 8 }} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search all tools…"
          placeholderTextColor={colors.onSurfaceVariant}
          style={[styles.searchInput, { color: colors.onSurface }]}
          accessibilityLabel="Search all tools"
        />
        {query.length > 0 && (
          <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={colors.onSurfaceVariant} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {['All', 'Conversion', 'Advanced PDF', 'OCR'].map((tab) => {
          const active = groupFilter === tab;
          return (
            <TouchableOpacity
              key={tab}
              onPress={() => setGroupFilter(tab)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active ? colors.primary : colors.surface,
                  borderColor: active ? colors.primary : colors.border,
                },
              ]}>
              <Text style={[styles.filterText, { color: active ? colors.onPrimary : colors.onSurfaceVariant }]}>
                {tab}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {visibleGroups.length === 0 ? (
        <EmptyState icon="search" title="No matching tools" message={`Nothing matches “${query}”.`} />
      ) : (
        visibleGroups.map((g) => {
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
                      illustration={t.illustration}
                      accent={t.accent}
                      onPress={() => navigation.navigate('FilePicker', { tool: t.id })}
                    />
                  </View>
                ))}
              </View>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 26, fontWeight: '800' },
  sub: { fontSize: 14, marginTop: 4, marginBottom: 14 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 15 },
  filterRow: { gap: 8, paddingBottom: 6 },
  filterChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  filterText: { fontSize: 13, fontWeight: '700' },
  headingRow: {
    borderLeftWidth: 4,
    paddingLeft: 10,
    marginTop: 18,
    marginBottom: 10,
  },
  heading: { fontSize: 18, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  cell: { width: '50%', padding: 6 },
});
