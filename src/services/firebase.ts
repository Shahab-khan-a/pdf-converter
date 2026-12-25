import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, initializeAuth, type Auth, type Persistence } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

export const FIREBASE_PROJECT_ID = 'pdf-to-word-converter-750d8';

export const PRIVACY_POLICY_URL = `https://${FIREBASE_PROJECT_ID}.web.app/privacy-policy`;
export const TERMS_URL = `https://${FIREBASE_PROJECT_ID}.web.app/terms`;

export const GOOGLE_OAUTH_CONFIG = {
  webClientId: '1012019300324-gam5gq9euprjpmja6asruusfbl6j80s5.apps.googleusercontent.com',
  androidClientId: '1012019300324-ti9tj5ar69eb1bj9rc74vraii9gg1595.apps.googleusercontent.com',
};

const firebaseConfig = {
  apiKey: 'AIzaSyCk0lzgl2HdbsCzPylQBtyoU_G6PcPpxPE',
  authDomain: `${FIREBASE_PROJECT_ID}.firebaseapp.com`,
  projectId: FIREBASE_PROJECT_ID,
  storageBucket: `${FIREBASE_PROJECT_ID}.firebasestorage.app`,
  messagingSenderId: '1012019300324',
  appId: '1:1012019300324:web:eed5c8b78229837718e9f1',
  measurementId: 'G-8JJS95B0QE',
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  const app = getFirebaseApp();
  if (Platform.OS !== 'web') {
    try {
      const authPkg = require('firebase/auth') as {
        getReactNativePersistence?: (storage: unknown) => Persistence;
      };
      if (typeof authPkg.getReactNativePersistence === 'function') {
        cachedAuth = initializeAuth(app, {
          persistence: authPkg.getReactNativePersistence(AsyncStorage),
        });
        return cachedAuth;
      }
    } catch {
      // Fallback to getAuth if already initialized (e.g. Fast Refresh).
    }
  }
  cachedAuth = getAuth(app);
  return cachedAuth;
}

export function getFirebaseDb(): Firestore {
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(getFirebaseApp());
  return cachedDb;
}

let analyticsInitPromise: Promise<import('firebase/analytics').Analytics | null> | null = null;

function getWebAnalytics(): Promise<import('firebase/analytics').Analytics | null> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  if (!analyticsInitPromise) {
    analyticsInitPromise = import('firebase/analytics')
      .then(async (mod) => {
        const supported = await mod.isSupported().catch(() => false);
        if (!supported) return null;
        return mod.getAnalytics(getFirebaseApp());
      })
      .catch(() => null);
  }
  return analyticsInitPromise;
}

/**
 * Log a non-PII analytics event via Firebase Analytics (Web) and record
 * safely without ever throwing if offline or running in Jest.
 */
export async function trackAnalyticsEvent(
  eventName: string,
  params?: Record<string, string | number | boolean>,
): Promise<void> {
  try {
    const analytics = await getWebAnalytics();
    if (!analytics) return;
    const { logEvent } = await import('firebase/analytics');
    logEvent(analytics, eventName, params);
  } catch {
    // Analytics must never interrupt app flows.
  }
}
