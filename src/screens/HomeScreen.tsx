// HomeScreen — matches the clean, vibrant PDF-to-Word dashboard design:
// Top logo + Convert / PDF to Word header, History & Settings buttons,
// Blue Hero Banner (PDF -> Word graphic + "Turn PDF into Editable Word" + Select File CTA),
// 6-card Tools grid with rich 3D-style illustrations, "Works in Seconds" banner,
// and Recent Files / Premium below.
import React from 'react';
import {
  Alert, FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useHistory, useSettings } from '../store/AppContext';
import ToolCard from '../components/ToolCard';
import EmptyState from '../components/EmptyState';
import FileRow from '../components/FileRow';
import {
  AppLogoBadge,
  HeroPdfToWordGraphic,
  type MockupToolKind,
} from '../components/DocIllustration';
import type { ToolId } from '../types';
import * as fileManager from '../services/fileManager';

type Props = { navigation: any };

export const HOME_TOOLS: {
  id: ToolId;
  title: string;
  subtitle: string;
  icon: string;
  illustration: MockupToolKind;
  accent: 'word' | 'pdf';
}[] = [
  { id: 'pdf-to-word', title: 'PDF to Word', subtitle: 'PDF → editable DOCX', icon: 'document-text-outline', illustration: 'pdf-to-word', accent: 'word' },
  { id: 'ocr-scanner', title: 'Scan & OCR', subtitle: 'Scan → editable Word', icon: 'scan-outline', illustration: 'ocr-scanner', accent: 'word' },
  { id: 'pdf-to-excel', title: 'PDF to Excel', subtitle: 'Tables → XLSX', icon: 'grid-outline', illustration: 'pdf-to-excel', accent: 'pdf' },
  { id: 'pdf-to-jpg', title: 'PDF to JPG', subtitle: 'Pages → images', icon: 'image-outline', illustration: 'pdf-to-jpg', accent: 'pdf' },
  { id: 'pdf-to-pptx', title: 'PDF to PPT', subtitle: 'PDF → PPTX slides', icon: 'easel-outline', illustration: 'pdf-to-pptx', accent: 'pdf' },
  { id: 'all-tools', title: 'More Tools', subtitle: 'See all 20 tools', icon: 'apps-outline', illustration: 'all-tools', accent: 'word' },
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

  const history: any[] = historyStore.history ?? historyStore.items ?? [];
  const isPremium = Boolean(settingsStore.settings?.isPremium ?? settingsStore.isPremium ?? false);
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
        {/* Top Brand Header */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <AppLogoBadge />
            <View>
              <Text style={[styles.greeting, { color: colors.onSurfaceVariant }]}>Convert</Text>
              <Text style={[styles.title, { color: colors.onBackground }]}>PDF to Word</Text>
            </View>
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

        {/* Blue Hero Banner */}
        <TouchableOpacity
          onPress={() => openTool('pdf-to-word')}
          activeOpacity={0.93}
          style={[styles.hero, { backgroundColor: colors.primary }, shadows.large]}
          accessibilityRole="button">
          {/* Subtle decorative glossy accents */}
          <View style={styles.heroGlowTop} />
          <View style={styles.heroGlowBottom} />
          <View style={styles.heroSheen} />

          <View style={styles.heroContentRow}>
            <View style={styles.heroLeft}>
              <HeroPdfToWordGraphic />
            </View>
            <View style={styles.heroRight}>
              <Text style={styles.heroHeading}>
                Turn PDF{'\n'}
                into <Text style={styles.heroHighlight}>Editable</Text>{'\n'}
                Word
              </Text>
              <Text style={styles.heroSub}>Fast • Accurate • Offline</Text>
              <View style={[styles.selectFileBtn, shadows.small]}>
                <Ionicons name="folder-outline" size={16} color="#0F172A" />
                <Text style={styles.selectFileText}>Select File</Text>
                <Ionicons name="chevron-forward" size={15} color="#0F172A" />
              </View>
            </View>
          </View>
        </TouchableOpacity>

        {/* Tools Header */}
        <View style={styles.sectionRow}>
          <View style={styles.toolsTitleRow}>
            <Ionicons name="grid" size={20} color={colors.primary} style={{ marginRight: 8 }} />
            <Text style={[styles.section, { color: colors.onBackground }]}>Tools</Text>
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('AllTools')} style={styles.allToolsBtn}>
            <Text style={[styles.seeAll, { color: colors.primary }]}>All Tools</Text>
            <Ionicons name="arrow-forward" size={15} color={colors.primary} />
          </TouchableOpacity>
        </View>

        {/* 2-Column Tool Grid */}
        <View style={styles.grid}>
          {HOME_TOOLS.map((t) => (
            <View key={t.id} style={styles.cell}>
              <ToolCard
                title={t.title}
                subtitle={t.subtitle}
                icon={t.icon}
                illustration={t.illustration}
                accent={t.accent}
                onPress={() => openTool(t.id)}
              />
            </View>
          ))}
        </View>

        {/* "Works in Seconds" Speed Banner */}
        <View style={[styles.speedBanner, { backgroundColor: colors.primaryContainer }]}>
          <View style={styles.speedCloud} />
          <View style={styles.speedIconWrap}>
            <Ionicons name="flash" size={22} color={colors.primary} />
          </View>
          <View style={styles.speedTextWrap}>
            <Text style={[styles.speedTitle, { color: colors.onPrimaryContainer }]}>Works in Seconds</Text>
            <Text style={[styles.speedSub, { color: colors.onSurfaceVariant }]}>Simple. Fast. Powerful.</Text>
          </View>
          <View style={styles.rocketWrap}>
            <Ionicons name="rocket" size={34} color={colors.primary} />
          </View>
        </View>

        {/* Premium Banner (when free) */}
        {!isPremium && (
          <TouchableOpacity
            onPress={() => navigation.navigate('Premium')}
            activeOpacity={0.9}
            style={[
              styles.premium,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
              shadows.small,
            ]}
            accessibilityRole="button">
            <View style={[styles.premiumIconBox, { backgroundColor: colors.secondaryContainer }]}>
              <Ionicons name="sparkles" size={20} color={colors.secondary} />
            </View>
            <View style={styles.premiumTextWrap}>
              <View style={styles.premiumTitleRow}>
                <Text style={[styles.premiumTitle, { color: colors.onSurface }]}>Go Premium</Text>
                <View style={[styles.proPill, { backgroundColor: colors.secondary }]}>
                  <Text style={styles.proPillText}>PRO</Text>
                </View>
              </View>
              <Text style={[styles.premiumSub, { color: colors.onSurfaceVariant }]}>
                Unlimited conversions, batch &amp; Urdu/Arabic OCR
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.onSurfaceVariant} />
          </TouchableOpacity>
        )}

        {/* Recent Files */}
        <View style={styles.sectionRow}>
          <View style={styles.toolsTitleRow}>
            <Ionicons name="folder-open" size={19} color={colors.primary} style={{ marginRight: 8 }} />
            <Text style={[styles.section, { color: colors.onBackground }]}>Recent Files</Text>
          </View>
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
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  greeting: { fontSize: 13, fontWeight: '500' },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3 },
  headerBtns: { flexDirection: 'row', gap: 10 },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: {
    borderRadius: 24,
    paddingVertical: 20,
    paddingHorizontal: 18,
    marginBottom: 6,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  heroGlowTop: {
    position: 'absolute',
    top: -40,
    left: -30,
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  heroGlowBottom: {
    position: 'absolute',
    bottom: -50,
    right: -20,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(147,197,253,0.14)',
  },
  heroSheen: {
    position: 'absolute',
    top: -30,
    right: 60,
    width: 90,
    height: 240,
    backgroundColor: 'rgba(255,255,255,0.06)',
    transform: [{ rotate: '25deg' }],
  },
  heroContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroLeft: {
    flex: 1.05,
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: 8,
  },
  heroRight: {
    flex: 1,
    alignItems: 'flex-start',
  },
  heroHeading: {
    color: '#FFFFFF',
    fontSize: 21,
    fontWeight: '800',
    lineHeight: 26,
  },
  heroHighlight: {
    color: '#93C5FD',
  },
  heroSub: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 6,
  },
  selectFileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    marginTop: 14,
    gap: 6,
  },
  selectFileText: {
    color: '#0F172A',
    fontSize: 13,
    fontWeight: '800',
  },
  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 10,
  },
  toolsTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  section: { fontSize: 19, fontWeight: '800' },
  allToolsBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  seeAll: { fontSize: 14, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  cell: { width: '50%', padding: 6 },
  speedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 20,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginTop: 14,
    overflow: 'hidden',
  },
  speedCloud: {
    position: 'absolute',
    right: -12,
    bottom: -18,
    width: 110,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  speedIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  speedTextWrap: { flex: 1 },
  speedTitle: { fontSize: 15, fontWeight: '800' },
  speedSub: { fontSize: 12.5, marginTop: 2 },
  rocketWrap: {
    transform: [{ rotate: '12deg' }],
    marginLeft: 8,
  },
  premium: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 18,
    padding: 14,
    marginTop: 14,
    borderWidth: 1,
  },
  premiumIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  premiumTextWrap: { flex: 1 },
  premiumTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  premiumTitle: { fontSize: 15, fontWeight: '800' },
  proPill: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  proPillText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  premiumSub: { fontSize: 12.5, marginTop: 2 },
});
