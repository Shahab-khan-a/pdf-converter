// PremiumScreen — honest feature availability overview for this release.
// No Play Billing SDK or ads SDK is integrated yet, so no placeholder prices,
// fake discounts, or stubbed payment buttons are presented.
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import PrimaryButton from '../components/PrimaryButton';

type Props = { navigation: any };

const INCLUDED_FEATURES: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; desc: string }[] = [
  { icon: 'document-text-outline', title: 'PDF, Word, PowerPoint, Excel & Image tools', desc: 'All conversion tools available directly in the app.' },
  { icon: 'create-outline', title: 'Direct PDF Editor', desc: 'Add text, highlights, and signatures directly on PDF pages.' },
  { icon: 'scan-outline', title: 'OCR Scanner', desc: 'Extract text from scanned PDFs and images (English, Urdu, Arabic).' },
  { icon: 'shield-checkmark-outline', title: 'No ads & no charges', desc: 'This release has no ads and no paid subscriptions active.' },
];

export default function PremiumScreen({ navigation }: Props) {
  const { colors, spacing, shadows } = useTheme();

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{ padding: spacing?.md ?? 16, paddingBottom: 36 }}>
      <View style={styles.heroHead}>
        <View style={[styles.crownCircle, { backgroundColor: colors.primaryContainer }]}>
          <Ionicons name="checkmark-circle-outline" size={40} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.onBackground }]}>Free in this release</Text>
        <Text style={[styles.sub, { color: colors.onSurfaceVariant }]}>
          Every tool currently included in this app is free to use. Optional paid plans via Google Play Billing are not enabled in this build, so no payment is requested.
        </Text>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
        {INCLUDED_FEATURES.map((item, idx) => (
          <View
            key={item.title}
            style={[
              styles.featureRow,
              idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
            ]}>
            <View style={[styles.iconWrap, { backgroundColor: colors.primaryContainer }]}>
              <Ionicons name={item.icon} size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.featureTitle, { color: colors.onSurface }]}>{item.title}</Text>
              <Text style={[styles.featureDesc, { color: colors.onSurfaceVariant }]}>{item.desc}</Text>
            </View>
          </View>
        ))}
      </View>

      <Text style={[styles.note, { color: colors.onSurfaceVariant }]}>
        If optional subscriptions are introduced in a future update, pricing and cancellation terms will be shown clearly through Google Play Billing before any purchase.
      </Text>

      <View style={{ marginTop: 20 }}>
        <PrimaryButton
          title="Back to Home"
          icon="home-outline"
          onPress={() => navigation.navigate('Home')}
        />
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.linkBtn} accessibilityRole="button">
          <Text style={{ color: colors.onSurfaceVariant, fontWeight: '600' }}>Close</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  heroHead: { alignItems: 'center', marginTop: 12, marginBottom: 16 },
  crownCircle: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { fontSize: 26, fontWeight: '800', textAlign: 'center' },
  sub: { fontSize: 14, marginTop: 8, lineHeight: 20, textAlign: 'center', maxWidth: 340 },
  card: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 14, marginTop: 8 },
  featureRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
  iconWrap: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  featureTitle: { fontSize: 14.5, fontWeight: '700' },
  featureDesc: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  note: { fontSize: 12.5, marginTop: 16, lineHeight: 18, textAlign: 'center' },
  linkBtn: { alignItems: 'center', padding: 14 },
});
