import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Localization from 'expo-localization';

import {
  completeWebRedirectSignIn,
  subscribeAuthState,
  type FirebaseUserSummary,
} from '../services/firebaseAuth';
import {
  clearHistoryInFirestore,
  deleteHistoryFromFirestore,
  loadHistoryFromFirestore,
  renameHistoryInFirestore,
  saveHistoryToFirestore,
  upsertUserProfile,
} from '../services/firestoreSync';
import type { ConversionLanguage, HistoryItem } from '../types';

/**
 * App-wide state: conversion history and user settings.
 *
 * History and settings are persisted with AsyncStorage (Expo Go compatible,
 * no extra native setup). expo-sqlite is available in the project for a
 * later migration if history grows large enough to need querying; until
 * then AsyncStorage keeps the scaffold simple and reliable. If a read or
 * write fails, the app keeps working in memory and never blocks conversion.
 */

export interface Settings {
  language: ConversionLanguage;
  theme: 'light' | 'dark' | 'system';
  /** User-visible default save location label, e.g. "Downloads". */
  saveLocation: string;
  /** Conversions used today (free-tier limit accounting). */
  dailyCount: number;
  isPremium: boolean;
  hasSeenOnboarding: boolean;
  /** Optional cloud conversion (LibreOffice backend). Off by default; no upload without it. */
  cloudConversionEnabled?: boolean;
}

const HISTORY_STORAGE_KEY = '@pdf2word/history/v1';
const SETTINGS_STORAGE_KEY = '@pdf2word/settings/v1';
const MAX_HISTORY_ITEMS = 200;

function defaultLanguage(): ConversionLanguage {
  try {
    const code = Localization.getLocales()[0]?.languageCode;
    if (code === 'ur' || code === 'ar') {
      return code;
    }
  } catch {
    // Fall through to English when locale detection is unavailable.
  }
  return 'en';
}

export const defaultSettings: Settings = {
  language: defaultLanguage(),
  theme: 'system',
  saveLocation: 'Downloads',
  dailyCount: 0,
  isPremium: false,
  hasSeenOnboarding: false,
  cloudConversionEnabled: false,
};

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

export interface HistoryContextValue {
  history: HistoryItem[];
  isLoaded: boolean;
  addHistory: (
    item: Omit<HistoryItem, 'id' | 'createdAt'> & {
      id?: string;
      createdAt?: number;
    },
  ) => HistoryItem;
  removeHistory: (id: string) => void;
  clearHistory: () => void;
  renameHistory: (id: string, newName: string, newUri?: string) => void;
}

const noopHistory: HistoryContextValue = {
  history: [],
  isLoaded: false,
  addHistory: (item) => ({
    ...item,
    id: item.id ?? `history-${Date.now()}`,
    createdAt: item.createdAt ?? Date.now(),
  }),
  removeHistory: () => undefined,
  clearHistory: () => undefined,
  renameHistory: () => undefined,
};

export const HistoryContext =
  createContext<HistoryContextValue>(noopHistory);

export interface AuthContextValue {
  user: FirebaseUserSummary | null;
  authLoaded: boolean;
}

export const AuthContext = createContext<AuthContextValue>({
  user: null,
  authLoaded: false,
});

export function AuthProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [user, setUser] = useState<FirebaseUserSummary | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);

  useEffect(() => {
    void completeWebRedirectSignIn().catch(() => {
      // Redirect errors are surfaced inside SettingsScreen when triggered there.
    });
    const unsub = subscribeAuthState((nextUser) => {
      setUser(nextUser);
      setAuthLoaded(true);
      if (nextUser) {
        void upsertUserProfile(nextUser);
      }
    });
    return unsub;
  }, []);

  const value = useMemo(() => ({ user, authLoaded }), [user, authLoaded]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

export function HistoryProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const { user } = useAuth();
  const userUidRef = useRef<string | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    userUidRef.current = user?.uid ?? null;
    if (!user?.uid) return;
    let cancelled = false;
    loadHistoryFromFirestore(user.uid).then((cloudItems) => {
      if (cancelled || cloudItems.length === 0) return;
      setHistory((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const merged = [...prev];
        for (const item of cloudItems) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged
          .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
          .slice(0, MAX_HISTORY_ITEMS);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(HISTORY_STORAGE_KEY)
      .then((raw) => {
        if (cancelled || !raw) {
          return;
        }
        try {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            setHistory(parsed as HistoryItem[]);
          }
        } catch {
          // Corrupt stored history: start empty rather than crash.
        }
      })
      .catch(() => {
        // Storage unavailable: keep working in memory.
      })
      .finally(() => {
        if (!cancelled) {
          loadedRef.current = true;
          setIsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!loadedRef.current) {
      return;
    }
    AsyncStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history)).catch(
      () => {
        // Storage write failed: in-memory history still works.
      },
    );
  }, [history]);

  const addHistory = useCallback<HistoryContextValue['addHistory']>(
    (item) => {
      const fullItem: HistoryItem = {
        ...item,
        id: item.id ?? `history-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        createdAt: item.createdAt ?? Date.now(),
      };
      setHistory((prev) => [fullItem, ...prev].slice(0, MAX_HISTORY_ITEMS));
      if (userUidRef.current) {
        void saveHistoryToFirestore(userUidRef.current, fullItem);
      }
      return fullItem;
    },
    [],
  );

  const removeHistory = useCallback((id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
    if (userUidRef.current) {
      void deleteHistoryFromFirestore(userUidRef.current, id);
    }
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    if (userUidRef.current) {
      void clearHistoryInFirestore(userUidRef.current);
    }
  }, []);

  const renameHistory = useCallback((id: string, newName: string, newUri?: string) => {
    const trimmed = newName.trim();
    if (!trimmed) {
      return;
    }
    setHistory((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, outputName: trimmed, ...(newUri ? { outputUri: newUri } : {}) }
          : item,
      ),
    );
    if (userUidRef.current) {
      void renameHistoryInFirestore(userUidRef.current, id, trimmed, newUri);
    }
  }, []);

  const value = useMemo<HistoryContextValue>(
    () => ({
      history,
      isLoaded,
      addHistory,
      removeHistory,
      clearHistory,
      renameHistory,
    }),
    [history, isLoaded, addHistory, removeHistory, clearHistory, renameHistory],
  );

  return (
    <HistoryContext.Provider value={value}>{children}</HistoryContext.Provider>
  );
}

export function useHistory(): HistoryContextValue {
  return useContext(HistoryContext);
}

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export interface SettingsContextValue {
  settings: Settings;
  isLoaded: boolean;
  updateSettings: (patch: Partial<Settings>) => void;
  markOnboardingSeen: () => void;
  incrementDailyCount: () => void;
  resetDailyCount: () => void;
  setPremium: (isPremium: boolean) => void;
}

const noopSettings: SettingsContextValue = {
  settings: defaultSettings,
  isLoaded: false,
  updateSettings: () => undefined,
  markOnboardingSeen: () => undefined,
  incrementDailyCount: () => undefined,
  resetDailyCount: () => undefined,
  setPremium: () => undefined,
};

export const SettingsContext =
  createContext<SettingsContextValue>(noopSettings);

export function SettingsProvider({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [isLoaded, setIsLoaded] = useState(false);
  const loadedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(SETTINGS_STORAGE_KEY)
      .then((raw) => {
        if (cancelled || !raw) {
          return;
        }
        try {
          const parsed: unknown = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            setSettings({ ...defaultSettings, ...(parsed as Partial<Settings>) });
          }
        } catch {
          // Corrupt stored settings: keep defaults rather than crash.
        }
      })
      .catch(() => {
        // Storage unavailable: keep working with defaults.
      })
      .finally(() => {
        if (!cancelled) {
          loadedRef.current = true;
          setIsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!loadedRef.current) {
      return;
    }
    AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings)).catch(
      () => {
        // Storage write failed: in-memory settings still work.
      },
    );
  }, [settings]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const markOnboardingSeen = useCallback(() => {
    setSettings((prev) => ({ ...prev, hasSeenOnboarding: true }));
  }, []);

  const incrementDailyCount = useCallback(() => {
    setSettings((prev) => ({ ...prev, dailyCount: prev.dailyCount + 1 }));
  }, []);

  const resetDailyCount = useCallback(() => {
    setSettings((prev) => ({ ...prev, dailyCount: 0 }));
  }, []);

  const setPremium = useCallback((isPremium: boolean) => {
    setSettings((prev) => ({ ...prev, isPremium }));
  }, []);

  const value = useMemo<SettingsContextValue>(
    () => ({
      settings,
      isLoaded,
      updateSettings,
      markOnboardingSeen,
      incrementDailyCount,
      resetDailyCount,
      setPremium,
    }),
    [
      settings,
      isLoaded,
      updateSettings,
      markOnboardingSeen,
      incrementDailyCount,
      resetDailyCount,
      setPremium,
    ],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  return useContext(SettingsContext);
}
