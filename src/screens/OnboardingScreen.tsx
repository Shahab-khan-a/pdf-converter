// OnboardingScreen — 4 swipeable benefit pages. Skip / Next / Get Started.
// Get Started (or Skip) persists the seen flag via useSettings() and routes to Home.
import React, { useRef, useState } from 'react';
import {
  Dimensions, FlatList, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';
import { showAlert } from '../utils/dialog';

type Props = { navigation: any };

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const PAGES: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  bg: string;
  tint: string;
  title: string;
  body: string;
}[] = [
  {
    icon: 'checkmark-circle-outline',
    bg: '#E8F0FE',
    tint: '#144A9C',
    title: 'Accurate conversion',
    body: 'Paragraphs, tables, images, headings and layout are preserved — your Word file looks like your PDF.',
  },
  {
    icon: 'flash-outline',
    bg: '#FEF3C7',
    tint: '#D97706',
    title: 'Fast processing',
    body: 'Convert in seconds, on-device where possible, with background processing that never blocks the app.',
  },
  {
    icon: 'folder-open-outline',
    bg: '#FFEBEE',
    tint: '#DB0001',
    title: 'Easy document management',
    body: 'Converted files are saved automatically, with recent files, history, rename, share and delete in one place.',
  },
  {
    icon: 'shield-checkmark-outline',
    bg: '#DCFCE7',
    tint: '#16A34A',
    title: 'Secure document handling',
    body: 'Your documents stay yours. No uploads without your say-so, no document content used for ads, and history you can erase anytime.',
  },
];

export default function OnboardingScreen({ navigation }: Props) {
  const { colors, spacing } = useTheme();
  const settingsStore: any = useSettings?.() ?? {};
  const [index, setIndex] = useState(0);
  const listRef = useRef<FlatList>(null);
  const last = index === PAGES.length - 1;

  const finish = async () => {
    try {
      if (typeof settingsStore.markOnboardingSeen === 'function') {
        settingsStore.markOnboardingSeen();
      } else {
        const update = settingsStore.updateSettings ?? settingsStore.setSettings ?? settingsStore.update;
        if (typeof update === 'function') await update({ hasSeenOnboarding: true });
      }
    } catch (e: any) {
      showAlert('Could not save preference', e?.message ?? 'Continuing anyway — onboarding may show again next launch.');
    }
    navigation.replace('Home');
  };

  const goTo = (i: number) => {
    setIndex(i);
    listRef.current?.scrollToIndex({ index: i, animated: true });
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={styles.topBar}>
        <Text style={[styles.stepLabel, { color: colors.onSurfaceVariant }]}>
          {index + 1} of {PAGES.length}
        </Text>
        <TouchableOpacity onPress={finish} style={styles.skip} accessibilityRole="button">
          <Text style={[styles.skipText, { color: colors.onSurfaceVariant }]}>Skip</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        ref={listRef}
        data={PAGES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(p) => p.title}
        onMomentumScrollEnd={(e) => {
          const w = e.nativeEvent.layoutMeasurement.width || SCREEN_WIDTH;
          const i = Math.round(e.nativeEvent.contentOffset.x / w);
          setIndex(i);
        }}
        renderItem={({ item }) => (
          <View style={[styles.page, { width: SCREEN_WIDTH }]}>
            <View style={[styles.iconCircle, { backgroundColor: item.bg }]}>
              <Ionicons name={item.icon} size={64} color={item.tint} />
            </View>
            <Text style={[styles.title, { color: colors.onBackground }]}>{item.title}</Text>
            <Text style={[styles.body, { color: colors.onSurfaceVariant }]}>{item.body}</Text>
          </View>
        )}
      />

      <View style={[styles.footer, { paddingHorizontal: spacing.lg }]}>
        <View style={styles.dots}>
          {PAGES.map((p, i) => (
            <TouchableOpacity
              key={p.title}
              onPress={() => goTo(i)}
              accessibilityLabel={`Go to page ${i + 1}`}
              style={[
                styles.dot,
                { backgroundColor: i === index ? colors.primary : colors.outline },
                i === index && styles.dotActive,
              ]}
            />
          ))}
        </View>

        <PrimaryButton
          title={last ? 'Get Started' : 'Next'}
          icon={last ? 'arrow-forward' : undefined}
          onPress={() => (last ? finish() : goTo(index + 1))}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  stepLabel: { fontSize: 13, fontWeight: '600' },
  skip: { paddingVertical: 8, paddingHorizontal: 12 },
  skipText: { fontSize: 15, fontWeight: '600' },
  page: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  iconCircle: {
    width: 140,
    height: 140,
    borderRadius: 70,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 32,
  },
  title: { fontSize: 26, fontWeight: '800', textAlign: 'center', marginBottom: 14 },
  body: { fontSize: 16, lineHeight: 24, textAlign: 'center', maxWidth: 320 },
  footer: { paddingBottom: 24 },
  dots: { flexDirection: 'row', justifyContent: 'center', marginBottom: 24, gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotActive: { width: 28 },
});
