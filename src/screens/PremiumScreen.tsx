// PremiumScreen — transparent Free vs Premium comparison.
// Prices are constants clearly marked as placeholders to configure in
// Google Play Console. Subscribe does NOT fake a purchase: Play Billing is
// not wired in this build, so it says so plainly and points at the setup
// step. Restore Purchases explains the same honestly.
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';

type Props = { navigation: any };

// TODO (Play Console): set real prices / product IDs in Google Play Console
// and wire react-native-iap (or expo-in-app-purchases) before release.
// These constants are display-only placeholders — no purchase is attempted.
export const PREMIUM_PRICES = {
  monthly: { price: '$4.99', period: '/month', productId: 'premium_monthly' },
  yearly: { price: '$29.99', period: '/year', productId: 'premium_yearly' },
};

const ROWS: { feature: string; free: string; premium: string }[] = [
  { feature: 'PDF to Word conversions', free: '5 / day', premium: 'Unlimited' },
  { feature: 'Batch conversion', free: '—', premium: '✓' },
  { feature: 'Advanced OCR (Urdu / Arabic)', free: '—', premium: '✓' },
  { feature: 'Large documents', free: 'Up to 10 MB', premium: 'Up to 200 MB' },
  { feature: 'All PDF tools', free: 'Basic tools', premium: 'All 20 tools' },
  { feature: 'Advertisements', free: 'Reasonable banners', premium: 'None — ad-free' },
];

export default function PremiumScreen({ navigation }: Props) {
  const { colors, spacing, shadows } = useTheme();
  const settingsStore: any = useSettings?.() ?? {};
  const [plan, setPlan] = useState<'monthly' | 'yearly'>('yearly');
  const isPremium = Boolean(settingsStore.settings?.isPremium ?? settingsStore.isPremium ?? false);

  const subscribe = () => {
    Alert.alert(
      'Purchases not set up yet',
      'In-app purchases are not configured in this build. To enable Premium, connect Google Play Billing (product IDs premium_monthly / premium_yearly) in Play Console and wire the billing library — no payment has been taken.',
      [{ text: 'OK' }],
    );
  };
  const restore = () => {
    Alert.alert(
      'Restore purchases',
      'Purchases are not configured in this build yet, so there is nothing to restore. Once Play Billing is connected, restored Premium access will appear here automatically.',
      [{ text: 'OK' }],
    );
  };

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{ padding: spacing?.md ?? 16, paddingBottom: 36 }}>
      <View style={styles.heroHead}>
        <View style={[styles.crownCircle, { backgroundColor: '#FEF3C7' }]}>
          <Ionicons name="sparkles" size={38} color="#D97706" />
        </View>
        <Text style={[styles.title, { color: colors.onBackground }]}>Go Premium</Text>
        <Text style={[styles.sub, { color: colors.onSurfaceVariant }]}>
          Everything in Free stays free and usable. Premium removes limits and ads — cancel anytime from Google Play, no hidden charges.
        </Text>
      </View>

      {isPremium && (
        <View style={[styles.active, { backgroundColor: colors.primaryContainer }]}>
          <Ionicons name="checkmark-circle" size={20} color={colors.primary} style={{ marginRight: 8 }} />
          <Text style={[styles.activeText, { color: colors.onSurface }]}>Premium is active on this device. Thank you!</Text>
        </View>
      )}

      <View style={[styles.table, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
        <View style={styles.tableHead}>
          <Text style={[styles.colFeature, { color: colors.onSurfaceVariant, fontWeight: '700' }]}>Feature</Text>
          <Text style={[styles.col, { color: colors.onSurfaceVariant, fontWeight: '700' }]}>Free</Text>
          <Text style={[styles.col, { color: colors.primary, fontWeight: '800' }]}>Premium</Text>
        </View>
        {ROWS.map((r) => (
          <View key={r.feature} style={[styles.tableRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.colFeature, { color: colors.onSurface }]}>{r.feature}</Text>
            <Text style={[styles.col, { color: colors.onSurfaceVariant }]}>{r.free}</Text>
            <View style={styles.colCenter}>
              {r.premium === '✓' ? (
                <Ionicons name="checkmark-circle" size={20} color={colors.success} />
              ) : (
                <Text style={{ color: colors.onSurface, fontWeight: '700', fontSize: 13, textAlign: 'center' }}>{r.premium}</Text>
              )}
            </View>
          </View>
        ))}
      </View>

      <Text style={[styles.section, { color: colors.onBackground }]}>Choose a plan</Text>
      <View style={styles.plans}>
        {(['monthly', 'yearly'] as const).map((p) => {
          const selected = plan === p;
          return (
            <TouchableOpacity
              key={p}
              onPress={() => setPlan(p)}
              activeOpacity={0.9}
              style={[
                styles.plan,
                {
                  backgroundColor: selected ? colors.primaryContainer : colors.surface,
                  borderColor: selected ? colors.primary : colors.border,
                },
                shadows.small,
              ]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}>
              <View style={styles.planTop}>
                <Text style={[styles.planName, { color: colors.onSurface }]}>
                  {p === 'monthly' ? 'Monthly' : 'Yearly'}
                </Text>
                <Ionicons
                  name={selected ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={selected ? colors.primary : colors.onSurfaceVariant}
                />
              </View>
              <Text style={[styles.planPrice, { color: colors.onSurface }]}>
                {PREMIUM_PRICES[p].price}
                <Text style={{ fontSize: 13, fontWeight: '500', color: colors.onSurfaceVariant }}>
                  {' '}{PREMIUM_PRICES[p].period}
                </Text>
              </Text>
              {p === 'yearly' && (
                <View style={[styles.saveBadge, { backgroundColor: colors.secondary }]}>
                  <Text style={styles.saveBadgeText}>Save ~50%</Text>
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={[styles.fine, { color: colors.onSurfaceVariant }]}>
        Prices shown are placeholders — set final prices in Google Play Console before release. Subscriptions renew automatically until cancelled in Google Play.
      </Text>

      <View style={{ marginTop: 20 }}>
        <PrimaryButton
          title={isPremium ? 'Premium active' : `Subscribe — ${PREMIUM_PRICES[plan].price}${PREMIUM_PRICES[plan].period}`}
          icon="sparkles-outline"
          disabled={isPremium}
          onPress={subscribe}
        />
        <TouchableOpacity onPress={restore} style={styles.linkBtn}>
          <Text style={{ color: colors.primary, fontWeight: '700' }}>Restore purchases</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.linkBtn}>
          <Text style={{ color: colors.onSurfaceVariant, fontWeight: '600' }}>Maybe later</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  heroHead: { alignItems: 'center', marginTop: 8, marginBottom: 8 },
  crownCircle: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { fontSize: 28, fontWeight: '800', textAlign: 'center' },
  sub: { fontSize: 14, marginTop: 6, lineHeight: 20, textAlign: 'center', maxWidth: 320 },
  active: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 14, marginTop: 14 },
  activeText: { fontSize: 14, fontWeight: '600', flex: 1 },
  table: { borderWidth: 1, borderRadius: 18, padding: 10, marginTop: 18 },
  tableHead: { flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 10 },
  tableRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, paddingHorizontal: 10, paddingVertical: 12 },
  colFeature: { flex: 2, fontSize: 13.5 },
  col: { flex: 1, fontSize: 13, textAlign: 'center' },
  colCenter: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  section: { fontSize: 17, fontWeight: '800', marginTop: 22, marginBottom: 10 },
  plans: { flexDirection: 'row', gap: 12 },
  plan: { flex: 1, borderWidth: 2, borderRadius: 18, padding: 16 },
  planTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  planName: { fontSize: 15, fontWeight: '700' },
  planPrice: { fontSize: 22, fontWeight: '800', marginTop: 8 },
  saveBadge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, marginTop: 8 },
  saveBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  fine: { fontSize: 12, marginTop: 12, lineHeight: 17 },
  linkBtn: { alignItems: 'center', padding: 12 },
});
