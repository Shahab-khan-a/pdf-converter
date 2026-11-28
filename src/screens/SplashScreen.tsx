// SplashScreen — logo, app name, fade/slide animation, then routes onward.
// Navigates to Onboarding on first launch, otherwise Home, after ~1.2s.
// Reads the persisted flag from useSettings(); every access is guarded so a
// missing/differently-shaped settings store falls back to Onboarding.
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';

type Props = { navigation: any };

export default function SplashScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const settingsStore: any = useSettings?.() ?? {};
  const settings = settingsStore.settings ?? settingsStore ?? {};
  const fade = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(24)).current;
  const done = useRef(false);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(slide, { toValue: 0, duration: 700, useNativeDriver: true }),
    ]).start();

    const timer = setTimeout(() => {
      if (done.current) return;
      done.current = true;
      let seen = false;
      try {
        seen = Boolean(
          settings.onboardingSeen ?? settings.hasSeenOnboarding ?? settings.seenOnboarding ?? false,
        );
      } catch {
        seen = false;
      }
      navigation.replace(seen ? 'Home' : 'Onboarding');
    }, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <Animated.View style={[styles.center, { opacity: fade, transform: [{ translateY: slide }] }]}>
        <View style={[styles.logo, { backgroundColor: colors.primary }]}>
          <Text style={[styles.logoDoc, { color: colors.onPrimary }]}>▣</Text>
          <View style={[styles.wordBadge, { backgroundColor: colors.surface }]}>
            <Text style={[styles.wordBadgeText, { color: colors.primary }]}>W</Text>
          </View>
        </View>
        <Text style={[styles.name, { color: colors.onBackground }]}>PDF to Word</Text>
        <Text style={[styles.tagline, { color: colors.onSurfaceVariant }]}>
          Smart Document Converter
        </Text>
      </Animated.View>
      <Text style={[styles.foot, { color: colors.onSurfaceVariant }]}>Accurate · Fast · Private</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center' },
  logo: {
    width: 96, height: 96, borderRadius: 24,
    alignItems: 'center', justifyContent: 'center', marginBottom: 20,
  },
  logoDoc: { fontSize: 44, fontWeight: '700' },
  wordBadge: {
    position: 'absolute', right: -6, bottom: -6, width: 34, height: 34,
    borderRadius: 17, alignItems: 'center', justifyContent: 'center',
    elevation: 3,
  },
  wordBadgeText: { fontSize: 20, fontWeight: '800' },
  name: { fontSize: 28, fontWeight: '800', letterSpacing: 0.2 },
  tagline: { fontSize: 15, marginTop: 6 },
  foot: { position: 'absolute', bottom: 36, fontSize: 13 },
});
