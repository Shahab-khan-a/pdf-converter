// SettingsScreen — language, theme (Light / Dark / System), default save
// location, privacy policy & terms (in-app text modals), help/support,
// clear history, cloud-conversion opt-in (explains upload + retention),
// ad-free note, app version.
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { useAuth, useHistory, useSettings } from '../store/AppContext';
import * as fileManager from '../services/fileManager';
import {
  GOOGLE_OAUTH_CONFIG,
  PRIVACY_POLICY_URL,
  TERMS_URL,
} from '../services/firebase';
import {
  signInWithGoogleIdToken,
  signInWithGoogleWeb,
  signOutFirebase,
} from '../services/firebaseAuth';

WebBrowser.maybeCompleteAuthSession();

type Props = { navigation: any };

const APP_VERSION = '1.0.0';
const THEMES = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

const PRIVACY_TEXT = `Privacy Policy — PDF to Word: Smart Document Converter

• Conversion happens on your device whenever practical. Cloud conversion is OFF by default and only runs if you enable it below.
• When cloud conversion is on, your file is sent over an encrypted (HTTPS) connection to the conversion service, processed, and automatically deleted from the server within 24 hours. Files are never used for advertising and never sold.
• We do not collect document contents for advertising. We request only the permissions needed to pick, save and share files.
• Conversion history is stored only on your device. You can delete it at any time from Settings or History. Deleting history does not delete files you already saved.
• No account is required.`;

const TERMS_TEXT = `Terms and Conditions — PDF to Word: Smart Document Converter

• The app converts documents as-is; complex layouts, unusual fonts and low-quality scans may not convert perfectly.
• Premium is an optional subscription via Google Play. Free conversion stays free and usable within the stated daily limit.
• You are responsible for having the right to convert, copy and share the documents you process, including unlocking password-protected PDFs only when you are authorised to do so.
• The app is provided "as is" without warranty. We are not liable for lost files — keep a copy of important originals.`;

export default function SettingsScreen({ navigation }: Props) {
  const { colors, spacing, shadows } = useTheme();
  const { user } = useAuth();
  const settingsStore: any = useSettings?.() ?? {};
  const historyStore: any = useHistory?.() ?? {};
  const settings = settingsStore.settings ?? settingsStore ?? {};
  const [modal, setModal] = useState<'privacy' | 'terms' | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [googleRequest, googleResponse, promptGoogleAsync] = Google.useIdTokenAuthRequest({
    webClientId: GOOGLE_OAUTH_CONFIG.webClientId,
    androidClientId: GOOGLE_OAUTH_CONFIG.androidClientId,
  });

  useEffect(() => {
    if (googleResponse?.type === 'success') {
      const idToken = googleResponse.params?.id_token;
      if (!idToken) return;
      setAuthBusy(true);
      signInWithGoogleIdToken(idToken)
        .catch((err: any) => {
          Alert.alert('Google Sign-In failed', err?.message ?? 'Please try again.');
        })
        .finally(() => setAuthBusy(false));
    }
  }, [googleResponse]);

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    try {
      if (Platform.OS === 'web') {
        await signInWithGoogleWeb();
      } else {
        await promptGoogleAsync();
      }
    } catch (err: any) {
      Alert.alert('Google Sign-In failed', err?.message ?? 'Please try again.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutFirebase();
    } catch (err: any) {
      Alert.alert('Sign out failed', err?.message ?? 'Please try again.');
    } finally {
      setAuthBusy(false);
    }
  };

  const openLegalUrl = async (type: 'privacy' | 'terms') => {
    const url = type === 'privacy' ? PRIVACY_POLICY_URL : TERMS_URL;
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
        return;
      }
    } catch {
      // Fallback to in-app modal below.
    }
    setModal(type);
  };

  const update = async (patch: Record<string, any>) => {
    try {
      const fn = settingsStore.updateSettings ?? settingsStore.setSettings ?? settingsStore.update;
      if (typeof fn === 'function') await fn(patch);
    } catch (e: any) {
      Alert.alert('Could not save setting', e?.message ?? 'Please try again.');
    }
  };

  const themeMode = settings.theme ?? settings.themeMode ?? 'system';
  const cloudOptIn = Boolean(settings.cloudConversionEnabled ?? false);
  const saveLocation = settings.saveLocation ?? 'Downloads / PDF to Word';
  const isPremium = Boolean(settings.isPremium ?? false);

  const changeSaveLocation = async () => {
    try {
      const fm: any = fileManager as any;
      if (typeof fm.pickSaveDirectory === 'function') {
        const dir = await fm.pickSaveDirectory();
        if (dir) await update({ saveLocation: typeof dir === 'string' ? dir : dir.uri ?? String(dir) });
      } else {
        Alert.alert('Save location', `Converted files are currently saved to: ${saveLocation}. Folder selection is not available in this build — use Share or Save on the result screen to move a file.`);
      }
    } catch (e: any) {
      Alert.alert('Could not change location', e?.message ?? 'Please try again.');
    }
  };

  const clearHistory = () => {
    Alert.alert('Clear conversion history?', 'This removes every history entry from this device. Saved files are not deleted.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear', style: 'destructive',
        onPress: async () => {
          try {
            const clear = historyStore.clearAll ?? historyStore.clearHistory ?? historyStore.clear;
            if (typeof clear === 'function') await clear();
            Alert.alert('Done', 'Conversion history has been cleared.');
          } catch (e: any) {
            Alert.alert('Could not clear history', e?.message ?? 'Please try again.');
          }
        },
      },
    ]);
  };

  const sectionHeader = (label: string, icon: React.ComponentProps<typeof Ionicons>['name']) => (
    <View style={styles.sectionHeader}>
      <Ionicons name={icon} size={18} color={colors.primary} style={{ marginRight: 8 }} />
      <Text style={[styles.section, { color: colors.onBackground }]}>{label}</Text>
    </View>
  );

  const row = (label: string, hint?: string, onPress?: () => void, right?: React.ReactNode) => (
    <TouchableOpacity
      key={label}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={0.85}
      style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, { color: colors.onSurface }]}>{label}</Text>
        {hint ? <Text style={[styles.rowHint, { color: colors.onSurfaceVariant }]}>{hint}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.onSurfaceVariant} /> : null)}
    </TouchableOpacity>
  );

  const chips = (options: { id: string; label: string }[], current: string, onPick: (id: string) => void) => (
    <View style={styles.chips}>
      {options.map((o) => {
        const active = current === o.id;
        return (
          <TouchableOpacity
            key={o.id}
            onPress={() => onPick(o.id)}
            style={[
              styles.chip,
              {
                backgroundColor: active ? colors.primary : colors.surface,
                borderColor: active ? colors.primary : colors.border,
              },
            ]}>
            <Text style={{ color: active ? colors.onPrimary : colors.onSurface, fontWeight: '700' }}>
              {o.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <ScrollView
      style={[styles.root, { backgroundColor: colors.background }]}
      contentContainerStyle={{ padding: spacing?.md ?? 16, paddingBottom: 36 }}>
      <Text style={[styles.title, { color: colors.onBackground }]}>Settings</Text>

      {sectionHeader('Account & Cloud Sync', 'person-circle-outline')}
      <View style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
        {user ? (
          <>
            {user.photoURL ? (
              <Image source={{ uri: user.photoURL }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatarFallback, { backgroundColor: colors.primaryContainer }]}>
                <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 16 }}>
                  {(user.displayName ?? user.email ?? 'U').slice(0, 1).toUpperCase()}
                </Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowLabel, { color: colors.onSurface }]} numberOfLines={1}>
                {user.displayName || 'Google User'}
              </Text>
              <Text style={[styles.rowHint, { color: colors.onSurfaceVariant }]} numberOfLines={1}>
                {user.email ?? 'Firestore sync active (Free tier)'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleSignOut}
              disabled={authBusy}
              style={[styles.authBtn, { borderColor: colors.border }]}>
              {authBusy ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Text style={{ color: colors.error, fontWeight: '700', fontSize: 13 }}>Sign out</Text>
              )}
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={[styles.rowLabel, { color: colors.onSurface }]}>Sign in with Google</Text>
              <Text style={[styles.rowHint, { color: colors.onSurfaceVariant }]}>
                Sync conversion history & profile with Firebase Firestore (free tier).
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleGoogleSignIn}
              disabled={authBusy || (Platform.OS !== 'web' && !googleRequest)}
              style={[styles.googleBtn, { backgroundColor: colors.primary }]}>
              {authBusy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="logo-google" size={16} color="#FFFFFF" />
                  <Text style={styles.googleBtnText}>Sign in</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        )}
      </View>

      {sectionHeader('Theme', 'color-palette-outline')}
      {chips(THEMES, themeMode, (id) => update({ theme: id, themeMode: id }))}

      {sectionHeader('Files', 'folder-outline')}
      {row('Default save location', String(saveLocation), changeSaveLocation)}
      {row('Clear conversion history', 'Removes history entries on this device only', clearHistory)}

      {sectionHeader('Privacy', 'shield-outline')}
      {row(
        'Cloud conversion',
        cloudOptIn
          ? 'ON — files are uploaded over HTTPS and deleted from the server within 24 hours.'
          : 'OFF — conversion stays on your device whenever possible. Turn on only if you need cloud conversion.',
        undefined,
        <Switch value={cloudOptIn} onValueChange={(v) => update({ cloudConversionEnabled: v })} />,
      )}
      {row('Privacy policy', PRIVACY_POLICY_URL, () => void openLegalUrl('privacy'))}
      {row('Terms and conditions', TERMS_URL, () => void openLegalUrl('terms'))}
      {row('Premium — ad-free', isPremium ? 'Premium is active. Thank you!' : 'Remove ads and unlock higher limits', () => navigation.navigate('Premium'))}

      {sectionHeader('Support', 'help-circle-outline')}
      {row('Help & support', 'Guides, FAQs and contact', () => Alert.alert('Help & support', 'For help, email support@pdf-to-word.app with your app version (below) and a description of the problem. Include the error code shown on the progress screen if a conversion failed.'))}

      <Text style={[styles.versionFoot, { color: colors.onSurfaceVariant }]}>
        PDF to Word · Version {APP_VERSION}
      </Text>

      <Modal visible={modal != null} animationType="slide" onRequestClose={() => setModal(null)}>
        <View style={[styles.modalRoot, { backgroundColor: colors.background }]}>
          <View style={styles.modalHead}>
            <Text style={[styles.modalTitle, { color: colors.onBackground }]}>
              {modal === 'privacy' ? 'Privacy policy' : 'Terms and conditions'}
            </Text>
            <TouchableOpacity onPress={() => setModal(null)}>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 16 }}>Close</Text>
            </TouchableOpacity>
          </View>
          <ScrollView>
            <Text style={[styles.modalBody, { color: colors.onSurface }]}>
              {modal === 'privacy' ? PRIVACY_TEXT : TERMS_TEXT}
            </Text>
          </ScrollView>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  title: { fontSize: 26, fontWeight: '800', marginBottom: 4 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', marginTop: 22, marginBottom: 10 },
  section: { fontSize: 16, fontWeight: '800' },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 9 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    padding: 15,
    marginBottom: 10,
  },
  rowLabel: { fontSize: 15, fontWeight: '700' },
  rowHint: { fontSize: 13, marginTop: 3, lineHeight: 18 },
  versionFoot: { fontSize: 12, textAlign: 'center', marginTop: 24, fontWeight: '500' },
  modalRoot: { flex: 1, padding: 20, paddingTop: 48 },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 20, fontWeight: '800' },
  modalBody: { fontSize: 15, lineHeight: 24 },
  avatar: { width: 42, height: 42, borderRadius: 21, marginRight: 12 },
  avatarFallback: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  authBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  googleBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
});
