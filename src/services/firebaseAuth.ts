import {
  GoogleAuthProvider,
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
