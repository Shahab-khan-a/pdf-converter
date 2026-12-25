import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { Platform } from 'react-native';

import { getFirebaseAuth, trackAnalyticsEvent } from './firebase';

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

/** Convert Firebase Auth error codes into clear, actionable messages. */
export function formatAuthError(err: unknown): string {
  const code = String((err as { code?: unknown })?.code ?? '');
  const rawMessage = String((err as { message?: unknown })?.message ?? err ?? '');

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

export async function signOutFirebase(): Promise<void> {
  const auth = getFirebaseAuth();
  await signOut(auth);
  void trackAnalyticsEvent('logout');
}
