// SplashScreen — branded logo, app name, and fade/scale animation.
// Routing (Home when signed in, Auth otherwise) is handled by SplashRoute in AppNavigator.
import React, { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';

type Props = { navigation?: any };

export default function SplashScreen(_props: Props) {
  const { colors } = useTheme();
  const fade = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.85)).current;

  useEffect(() => {
    const useNativeDriver = Platform.OS !== 'web';
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 650, useNativeDriver }),
      Animated.spring(scale, { toValue: 1, friction: 6, tension: 80, useNativeDriver }),
    ]).start();
  }, [fade, scale]);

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
