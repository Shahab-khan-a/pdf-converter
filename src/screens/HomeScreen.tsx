// HomeScreen — dashboard: search, hero PDF-to-Word card, category-filtered
// 10-tool grid, Recent Files (from history), Premium banner, Settings / History shortcuts.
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
type Category = 'all' | 'convert' | 'pdf' | 'ocr';

export const HOME_TOOLS: {
  id: ToolId;
  title: string;
  subtitle: string;
  icon: string;
  accent: 'word' | 'pdf';
  category: Exclude<Category, 'all'>;
}[] = [
  { id: 'pdf-to-word', title: 'PDF to Word', subtitle: 'PDF → editable DOCX', icon: 'document-text-outline', accent: 'word', category: 'convert' },
  { id: 'word-to-pdf', title: 'Word to PDF', subtitle: 'DOCX → PDF', icon: 'swap-horizontal-outline', accent: 'pdf', category: 'convert' },
  { id: 'pdf-to-excel', title: 'PDF to Excel', subtitle: 'Tables → XLSX', icon: 'grid-outline', accent: 'pdf', category: 'convert' },
  { id: 'pdf-to-jpg', title: 'PDF to JPG', subtitle: 'Pages → images', icon: 'image-outline', accent: 'pdf', category: 'convert' },
  { id: 'image-to-pdf', title: 'Image to PDF', subtitle: 'JPG / PNG → PDF', icon: 'images-outline', accent: 'pdf', category: 'convert' },
  { id: 'ocr-scanner', title: 'OCR Scanner', subtitle: 'Scan → editable Word', icon: 'scan-outline', accent: 'word', category: 'ocr' },
  { id: 'merge-pdf', title: 'Merge PDF', subtitle: 'Combine PDFs', icon: 'git-merge-outline', accent: 'pdf', category: 'pdf' },
  { id: 'split-pdf', title: 'Split PDF', subtitle: 'Extract page ranges', icon: 'cut-outline', accent: 'pdf', category: 'pdf' },
  { id: 'compress-pdf', title: 'Compress PDF', subtitle: 'Smaller file size', icon: 'contract-outline', accent: 'pdf', category: 'pdf' },
  { id: 'all-tools', title: 'All Tools', subtitle: 'See all 20 tools', icon: 'apps-outline', accent: 'word', category: 'pdf' },
];

const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'convert', label: 'Convert' },
  { id: 'pdf', label: 'PDF Tools' },
  { id: 'ocr', label: 'Scan & OCR' },
];

function formatSize(bytes?: number | null): string {
  if (bytes == null || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function HomeScreen({ navigation }: Props) {
  const { colors, shadows } = useTheme();
  const historyStore: any = useHistory?.() ?? {};
  const settingsStore: any = useSettings?.() ?? {};
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('all');

  const history: any[] = historyStore.history ?? historyStore.items ?? [];
  const isPremium = Boolean(settingsStore.settings?.isPremium ?? settingsStore.isPremium ?? false);

  const tools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HOME_TOOLS.filter((t) => {
      const matchesQuery = !q || t.title.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q);
      const matchesCat = category === 'all' || t.category === category;
      return matchesQuery && matchesCat;
    });
  }, [query, category]);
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
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={[styles.greeting, { color: colors.onSurfaceVariant }]}>
              Smart Document Converter
            </Text>
            <Text style={[styles.title, { color: colors.onBackground }]}>
              PDF to Word
            </Text>
          </View>
          <View style={styles.headerBtns}>
            <TouchableOpacity
              onPress={() => navigation.navigate('History')}
              style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}
              accessibilityLabel="Conversion history">
              <Ionicons name="time-outline" size={21} color={colors.onSurface} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => navigation.navigate('Settings')}
              style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}
              accessibilityLabel="Settings">
              <Ionicons name="settings-outline" size={21} color={colors.onSurface} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Search */}
        <View
          style={[
            styles.searchBox,
            { backgroundColor: colors.surface, borderColor: colors.border },
            shadows.small,
          ]}>
          <Ionicons name="search-outline" size={19} color={colors.onSurfaceVariant} style={styles.searchIcon} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search tools (e.g. Word, Merge, OCR)…"
            placeholderTextColor={colors.onSurfaceVariant}
            style={[styles.searchInput, { color: colors.onSurface }]}
            accessibilityLabel="Search tools"
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={colors.onSurfaceVariant} />
            </TouchableOpacity>
          )}
        </View>

        {/* Featured Hero Card */}
        <TouchableOpacity
          onPress={() => openTool('pdf-to-word')}
          activeOpacity={0.92}
          style={[styles.hero, { backgroundColor: colors.primary }, shadows.medium]}
          accessibilityRole="button">
          <View style={styles.heroTopRow}>
            <View style={styles.heroEyebrow}>
              <Ionicons name="flash" size={12} color={colors.onPrimary} />
              <Text style={[styles.heroEyebrowText, { color: colors.onPrimary }]}>FEATURED CONVERTER</Text>
            </View>
            <View style={styles.heroBadgeGroup}>
              <View style={[styles.pdfPill, { backgroundColor: colors.secondary }]}>
                <Text style={styles.pdfPillText}>PDF</Text>
              </View>
              <Ionicons name="arrow-forward" size={14} color={colors.onPrimary} style={styles.heroFlowArrow} />
              <View style={styles.wordPill}>
                <Text style={[styles.wordPillText, { color: colors.primary }]}>W</Text>
              </View>
            </View>
          </View>

          <Text style={[styles.heroTitle, { color: colors.onPrimary }]}>
            Convert PDF to Word
          </Text>
          <Text style={[styles.heroSub, { color: colors.onPrimary }]}>
            Preserve layout, headings, tables &amp; fonts in editable DOCX
          </Text>

          <View style={styles.heroFooter}>
            <View style={[styles.heroCta, { backgroundColor: colors.surface }]}>
              <Ionicons name="document-attach-outline" size={16} color={colors.primary} />
              <Text style={[styles.heroCtaText, { color: colors.primary }]}>Select PDF</Text>
              <Ionicons name="arrow-forward" size={15} color={colors.primary} />
            </View>
            <Text style={[styles.heroTag, { color: colors.onPrimary }]}>On-Device · Fast</Text>
          </View>
        </TouchableOpacity>

        {/* Tools Section + Filter Chips */}
        <View style={styles.sectionRow}>
          <Text style={[styles.section, { color: colors.onBackground }]}>Tools</Text>
          <TouchableOpacity onPress={() => navigation.navigate('AllTools')}>
            <Text style={[styles.seeAll, { color: colors.primary }]}>All 20 tools ›</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}>
          {CATEGORIES.map((c) => {
            const active = category === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                onPress={() => setCategory(c.id)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}>
                <Text
                  style={[
                    styles.filterText,
                    { color: active ? colors.onPrimary : colors.onSurfaceVariant },
                  ]}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {tools.length === 0 ? (
          <EmptyState icon="search" title="No tools found" message={`Nothing matches “${query}”.`} />
        ) : (
          <View style={styles.grid}>
            {tools.map((t) => (
              <View key={t.id} style={styles.cell}>
                <ToolCard
                  title={t.title}
                  subtitle={t.subtitle}
                  icon={t.icon}
                  accent={t.accent}
                  onPress={() => openTool(t.id)}
                />
              </View>
            ))}
          </View>
        )}

        {/* Premium Banner */}
        {!isPremium && (
          <TouchableOpacity
            onPress={() => navigation.navigate('Premium')}
            activeOpacity={0.9}
            style={[
              styles.premium,
              {
                backgroundColor: colors.surface,
                borderColor: colors.secondary,
              },
              shadows.small,
            ]}
            accessibilityRole="button">
            <View style={[styles.premiumIconBox, { backgroundColor: colors.secondaryContainer }]}>
              <Ionicons name="sparkles" size={22} color={colors.secondary} />
            </View>
            <View style={styles.premiumTextWrap}>
              <View style={styles.premiumTitleRow}>
                <Text style={[styles.premiumTitle, { color: colors.onSurface }]}>
                  Go Premium
                </Text>
                <View style={[styles.proPill, { backgroundColor: colors.secondary }]}>
                  <Text style={styles.proPillText}>PRO</Text>
                </View>
              </View>
              <Text style={[styles.premiumSub, { color: colors.onSurfaceVariant }]}>
                Ad-free, unlimited conversions, batch &amp; Urdu/Arabic OCR
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.onSurfaceVariant} />
          </TouchableOpacity>
        )}

        {/* Recent Files */}
        <View style={styles.sectionRow}>
          <Text style={[styles.section, { color: colors.onBackground }]}>Recent Files</Text>
          <TouchableOpacity onPress={() => navigation.navigate('History')}>
            <Text style={[styles.seeAll, { color: colors.primary }]}>See all</Text>
          </TouchableOpacity>
        </View>
        {recent.length === 0 ? (
          <EmptyState
            title="No conversions yet"
            message="Convert your first PDF and it will appear here."
            actionLabel="Convert a PDF"
            onActionPress={() => openTool('pdf-to-word')}
          />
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
  scrollContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 36 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  greeting: { fontSize: 13, fontWeight: '500' },
  title: { fontSize: 28, fontWeight: '800', marginTop: 2, letterSpacing: -0.3 },
  headerBtns: { flexDirection: 'row', gap: 10 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    marginBottom: 16,
  },
  searchIcon: { marginRight: 10 },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 15 },
  hero: { borderRadius: 22, padding: 20, marginBottom: 6 },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  heroEyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 5,
  },
  heroEyebrowText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  heroBadgeGroup: { flexDirection: 'row', alignItems: 'center' },
  pdfPill: { borderRadius: 7, paddingHorizontal: 7, paddingVertical: 4 },
  pdfPillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  heroFlowArrow: { marginHorizontal: 4, opacity: 0.9 },
  wordPill: { width: 28, height: 28, borderRadius: 7, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  wordPillText: { fontSize: 16, fontWeight: '800' },
  heroTitle: { fontSize: 22, fontWeight: '800' },
  heroSub: { fontSize: 13.5, marginTop: 4, opacity: 0.9, lineHeight: 19 },
  heroFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 },
  heroCta: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 6,
  },
  heroCtaText: { fontSize: 14, fontWeight: '700' },
  heroTag: { fontSize: 12, fontWeight: '600', opacity: 0.85 },
  sectionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, marginBottom: 10 },
  section: { fontSize: 19, fontWeight: '800' },
  seeAll: { fontSize: 14, fontWeight: '700' },
  filterRow: { gap: 8, paddingBottom: 10 },
  filterChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  filterText: { fontSize: 13, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  cell: { width: '50%', padding: 6 },
  premium: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    padding: 16,
    marginTop: 18,
    borderWidth: 1.5,
  },
  premiumIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  premiumTextWrap: { flex: 1 },
  premiumTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  premiumTitle: { fontSize: 16, fontWeight: '800' },
  proPill: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  proPillText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  premiumSub: { fontSize: 13, marginTop: 3, lineHeight: 18 },
});
