// OnboardingScreen — 4 swipeable benefit pages. Skip / Next / Get Started.
// Get Started (or Skip) persists the seen flag via useSettings() and routes to Home.
import React, { useRef, useState } from 'react';
import {
  Alert, FlatList, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';

type Props = { navigation: any };

const PAGES = [
  { icon: '✓', title: 'Accurate conversion', body: 'Paragraphs, tables, images, headings and layout are preserved — your Word file looks like your PDF.' },
  { icon: '⚡', title: 'Fast processing', body: 'Convert in seconds, on-device where possible, with background processing that never blocks the app.' },
  { icon: '▤', title: 'Easy document management', body: 'Converted files are saved automatically, with recent files, history, rename, share and delete in one place.' },
  { icon: '🔒', title: 'Secure document handling', body: 'Your documents stay yours. No uploads without your say-so, no document content used for ads, and history you can erase anytime.' },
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
      Alert.alert('Could not save preference', e?.message ?? 'Continuing anyway — onboarding may show again next launch.');
    }
    navigation.replace('Home');
  };

  const goTo = (i: number) => {
    setIndex(i);
    listRef.current?.scrollToIndex({ index: i, animated: true });
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background, padding: spacing?.md ?? 16 }]}>
      <TouchableOpacity onPress={finish} style={styles.skip} accessibilityRole="button">
        <Text style={[styles.skipText, { color: colors.primary }]}>Skip</Text>
      </TouchableOpacity>

      <FlatList
        ref={listRef}
        data={PAGES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(p) => p.title}
        onMomentumScrollEnd={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.x / e.nativeEvent.layoutMeasurement.width);
          setIndex(i);
        }}
        renderItem={({ item }) => (
          <View style={styles.page}>
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryContainer ?? colors.surfaceVariant }]}>
              <Text style={[styles.icon, { color: colors.primary }]}>{item.icon}</Text>
            </View>
            <Text style={[styles.title, { color: colors.onBackground }]}>{item.title}</Text>
            <Text style={[styles.body, { color: colors.onSurfaceVariant }]}>{item.body}</Text>
          </View>
        )}
      />

      <View style={styles.dots}>
        {PAGES.map((p, i) => (
          <TouchableOpacity
            key={p.title}
            onPress={() => goTo(i)}
            accessibilityLabel={`Go to page ${i + 1}`}
            style={[
              styles.dot,
              { backgroundColor: i === index ? colors.primary : colors.outline ?? colors.surfaceVariant },
              i === index && styles.dotActive,
            ]}
          />
        ))}
      </View>

      <PrimaryButton
        title={last ? 'Get Started' : 'Next'}
        onPress={() => (last ? finish() : goTo(index + 1))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  skip: { alignSelf: 'flex-end', padding: 8 },
  skipText: { fontSize: 16, fontWeight: '600' },
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, width: 340 },
  iconCircle: { width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center', marginBottom: 28 },
  icon: { fontSize: 52 },
  title: { fontSize: 24, fontWeight: '700', textAlign: 'center', marginBottom: 12 },
  body: { fontSize: 16, lineHeight: 24, textAlign: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', marginBottom: 20, gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotActive: { width: 24 },
});
