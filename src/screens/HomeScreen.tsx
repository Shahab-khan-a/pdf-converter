// HomeScreen — 1:1 match to the clean PDF-to-Word visual design:
// Top S-logo + Convert / PDF to Word header, History & Settings buttons,
// Electric-blue Hero Banner (PDF -> Word graphic + "Turn PDF into Editable Word" + Select File CTA),
// 6-card Tools grid with rich 3D-style illustrations, "Works in Seconds" rocket banner,
// and Recent Files shown below when conversions exist.
import React from 'react';
import {
  Alert, FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useHistory } from '../store/AppContext';
import ToolCard from '../components/ToolCard';
import FileRow from '../components/FileRow';
import {
  AppLogoBadge,
  HeroPdfToWordGraphic,
  RocketIllustration,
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
  const { isDark, colors, shadows } = useTheme();
  const historyStore: any = useHistory?.() ?? {};
  const history: any[] = historyStore.history ?? historyStore.items ?? [];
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

  const bg = isDark ? colors.background : '#F3F7FF';

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: bg }]} edges={['top']}>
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
              <Ionicons name="time-outline" size={20} color={colors.onSurface} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => navigation.navigate('Settings')}
              style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}
              accessibilityLabel="Settings">
              <Ionicons name="settings-outline" size={20} color={colors.onSurface} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Electric-Blue Hero Banner */}
        <TouchableOpacity
          onPress={() => openTool('pdf-to-word')}
          activeOpacity={0.93}
          style={[styles.hero, shadows.large]}
          accessibilityRole="button">
          <View style={styles.heroBaseLayer} />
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
            <Ionicons name="grid" size={20} color="#1D63ED" style={{ marginRight: 8 }} />
            <Text style={[styles.section, { color: colors.onBackground }]}>Tools</Text>
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('AllTools')} style={styles.allToolsBtn}>
            <Text style={[styles.seeAll, { color: '#1D63ED' }]}>All Tools</Text>
            <Ionicons name="arrow-forward" size={15} color="#1D63ED" />
          </TouchableOpacity>
        </View>

        {/* 2x3 Tool Grid */}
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
        <View style={[styles.speedBanner, { backgroundColor: isDark ? colors.primaryContainer : '#E1ECFE' }]}>
          <View style={styles.speedCloudBack} />
          <View style={styles.speedCloudFront} />
          <View style={styles.speedBoltWrap}>
            <Ionicons name="flash" size={22} color="#1D63ED" />
          </View>
          <View style={styles.speedTextWrap}>
            <Text style={[styles.speedTitle, { color: isDark ? colors.onPrimaryContainer : '#0F172A' }]}>
              Works in Seconds
            </Text>
            <Text style={[styles.speedSub, { color: colors.onSurfaceVariant }]}>
              Simple. Fast. Powerful.
            </Text>
          </View>
          <RocketIllustration />
        </View>

        {/* Recent Files (only shown once user has conversions) */}
        {recent.length > 0 && (
          <>
            <View style={styles.sectionRow}>
              <View style={styles.toolsTitleRow}>
                <Ionicons name="folder-open" size={19} color="#1D63ED" style={{ marginRight: 8 }} />
                <Text style={[styles.section, { color: colors.onBackground }]}>Recent Files</Text>
              </View>
              <TouchableOpacity onPress={() => navigation.navigate('History')}>
                <Text style={[styles.seeAll, { color: '#1D63ED' }]}>See all</Text>
              </TouchableOpacity>
            </View>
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
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 28 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  greeting: { fontSize: 13, fontWeight: '500' },
  title: { fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  headerBtns: { flexDirection: 'row', gap: 10 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: {
    backgroundColor: '#1554E5',
    borderRadius: 24,
    paddingVertical: 20,
    paddingHorizontal: 16,
    marginBottom: 4,
    overflow: 'hidden',
  },
  heroBaseLayer: {
    position: 'absolute',
    right: -30,
    top: -30,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: '#256EFF',
    opacity: 0.45,
  },
  heroGlowTop: {
    position: 'absolute',
    top: -40,
    left: -30,
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: '#0C3BA8',
    opacity: 0.5,
  },
  heroGlowBottom: {
    position: 'absolute',
    bottom: -50,
    left: 40,
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: '#3B82F6',
    opacity: 0.3,
  },
  heroSheen: {
    position: 'absolute',
    top: -30,
    right: 60,
    width: 90,
    height: 240,
    backgroundColor: 'rgba(255,255,255,0.07)',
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
    color: 'rgba(255,255,255,0.88)',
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
    marginTop: 18,
    marginBottom: 8,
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
  speedCloudBack: {
    position: 'absolute',
    right: -10,
    bottom: -20,
    width: 120,
    height: 58,
    borderRadius: 29,
    backgroundColor: 'rgba(255,255,255,0.55)',
  },
  speedCloudFront: {
    position: 'absolute',
    right: 40,
    bottom: -24,
    width: 90,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  speedBoltWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  speedTextWrap: { flex: 1 },
  speedTitle: { fontSize: 15, fontWeight: '800' },
  speedSub: { fontSize: 12, marginTop: 2 },
});
