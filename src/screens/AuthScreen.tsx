// AuthScreen — first screen after Splash when the user is not signed in.
// Supports Google Sign-In on Web (Firebase popup + redirect fallback) and
// native Android/iOS (expo-auth-session Google ID token -> Firebase Auth).
// Displays clear inline errors and offers an optional guest bypass for offline use.
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '../theme';
import { useAuth } from '../store/AppContext';
import { AppLogoBadge } from '../components/DocIllustration';
import {
  GOOGLE_OAUTH_CONFIG,
  PRIVACY_POLICY_URL,
  TERMS_URL,
} from '../services/firebase';
import {
  completeWebRedirectSignIn,
  formatAuthError,
  isNativeGoogleSignInAvailable,
  signInWithGoogleIdToken,
  signInWithGoogleNative,
  signInWithGoogleWeb,
} from '../services/firebaseAuth';
import { showAlert } from '../utils/dialog';

WebBrowser.maybeCompleteAuthSession();

type Props = { navigation: any };

export default function AuthScreen({ navigation }: Props) {
  const { isDark, colors, shadows } = useTheme();
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [googleRequest, googleResponse, promptGoogleAsync] =
    Google.useIdTokenAuthRequest({
      webClientId: GOOGLE_OAUTH_CONFIG.webClientId,
      androidClientId: GOOGLE_OAUTH_CONFIG.androidClientId,
    });

  // Automatically proceed to Home once signed in (popup, redirect, or persisted session).
  useEffect(() => {
    if (user) {
      navigation.replace('Home');
    }
  }, [user, navigation]);

  // Complete any pending signInWithRedirect() flow on web.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    completeWebRedirectSignIn()
      .then((res) => {
        if (res) {
          setError(null);
          navigation.replace('Home');
        }
      })
      .catch((err: unknown) => {
        setError(formatAuthError(err));
      });
  }, [navigation]);

  // Complete native Google ID token sign-in.
  useEffect(() => {
    if (googleResponse?.type === 'success') {
      const idToken = googleResponse.params?.id_token;
      if (!idToken) return;
      setBusy(true);
      setError(null);
      signInWithGoogleIdToken(idToken)
        .then(() => {
          navigation.replace('Home');
        })
        .catch((err: unknown) => {
          const msg = formatAuthError(err);
          setError(msg);
          showAlert('Google Sign-In failed', msg);
        })
        .finally(() => setBusy(false));
    } else if (googleResponse?.type === 'error') {
      const msg = formatAuthError(googleResponse.error ?? 'Google Sign-In failed.');
      setError(msg);
      showAlert('Google Sign-In failed', msg);
    }
  }, [googleResponse, navigation]);

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError(null);
    try {
      if (Platform.OS === 'web') {
        const signedIn = await signInWithGoogleWeb();
        if (signedIn) {
          navigation.replace('Home');
        }
      } else if (isNativeGoogleSignInAvailable()) {
        const signedIn = await signInWithGoogleNative();
        if (signedIn) {
          navigation.replace('Home');
        }
      } else {
        const res = await promptGoogleAsync();
        if (res.type === 'error') {
          const msg = formatAuthError(res.error ?? 'Google Sign-In failed.');
          setError(msg);
          showAlert('Google Sign-In failed', msg);
        }
      }
    } catch (err: unknown) {
      const msg = formatAuthError(err);
      setError(msg);
      showAlert('Google Sign-In failed', msg);
    } finally {
      setBusy(false);
    }
  };

  const continueAsGuest = () => {
    navigation.replace('Home');
  };

  const openUrl = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      showAlert('Could not open link', url);
    }
  };

  const bg = isDark ? colors.background : '#F3F7FF';

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: bg }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}>
        <View style={styles.brandBlock}>
          <View style={styles.logoRow}>
            <AppLogoBadge />
          </View>
          <Text style={[styles.appName, { color: colors.onBackground }]}>
            PDF to Word
          </Text>
          <Text style={[styles.tagline, { color: colors.onSurfaceVariant }]}>
            Smart Document Converter
          </Text>
        </View>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
            shadows.medium,
          ]}>
          <Text style={[styles.heading, { color: colors.onSurface }]}>
            Sign in to get started
          </Text>
          <Text style={[styles.subtitle, { color: colors.onSurfaceVariant }]}>
            Sign in with Google to sync your conversion history and access your
            account across devices.
          </Text>

          <View style={styles.benefits}>
            {[
              { icon: 'cloud-done-outline', text: 'Sync conversion history with your account' },
              { icon: 'flash-outline', text: 'Fast PDF, Word, PowerPoint, Excel & JPG tools' },
              { icon: 'shield-checkmark-outline', text: 'Documents stay private on your device' },
            ].map((item) => (
              <View key={item.text} style={styles.benefitRow}>
                <View style={[styles.benefitIcon, { backgroundColor: colors.primaryContainer }]}>
                  <Ionicons
                    name={item.icon as React.ComponentProps<typeof Ionicons>['name']}
                    size={16}
                    color={colors.primary}
                  />
                </View>
                <Text style={[styles.benefitText, { color: colors.onSurface }]}>
                  {item.text}
                </Text>
              </View>
            ))}
          </View>

          {error ? (
            <View
              style={[
                styles.errorBox,
                { backgroundColor: colors.errorContainer, borderColor: colors.error },
              ]}>
              <Ionicons
                name="alert-circle"
                size={18}
                color={colors.error}
                style={{ marginRight: 8, marginTop: 1 }}
              />
              <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            onPress={handleGoogleSignIn}
            disabled={
              busy ||
              (Platform.OS !== 'web' && !isNativeGoogleSignInAvailable() && !googleRequest)
            }
            activeOpacity={0.9}
            style={[
              styles.googleBtn,
              { backgroundColor: colors.primary, opacity: busy ? 0.75 : 1 },
              shadows.small,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Continue with Google">
            {busy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="logo-google" size={20} color="#FFFFFF" />
                <Text style={styles.googleBtnText}>Continue with Google</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={continueAsGuest}
            disabled={busy}
            style={styles.skipBtn}
            accessibilityRole="button">
            <Text style={[styles.skipText, { color: colors.onSurfaceVariant }]}>
              Continue without signing in
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.legal, { color: colors.onSurfaceVariant }]}>
          By continuing, you agree to our{' '}
          <Text
            onPress={() => void openUrl(TERMS_URL)}
            style={[styles.legalLink, { color: colors.primary }]}>
            Terms
          </Text>{' '}
          and{' '}
          <Text
            onPress={() => void openUrl(PRIVACY_POLICY_URL)}
            style={[styles.legalLink, { color: colors.primary }]}>
            Privacy Policy
          </Text>
          .
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  brandBlock: {
    alignItems: 'center',
    marginBottom: 24,
  },
  logoRow: {
    marginBottom: 12,
    transform: [{ scale: 1.25 }],
  },
  appName: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  tagline: {
    fontSize: 14,
    fontWeight: '500',
    marginTop: 4,
  },
  card: {
    borderWidth: 1,
    borderRadius: 24,
    padding: 22,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  heading: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 18,
  },
  benefits: {
    gap: 12,
    marginBottom: 20,
  },
  benefitRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  benefitIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  benefitText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 999,
    minHeight: 54,
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  googleBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  skipBtn: {
    alignItems: 'center',
    paddingVertical: 14,
    marginTop: 6,
  },
  skipText: {
    fontSize: 14,
    fontWeight: '600',
  },
  legal: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 20,
    paddingHorizontal: 16,
  },
  legalLink: {
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});
