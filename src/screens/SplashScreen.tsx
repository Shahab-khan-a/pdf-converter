// SplashScreen — branded logo, app name, fade/scale animation, then routes onward.
// Navigates to Onboarding on first launch, otherwise Home, after ~1.2s.
import React, { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';

type Props = { navigation: any };

export default function SplashScreen({ navigation }: Props) {
  const { colors } = useTheme();
  const settingsStore: any = useSettings?.() ?? {};
  const settings = settingsStore.settings ?? settingsStore ?? {};
  const fade = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.85)).current;
  const done = useRef(false);

  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 650, useNativeDriver }),
      Animated.spring(scale, { toValue: 1, friction: 6, tension: 80, useNativeDriver }),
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
    <View style={[styles.root, { backgroundColor: colors.primary }]}>
      <Animated.View style={[styles.center, { opacity: fade, transform: [{ scale }] }]}>
        <View style={[styles.logoBox, { backgroundColor: colors.surface }]}>
          <Ionicons name="document-text" size={56} color={colors.primary} />
          <View style={[styles.pdfBadge, { backgroundColor: colors.secondary }]}>
            <Text style={styles.pdfBadgeText}>PDF</Text>
          </View>
        </View>
        <Text style={[styles.name, { color: colors.onPrimary }]}>PDF to Word</Text>
        <Text style={[styles.tagline, { color: colors.onPrimary }]}>
          Smart Document Converter
        </Text>
      </Animated.View>
      <Text style={[styles.foot, { color: colors.onPrimary }]}>Accurate · Fast · Private</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  center: { alignItems: 'center' },
  logoBox: {
    width: 116,
    height: 116,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
    ...Platform.select({
      web: {
        boxShadow: '0px 6px 12px rgba(0, 0, 0, 0.2)',
      },
      default: {
        elevation: 8,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.2,
        shadowRadius: 12,
      },
    }),
  },
  pdfBadge: {
    position: 'absolute',
    right: -8,
    top: -8,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    elevation: 4,
  },
  pdfBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  name: { fontSize: 32, fontWeight: '800', letterSpacing: 0.3 },
  tagline: { fontSize: 16, marginTop: 6, opacity: 0.85 },
  foot: { position: 'absolute', bottom: 40, fontSize: 13, opacity: 0.75, fontWeight: '600', letterSpacing: 0.5 },
});
