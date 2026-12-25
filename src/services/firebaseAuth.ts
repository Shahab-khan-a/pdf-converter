import {
  GoogleAuthProvider,
  deleteUser,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { Platform } from 'react-native';

import { GOOGLE_OAUTH_CONFIG, getFirebaseAuth, trackAnalyticsEvent } from './firebase';

export interface FirebaseUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

function toSummary(user: User | null): FirebaseUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email ?? null,
    displayName: user.displayName ?? null,
    photoURL: user.photoURL ?? null,
  };
}

type NativeGoogleSigninModule = typeof import('@react-native-google-signin/google-signin');

let nativeGoogleModule: NativeGoogleSigninModule | null | undefined;
let nativeGoogleConfigured = false;

function getNativeGoogleModule(): NativeGoogleSigninModule | null {
  if (Platform.OS === 'web') return null;
  if (nativeGoogleModule !== undefined) return nativeGoogleModule;
  try {
    // Lazy require avoids crashing Web or Expo Go where the native binary isn't linked.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@react-native-google-signin/google-signin') as NativeGoogleSigninModule;
    if (mod?.GoogleSignin && typeof mod.GoogleSignin.configure === 'function') {
      nativeGoogleModule = mod;
      return mod;
    }
  } catch {
    // Native module not linked (e.g. Expo Go).
  }
  nativeGoogleModule = null;
  return null;
}

function ensureNativeGoogleConfigured(): NativeGoogleSigninModule | null {
  const mod = getNativeGoogleModule();
  if (!mod) return null;
  if (!nativeGoogleConfigured) {
    mod.GoogleSignin.configure({
      webClientId: GOOGLE_OAUTH_CONFIG.webClientId,
      scopes: ['email', 'profile'],
    });
    nativeGoogleConfigured = true;
  }
  return mod;
}

export function isNativeGoogleSignInAvailable(): boolean {
  return ensureNativeGoogleConfigured() !== null;
}

/** Convert Firebase / native Google Sign-In error codes into clear messages. */
export function formatAuthError(err: unknown): string {
  const code = String((err as { code?: unknown })?.code ?? '');
  const rawMessage = String((err as { message?: unknown })?.message ?? err ?? '');

  if (code === '10' || /DEVELOPER_ERROR/i.test(rawMessage)) {
    return 'Google Sign-In configuration error (DEVELOPER_ERROR). Verify your Android SHA-1 fingerprint and package name (com.smartdoc.pdf2word) in Firebase Console.';
  }
  if (code === 'PLAY_SERVICES_NOT_AVAILABLE' || code === '2') {
    return 'Google Play Services is not available or needs updating on this device.';
  }
  if (code === 'IN_PROGRESS') {
    return 'A Google Sign-In request is already in progress.';
  }
  if (code === 'SIGN_IN_CANCELLED' || code === '-5' || code === '12501') {
    return 'Sign-in was cancelled.';
  }

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in popup was closed before finishing. Please try again.';
    case 'auth/popup-blocked':
      return 'Browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled in Firebase Console (Authentication → Sign-in method → Google).';
    case 'auth/unauthorized-domain':
      return `This domain (${typeof window !== 'undefined' ? window.location.hostname : 'current host'}) is not listed under Authorized domains in Firebase Console → Authentication → Settings.`;
    case 'auth/network-request-failed':
      return 'Network error while contacting Google Sign-In. Check your internet connection.';
    case 'auth/invalid-api-key':
      return 'Firebase API key is invalid. Check src/services/firebase.ts.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/web-storage-unsupported':
      return 'Browser storage is blocked or disabled. Enable cookies/storage to stay signed in.';
    case 'auth/requires-recent-login':
      return 'For your security, please sign out and sign back in with Google before deleting your account.';
    default:
      return rawMessage || 'Google Sign-In failed. Please try again.';
  }
}

export function subscribeAuthState(
  listener: (user: FirebaseUserSummary | null) => void,
): () => void {
  try {
    const auth = getFirebaseAuth();
    return onAuthStateChanged(auth, (u) => listener(toSummary(u)));
  } catch {
    listener(null);
    return () => undefined;
  }
}

/**
 * Resolve any pending signInWithRedirect() result on web.
 * Returns the signed-in user summary or null if no redirect occurred.
 */
export async function completeWebRedirectSignIn(): Promise<FirebaseUserSummary | null> {
  if (Platform.OS !== 'web') return null;
  const auth = getFirebaseAuth();
  const result = await getRedirectResult(auth);
  if (!result?.user) return null;
  void trackAnalyticsEvent('login', { method: 'google_web_redirect' });
  return toSummary(result.user);
}

export async function signInWithGoogleWeb(): Promise<FirebaseUserSummary | null> {
  if (Platform.OS !== 'web') {
    throw new Error('Use Google ID token sign-in on native platforms.');
  }
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const cred = await signInWithPopup(auth, provider);
    void trackAnalyticsEvent('login', { method: 'google_web' });
    return toSummary(cred.user);
  } catch (err: any) {
    if (err?.code === 'auth/popup-blocked') {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

export async function signInWithGoogleIdToken(
  idToken: string,
): Promise<FirebaseUserSummary> {
  const auth = getFirebaseAuth();
  const credential = GoogleAuthProvider.credential(idToken);
  const result = await signInWithCredential(auth, credential);
  void trackAnalyticsEvent('login', { method: 'google_native' });
  return toSummary(result.user)!;
}

export async function signInWithGoogleNative(): Promise<FirebaseUserSummary | null> {
  const mod = ensureNativeGoogleConfigured();
  if (!mod) {
    throw new Error('Native Google Sign-In is not linked in this build.');
  }
  await mod.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const response = await mod.GoogleSignin.signIn();
  if (response.type === 'cancelled') {
    return null;
  }
  let idToken = response.data.idToken;
  if (!idToken) {
    const tokens = await mod.GoogleSignin.getTokens();
    idToken = tokens.idToken;
  }
  if (!idToken) {
    throw new Error('Google Sign-In did not return an ID token.');
  }
  return signInWithGoogleIdToken(idToken);
}

export async function signOutFirebase(): Promise<void> {
  const auth = getFirebaseAuth();
  await signOut(auth);
  try {
    const mod = getNativeGoogleModule();
    if (mod && mod.GoogleSignin.hasPreviousSignIn()) {
      await mod.GoogleSignin.signOut();
    }
  } catch {
    // Non-fatal: Firebase session is already signed out.
  }
  void trackAnalyticsEvent('logout');
}

/**
 * Permanently delete the currently authenticated Firebase user.
 * Callers should delete Firestore user documents first while still authorized.
 */
export async function deleteFirebaseAccount(): Promise<void> {
  const auth = getFirebaseAuth();
  const current = auth.currentUser;
  if (!current) {
    throw new Error('No user is currently signed in.');
  }
  await deleteUser(current);
  void trackAnalyticsEvent('account_deleted');
}
