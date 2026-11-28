// HomeScreen — dashboard: search, hero PDF-to-Word card, 10-tool grid,
// Recent Files (from history), Premium banner, Settings / History shortcuts.
// Tapping a tool navigates to FilePicker with { tool }.
import React, { useMemo, useState } from 'react';
import {
  Alert, FlatList, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useHistory, useSettings } from '../store/AppContext';
import ToolCard from '../components/ToolCard';
import EmptyState from '../components/EmptyState';
import FileRow from '../components/FileRow';
import type { ToolId } from '../types';
import * as fileManager from '../services/fileManager';

type Props = { navigation: any };

export const HOME_TOOLS: {
  id: ToolId;
  title: string;
  subtitle: string;
  icon: string;
  accent: 'word' | 'pdf';
}[] = [
  { id: 'pdf-to-word', title: 'PDF to Word', subtitle: 'PDF → editable DOCX', icon: 'document-text-outline', accent: 'word' },
  { id: 'word-to-pdf', title: 'Word to PDF', subtitle: 'DOCX → PDF', icon: 'swap-horizontal-outline', accent: 'pdf' },
  { id: 'pdf-to-excel', title: 'PDF to Excel', subtitle: 'Tables → XLSX', icon: 'grid-outline', accent: 'pdf' },
  { id: 'pdf-to-jpg', title: 'PDF to JPG', subtitle: 'Pages → images', icon: 'image-outline', accent: 'pdf' },
  { id: 'image-to-pdf', title: 'Image to PDF', subtitle: 'JPG / PNG → PDF', icon: 'images-outline', accent: 'pdf' },
  { id: 'ocr-scanner', title: 'OCR Scanner', subtitle: 'Scan → editable Word', icon: 'scan-outline', accent: 'word' },
  { id: 'merge-pdf', title: 'Merge PDF', subtitle: 'Combine PDFs', icon: 'git-merge-outline', accent: 'pdf' },
  { id: 'split-pdf', title: 'Split PDF', subtitle: 'Extract page ranges', icon: 'cut-outline', accent: 'pdf' },
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Smaller file size', icon: 'contract-outline', accent: 'pdf' },
  { id: 'all-tools', title: 'All Tools', subtitle: 'See all 20 tools', icon: 'apps-outline', accent: 'word' },
];

function formatSize(bytes?: number | null): string {
  if (bytes == null || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function HomeScreen({ navigation }: Props) {
  const { colors, spacing } = useTheme();
  const historyStore: any = useHistory?.() ?? {};
  const settingsStore: any = useSettings?.() ?? {};
  const [query, setQuery] = useState('');

  const history: any[] = historyStore.history ?? historyStore.items ?? [];
  const isPremium = Boolean(settingsStore.settings?.isPremium ?? settingsStore.isPremium ?? false);

  const tools = useMemo(
    () => HOME_TOOLS.filter((t) => t.title.toLowerCase().includes(query.trim().toLowerCase())),
    [query],
  );
  const recent = history.slice(0, 5);

  const openTool = (tool: ToolId) => {
    if (tool === 'all-tools') navigation.navigate('AllTools');
    else navigation.navigate('FilePicker', { tool });
  };

  const handleOpen = async (item: any) => {
    try {
      const open = (fileManager as any).openFile;
      if (typeof open === 'function') await open(item.uri ?? item.path);
      else Alert.alert('Cannot open', 'No file opener is available in this build.');
    } catch (e: any) {
      Alert.alert('Could not open file', e?.message ?? 'The file may have been moved or deleted.');
    }
  };
  const handleShare = async (item: any) => {
    try {
      const share = (fileManager as any).shareFile;
      if (typeof share === 'function') await share(item.uri ?? item.path, item.name);
      else Alert.alert('Cannot share', 'Sharing is not available in this build.');
    } catch (e: any) {
      Alert.alert('Could not share file', e?.message ?? 'Please try again.');
    }
  };
  const handleDelete = (item: any) => {
    Alert.alert('Delete file?', `"${item.name ?? 'This file'}" will be removed from history and storage.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          try {
            const remove = historyStore.removeItem ?? historyStore.removeHistory ?? historyStore.deleteItem;
            if (typeof remove === 'function') await remove(item.id);
            const del = (fileManager as any).deleteFile;
            if (typeof del === 'function' && item.uri) await del(item.uri);
          } catch (e: any) {
            Alert.alert('Could not delete', e?.message ?? 'Please try again.');
          }
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]} edges={['top']}>
      <ScrollView
        style={styles.root}
        contentContainerStyle={{ paddingHorizontal: spacing?.md ?? 16, paddingTop: 12, paddingBottom: 32 }}>
        <View style={styles.header}>
          <View>
            <Text style={[styles.greeting, { color: colors.onSurfaceVariant }]}>Smart Document Converter</Text>
            <Text style={[styles.title, { color: colors.onBackground }]}>PDF to Word</Text>
          </View>
          <View style={styles.headerBtns}>
            <TouchableOpacity onPress={() => navigation.navigate('History')} style={[styles.iconBtn, { backgroundColor: colors.surfaceVariant }]} accessibilityLabel="Conversion history">
              <Ionicons name="time-outline" size={22} color={colors.onSurfaceVariant} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => navigation.navigate('Settings')} style={[styles.iconBtn, { backgroundColor: colors.surfaceVariant }]} accessibilityLabel="Settings">
              <Ionicons name="settings-outline" size={22} color={colors.onSurfaceVariant} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={[styles.searchBox, { backgroundColor: colors.surface, borderColor: colors.outline ?? colors.surfaceVariant }]}>
          <Ionicons name="search-outline" size={18} color={colors.onSurfaceVariant} style={styles.searchIcon} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search tools…"
            placeholderTextColor={colors.onSurfaceVariant}
            style={[styles.searchInput, { color: colors.onSurface }]}
            accessibilityLabel="Search tools"
          />
        </View>

        <TouchableOpacity
          onPress={() => openTool('pdf-to-word')}
          style={[styles.hero, { backgroundColor: colors.primary }]}
          accessibilityRole="button"
        >
          <View style={styles.heroBadgeGroup}>
            <View style={[styles.pdfPill, { backgroundColor: colors.secondary }]}>
              <Text style={styles.pdfPillText}>PDF</Text>
            </View>
            <Ionicons name="arrow-forward" size={14} color={colors.onPrimary} style={styles.heroFlowArrow} />
            <View style={styles.wordPill}>
              <Text style={[styles.wordPillText, { color: colors.primary }]}>W</Text>
            </View>
          </View>
          <View style={styles.heroText}>
            <Text style={[styles.heroTitle, { color: colors.onPrimary }]}>PDF to Word</Text>
            <Text style={[styles.heroSub, { color: colors.onPrimary }]}>Accurate, editable DOCX — formatting kept</Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={colors.onPrimary} />
        </TouchableOpacity>

        <Text style={[styles.section, { color: colors.onBackground }]}>Tools</Text>
        {tools.length === 0 ? (
          <EmptyState icon="search" title="No tools found" message={`Nothing matches “${query}”.`} />
        ) : (
          <View style={styles.grid}>
            {tools.map((t) => (
              <View key={t.id} style={styles.cell}>
                <ToolCard title={t.title} subtitle={t.subtitle} icon={t.icon} accent={t.accent} onPress={() => openTool(t.id)} />
              </View>
            ))}
          </View>
        )}

        {!isPremium && (
          <TouchableOpacity
            onPress={() => navigation.navigate('Premium')}
            style={[
              styles.premium,
              {
                backgroundColor: colors.secondaryContainer ?? colors.surfaceVariant,
                borderColor: colors.secondary,
              },
            ]}
            accessibilityRole="button"
          >
            <View style={styles.premiumRow}>
              <Ionicons name="sparkles-outline" size={20} color={colors.secondary} style={styles.premiumIcon} />
              <View style={styles.premiumTextWrap}>
                <Text style={[styles.premiumTitle, { color: colors.onSurface }]}>Go Premium — ad-free, batch &amp; large files</Text>
                <Text style={[styles.premiumSub, { color: colors.onSurfaceVariant }]}>Higher limits, advanced OCR, no ads. Tap to see pricing.</Text>
              </View>
            </View>
          </TouchableOpacity>
        )}

        <View style={styles.sectionRow}>
          <Text style={[styles.section, { color: colors.onBackground }]}>Recent Files</Text>
          <TouchableOpacity onPress={() => navigation.navigate('History')}>
            <Text style={{ color: colors.primary, fontWeight: '600' }}>See all</Text>
          </TouchableOpacity>
        </View>
        {recent.length === 0 ? (
          <EmptyState title="No conversions yet" message="Convert your first PDF and it will appear here." actionLabel="Convert a PDF" onActionPress={() => openTool('pdf-to-word')} />
        ) : (
          <FlatList
            data={recent}
            scrollEnabled={false}
            keyExtractor={(item: any) => String(item.id ?? item.uri ?? item.name)}
            renderItem={({ item }: any) => (
              <FileRow
                file={{ uri: item.uri ?? item.path, name: item.name, size: item.size, pageCount: item.pageCount }}
                subtitle={`${item.type ?? item.tool ?? 'Converted'} · ${formatSize(item.size)}`}
                onOpen={() => handleOpen(item)}
                onShare={() => handleShare(item)}
                onDelete={() => handleDelete(item)}
                onRename={undefined}
              />
            )}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  greeting: { fontSize: 13 },
  title: { fontSize: 26, fontWeight: '800', marginTop: 2 },
  headerBtns: { flexDirection: 'row', gap: 8 },
  iconBtn: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  searchBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, marginBottom: 14 },
  searchIcon: { marginRight: 8 },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 15 },
  hero: { flexDirection: 'row', alignItems: 'center', borderRadius: 20, padding: 18, marginBottom: 8 },
  heroBadgeGroup: { flexDirection: 'row', alignItems: 'center', marginRight: 14 },
  pdfPill: { borderRadius: 8, paddingHorizontal: 7, paddingVertical: 5 },
  pdfPillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  heroFlowArrow: { marginHorizontal: 4, opacity: 0.9 },
  wordPill: { width: 32, height: 32, borderRadius: 8, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  wordPillText: { fontSize: 18, fontWeight: '800' },
  heroText: { flex: 1 },
  heroTitle: { fontSize: 20, fontWeight: '700' },
  heroSub: { fontSize: 13, marginTop: 2, opacity: 0.9 },
  section: { fontSize: 18, fontWeight: '700', marginTop: 16, marginBottom: 10 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  cell: { width: '50%', padding: 6 },
  premium: { borderRadius: 16, padding: 16, marginTop: 16, borderWidth: 1 },
  premiumRow: { flexDirection: 'row', alignItems: 'center' },
  premiumIcon: { marginRight: 12 },
  premiumTextWrap: { flex: 1 },
  premiumTitle: { fontSize: 15, fontWeight: '700' },
  premiumSub: { fontSize: 13, marginTop: 4 },
});
