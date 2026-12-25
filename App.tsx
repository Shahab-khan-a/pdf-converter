import React, { useEffect } from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';

import AppNavigator from './src/navigation/AppNavigator';
import ErrorBoundary from './src/components/ErrorBoundary';
import { AuthProvider, HistoryProvider, SettingsProvider } from './src/store/AppContext';
import { trackAnalyticsEvent } from './src/services/firebase';
import { useTheme } from './src/theme';

/**
 * Inner app content, rendered inside the providers so it can read the
 * user's theme preference and apply it to the navigation container.
 */
function AppContent(): React.JSX.Element {
  const { colors, isDark } = useTheme();

  return (
    <NavigationContainer
      theme={{
        dark: isDark,
        colors: {
          primary: colors.primary,
          background: colors.background,
          card: colors.surface,
          text: colors.text,
          border: colors.border,
          notification: colors.error,
        },
      }}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.background}
      />
      <ErrorBoundary>
        <AppNavigator />
      </ErrorBoundary>
    </NavigationContainer>
  );
}

export default function App(): React.JSX.Element {
  useEffect(() => {
    void trackAnalyticsEvent('app_open');
  }, []);

  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <AuthProvider>
        <SettingsProvider>
          <HistoryProvider>
            <AppContent />
          </HistoryProvider>
        </SettingsProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
