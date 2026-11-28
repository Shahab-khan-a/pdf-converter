// PremiumScreen — transparent Free vs Premium comparison.
// Prices are constants clearly marked as placeholders to configure in
// Google Play Console. Subscribe does NOT fake a purchase: Play Billing is
// not wired in this build, so it says so plainly and points at the setup
// step. Restore Purchases explains the same honestly.
import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../theme';
import { useSettings } from '../store/AppContext';
import PrimaryButton from '../components/PrimaryButton';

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
  const { colors, spacing } = useTheme();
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
    <ScrollView style={[styles.root, { backgroundColor: colors.background }]} contentContainerStyle={{ padding: spacing?.md ?? 16 }}>
      <Text style={[styles.title, { color: colors.onBackground }]}>Go Premium</Text>
      <Text style={[styles.sub, { color: colors.onSurfaceVariant }]}>
        Everything in Free stays free and usable. Premium removes limits and ads — cancel anytime from Google Play, no hidden charges.
      </Text>

      {isPremium && (
        <View style={[styles.active, { backgroundColor: colors.primaryContainer ?? colors.surface }]}>
          <Text style={[styles.activeText, { color: colors.onSurface }]}>✓ Premium is active on this device. Thank you!</Text>
        </View>
      )}

      <View style={[styles.table, { backgroundColor: colors.surface }]}>
        <View style={styles.tableHead}>
          <Text style={[styles.colFeature, { color: colors.onSurfaceVariant }]}>Feature</Text>
          <Text style={[styles.col, { color: colors.onSurfaceVariant }]}>Free</Text>
          <Text style={[styles.col, { color: colors.primary, fontWeight: '700' }]}>Premium</Text>
        </View>
        {ROWS.map((r) => (
          <View key={r.feature} style={[styles.tableRow, { borderTopColor: colors.outline ?? colors.surfaceVariant }]}>
            <Text style={[styles.colFeature, { color: colors.onSurface }]}>{r.feature}</Text>
            <Text style={[styles.col, { color: colors.onSurfaceVariant }]}>{r.free}</Text>
            <Text style={[styles.col, { color: colors.onSurface, fontWeight: '600' }]}>{r.premium}</Text>
          </View>
        ))}
      </View>

      <Text style={[styles.section, { color: colors.onBackground }]}>Choose a plan</Text>
      <View style={styles.plans}>
        {(['monthly', 'yearly'] as const).map((p) => (
          <TouchableOpacity
            key={p}
            onPress={() => setPlan(p)}
            style={[styles.plan, { backgroundColor: plan === p ? colors.primaryContainer ?? colors.surface : colors.surface, borderColor: plan === p ? colors.primary : colors.outline ?? colors.surfaceVariant }]}
            accessibilityRole="radio"
            accessibilityState={{ selected: plan === p }}
          >
            <Text style={[styles.planName, { color: colors.onSurface }]}>{p === 'monthly' ? 'Monthly' : 'Yearly'}</Text>
            <Text style={[styles.planPrice, { color: colors.onSurface }]}>{PREMIUM_PRICES[p].price}<Text style={{ fontSize: 13 }}> {PREMIUM_PRICES[p].period}</Text></Text>
            {p === 'yearly' && <Text style={[styles.planSave, { color: colors.primary }]}>Save ~50% vs monthly</Text>}
          </TouchableOpacity>
        ))}
      </View>
      <Text style={[styles.fine, { color: colors.onSurfaceVariant }]}>
        Prices shown are placeholders — set final prices in Google Play Console before release. Subscriptions renew automatically until cancelled in Google Play.
      </Text>

      <View style={{ marginTop: 16 }}>
        <PrimaryButton title={isPremium ? 'Premium active' : `Subscribe — ${PREMIUM_PRICES[plan].price}${PREMIUM_PRICES[plan].period}`} disabled={isPremium} onPress={subscribe} />
        <TouchableOpacity onPress={restore} style={styles.linkBtn}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Restore purchases</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.linkBtn}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Maybe later</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

type Props = { navigation: any };

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 24, fontWeight: '800' },
  sub: { fontSize: 14, marginTop: 6, lineHeight: 20 },
  active: { borderRadius: 12, padding: 14, marginTop: 14 },
  activeText: { fontSize: 14, fontWeight: '600' },
  table: { borderRadius: 16, padding: 8, marginTop: 18 },
  tableHead: { flexDirection: 'row', paddingHorizontal: 10, paddingVertical: 8 },
  tableRow: { flexDirection: 'row', borderTopWidth: 1, paddingHorizontal: 10, paddingVertical: 11 },
  colFeature: { flex: 2, fontSize: 14 },
  col: { flex: 1, fontSize: 14, textAlign: 'center' },
  section: { fontSize: 17, fontWeight: '700', marginTop: 20, marginBottom: 10 },
  plans: { flexDirection: 'row', gap: 10 },
  plan: { flex: 1, borderWidth: 2, borderRadius: 16, padding: 16 },
  planName: { fontSize: 15, fontWeight: '700' },
  planPrice: { fontSize: 20, fontWeight: '800', marginTop: 6 },
  planSave: { fontSize: 12, marginTop: 4, fontWeight: '600' },
  fine: { fontSize: 12, marginTop: 10, lineHeight: 17 },
  linkBtn: { alignItems: 'center', padding: 12 },
});
