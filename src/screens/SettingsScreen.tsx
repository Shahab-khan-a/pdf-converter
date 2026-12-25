// SettingsScreen — language, theme (Light / Dark / System), default save
// location, privacy policy & terms (in-app text modals), help/support,
// clear history, cloud-conversion opt-in (explains upload + retention),
// ad-free note, app version.
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
  completeWebRedirectSignIn,
  deleteFirebaseAccount,
  formatAuthError,
  isNativeGoogleSignInAvailable,
  signInWithGoogleIdToken,
  signInWithGoogleNative,
  signInWithGoogleWeb,
  signOutFirebase,
} from '../services/firebaseAuth';
import { deleteAllUserDataInFirestore } from '../services/firestoreSync';
import { showAlert, showConfirm } from '../utils/dialog';

WebBrowser.maybeCompleteAuthSession();

type Props = { navigation: any };

const APP_VERSION = '1.0.0';
const THEMES = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

const SUPPORT_EMAIL = 'kms475531@gmail.com';
const PRIVACY_TEXT = `Privacy Policy — PDF to Word: Smart Document Converter

• Conversion happens directly on your device whenever supported. Optional cloud conversion is OFF by default and only runs if you explicitly turn it on below (when a server URL is configured).
• We never read, sell, or use your document contents for advertising. This build uses the system file picker instead of broad storage permissions.
• Google Sign-In is optional. When signed in, your basic profile (name, email, photo URL, Firebase user ID) and conversion history metadata (file name, tool, size, timestamp — never file bytes) are synced in Cloud Firestore so only you can access them.
• Firebase Analytics runs on Web only to collect aggregated non-document usage events.
• You can clear history or permanently delete your Firebase account and cloud data anytime in Settings → Delete account & data. Contact ${SUPPORT_EMAIL} for data requests.`;

const TERMS_TEXT = `Terms and Conditions — PDF to Word: Smart Document Converter

• The app converts documents as-is; complex layouts, unusual fonts and low-quality scans may not convert identically.
• All features in this release are currently free to use with no in-app purchases or advertisements enabled.
• You are responsible for having the right to convert, copy and share the documents you process.
• The app is provided "as is" without warranty. Keep backup copies of important original files.
• Support: ${SUPPORT_EMAIL}`;

export default function SettingsScreen({ navigation }: Props) {
  const { colors, spacing, shadows } = useTheme();
  const { user } = useAuth();
  const settingsStore: any = useSettings?.() ?? {};
  const historyStore: any = useHistory?.() ?? {};
  const settings = settingsStore.settings ?? settingsStore ?? {};
  const [modal, setModal] = useState<'privacy' | 'terms' | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [googleRequest, googleResponse, promptGoogleAsync] = Google.useIdTokenAuthRequest({
    webClientId: GOOGLE_OAUTH_CONFIG.webClientId,
    androidClientId: GOOGLE_OAUTH_CONFIG.androidClientId,
  });

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    completeWebRedirectSignIn()
      .then(() => setAuthError(null))
      .catch((err: unknown) => {
        const msg = formatAuthError(err);
        setAuthError(msg);
      });
  }, []);

  useEffect(() => {
    if (googleResponse?.type === 'success') {
      const idToken = googleResponse.params?.id_token;
      if (!idToken) return;
      setAuthBusy(true);
      setAuthError(null);
      signInWithGoogleIdToken(idToken)
        .catch((err: unknown) => {
          const msg = formatAuthError(err);
          setAuthError(msg);
          showAlert('Google Sign-In failed', msg);
        })
        .finally(() => setAuthBusy(false));
    } else if (googleResponse?.type === 'error') {
      const msg = formatAuthError(googleResponse.error ?? 'Google Sign-In failed.');
      setAuthError(msg);
      showAlert('Google Sign-In failed', msg);
    }
  }, [googleResponse]);

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      if (Platform.OS === 'web') {
        await signInWithGoogleWeb();
      } else if (isNativeGoogleSignInAvailable()) {
        await signInWithGoogleNative();
      } else {
        const res = await promptGoogleAsync();
        if (res.type === 'error') {
          const msg = formatAuthError(res.error ?? 'Google Sign-In failed.');
          setAuthError(msg);
          showAlert('Google Sign-In failed', msg);
        }
      }
    } catch (err: unknown) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      showAlert('Google Sign-In failed', msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOutFirebase();
      navigation.reset({ index: 0, routes: [{ name: 'Auth' }] });
    } catch (err: unknown) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      showAlert('Sign out failed', msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user) return;
    const confirmed = await showConfirm(
      'Delete account & cloud data?',
      'This permanently deletes your Firebase account, profile, and synced conversion history. Local files saved on your device are not deleted.',
      { confirmText: 'Delete permanently', destructive: true },
    );
    if (!confirmed) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      await deleteAllUserDataInFirestore(user.uid);
      await deleteFirebaseAccount();
      const clear = historyStore.clearAll ?? historyStore.clearHistory ?? historyStore.clear;
      if (typeof clear === 'function') await clear();
      showAlert('Account deleted', 'Your account and cloud data have been permanently deleted.');
      navigation.reset({ index: 0, routes: [{ name: 'Auth' }] });
    } catch (err: unknown) {
      const msg = formatAuthError(err);
      setAuthError(msg);
      showAlert('Could not delete account', msg);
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
      showAlert('Could not save setting', e?.message ?? 'Please try again.');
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
        showAlert('Save location', `Converted files are currently saved to: ${saveLocation}. Folder selection is not available in this build — use Share or Save on the result screen to move a file.`);
      }
    } catch (e: any) {
      showAlert('Could not change location', e?.message ?? 'Please try again.');
    }
  };

  const clearHistory = async () => {
    const confirmed = await showConfirm(
      'Clear conversion history?',
      'This removes every history entry from this device. Saved files are not deleted.',
      { confirmText: 'Clear', destructive: true },
    );
    if (!confirmed) return;
    try {
      const clear = historyStore.clearAll ?? historyStore.clearHistory ?? historyStore.clear;
      if (typeof clear === 'function') await clear();
      showAlert('Done', 'Conversion history has been cleared.');
    } catch (e: any) {
      showAlert('Could not clear history', e?.message ?? 'Please try again.');
    }
  };

  const sectionHeader = (label: string, icon: React.ComponentProps<typeof Ionicons>['name']) => (
    <View style={styles.sectionHeader}>
      <Ionicons name={icon} size={18} color={colors.primary} style={{ marginRight: 8 }} />
      <Text style={[styles.section, { color: colors.onBackground }]}>{label}</Text>
    </View>
  );

  const row = (label: string, hint?: string, onPress?: () => void, right?: React.ReactNode) => {
    const inner = (
      <>
        <View style={{ flex: 1 }}>
          <Text style={[styles.rowLabel, { color: colors.onSurface }]}>{label}</Text>
          {hint ? <Text style={[styles.rowHint, { color: colors.onSurfaceVariant }]}>{hint}</Text> : null}
        </View>
        {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.onSurfaceVariant} /> : null)}
      </>
    );
    if (!onPress) {
      return (
        <View
          key={label}
          style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
          {inner}
        </View>
      );
    }
    return (
      <TouchableOpacity
        key={label}
        onPress={onPress}
        activeOpacity={0.85}
        style={[styles.row, { backgroundColor: colors.surface, borderColor: colors.border }, shadows.small]}>
        {inner}
      </TouchableOpacity>
    );
  };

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
              disabled={
                authBusy ||
                (Platform.OS !== 'web' && !isNativeGoogleSignInAvailable() && !googleRequest)
              }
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
      {authError ? (
        <View style={[styles.authErrorBox, { backgroundColor: colors.errorContainer, borderColor: colors.error }]}>
          <Ionicons name="alert-circle" size={16} color={colors.error} style={{ marginRight: 8, marginTop: 1 }} />
          <Text style={[styles.authErrorText, { color: colors.error }]}>{authError}</Text>
        </View>
      ) : null}
      {user
        ? row(
            'Delete account & cloud data',
            'Permanently delete your Firebase account and synced history',
            handleDeleteAccount,
            <Ionicons name="trash-outline" size={18} color={colors.error} />,
          )
        : null}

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
      {row('Plan details', isPremium ? 'All features active.' : 'Free in this release — no ads or charges', () => navigation.navigate('Premium'))}

      {sectionHeader('Support', 'help-circle-outline')}
      {row('Help & support', `Contact ${SUPPORT_EMAIL}`, () => showAlert('Help & support', `For help or data deletion requests, email ${SUPPORT_EMAIL} with your app version (${APP_VERSION}) and a description of the issue.`))}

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
  authErrorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginTop: -2,
    marginBottom: 8,
  },
  authErrorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
});
